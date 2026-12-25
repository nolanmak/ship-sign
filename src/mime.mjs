import { randomBytes } from 'node:crypto';

const line = (s) => String(s).replace(/[\r\n]+/g, ' ');
const wrap = (b) => Buffer.from(b).toString('base64').replace(/.{76}(?=.)/g, '$&\r\n');
const header = (s) => (/^[\x20-\x7e]*$/.test(line(s)) ? line(s) : `=?UTF-8?B?${Buffer.from(line(s)).toString('base64')}?=`);

export function buildMime({ from, to, replyTo = [], subject, text, html, attachment }) {
  const mixed = `m_${randomBytes(12).toString('hex')}`, alt = `a_${randomBytes(12).toString('hex')}`;
  const part = (type, body, extra = []) => [`Content-Type: ${type}`, 'Content-Transfer-Encoding: base64', ...extra, '', wrap(body)];
  const out = [
    `From: ${line(from)}`, `To: ${to.map(line).join(', ')}`,
    ...(replyTo.length ? [`Reply-To: ${replyTo.map(line).join(', ')}`] : []),
    `Subject: ${header(subject)}`, 'MIME-Version: 1.0', `Content-Type: multipart/mixed; boundary="${mixed}"`, '',
    `--${mixed}`, `Content-Type: multipart/alternative; boundary="${alt}"`, '',
    `--${alt}`, ...part('text/plain; charset=UTF-8', text),
    `--${alt}`, ...part('text/html; charset=UTF-8', html), `--${alt}--`,
  ];
  if (attachment) {
    const name = line(attachment.filename);
    const ascii = name.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/["\\/]/g, '-');
    const ext = ascii === name ? '' : `; filename*=UTF-8''${encodeURIComponent(name)}`;
    out.push(`--${mixed}`, ...part('application/pdf', attachment.content, [`Content-Disposition: attachment; filename="${ascii}"${ext}`]));
  }
  out.push(`--${mixed}--`, '');
  return Buffer.from(out.join('\r\n'));
}
