// Runs the site on http://localhost:8788 with fake storage. Codes print here.
//   npm run dev [-- file.pdf]
import http from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createApp, sha256 } from '../src/app.mjs';
import { memoryStore, memoryFiles } from '../src/memory.mjs';
import { detectFields } from '../src/detect.mjs';
import { proposalPdf } from '../test/sample-pdf.mjs';

const pdf = process.argv[2] ? readFileSync(process.argv[2]) : await proposalPdf();
const store = memoryStore(), files = memoryFiles({ 'originals/dev.pdf': pdf });
const id = 'dev0000000000000000000';
await store.putDoc({ id, title: 'Test proposal', client: 'The Test Company', emails: ['test@example.com'], key: 'originals/dev.pdf', sha256: sha256(pdf), fields: await detectFields(pdf, 'Harbor Studio'), status: 'open' });
const app = createApp({
  store, files, config: { secret: 'dev', company: 'Harbor Studio', from: 'sign@example.com', timezone: 'America/New_York', url: 'http://localhost:8788', owners: ['us@example.com'], filesOrigin: "'self'" },
  mailer: { send: async (m) => {
    console.log(`EMAIL to ${m.to}: ${m.subject}`);
    if (m.attachment) { mkdirSync('tmp', { recursive: true }); writeFileSync('tmp/signed.pdf', m.attachment.content); }
  } },
});
http.createServer(async (q, s) => {
  const path = new URL(q.url, 'http://x').pathname;
  if (path.startsWith('/files/')) return s.writeHead(200, { 'content-type': 'application/pdf' }).end(await files.get(path.slice(7)));
  let body = ''; for await (const c of q) body += c;
  const r = await app({ method: q.method, path, headers: q.headers, body, ip: q.socket.remoteAddress, cookies: (q.headers.cookie ?? '').split('; ') });
  // Browsers accept Secure cookies on localhost only in some engines; drop it here.
  s.writeHead(r.status, { ...r.headers, ...(r.cookies ? { 'set-cookie': r.cookies.map((c) => c.replace('; Secure', '')) } : {}) }).end(r.body);
}).listen(8788, () => console.log(`http://localhost:8788/p/${id}  (sign in as test@example.com)`));
