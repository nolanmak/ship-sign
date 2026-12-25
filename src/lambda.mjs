import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';
import { createApp } from './app.mjs';
import { awsStore, awsFiles, sesMailer } from './aws.mjs';
import { loadConfig } from './config.mjs';
import { fromEvent, toResult } from './lambda-http.mjs';

let app;
async function start() {
  const config = loadConfig();
  const r = await new SSMClient({ region: config.region }).send(new GetParameterCommand({ Name: config.secretName, WithDecryption: true }));
  return createApp({ store: awsStore(config), files: awsFiles(config), mailer: sesMailer(config), config: { ...config, secret: r.Parameter.Value } });
}

export async function handler(event) {
  try {
    app ??= start().catch((e) => { app = undefined; throw e; });
    return toResult(await (await app)(fromEvent(event)), event.headers ?? {});
  } catch (e) {
    console.error(JSON.stringify({ event: 'crash', error: e?.stack ?? String(e) }));
    return { statusCode: 500, headers: { 'content-type': 'application/json' }, body: '{"error":"Something went wrong. Please try again."}' };
  }
}
