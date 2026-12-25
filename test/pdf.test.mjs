import test from 'node:test';
import assert from 'node:assert/strict';
import { proposalPdf } from './sample-pdf.mjs';
import { detectFields, pageTexts } from '../src/detect.mjs';
import { signPdf } from '../src/pdf.mjs';

const US = 'Harbor Studio';
const record = {
  timezone: 'America/New_York', title: 'T', client: 'Northwind Traders', id: 'abc', sha256: 'a'.repeat(64), url: 'https://sign.test',
  signature: { name: 'Ann Lee', title: 'Founder', email: 'm@f.example', ip: '1.2.3.4', userAgent: 'UA', at: '2026-12-25T03:30:00.000Z', consent: 'I agree electronically.' },
};

for (const clientFirst of [true, false]) test(`finds the client's side of the signature block (client on the ${clientFirst ? 'left' : 'right'})`, async () => {
  const f = await detectFields(await proposalPdf({ clientFirst }), US);
  assert.equal(f.page, 1);
  assert.deepEqual(Object.keys(f.boxes).sort(), ['date', 'name', 'signature', 'title']);
  for (const b of Object.values(f.boxes)) clientFirst ? assert.ok(b.x > 80 && b.x + b.width < 313) : assert.ok(b.x > 350 && b.x + b.width <= 612);
  assert.ok(Math.abs(f.boxes.signature.y - 520) < 2);
});

test('no signature block means no fields', async () => {
  assert.equal(await detectFields(await proposalPdf({ block: false }), US), null);
});

test('fills the client side with signature, name, title and the date in the configured time zone', async () => {
  const pdf = await proposalPdf();
  const fields = await detectFields(pdf, US);
  const pages = await pageTexts(await signPdf(pdf, { ...record, fields }));
  const near = (label) => pages[1].items.filter((i) => Math.abs(i.y - fields.boxes[label].y) < 4 && i.x > 80 && i.x < 300).map((i) => i.str).join('');
  assert.equal(near('signature'), 'Ann Lee');
  assert.equal(near('name'), 'Ann Lee');
  assert.equal(near('title'), 'Founder');
  assert.equal(near('date'), 'December 24, 2026');
});

test('a very long name shrinks to stay inside its box', async () => {
  const pdf = await proposalPdf();
  const fields = await detectFields(pdf, US);
  const name = 'Bartholomew Maximilian Featherstonehaugh-Cholmondeley the Third of Westminster';
  const pages = await pageTexts(await signPdf(pdf, { ...record, fields, signature: { ...record.signature, name } }));
  for (const i of pages[1].items.filter((i) => i.x > 80 && i.x < 300)) assert.ok(i.x + i.width < 313, `${i.str} ends at ${i.x + i.width}`);
});

test('without fields the pages are left alone and the record page still carries the signature', async () => {
  const pages = await pageTexts(await signPdf(await proposalPdf({ block: false }), { ...record, fields: null }));
  assert.equal(pages.length, 3);
  assert.ok(pages[2].items.some((i) => i.str.includes('Ann Lee')));
});

test('the date follows the configured time zone', async () => {
  const pdf = await proposalPdf(), fields = await detectFields(pdf, US);
  for (const [timezone, date] of [['Asia/Tokyo', 'December 25, 2026'], ['America/New_York', 'December 24, 2026']]) {
    const pages = await pageTexts(await signPdf(pdf, { ...record, timezone, fields }));
    assert.ok(pages[1].items.some((i) => i.str === date), timezone);
  }
});

test('our side is recognised with or without Inc, extra spaces or capitals', async () => {
  const pdf = await proposalPdf();
  for (const us of ['Harbor Studio', 'Harbor Studio, Inc.', 'HARBOR  STUDIO LLC']) assert.ok(await detectFields(pdf, us), us);
  assert.equal(await detectFields(pdf, 'Somebody Else'), null);
});
