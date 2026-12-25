import { gzipSync } from 'node:zlib';

export const fromEvent = (e) => ({
  method: e.requestContext.http.method, path: e.rawPath, ip: e.requestContext.http.sourceIp,
  headers: e.headers ?? {}, cookies: e.cookies ?? [],
  body: e.isBase64Encoded ? Buffer.from(e.body ?? '', 'base64').toString() : (e.body ?? ''),
});

export function toResult(r, requestHeaders) {
  let body = Buffer.from(r.body ?? '');
  const headers = { ...r.headers };
  if (body.length > 1024 && /\bgzip\b/.test(requestHeaders['accept-encoding'] ?? '')) {
    body = gzipSync(body);
    headers['content-encoding'] = 'gzip';
    headers.vary = 'accept-encoding';
  }
  return { statusCode: r.status, headers, cookies: r.cookies ?? [], body: body.toString('base64'), isBase64Encoded: true };
}
