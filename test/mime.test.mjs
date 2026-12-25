import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMime } from '../src/mime.mjs';

const base = { from: 'Harbor Studio <sign@harbor.example>', to: ['a@b.example'], replyTo: ['n@harbor.example'], subject: 'Hi', text: 'Body', html: '<p>Body</p>' };

test('attaches the PDF intact', () => {
  const content = Buffer.from('%PDF-1.7 bytes');
  const m = buildMime({ ...base, attachment: { filename: 'Signed.pdf', content } }).toString();
  assert.match(m, /Content-Disposition: attachment; filename="Signed\.pdf"/);
  assert.ok(m.includes(content.toString('base64')));
  assert.match(m, /Reply-To: n@harbor\.example/);
});

test('a title cannot add email headers', () => {
  const m = buildMime({ ...base, subject: 'Hi\r\nBcc: evil@x.example' }).toString();
  assert.doesNotMatch(m, /^Bcc:/m);
});

test('accents survive in subject and filename', () => {
  const m = buildMime({ ...base, subject: 'Señal ✓', attachment: { filename: 'Señal.pdf', content: Buffer.from('x') } }).toString();
  assert.ok(m.includes(`=?UTF-8?B?${Buffer.from('Señal ✓').toString('base64')}?=`));
  assert.ok(m.includes("filename*=UTF-8''Se%C3%B1al.pdf"));
});
