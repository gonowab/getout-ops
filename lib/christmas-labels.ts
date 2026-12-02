import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";

type ChristmasLabel = { pdf: Uint8Array; recipient: string | null };

const mm = (value: number) => value * 72 / 25.4;

export async function makeChristmasLabels(labels: ChristmasLabel[]) {
  const output = await PDFDocument.create();
  const art = await output.embedPng(await readFile(join(process.cwd(), "lib/label-assets/julmotiv.png")));
  const title = await output.embedFont(StandardFonts.TimesRomanBoldItalic);
  const body = await output.embedFont(StandardFonts.Helvetica);
  const allowedNameCharacters = new Set(title.getCharacterSet());
  const width = mm(105);

  for (const { pdf, recipient } of labels) {
    const source = await PDFDocument.load(pdf);
    const original = source.getPage(0);
    const box = original.getCropBox();
    if (
      source.getPageCount() !== 1 || original.getRotation().angle !== 0 ||
      Math.abs(box.width - mm(105)) > mm(1) ||
      Math.abs(box.height - mm(75)) > mm(2) ||
      box.width > width + mm(0.1)
    ) {
      throw new Error("PostNord returnerade inte den lilla fraktsedeln i förväntat format (105 × 75 mm).");
    }

    const label = await output.embedPage(original, {
      left: box.x,
      bottom: box.y,
      right: box.x + box.width,
      top: box.y + box.height,
    });
    const page = output.addPage([width, mm(220)]);
    page.drawPage(label, { x: (width - label.width) / 2, y: mm(5) });
    page.drawImage(art, { x: 0, y: mm(103), width, height: mm(67) });

    const firstName = recipient?.trim().normalize("NFC").split(/\s+/)[0] ?? "";
    const personal = /^[\p{L}][\p{L}'’-]*$/u.test(firstName) &&
      [...firstName].every((letter) => allowedNameCharacters.has(letter.codePointAt(0)!));
    const greeting = personal ? `God jul, ${firstName}!` : "God jul!";
    const naturalWidth = title.widthOfTextAtSize(greeting, 25);
    const text = naturalWidth <= mm(135) ? greeting : "God jul!";
    const size = Math.min(25, 25 * mm(93) / title.widthOfTextAtSize(text, 25));
    page.drawText(text, { x: (width - title.widthOfTextAtSize(text, size)) / 2, y: mm(95), font: title, size });

    const thanks = "Tack för din beställning!";
    page.drawText(thanks, { x: (width - body.widthOfTextAtSize(thanks, 11)) / 2, y: mm(88), font: body, size: 11 });
  }

  return output.save();
}
