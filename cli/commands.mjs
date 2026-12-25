import { randomBytes } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { isEmail, normalizeEmail, sha256 } from '../src/app.mjs';
import { detectFields } from '../src/detect.mjs';
import { signedEmails } from '../src/emails.mjs';

const MAX_BYTES = 15 * 1024 * 1024; // Gmail refuses emails over 25 MB, and attachments grow by a third.

function emailList(value) {
  const list = [...new Set(String(value ?? '').split(',').map(normalizeEmail).filter(Boolean))];
  const bad = list.find((e) => !isEmail(e));
  if (bad) throw new Error(`Not an email address: ${bad}`);
  return list;
}
const oneLine = (v, what) => {
  const s = String(v ?? '').trim();
  if (!s || s.length > 120 || /\p{Cc}/u.test(s)) throw new Error(`Give a ${what} (one line, up to 120 characters)`);
  return s;
};

export async function createProposal({ store, files, config, now = Date.now }, { bytes, title, client, emails, notify, type = 'proposal', individual = false, fields }) {
  title = oneLine(title, 'title');
  client = oneLine(client, 'client name');
  type = String(type).trim();
  if (!type || type.length > 40 || /\p{Cc}/u.test(type)) throw new Error('Give a short type, such as NDA or contractor agreement (up to 40 characters)');
  const allowed = emailList(emails), copyTo = emailList(notify);
  if (!allowed.length) throw new Error('Give at least one client email');
  if (bytes.length > MAX_BYTES) throw new Error('The PDF is over 15 MB, too big to email back signed');
  let pdf;
  try { pdf = await PDFDocument.load(bytes); } catch (e) { throw new Error(`Not a usable PDF (${e.message.slice(0, 120)})`); }

  const id = randomBytes(16).toString('base64url');
  const placed = fields === undefined ? await detectFields(bytes, config.company) : parseFields(fields, pdf);
  const key = `originals/${id}.pdf`;
  await files.put(key, bytes);
  await store.putDoc({ id, type, individual, title, client, emails: allowed, ...(copyTo.length ? { notify: copyTo } : {}), key, sha256: sha256(bytes), fields: placed, status: 'open', createdAt: new Date(now()).toISOString() });
  return { id, link: `${config.url}/p/${id}`, emails: allowed, stamped: !!placed };
}

// Hand placement: [{ "page": 0, "boxes": { "signature": { "x", "y", "width" }, "name"?, "title"?, "date"? } }]
// Pages count from 0; x and y are PDF points from the bottom left, y being the line to write on.
export function parseFields(text, pdf) {
  const bad = (why) => new Error(`--fields: ${why}`);
  let list;
  try { list = JSON.parse(text); } catch { throw bad('not valid JSON'); }
  if (!Array.isArray(list) || !list.length) throw bad('give a list with at least one page');
  for (const { page, boxes } of list) {
    if (!Number.isInteger(page) || page < 0 || page >= pdf.getPageCount()) throw bad(`there is no page ${page} (pages count from 0)`);
    const size = pdf.getPage(page).getSize();
    for (const [name, b] of Object.entries(boxes ?? {})) {
      if (!['signature', 'name', 'title', 'date'].includes(name)) throw bad(`unknown field ${name}`);
      if (![b?.x, b?.y, b?.width].every(Number.isFinite) || b.x < 0 || b.y < 0 || b.width <= 0 || b.x + b.width > size.width || b.y > size.height) throw bad(`${name} is off page ${page}`);
    }
  }
  if (!list.some((p) => p.boxes?.signature)) throw bad('place at least one signature');
  return list.map(({ page, boxes }) => ({ page, boxes }));
}

export function parseId(v) {
  const m = /(?:^|\/p\/)([\w-]{16,64})\/?$/.exec(String(v ?? ''));
  if (!m) throw new Error('Give a signing link or id');
  return m[1];
}
async function mustGet(store, id) {
  const doc = await store.getDoc(id);
  if (!doc) throw new Error(`No document with id ${id}`);
  return doc;
}

export async function voidProposal({ store }, id) {
  await mustGet(store, id);
  if (await store.voidDoc(id)) return true;
  const { status } = await mustGet(store, id);
  throw new Error(status === 'signed' ? 'It is already signed, so it cannot be voided' : 'It is already void');
}

export async function resendSigned({ store, files, mailer, config, now = Date.now }, id) {
  const doc = await mustGet(store, id);
  if (doc.status !== 'signed') throw new Error('It has not been signed yet');
  for (const m of signedEmails({ doc, pdf: await files.get(doc.signedKey), config })) await mailer.send(m);
  await store.markEmailed(id, new Date(now()).toISOString());
}

export function summarize(d, timeZone) {
  const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const state = d.status === 'signed' ? `signed ${when(d.signature.at)} by ${d.signature.name}${d.emailedAt ? '' : '  ** COPY NOT EMAILED: run resend **'}`
    : d.status === 'void' ? 'void'
    : d.firstViewed ? `opened ${when(d.firstViewed.at)} by ${d.firstViewed.email}, not signed` : 'not opened yet';
  return `${d.client}: ${d.title} (${d.type ?? 'proposal'})\n  ${state}\n  created ${when(d.createdAt)}  id ${d.id}`;
}
