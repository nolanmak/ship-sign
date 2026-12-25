// The whole site: page shell, email-code sign-in, viewing, signing.
// Storage, files, email and the clock are passed in, so tests run it in memory.
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { signPdf, canDraw } from './pdf.mjs';
import { staticFile } from './static.mjs';
import { codeEmail, signedEmails, esc } from './emails.mjs';
import { noun, consentText } from './wording.mjs';

export const CODE_MS = 10 * 60_000;
export const SESSION_MS = 2 * 3600_000;
export const MAX_GUESSES = 5;
const MAX_TEXT = 80;

export const normalizeEmail = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
export const isEmail = (v) => v.length <= 254 && /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(v);
export const sha256 = (b) => createHash('sha256').update(b).digest('hex');

export function createApp({ store, files, mailer, now = Date.now, log = (e) => console.log(JSON.stringify(e)), config }) {
  const closed = `This document is no longer available. Please contact ${config.company} for the current version.`;
  const mac = (kind, value) => createHmac('sha256', config.secret).update(`${kind}\n${value}`).digest('base64url');
  const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
  const iso = () => new Date(now()).toISOString();

  const baseHeaders = {
    'x-robots-tag': 'noindex, nofollow',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'strict-transport-security': 'max-age=31536000',
    'content-security-policy': [
      "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:", "font-src 'self' data: blob:", `connect-src 'self' ${config.filesOrigin}`,
      "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
    ].join('; '),
  };
  const reply = (status, data, extra = {}) => ({
    status, body: JSON.stringify(data), ...extra,
    headers: { ...baseHeaders, 'content-type': 'application/json', 'cache-control': 'no-store', ...extra.headers },
  });
  const fail = (status, error) => reply(status, { error });

  function makeSession(id, email) {
    const payload = Buffer.from(JSON.stringify({ id, email, exp: now() + SESSION_MS })).toString('base64url');
    return `ss=${payload}.${mac('session', payload)}; Path=/p/${id}; Max-Age=${SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Lax`;
  }
  function readSession(req, id) {
    for (const c of req.cookies ?? []) {
      const m = /^ss=([\w-]+)\.([\w-]+)$/.exec(c);
      if (!m || !same(mac('session', m[1]), m[2])) continue;
      const s = JSON.parse(Buffer.from(m[1], 'base64url').toString());
      if (s.id === id && s.exp > now()) return s;
    }
    return null;
  }

  async function sendCode(id, body) {
    const email = normalizeEmail(body.email);
    if (!isEmail(email)) return fail(400, 'Please enter a valid email address.');
    const doc = await store.getDoc(id);
    if (!doc) return fail(404, `This link isn't valid. Please check that you copied all of it, or contact ${config.company}.`);
    if (doc.status === 'void') return fail(410, closed);
    // Said plainly, so a typo is obvious. It does let someone holding the link check
    // whether an address is on the list, but links are unguessable and reading still needs the code.
    if (!doc.emails.includes(email)) return fail(403, `${email} can't open this document. Check for typos, or use the email address we sent the link to.`);
    const code = String(randomInt(1_000_000)).padStart(6, '0');
    const issued = await store.issueCode(id, email, { hash: mac('code', `${id}\n${email}\n${code}`), now: now(), expiresAt: now() + CODE_MS });
    if (!issued) log({ event: 'code_rate_limited', id });
    else {
      try { await mailer.send(codeEmail({ doc, email, code, config })); }
      catch (e) {
        log({ event: 'code_email_failed', id, error: String(e?.message ?? e) });
        return fail(503, `We couldn't send your code just now. Please try again in a minute, or contact ${config.company}.`);
      }
    }
    return reply(200, { ok: true });
  }

  async function verify(id, body) {
    const email = normalizeEmail(body.email);
    const code = typeof body.code === 'string' ? body.code.replace(/\s/g, '') : '';
    const wrong = fail(400, 'That code is wrong or has expired. Check the latest email, or send a new code.');
    if (!isEmail(email) || !/^\d{6}$/.test(code)) return wrong;
    // The guess is counted before it is checked, so parallel guesses can't beat the limit.
    const entry = await store.takeGuess(id, email, MAX_GUESSES);
    if (!entry || entry.expiresAt <= now()) return wrong;
    const hash = mac('code', `${id}\n${email}\n${code}`);
    if (!same(entry.hash, hash) || !(await store.useCode(id, email, hash))) return wrong;
    return reply(200, { ok: true }, { cookies: [makeSession(id, email)] });
  }

  async function state(id, doc, session) {
    if (!doc.firstViewed) await store.markViewed(id, { at: iso(), email: session.email });
    const signed = doc.status === 'signed';
    const filename = `${doc.title}${signed ? ' (signed)' : ''}.pdf`;
    return reply(200, {
      company: config.company, title: doc.title, client: doc.client, type: noun(doc), individual: !!doc.individual, status: doc.status, email: session.email, consent: consentText(doc),
      signedBy: doc.signature?.name, signedAt: doc.signature?.at,
      pdf: await files.url(signed ? doc.signedKey : doc.key),
      download: await files.url(signed ? doc.signedKey : doc.key, filename),
    });
  }

  async function sign(id, doc, session, body, req) {
    if (doc.status === 'signed') return fail(409, `This ${noun(doc)} has already been signed.`);
    const text = (v) => (typeof v === 'string' ? v.trim() : '');
    const name = text(body.name), title = text(body.title);
    const ok = (s) => s.length > 0 && s.length <= MAX_TEXT && !/\p{Cc}/u.test(s);
    if (!ok(name)) return fail(400, 'Please type your full name (up to 80 characters).');
    if (!ok(title) && !(doc.individual && title === '')) return fail(400, 'Please type your title (up to 80 characters).');
    if (!canDraw(name) || !canDraw(title)) return fail(400, 'Please type your name and title in Latin letters.');
    if (body.agree !== true) return fail(400, 'Please tick the box to agree to sign electronically.');

    const original = await files.get(doc.key);
    if (sha256(original) !== doc.sha256) {
      log({ event: 'fingerprint_mismatch', id });
      return fail(500, `Something is wrong with this document, so it was not signed. Please contact ${config.company}.`);
    }
    const signature = {
      name, title, email: session.email, ip: req.ip ?? '', userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300),
      at: iso(), consent: consentText(doc),
    };
    const pdf = await signPdf(original, { ...doc, timezone: config.timezone, signature });
    // Unique key: if two people sign at once, the loser can't overwrite the winner's file.
    const signedKey = `signed/${id}/${randomBytes(8).toString('hex')}.pdf`;
    await files.put(signedKey, pdf);
    const record = { signature, signedKey, signedSha256: sha256(pdf) };
    if (!(await store.markSigned(id, record))) return fail(409, `This ${noun(doc)} has already been signed or was withdrawn.`);
    log({ event: 'signed', id });
    return reply(200, { ok: true, emailed: await sendSigned({ ...doc, ...record }, pdf) });
  }

  async function sendSigned(doc, pdf) {
    const results = await Promise.allSettled(signedEmails({ doc, pdf, config }).map((m) => mailer.send(m)));
    const errors = results.filter((r) => r.status === 'rejected').map((r) => String(r.reason?.message ?? r.reason));
    if (errors.length) { log({ event: 'signed_email_failed', id: doc.id, errors }); return false; }
    await store.markEmailed(doc.id, iso());
    return true;
  }

  return async function handle(req) {
    const asset = req.method === 'GET' && /^\/static\/([\w.-]+)$/.exec(req.path);
    if (asset) {
      const f = staticFile(asset[1]);
      return f ? { status: 200, headers: { ...baseHeaders, 'content-type': f.type, 'cache-control': 'public, max-age=3600' }, body: f.body } : fail(404, 'Not found');
    }
    const m = /^\/p\/([\w-]{16,64})(?:\/api\/(\w+))?$/.exec(req.path);
    if (!m) return fail(404, 'Not found');
    const [, id, action] = m;
    if (!action) {
      if (req.method !== 'GET') return fail(404, 'Not found');
      return { status: 200, headers: { ...baseHeaders, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }, body: String(staticFile('page.html').body).replaceAll('{{company}}', esc(config.company)) };
    }

    let body = {};
    if (req.method === 'POST') {
      if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return fail(415, 'Expected JSON');
      try { body = JSON.parse(req.body); } catch { body = null; }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'Bad request');
    }
    const route = `${req.method} ${action}`;
    if (route === 'POST code') return sendCode(id, body);
    if (route === 'POST verify') return verify(id, body);
    if (route !== 'GET state' && route !== 'POST sign') return fail(404, 'Not found');

    const session = readSession(req, id);
    const doc = session && (await store.getDoc(id));
    if (!doc || !doc.emails.includes(session.email)) return fail(401, 'Please sign in.');
    if (doc.status === 'void') return fail(410, closed);
    return route === 'GET state' ? state(id, doc, session) : sign(id, doc, session, body, req);
  };
}
