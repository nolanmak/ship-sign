import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, json, sha, ID } from './helpers.mjs';
import { pageTexts } from '../src/detect.mjs';

const good = { name: 'Ann Lee', title: 'Founder', agree: true };

test('signing locks the proposal, records who and how, and emails both sides the signed PDF', async () => {
  const t = await setup();
  const cookie = await t.signIn();
  t.sent.length = 0;
  const r = await t.api('sign', good, { cookie });
  assert.equal(r.status, 200);
  assert.equal(json(r).emailed, true);
  const doc = await t.store.getDoc(ID);
  assert.equal(doc.status, 'signed');
  assert.deepEqual(
    [doc.signature.name, doc.signature.title, doc.signature.email, doc.signature.ip, doc.signature.userAgent, doc.signature.at],
    ['Ann Lee', 'Founder', 'ann@northwind.example', '203.0.113.9', 'TestBrowser/1.0', '2026-12-24T20:00:00.000Z']);
  assert.match(doc.signature.consent, /electronically/);
  const signed = await t.files.get(doc.signedKey);
  assert.equal(sha(signed), doc.signedSha256);
  assert.deepEqual(t.sent.map((m) => m.to), [['ann@northwind.example'], ['pat@harbor.example', 'sam@harbor.example']]);
  for (const m of t.sent) assert.equal(sha(m.attachment.content), doc.signedSha256);
  assert.equal((await t.files.get('originals/a.pdf')).equals(t.pdf), true);
});

test('the signed PDF ends with a page recording the signature', async () => {
  const t = await setup();
  await t.api('sign', good, { cookie: await t.signIn() });
  const doc = await t.store.getDoc(ID);
  const pages = await pageTexts(await t.files.get(doc.signedKey));
  assert.equal(pages.length, 3);
  const last = pages.at(-1).items.map((i) => i.str).join(' ').replace(/\s+/g, ' ');
  for (const s of ['Ann Lee', 'Founder', 'ann@northwind.example', '203.0.113.9', '2026-12-24 20:00:00 UTC', doc.sha256, ID]) assert.ok(last.includes(s), s);
});

test('only one signature is ever accepted, even if two people click at once', async () => {
  const t = await setup();
  const ann = await t.signIn('ann@northwind.example');
  const ben = await t.signIn('ben@northwind.example');
  t.sent.length = 0;
  const rs = await Promise.all([t.api('sign', good, { cookie: ann }), t.api('sign', { ...good, name: 'Ben' }, { cookie: ben })]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
  assert.equal(t.sent.length, 2);
  const doc = await t.store.getDoc(ID);
  assert.equal(sha(await t.files.get(doc.signedKey)), doc.signedSha256);
});

test('name, title and the agreement tick are all required', async () => {
  const t = await setup();
  const cookie = await t.signIn();
  for (const bad of [{ name: ' ' }, { name: 5 }, { title: '' }, { agree: false }, { agree: 'true' }, { name: 'x'.repeat(81) }, { name: 'Ann\nLee' }])
    assert.equal((await t.api('sign', { ...good, ...bad }, { cookie })).status, 400, JSON.stringify(bad));
  assert.equal((await t.store.getDoc(ID)).status, 'open');
});

test('accented and Cyrillic names sign fine', async () => {
  for (const name of ["Zoë O’Brien-Łukasz", 'Иван Петров']) {
    const t = await setup();
    assert.equal((await t.api('sign', { ...good, name }, { cookie: await t.signIn() })).status, 200, name);
  }
});

test('limitation: names the fonts cannot draw are refused with a clear message, not signed as blanks', async () => {
  const t = await setup();
  const r = await t.api('sign', { ...good, name: '田中太郎' }, { cookie: await t.signIn() });
  assert.equal(r.status, 400);
  assert.match(json(r).error, /Latin/);
});

test('a PDF that no longer matches its fingerprint is never signed', async () => {
  const t = await setup({ doc: { sha256: 'f'.repeat(64) } });
  assert.equal((await t.api('sign', good, { cookie: await t.signIn() })).status, 500);
  assert.equal((await t.store.getDoc(ID)).status, 'open');
});

test('if email fails after signing, the signature stands and the page says so', async () => {
  let fail = false;
  const sent = [];
  const t = await setup({ mailer: { send: async (m) => { if (fail) throw new Error('down'); sent.push(m); } } });
  await t.api('code', { email: 'ann@northwind.example' });
  const v = await t.api('verify', { email: 'ann@northwind.example', code: sent[0].subject.match(/\d{6}/)[0] });
  const cookie = v.cookies[0].split(';')[0];
  fail = true;
  const r = await t.api('sign', good, { cookie });
  assert.equal(r.status, 200);
  assert.equal(json(r).emailed, false);
  const doc = await t.store.getDoc(ID);
  assert.equal(doc.status, 'signed');
  assert.equal(doc.emailedAt, undefined);
  assert.ok(t.logs.some((l) => l.event === 'signed_email_failed'));
});

test('after signing, everyone on the list can still open the signed copy', async () => {
  const t = await setup();
  await t.api('sign', good, { cookie: await t.signIn() });
  const s = json(await t.api('state', undefined, { cookie: await t.signIn('ben@northwind.example') }));
  assert.equal(s.status, 'signed');
  assert.equal(s.signedBy, 'Ann Lee');
  assert.match(s.pdf, /signed\//);
});

test('opening a proposal records when it was first viewed', async () => {
  const t = await setup();
  const cookie = await t.signIn();
  await t.api('state', undefined, { cookie });
  t.clock.t += 60_000;
  await t.api('state', undefined, { cookie });
  assert.deepEqual((await t.store.getDoc(ID)).firstViewed, { at: '2026-12-24T20:00:00.000Z', email: 'ann@northwind.example' });
});
