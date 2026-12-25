#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';

const USAGE = `shipusign: send a proposal, NDA, contract or any PDF for signing

  shipusign preview FILE.pdf --client "Northwind Traders" [wording] [--out sample.pdf]
      Make a sample signed copy on this computer. Nothing is uploaded.
  shipusign create FILE.pdf --title "..." --client "..." --emails a@x.com,b@x.com [wording] [--notify us@...]
      Upload it and print the link. Emails nobody.
  shipusign layout FILE.pdf --page N
      Where every piece of text on a page sits, for placing a signature by hand.

  Wording: --type "NDA" (default "proposal"; any short name works)
           --individual  the signer signs for themselves, not a company; title is optional
           --fields JSON place the signature by hand when it isn't found automatically:
             '[{"page":0,"boxes":{"signature":{"x":100,"y":300,"width":180},"date":{...}}}]'
             name, title and date are optional. Pages count from 0. Points from the bottom left.

  shipusign list                    Everything sent: opened, signed, void
  shipusign void LINK|ID            Close an unsigned document's link
  shipusign download LINK|ID --out FILE.pdf   Save the signed PDF (or the original)
  shipusign resend LINK|ID          Email the signed copy again to both sides`;

const NOT_FOUND = 'No clear signature block for the other party. The signature goes only on the added last page, unless you place it with --fields';

try {
  const { values: o, positionals: [command, target] } = parseArgs({ allowPositionals: true, options: {
    title: { type: 'string' }, client: { type: 'string' }, emails: { type: 'string' }, notify: { type: 'string' }, out: { type: 'string' }, type: { type: 'string' }, individual: { type: 'boolean' }, fields: { type: 'string' }, page: { type: 'string' }, help: { type: 'boolean' },
  } });
  const { createProposal, voidProposal, resendSigned, summarize, parseId, parseFields } = await import('./commands.mjs');
  const { loadConfig } = await import('../src/config.mjs');
  const aws = async () => {
    const config = loadConfig();
    const { awsStore, awsFiles, sesMailer } = await import('../src/aws.mjs');
    return { store: awsStore(config), files: awsFiles(config), mailer: sesMailer(config), config };
  };

  if (o.help || !command) console.log(USAGE);
  else if (command === 'preview') {
    const { signPdf } = await import('../src/pdf.mjs');
    const { detectFields } = await import('../src/detect.mjs');
    const { sha256 } = await import('../src/app.mjs');
    const { consentText } = await import('../src/wording.mjs');
    const { PDFDocument } = await import('pdf-lib');
    const config = loadConfig();
    const bytes = readFileSync(target), client = o.client ?? 'the client', doc = { client, type: o.type, individual: o.individual };
    const fields = o.fields ? parseFields(o.fields, await PDFDocument.load(bytes)) : await detectFields(bytes, config.company), out = o.out ?? 'sample-signed.pdf';
    writeFileSync(out, await signPdf(bytes, { ...doc, id: 'SAMPLE', title: 'SAMPLE ONLY', sha256: sha256(bytes), timezone: config.timezone, fields,
      signature: { name: 'Sample Signer', title: o.individual ? '' : 'Sample Title', email: 'sample@example.com', ip: '0.0.0.0', userAgent: 'preview', at: new Date().toISOString(), consent: consentText(doc) } }));
    console.log(`${out}\n${fields ? [fields].flat().map((f) => `Page ${f.page + 1}: ${Object.keys(f.boxes).join(', ')}`).join('\n') : NOT_FOUND}`);
  } else if (command === 'layout') {
    const { pageTexts } = await import('../src/detect.mjs');
    const page = (await pageTexts(readFileSync(target)))[Number(o.page ?? NaN)];
    if (!page) throw new Error('Give --page N, counting from 0');
    for (const i of page.items.sort((a, b) => b.y - a.y || a.x - b.x)) console.log(`x ${i.x.toFixed(0)}  y ${i.y.toFixed(0)}  width ${i.width.toFixed(0)}  ${i.str}`);
  } else if (command === 'create') {
    const r = await createProposal(await aws(), { bytes: readFileSync(target), ...o });
    console.log(`${r.link}\nCan open and sign: ${r.emails.join(', ')}${r.stamped ? '' : `\n${NOT_FOUND}`}`);
  } else if (command === 'list') {
    const { store, config } = await aws(), docs = await store.listDocs();
    console.log(docs.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((d) => summarize(d, config.timezone)).join('\n\n') || 'Nothing sent yet');
  } else if (command === 'void') { await voidProposal(await aws(), parseId(target)); console.log('Voided. The link no longer opens.'); }
  else if (command === 'resend') { await resendSigned(await aws(), parseId(target)); console.log('Sent to both sides.'); }
  else if (command === 'download') {
    const { store, files } = await aws(), doc = await store.getDoc(parseId(target));
    if (!doc) throw new Error('No document with that id');
    if (!o.out) throw new Error('Give --out FILE.pdf');
    writeFileSync(o.out, await files.get(doc.signedKey ?? doc.key));
    console.log(`${o.out} (${doc.signedKey ? 'signed' : 'original, not signed'})`);
  } else throw new Error(`Unknown command: ${command}\n\n${USAGE}`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
