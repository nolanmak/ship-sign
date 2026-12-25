// Finds the client's half of the signature block, so the signature lands on the
// line instead of only on the record page. Used by the CLI, not by the site.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const LABELS = ['signature', 'name', 'title', 'date'];

export async function pageTexts(bytes) {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const pdf = await task.promise;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const { items } = await page.getTextContent();
    const [x0, , x1] = page.view;
    pages.push({ left: x0, right: x1, items: items.filter((i) => i.str?.trim()).map((i) => ({ str: i.str.trim(), x: i.transform[4], y: i.transform[5], width: i.width })) });
  }
  await task.destroy();
  return pages;
}

const clean = (i) => i.str.toLowerCase().replace(/[:_\s]+$/, '').replace(/^print(ed)? name$/, 'name');
// "Harbor Studio, Inc." should match "HARBOR STUDIO" and the other way round.
const companyPattern = (company) => {
  const words = company.replace(/[,\s]+(inc|llc|ltd|limited|corp|corporation|co|gmbh|plc)\.?$/i, '').trim().split(/\s+/);
  return new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'), 'i');
};
const blank = (i) => /^[_\s.]*$/.test(i.str);

export async function detectFields(bytes, company) {
  const us = companyPattern(company);
  const pages = await pageTexts(bytes);
  for (let page = pages.length - 1; page >= 0; page--) {
    const { items, right } = pages[page];
    const heads = items.filter((i) => clean(i) === 'signature').sort((a, b) => a.x - b.x);
    if (!heads.length) continue;
    const columns = (heads.length === 1 && tableColumns(items, heads[0], right, us)) || blockColumns(items, heads, right, us);
    const theirs = columns.filter((c) => !c.ours);
    // Only when it is clear which side is theirs; otherwise the record page is enough.
    if (theirs.length !== 1) return null;
    const { x, end, rows } = theirs[0];
    // Leave out anything already typed into the document (a name filled in for them, say).
    const typed = (y) => items.some((i) => Math.abs(i.y - y) < 5 && i.x >= x - 6 && i.x < end && !blank(i));
    const boxes = Object.fromEntries(Object.entries(rows).filter(([l, y]) => l === 'signature' || !typed(y)).map(([l, y]) => [l, { x, y, width: end - x }]));
    return { page, boxes };
  }
  return null;
}

function labelRows(items, head) {
  const rows = {};
  let labelRight = head.x + head.width;
  for (const l of LABELS) {
    const hit = items.filter((i) => clean(i) === l && Math.abs(i.x - head.x) < 4 && i.y <= head.y + 1 && i.y > head.y - 220).sort((a, b) => b.y - a.y)[0];
    if (hit) { rows[l] = hit.y; labelRight = Math.max(labelRight, hit.x + hit.width); }
  }
  return { rows, labelRight };
}

// Side by side: each party has its own set of labels under its company name.
function blockColumns(items, heads, right, us) {
  return heads.map((h, n) => {
    const next = heads.slice(n + 1).find((o) => o.x > h.x + 50);
    const end = next ? next.x - 18 : right - 40;
    const { rows, labelRight } = labelRows(items, h);
    const company = items.filter((i) => i.x >= h.x - 4 && i.x < end && i.y > h.y && i.y < h.y + 90).map((i) => i.str).join(' ');
    return { ours: us.test(company), x: labelRight + 17, end, rows };
  });
}

// Table: one set of labels on the left, then a column per party.
function tableColumns(items, head, right, us) {
  const above = items.filter((i) => i.x > head.x + head.width + 10 && i.y > head.y + 8 && i.y < head.y + 90).sort((a, b) => a.y - b.y);
  if (!above.length) return null;
  const starts = [];
  for (const i of above.filter((i) => Math.abs(i.y - above[0].y) < 3).sort((a, b) => a.x - b.x)) {
    if (!starts.length || i.x - starts.at(-1).to > 25) starts.push({ x: i.x, to: i.x + i.width });
    else starts.at(-1).to = i.x + i.width;
  }
  if (starts.length !== 2) return null;
  const { rows } = labelRows(items, head);
  return starts.map(({ x }, n) => {
    const end = n === 0 ? starts[1].x - 14 : right - 60;
    const words = items.filter((i) => i.x >= x - 6 && i.x < end && i.y <= above[0].y + 3 && i.y > head.y - 220).map((i) => i.str).join(' ');
    return { ours: us.test(words), x, end, rows };
  });
}
