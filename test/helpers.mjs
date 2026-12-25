import { createHash } from 'node:crypto';
import { proposalPdf } from './sample-pdf.mjs';
import { createApp } from '../src/app.mjs';
import { memoryStore, memoryFiles } from '../src/memory.mjs';

export const ID = 'x7Kq0000000000000000aa';
export const sha = (b) => createHash('sha256').update(b).digest('hex');

export async function setup({ doc = {}, mailer, config = {} } = {}) {
  const pdf = await proposalPdf();
  const store = memoryStore();
  const files = memoryFiles({ 'originals/a.pdf': pdf });
  await store.putDoc({
    id: ID, title: 'Warehouse App', client: 'Northwind Traders', emails: ['ann@northwind.example', 'ben@northwind.example'],
    key: 'originals/a.pdf', sha256: sha(pdf), fields: null, status: 'open', createdAt: '2026-12-24T18:00:00.000Z', ...doc,
  });
  const clock = { t: Date.parse('2026-12-24T20:00:00Z') };
  const sent = [];
  const logs = [];
  const settings = { secret: 'test-secret', company: 'Harbor Studio', from: 'sign@harbor.example', timezone: 'America/New_York', url: 'https://sign.test', owners: ['pat@harbor.example', 'sam@harbor.example'], filesOrigin: 'https://files.test', ...config };
  const app = createApp({
    store, files, mailer: mailer ?? { send: async (m) => { sent.push(m); } },
    now: () => clock.t, log: (e) => logs.push(e),
    config: settings,
  });
  const req = (method, path, { body, cookie, headers = {}, ip = '203.0.113.9' } = {}) => app({
    method, path, ip, cookies: cookie ? [cookie] : [],
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), 'user-agent': 'TestBrowser/1.0', ...headers },
    body: body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const api = (name, body, opts) => req(body === undefined ? 'GET' : 'POST', `/p/${ID}/api/${name}`, { body, ...opts });
  const lastCode = () => sent.filter((m) => /\d{6}/.test(m.subject)).at(-1)?.subject.match(/\d{6}/)[0];
  const signIn = async (email = 'ann@northwind.example') => {
    await api('code', { email });
    const r = await api('verify', { email, code: lastCode() });
    return r.cookies?.[0].split(';')[0];
  };
  return { app, config: settings, store, files, sent, logs, clock, req, api, lastCode, signIn, pdf };
}
export const json = (r) => JSON.parse(r.body);
