import { noun } from './wording.mjs';

// The sending address is send-only; replies go to the owners.
const from = (c) => `"${c.company.replace(/["\\]/g, '')}" <${c.from}>`;
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (inner) => `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;color:#17181B">${inner}</div>`;
const paragraphs = (ps) => ({ text: ps.join('\n\n') + '\n', html: page(ps.map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('')) });

export const codeEmail = ({ doc, email, code, config }) => ({
  from: from(config), to: [email], replyTo: config.owners, subject: `${code} is your ${config.company} code`,
  text: `Your code to open your ${noun(doc)}: ${code}\n\nIt works for 10 minutes. If you didn't ask for it, you can ignore this email.\n`,
  html: page(`<p>Your code to open your ${esc(noun(doc))}:</p><p style="font-size:30px;font-weight:700;letter-spacing:5px;margin:16px 0">${code}</p><p>It works for 10 minutes. If you didn't ask for it, you can ignore this email.</p>`),
});

export function signedEmails({ doc, pdf, config }) {
  const owners = doc.notify ?? config.owners;
  const s = doc.signature;
  const attachment = { filename: `${doc.title} (signed).pdf`.replace(/[\/\\:]/g, '-'), content: Buffer.from(pdf) };
  return [
    { from: from(config), to: [s.email], replyTo: owners, subject: `Signed: ${doc.title}`, attachment,
      ...paragraphs([`Thank you, ${s.name}. Your signed copy of "${doc.title}" is attached.`, 'Reply to this email if you have any questions.', config.company]) },
    { from: from(config), to: owners, replyTo: [s.email], subject: `${doc.client} signed: ${doc.title}`, attachment,
      ...paragraphs([`${s.name}${s.title ? ` (${s.title})` : ''} signed "${doc.title}"${doc.individual ? '' : ` for ${doc.client.replace(/\.$/, '')}`}. The signed PDF is attached.`, `Email: ${s.email}\nTime: ${s.at}\nIP address: ${s.ip}`]) },
  ];
}
