import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadConfig, parseConfig } from '../src/config.mjs';

const example = JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url)));

test('the example settings are valid', () => {
  const c = parseConfig(example);
  assert.deepEqual([c.url, c.table, c.secretName], ['https://sign.example.com', 'shipusign', '/shipusign/secret']);
  assert.equal(c.filesOrigin, 'https://example-studio-shipusign-docs.s3.us-east-1.amazonaws.com');
});

test('every mistake is named at once', () => {
  assert.throws(() => parseConfig({ ...example, owners: [], timezone: 'Mars/Base', awsAccountId: 123456789012 }),
    (e) => ['owners', 'timezone', 'awsAccountId'].every((k) => e.message.includes(k)) && !e.message.includes('company'));
  for (const [k, v] of [['company', ''], ['company', 'A\nBcc: x'], ['host', 'https://x.com'], ['from', 'me@other.example'], ['region', 'virginia'], ['bucket', 'Has_Caps'], ['name', 'x']])
    assert.throws(() => parseConfig({ ...example, [k]: v }), new RegExp(k), `${k}=${v}`);
});

test('missing settings say what to do', () => {
  assert.throws(() => loadConfig('/nope/config.json'), /Copy config\.example\.json/);
});
