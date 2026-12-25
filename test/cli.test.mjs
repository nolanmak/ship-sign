import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { createProposal, voidProposal, resendSigned, summarize, parseId } from '../cli/commands.mjs';
import { memoryStore, memoryFiles } from '../src/memory.mjs';
import { proposalPdf } from './sample-pdf.mjs';
import { setup, sha, ID } from './helpers.mjs';

const TZ = 'America/New_York';
const deps = () => ({ store: memoryStore(), files: memoryFiles(), config: { company: 'Harbor Studio', timezone: 'America/New_York', url: 'https://sign.test', owners: ['pat@harbor.example'] }, now: () => Date.parse('2026-12-24T20:00:00Z') });
const input = async (o = {}) => ({ bytes: await proposalPdf(), title: 'Warehouse App', client: 'Northwind Traders', emails: 'Ann@NORTHWIND.example, ben@northwind.example,ann@northwind.example', ...o });

test('create uploads the PDF and returns an unguessable link', async () => {
  const d = deps(), i = await input();
  const r = await createProposal(d, i);
  assert.match(r.link, /^https:\/\/sign\.test\/p\/[\w-]{22}$/);
  const doc = await d.store.getDoc(r.id);
  assert.deepEqual(doc.emails, ['ann@northwind.example', 'ben@northwind.example']);
  assert.equal(doc.status, 'open');
  assert.equal(doc.sha256, sha(i.bytes));
  assert.equal(doc.fields.page, 1);
  assert.equal(sha(await d.files.get(doc.key)), doc.sha256);
  assert.notEqual((await createProposal(d, i)).id, r.id);
});

test('create refuses bad input before uploading anything', async () => {
  for (const [o, msg] of [
    [{ emails: '' }, /email/], [{ emails: 'ann' }, /ann/], [{ title: ' ' }, /title/], [{ client: '' }, /client/],
    [{ bytes: Buffer.from('hello') }, /PDF/], [{ bytes: Buffer.alloc(16 * 1024 * 1024) }, /15 MB/], [{ notify: 'nope' }, /nope/],
  ]) {
    const d = deps();
    await assert.rejects(createProposal(d, await input(o)), msg);
    assert.equal(d.files.raw.size + d.store.raw.size, 0);
  }
});

test('a PDF without a signature block still works, and says where the signature will go', async () => {
  const pdf = await PDFDocument.create(); pdf.addPage();
  const r = await createProposal(deps(), await input({ bytes: Buffer.from(await pdf.save()) }));
  assert.equal(r.stamped, false);
});

test('void closes an open proposal but never a signed one', async () => {
  const t = await setup();
  assert.equal(await voidProposal(t, ID), true);
  assert.equal((await t.store.getDoc(ID)).status, 'void');
  const s = await setup();
  await s.api('sign', { name: 'Ann', title: 'CEO', agree: true }, { cookie: await s.signIn() });
  await assert.rejects(voidProposal(s, ID), /already signed/);
  await assert.rejects(voidProposal(s, 'missing0000000000000'), /No document/);
});

test('resend emails the stored signed copy again', async () => {
  const t = await setup({ doc: { notify: ['pat@harbor.example'] } });
  await t.api('sign', { name: 'Ann', title: 'CEO', agree: true }, { cookie: await t.signIn() });
  assert.deepEqual(t.sent.at(-1).to, ['pat@harbor.example']);
  t.sent.length = 0;
  const mailer = { send: async (m) => { t.sent.push(m); } };
  await resendSigned({ ...t, mailer, config: { ...t.config, owners: ['x@harbor.example'] }, now: () => t.clock.t }, ID);
  assert.deepEqual(t.sent.map((m) => m.to), [['ann@northwind.example'], ['pat@harbor.example']]);
  assert.equal(sha(t.sent[0].attachment.content), (await t.store.getDoc(ID)).signedSha256);
  await assert.rejects(resendSigned({ ...(await setup()), mailer, config: { owners: [] } }, ID), /not been signed/);
});

test('commands take a link or an id', () => {
  assert.equal(parseId(`https://sign.example.com/p/${ID}`), ID);
  assert.equal(parseId(ID), ID);
  assert.throws(() => parseId('https://example.com/'), /link/);
});

test('list shows sent, viewed, signed and unsent copies', () => {
  const doc = { id: ID, title: 'T', client: 'C', status: 'open', createdAt: '2026-12-24T18:00:00.000Z' };
  assert.match(summarize(doc, TZ), /not opened yet/);
  assert.match(summarize({ ...doc, firstViewed: { at: '2026-12-24T20:00:00Z', email: 'm@f.example' } }, TZ), /opened .*m@f\.example/);
  const signed = { ...doc, status: 'signed', signature: { name: 'Ann', at: '2026-12-24T20:00:00Z' } };
  assert.match(summarize(signed, TZ), /signed .*Ann.*COPY NOT EMAILED/);
  assert.doesNotMatch(summarize({ ...signed, emailedAt: 'x' }, TZ), /NOT EMAILED/);
});
