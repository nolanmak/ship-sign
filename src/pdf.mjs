import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { readAsset } from './assets.mjs';

const FONTS = { script: 'assets/GreatVibes-Regular.ttf', text: 'assets/PT_Sans-Web-Regular.ttf', bold: 'assets/PT_Sans-Web-Bold.ttf' };
export const FONT_PATHS = Object.values(FONTS);
const INK = rgb(0.07, 0.1, 0.3), BLACK = rgb(0.09, 0.095, 0.105), GREY = rgb(0.4, 0.42, 0.46);

let faces;
const drawable = (face, s) => [...s].every((ch) => face.hasGlyphForCodePoint(ch.codePointAt(0)));
const getFaces = () => (faces ??= Object.fromEntries(Object.entries(FONTS).map(([k, p]) => [k, fontkit.create(readAsset(p))])));
export const canDraw = (s) => drawable(getFaces().text, s.normalize('NFC')) && drawable(getFaces().bold, s.normalize('NFC'));

const localDate = (iso, timeZone) => new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'long' }).format(new Date(iso));
const utc = (iso) => iso.replace('T', ' ').replace(/\.\d+Z$/, ' UTC');

export async function signPdf(bytes, doc) {
  const pdf = await PDFDocument.load(bytes);
  pdf.registerFontkit(fontkit);
  const font = {};
  for (const [k, p] of Object.entries(FONTS)) font[k] = await pdf.embedFont(readAsset(p), { subset: false, features: { liga: false, clig: false, dlig: false, calt: false } }); // joined letters copy out of the PDF as garbage
  const s = { ...doc.signature, name: doc.signature.name.normalize('NFC'), title: doc.signature.title.normalize('NFC') };
  // The script font covers fewer letters than the text font; fall back rather than draw blanks.
  const script = drawable(getFaces().script, s.name) ? font.script : font.text;

  const fit = (page, str, f, size, { x, y, width }, color = BLACK) => {
    const w = f.widthOfTextAtSize(str, size);
    page.drawText(str, { x, y, font: f, color, size: w > width ? (size * width) / w : size });
  };

  for (const { page: n, boxes: b } of [doc.fields ?? []].flat()) {
    const page = pdf.getPage(n);
    if (b.signature) fit(page, s.name, script, 24, b.signature, INK);
    if (b.name) fit(page, s.name, font.text, 11, b.name);
    if (b.title && s.title) fit(page, s.title, font.text, 11, b.title);
    if (b.date) fit(page, localDate(s.at, doc.timezone), font.text, 11, b.date);
  }

  const page = pdf.addPage([612, 792]);
  let y = 716;
  page.drawText('Signature record', { x: 54, y, size: 22, font: font.bold, color: BLACK });
  y -= 24;
  fit(page, `${doc.title}, signed electronically${doc.individual ? '' : ` for ${doc.client}`}`, font.text, 11, { x: 54, y, width: 504 }, GREY);
  y -= 62;
  fit(page, s.name, script, 34, { x: 54, y, width: 380 }, INK);
  y -= 10;
  page.drawLine({ start: { x: 54, y }, end: { x: 434, y }, thickness: 0.8, color: BLACK });
  y -= 34;

  const row = (label, value) => {
    page.drawText(label, { x: 54, y, size: 10, font: font.text, color: GREY });
    for (const l of wrapText(value, font.text, 10, 368)) { page.drawText(l, { x: 190, y, size: 10, font: font.text, color: BLACK }); y -= 14; }
    y -= 8;
  };
  row('Signed by', s.name);
  if (s.title) row('Title', s.title);
  row('Email (confirmed by code)', s.email);
  row('Time', `${utc(s.at)} (${localDate(s.at, doc.timezone)}, ${doc.timezone})`);
  row('IP address', s.ip || 'unknown');
  row('Browser', s.userAgent || 'unknown');
  row('Agreed to', s.consent);
  row('Document ID', doc.id);
  row('Original PDF (SHA-256)', doc.sha256);
  page.drawText('The pages before this one are the original document with the signature details filled in.', { x: 54, y: y - 10, size: 9, font: font.text, color: GREY });
  return Buffer.from(await pdf.save());
}

function wrapText(text, font, size, width) {
  const clean = [...String(text)].map((c) => (getFaces().text.hasGlyphForCodePoint(c.codePointAt(0)) ? c : '?')).join('');
  const lines = [''];
  for (const word of clean.split(' ')) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) { lines[lines.length - 1] = next; continue; }
    if (lines.at(-1)) lines.push('');
    for (const ch of word) {
      if (font.widthOfTextAtSize(lines.at(-1) + ch, size) > width) lines.push('');
      lines[lines.length - 1] += ch;
    }
  }
  return lines;
}
