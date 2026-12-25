// DynamoDB, S3 and SES behind the same interface as src/memory.mjs.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { nextWindow } from './limits.mjs';
import { buildMime } from './mime.mjs';

const conditional = async (send) => {
  try { return (await send()) ?? true; }
  catch (e) { if (e.name === 'ConditionalCheckFailedException') return false; throw e; }
};

export function awsStore({ table, region }) {
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region }), { marshallOptions: { removeUndefinedValues: true } });
  const d = (id) => ({ pk: `doc#${id}` }), c = (id, e) => ({ pk: `code#${id}#${e}` });
  const get = async (Key) => (await db.send(new GetCommand({ TableName: table, Key, ConsistentRead: true }))).Item ?? null;
  const patch = (id, fields, condition, names = {}, values = {}) => conditional(async () => {
    const keys = Object.keys(fields);
    await db.send(new UpdateCommand({
      TableName: table, Key: d(id),
      UpdateExpression: 'SET ' + keys.map((k) => `#f_${k} = :f_${k}`).join(', '),
      ConditionExpression: `attribute_exists(pk) AND ${condition}`,
      ExpressionAttributeNames: { ...Object.fromEntries(keys.map((k) => [`#f_${k}`, k])), ...names },
      ExpressionAttributeValues: { ...Object.fromEntries(keys.map((k) => [`:f_${k}`, fields[k]])), ...values },
    }));
  });
  const isOpen = ['#status = :open', { '#status': 'status' }, { ':open': 'open' }];
  return {
    getDoc: (id) => get(d(id)),
    putDoc: async (doc) => { await db.send(new PutCommand({ TableName: table, Item: { ...d(doc.id), ...doc }, ConditionExpression: 'attribute_not_exists(pk)' })); },
    listDocs: async () => {
      const out = [];
      let ExclusiveStartKey;
      do {
        const r = await db.send(new ScanCommand({ TableName: table, ExclusiveStartKey, FilterExpression: 'begins_with(pk, :d)', ExpressionAttributeValues: { ':d': 'doc#' } }));
        out.push(...r.Items);
        ExclusiveStartKey = r.LastEvaluatedKey;
      } while (ExclusiveStartKey);
      return out;
    },
    markViewed: (id, firstViewed) => patch(id, { firstViewed }, 'attribute_not_exists(firstViewed)'),
    markSigned: (id, record) => patch(id, { ...record, status: 'signed' }, ...isOpen),
    markEmailed: (id, emailedAt) => patch(id, { emailedAt }, 'attribute_exists(signedKey)'),
    voidDoc: (id) => patch(id, { status: 'void' }, ...isOpen),
    issueCode: async (id, email, { hash, now, expiresAt }) => {
      const prev = await get(c(id, email));
      const window = nextWindow(prev, now);
      if (!window) return false;
      return conditional(async () => {
        await db.send(new PutCommand({
          TableName: table,
          Item: { ...c(id, email), ...window, hash, expiresAt, guesses: 0, ttl: Math.ceil(now / 1000) + 2 * 3600 },
          ConditionExpression: prev ? 'sentAt = :prev' : 'attribute_not_exists(pk)',
          ...(prev ? { ExpressionAttributeValues: { ':prev': prev.sentAt } } : {}),
        }));
      });
    },
    takeGuess: async (id, email, max) => (await conditional(async () => (await db.send(new UpdateCommand({
      TableName: table, Key: c(id, email), UpdateExpression: 'ADD guesses :one',
      ConditionExpression: 'attribute_exists(#h) AND guesses < :max',
      ExpressionAttributeNames: { '#h': 'hash' }, ExpressionAttributeValues: { ':one': 1, ':max': max }, ReturnValues: 'ALL_NEW',
    }))).Attributes)) || null,
    useCode: (id, email, hash) => conditional(async () => {
      await db.send(new UpdateCommand({
        TableName: table, Key: c(id, email), UpdateExpression: 'REMOVE #h', ConditionExpression: '#h = :h',
        ExpressionAttributeNames: { '#h': 'hash' }, ExpressionAttributeValues: { ':h': hash },
      }));
    }),
  };
}

export const disposition = (filename) =>
  `attachment; filename="${filename.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/["\\/]/g, '-')}"; filename*=UTF-8''${encodeURIComponent(filename)}`;

export function awsFiles({ bucket, region }) {
  const s3 = new S3Client({ region });
  return {
    get: async (Key) => Buffer.from(await (await s3.send(new GetObjectCommand({ Bucket: bucket, Key }))).Body.transformToByteArray()),
    put: async (Key, Body) => { await s3.send(new PutObjectCommand({ Bucket: bucket, Key, Body, ContentType: 'application/pdf' })); },
    url: (Key, filename) => getSignedUrl(s3, new GetObjectCommand({
      Bucket: bucket, Key, ...(filename ? { ResponseContentDisposition: disposition(filename) } : {}),
    }), { expiresIn: 900 }),
  };
}

export function sesMailer({ region }) {
  const ses = new SESv2Client({ region });
  return {
    send: async (m) => {
      await ses.send(new SendEmailCommand({ FromEmailAddress: m.from, Destination: { ToAddresses: m.to }, Content: { Raw: { Data: buildMime(m) } } }));
    },
  };
}
