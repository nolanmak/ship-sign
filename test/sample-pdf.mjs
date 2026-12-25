import { PDFDocument, StandardFonts } from 'pdf-lib';

// Two pages; the last has a signature block laid out like a typical proposal.
export async function proposalPdf({ clientFirst = true, block = true, filledSide = true } = {}) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.addPage([612, 792]).drawText('Warehouse App. Signature work is described here.', { x: 40, y: 700, size: 12, font });
  const page = pdf.addPage([612, 792]);
  if (block) {
    const cols = clientFirst ? [[40, 'Northwind Traders'], [313, 'Harbor Studio']] : [[40, 'Harbor Studio'], [313, 'Northwind Traders']];
    for (const [x, company] of cols) {
      page.drawText(`Company: ${company}`, { x, y: 560, size: 12, font });
      ['Signature', 'Name', 'Title', 'Date'].forEach((l, i) => page.drawText(l, { x, y: 520 - i * 31, size: 10, font }));
      if (company === 'Harbor Studio' && filledSide) page.drawText('Pat Rivera', { x: x + 64, y: 489, size: 11, font });
    }
    page.drawText('Harbor Studio · Pat Rivera and Sam Okoye', { x: 40, y: 380, size: 10, font });
  }
  return Buffer.from(await pdf.save());
}
