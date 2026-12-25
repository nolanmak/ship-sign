import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { fromEvent, toResult } from '../src/lambda-http.mjs';

test('reads an API Gateway request', () => {
  const r = fromEvent({ rawPath: '/p/x/api/code', cookies: ['ss=1'], headers: { 'content-type': 'application/json' }, isBase64Encoded: true, body: Buffer.from('{"a":1}').toString('base64'), requestContext: { http: { method: 'POST', sourceIp: '9.9.9.9' } } });
  assert.deepEqual([r.method, r.path, r.ip, r.body, r.cookies], ['POST', '/p/x/api/code', '9.9.9.9', '{"a":1}', ['ss=1']]);
});

test('big responses are gzipped when the browser accepts it', () => {
  const body = 'x'.repeat(5000);
  const zipped = toResult({ status: 200, headers: {}, body }, { 'accept-encoding': 'br, gzip' });
  assert.equal(zipped.headers['content-encoding'], 'gzip');
  assert.equal(gunzipSync(Buffer.from(zipped.body, 'base64')).toString(), body);
  const plain = toResult({ status: 200, headers: {}, body: Buffer.from(body) }, {});
  assert.equal(Buffer.from(plain.body, 'base64').toString(), body);
});
