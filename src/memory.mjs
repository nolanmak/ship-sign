// In-memory storage with the same rules as src/aws.mjs. Used by tests and `npm run dev`.
import { nextWindow } from './limits.mjs';

export function memoryStore() {
  const raw = new Map();
  const clone = (v) => (v === undefined ? null : structuredClone(v));
  const d = (id) => `doc#${id}`, c = (id, e) => `code#${id}#${e}`;
  const patch = (id, ok, fields) => {
    const doc = raw.get(d(id));
    if (!doc || !ok(doc)) return false;
    raw.set(d(id), { ...doc, ...fields });
    return true;
  };
  return {
    raw,
    getDoc: async (id) => clone(raw.get(d(id))),
    putDoc: async (doc) => { raw.set(d(doc.id), clone(doc)); },
    markViewed: async (id, firstViewed) => patch(id, (x) => !x.firstViewed, { firstViewed }),
    markSigned: async (id, record) => patch(id, (x) => x.status === 'open', { ...record, status: 'signed' }),
    markEmailed: async (id, emailedAt) => patch(id, () => true, { emailedAt }),
    voidDoc: async (id) => patch(id, (x) => x.status === 'open', { status: 'void' }),
    issueCode: async (id, email, { hash, now, expiresAt }) => {
      const window = nextWindow(raw.get(c(id, email)), now);
      if (!window) return false;
      raw.set(c(id, email), { ...window, hash, expiresAt, guesses: 0 });
      return true;
    },
    takeGuess: async (id, email, max) => {
      const e = raw.get(c(id, email));
      if (!e?.hash || e.guesses >= max) return null;
      e.guesses++;
      return clone(e);
    },
    useCode: async (id, email, hash) => {
      const e = raw.get(c(id, email));
      if (e?.hash !== hash) return false;
      delete e.hash;
      return true;
    },
  };
}

export function memoryFiles(initial = {}) {
  const raw = new Map(Object.entries(initial));
  return {
    raw,
    get: async (k) => raw.get(k),
    put: async (k, b) => { raw.set(k, Buffer.from(b)); },
    url: async (k) => `/files/${k}`,
  };
}
