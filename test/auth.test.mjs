import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, json, ID } from './helpers.mjs';

test('the page shell is the same for real and unknown links, and shows no proposal details', async () => {
  const t = await setup();
  const real = await t.req('GET', `/p/${ID}`);
  const fake = await t.req('GET', '/p/zzzzzzzzzzzzzzzzzzzzzz');
  assert.equal(real.status, 200);
  assert.equal(String(real.body), String(fake.body));
  assert.doesNotMatch(String(real.body), /Warehouse|Northwind/);
});

test('an allowed email gets a code, and the code signs them in', async () => {
  const t = await setup();
  assert.equal((await t.api('code', { email: '  Ann@NORTHWIND.example ' })).status, 200);
  assert.equal(t.sent.length, 1);
  assert.deepEqual(t.sent[0].to, ['ann@northwind.example']);
  const r = await t.api('verify', { email: 'ann@northwind.example', code: t.lastCode() });
  assert.equal(r.status, 200);
  assert.match(r.cookies[0], /HttpOnly; Secure; SameSite=Lax/);
  assert.match(r.cookies[0], new RegExp(`Path=/p/${ID};`));
  const s = await t.api('state', undefined, { cookie: r.cookies[0].split(';')[0] });
  assert.equal(json(s).title, 'Warehouse App');
  assert.equal(json(s).email, 'ann@northwind.example');
  assert.match(json(s).pdf, /originals\/a\.pdf/);
});

test('an email that is not on the list is told so straight away, and gets no code', async () => {
  const t = await setup();
  const r = await t.api('code', { email: 'ann@northwnd.example' });
  assert.equal(r.status, 403);
  assert.match(json(r).error, /ann@northwnd\.example can't open this document/);
  assert.doesNotMatch(json(r).error, /ann@northwind|ben/);
  assert.equal(t.sent.length, 0);
});

test('a link that does not exist says so, and sends nothing', async () => {
  const t = await setup();
  const r = await t.req('POST', '/p/zzzzzzzzzzzzzzzzzzzzzz/api/code', { body: { email: 'ann@northwind.example' } });
  assert.equal(r.status, 404);
  assert.match(json(r).error, /link/);
  assert.equal(t.sent.length, 0);
});

test('nothing is readable without signing in', async () => {
  const t = await setup();
  assert.equal((await t.api('state')).status, 401);
  assert.equal((await t.api('sign', { name: 'A B', title: 'CEO', agree: true })).status, 401);
  assert.equal((await t.api('state', undefined, { cookie: 'ss=forged.value' })).status, 401);
});

test('a session only works for the proposal it was made for', async () => {
  const t = await setup();
  const cookie = await t.signIn();
  const doc = await t.store.getDoc(ID);
  await t.store.putDoc({ ...doc, id: 'other00000000000000000' });
  assert.equal((await t.req('GET', '/p/other00000000000000000/api/state', { cookie })).status, 401);
});

test('a session ends after 2 hours, or when the email is taken off the list', async () => {
  const t = await setup();
  const cookie = await t.signIn();
  const doc = await t.store.getDoc(ID);
  await t.store.putDoc({ ...doc, emails: ['ben@northwind.example'] });
  assert.equal((await t.api('state', undefined, { cookie })).status, 401);
  await t.store.putDoc(doc);
  assert.equal((await t.api('state', undefined, { cookie })).status, 200);
  t.clock.t += 2 * 3600_000 + 1000;
  assert.equal((await t.api('state', undefined, { cookie })).status, 401);
});

test('a code expires after 10 minutes', async () => {
  const t = await setup();
  await t.api('code', { email: 'ann@northwind.example' });
  t.clock.t += 10 * 60_000 + 1;
  assert.equal((await t.api('verify', { email: 'ann@northwind.example', code: t.lastCode() })).status, 400);
});

test('a code works once', async () => {
  const t = await setup();
  await t.signIn();
  assert.equal((await t.api('verify', { email: 'ann@northwind.example', code: t.lastCode() })).status, 400);
});

test('a code belongs to the email it was sent to', async () => {
  const t = await setup();
  await t.api('code', { email: 'ann@northwind.example' });
  assert.equal((await t.api('verify', { email: 'ben@northwind.example', code: t.lastCode() })).status, 400);
});

test('five wrong guesses kill the code, even if they arrive together', async () => {
  const t = await setup();
  await t.api('code', { email: 'ann@northwind.example' });
  const right = t.lastCode();
  const wrong = right === '000000' ? '111111' : '000000';
  await Promise.all(Array.from({ length: 5 }, () => t.api('verify', { email: 'ann@northwind.example', code: wrong })));
  assert.equal((await t.api('verify', { email: 'ann@northwind.example', code: right })).status, 400);
});

test('codes are limited to one a minute and five an hour per person', async () => {
  const t = await setup();
  const ask = () => t.api('code', { email: 'ann@northwind.example' });
  await ask(); await ask();
  assert.equal(t.sent.length, 1);
  for (let i = 0; i < 8; i++) { t.clock.t += 61_000; assert.equal((await ask()).status, 200); }
  assert.equal(t.sent.length, 5);
  t.clock.t += 3600_000;
  await ask();
  assert.equal(t.sent.length, 6);
});

test('if the code email cannot be sent the person is told, not left waiting', async () => {
  const t = await setup({ mailer: { send: async () => { throw new Error('ses down'); } } });
  assert.equal((await t.api('code', { email: 'ann@northwind.example' })).status, 503);
  assert.equal(t.logs.some((l) => l.event === 'code_email_failed'), true);
});

test('the code itself is never stored or logged', async () => {
  const t = await setup();
  await t.api('code', { email: 'ann@northwind.example' });
  assert.doesNotMatch(JSON.stringify([...t.store.raw.values()]) + JSON.stringify(t.logs), new RegExp(`"${t.lastCode()}"`));
});

test('bad input is refused without crashing', async () => {
  const t = await setup();
  for (const body of ['{', 'null', '[]', '{"email":5}', '{"email":"not-an-email"}']) assert.equal((await t.api('code', body)).status, 400, body);
  assert.equal((await t.api('verify', { email: 'ann@northwind.example', code: { $gt: '' } })).status, 400);
  assert.equal((await t.req('POST', `/p/${ID}/api/code`, { body: '{"email":"ann@northwind.example"}', headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await t.req('GET', '/nope')).status, 404);
  assert.equal((await t.req('GET', '/static/../package.json')).status, 404);
  assert.equal((await t.api('code')).status, 404);
});

test('a voided proposal sends no codes and cannot be opened', async () => {
  const t = await setup();
  const cookie = await t.signIn();
  await t.store.voidDoc(ID);
  assert.equal((await t.api('state', undefined, { cookie })).status, 410);
  assert.equal((await t.api('sign', { name: 'A B', title: 'CEO', agree: true }, { cookie })).status, 410);
  t.clock.t += 61_000;
  assert.equal((await t.api('code', { email: 'ann@northwind.example' })).status, 410);
  assert.equal(t.sent.length, 1);
});

test('pages are locked down and kept out of search engines', async () => {
  const t = await setup();
  const { headers } = await t.req('GET', `/p/${ID}`);
  assert.match(headers['content-security-policy'], /default-src 'none'/);
  assert.match(headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(headers['content-security-policy'], /connect-src 'self' https:\/\/files\.test/);
  assert.equal(headers['x-robots-tag'], 'noindex, nofollow');
  assert.equal(headers['referrer-policy'], 'no-referrer');
});
