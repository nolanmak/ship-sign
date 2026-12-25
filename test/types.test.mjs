import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { proposalPdf } from './sample-pdf.mjs';
import { setup, json, ID } from './helpers.mjs';
import { detectFields, pageTexts } from '../src/detect.mjs';
import { signPdf } from '../src/pdf.mjs';
import { createProposal } from '../cli/commands.mjs';
import { memoryStore, memoryFiles } from '../src/memory.mjs';

const nda = { type: 'NDA', title: 'Mutual NDA', client: 'Acme, Inc.' };
const contractor = { type: 'contractor agreement', individual: true, title: 'Contractor Agreement', client: 'Jane Doe' };
const sayings = (t) => t.sent.map((m) => `${m.subject}\n${m.text}`).join('\n');

test('an NDA reads as an NDA everywhere, never as a proposal', async () => {
  const t = await setup({ doc: nda });
  const cookie = await t.signIn();
  const s = json(await t.api('state', undefined, { cookie }));
  assert.equal(s.type, 'NDA');
  assert.equal(s.consent, 'I agree to sign this NDA electronically. My typed name is my legal signature, and I am authorized to sign for Acme, Inc.');
  assert.equal((await t.api('sign', { name: 'Ann', title: 'CEO', agree: true }, { cookie })).status, 200);
  assert.match(json(await t.api('sign', { name: 'Ann', title: 'CEO', agree: true }, { cookie })).error, /This NDA has already been signed/);
  assert.match(sayings(t), /open your NDA/);
  assert.doesNotMatch(sayings(t), /proposal/i);
  const text = (await pageTexts(await t.files.get((await t.store.getDoc(ID)).signedKey))).at(-1).items.map((i) => i.str).join(' ');
  assert.doesNotMatch(text, /proposal/i);
});

test('someone signing for themselves agrees for themselves, and needs no title', async () => {
  const t = await setup({ doc: contractor });
  const cookie = await t.signIn();
  const s = json(await t.api('state', undefined, { cookie }));
  assert.equal(s.individual, true);
  assert.equal(s.consent, 'I agree to sign this contractor agreement electronically. My typed name is my legal signature, and I am signing for myself.');
  assert.equal((await t.api('sign', { name: 'Jane Doe', title: '', agree: true }, { cookie })).status, 200);
  assert.doesNotMatch(sayings(t), /\(\)|for Jane Doe/);
  const text = (await pageTexts(await t.files.get((await t.store.getDoc(ID)).signedKey))).at(-1).items.map((i) => i.str);
  assert.equal(text.includes('Title'), false);
});

test('a company signer still needs a title', async () => {
  const t = await setup({ doc: nda });
  assert.equal((await t.api('sign', { name: 'Ann', title: '', agree: true }, { cookie: await t.signIn() })).status, 400);
});

test('before sign-in the page says "document", so the link does not reveal what it is', async () => {
  const t = await setup({ doc: nda });
  assert.doesNotMatch(String((await t.req('GET', `/p/${ID}`)).body), /proposal|NDA/i);
  assert.doesNotMatch(json(await t.api('code', { email: 'x@y.example' })).error, /proposal|NDA/i);
});

test('the page and emails carry the configured company, safely escaped', async () => {
  const t = await setup({ config: { company: 'Harbor & <b>Sons</b>' } });
  const html = String((await t.req('GET', `/p/${ID}`)).body);
  assert.match(html, /Harbor &#38; &#60;b&#62;Sons/);
  assert.doesNotMatch(html, /<b>Sons|\{\{/);
  await t.signIn();
  assert.match(t.sent[0].subject, /is your Harbor & <b>Sons<\/b> code/);
  assert.match(t.sent[0].from, /^"Harbor & <b>Sons<\/b>" <sign@harbor\.example>$/);
});

// A table layout common in NDAs: one label column, one column per party.
async function ndaPdf({ usFirst = true, theirName = '' } = {}) {
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica), page = pdf.addPage([612, 792]);
  const at = (str, x, y) => str && page.drawText(str, { x, y, size: 9.5, font });
  const us = { n: 'Pat Rivera', t: 'Director', c: 'Harbor Studio, Inc.', a: 'pat@harbor.example' }, them = { n: theirName, t: '', c: 'Acme, Inc.', a: 'legal@acme.example' };
  const [a, b] = usFirst ? [us, them] : [them, us];
  at('PARTY 1', 180, 400); at('PARTY 2', 367, 400);
  [['Signature', '', '', 370], ['Print Name', a.n, b.n, 330], ['Title', a.t, b.t, 310], ['Company', a.c, b.c, 290], ['Notice Address', a.a, b.a, 270], ['Date', '', '', 240]]
    .forEach(([l, x, y, h]) => { at(l, 72, h); at(x, 180, h); at(y, 367, h); });
  pdf.addPage([612, 792]).drawText('Standard Terms', { x: 72, y: 700, size: 12, font });
  return Buffer.from(await pdf.save());
}

for (const usFirst of [true, false]) test(`finds the other party in an NDA table (us in column ${usFirst ? 1 : 2})`, async () => {
  const f = await detectFields(await ndaPdf({ usFirst }), 'Harbor Studio');
  assert.equal(f.page, 0);
  assert.deepEqual(Object.keys(f.boxes).sort(), ['date', 'name', 'signature', 'title']);
  for (const b of Object.values(f.boxes)) usFirst ? assert.ok(b.x >= 366 && b.x + b.width <= 580) : assert.ok(b.x >= 179 && b.x + b.width <= 367);
});

test('details already typed into the document are not written over', async () => {
  const f = await detectFields(await ndaPdf({ theirName: 'Ann Smith' }), 'Harbor Studio');
  assert.deepEqual(Object.keys(f.boxes).sort(), ['date', 'signature', 'title']);
});

test('signatures can be placed by hand, on several pages', async () => {
  const placed = [
    { page: 0, boxes: { signature: { x: 100, y: 300, width: 150 } } },
    { page: 1, boxes: { signature: { x: 100, y: 200, width: 150 }, date: { x: 300, y: 200, width: 120 } } },
  ];
  const d = { store: memoryStore(), files: memoryFiles(), config: { company: 'Harbor Studio', url: 'https://sign.test', owners: [] } };
  const bytes = await proposalPdf({ block: false });
  const base = { bytes, title: 'T', client: 'Jane', emails: 'j@x.example', individual: true, type: 'contractor agreement' };
  const r = await createProposal(d, { ...base, fields: JSON.stringify(placed) });
  const doc = await d.store.getDoc(r.id);
  assert.deepEqual(doc.fields, placed);
  assert.deepEqual([doc.type, doc.individual], ['contractor agreement', true]);
  const pages = await pageTexts(await signPdf(bytes, { ...doc, timezone: 'America/New_York', signature: { name: 'Jane Doe', title: '', email: 'j@x.example', at: '2026-12-24T20:00:00.000Z', consent: 'c' } }));
  const has = (p, s, y) => pages[p].items.some((i) => i.str === s && Math.abs(i.y - y) < 1);
  assert.ok(has(0, 'Jane Doe', 300) && has(1, 'Jane Doe', 200) && has(1, 'December 24, 2026', 200));
  for (const bad of ['{', '[]', '[{"page":9,"boxes":{"signature":{"x":1,"y":1,"width":9}}}]', '[{"page":0,"boxes":{"date":{"x":1,"y":1,"width":9}}}]', '[{"page":0,"boxes":{"signature":{"x":"1","y":1,"width":9}}}]', '[{"page":0,"boxes":{"signature":{"x":600,"y":1,"width":90}}}]'])
    await assert.rejects(createProposal(d, { ...base, fields: bad }), /fields/, bad);
  await assert.rejects(createProposal(d, { ...base, type: 'x'.repeat(41) }), /type/);
});
