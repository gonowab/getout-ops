import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { breakTextIntoLines, PDFDocument, StandardFonts } from "pdf-lib";

type ChristmasLabel = { pdf: Uint8Array; recipient: string | null; packLines?: string[] };

const mm = (value: number) => value * 72 / 25.4;

function labelFormat(document: PDFDocument) {
  if (document.getPageCount() !== 1) return null;
  const page = document.getPage(0);
  const { width, height } = page.getCropBox();
  if (page.getRotation().angle !== 0 || width < mm(104) || width > mm(105.1)) return null;
  if (Math.abs(height - mm(75)) < mm(2)) return "small";
  if (Math.abs(height - mm(160)) < mm(1)) return "standard";
  return null;
}

export async function isSmallPostNordLabel(pdf: Uint8Array) {
  return labelFormat(await PDFDocument.load(pdf)) === "small";
}

export async function makeChristmasLabels(labels: ChristmasLabel[]) {
  const output = await PDFDocument.create();
  const art = await output.embedPng(await readFile(join(process.cwd(), "lib/label-assets/julmotiv.png")));
  const compactLogo = await output.embedPng(await readFile(join(process.cwd(), "lib/label-assets/jullogga.png")));
  const title = await output.embedFont(StandardFonts.TimesRomanBoldItalic);
  const packBold = await output.embedFont(StandardFonts.HelveticaBold);
  const body = await output.embedFont(StandardFonts.Helvetica);
  const allowedNameCharacters = new Set(title.getCharacterSet());
  const width = mm(105);

  for (const { pdf, recipient, packLines = [] } of labels) {
    const source = await PDFDocument.load(pdf);
    const format = labelFormat(source);
    if (!format) throw new Error("PostNords fraktsedel har ett format som inte passar julutskriften. Använd vanlig utskrift.");
    const small = format === "small";
    const original = source.getPage(0);
    const box = original.getCropBox();

    const label = await output.embedPage(original, {
      left: box.x,
      bottom: box.y,
      right: box.x + box.width,
      top: box.y + box.height,
    });
    const page = output.addPage([width, mm(220)]);
    page.drawPage(label, { x: (width - label.width) / 2, y: mm(small ? 5 : 3) });
    if (small) {
      page.drawImage(art, { x: 0, y: mm(103), width, height: mm(67) });
    } else {
      page.drawImage(compactLogo, { x: mm(7), y: mm(166), width: mm(24), height: mm(24) * compactLogo.height / compactLogo.width });
    }

    let packY = 212;
    pack: for (const [index, text] of packLines.entries()) {
      const font = index === 0 ? packBold : body;
      const size = index === 0 ? 7.5 : 7;
      const supported = new Set(font.getCharacterSet());
      const printable = Array.from(text.replace(/\s+/g, " "), (char) =>
        supported.has(char.codePointAt(0)!) ? char : "?").join("");
      const lines = breakTextIntoLines(printable, [" "], mm(93), (line) => font.widthOfTextAtSize(line, size));
      for (const line of lines) {
        if (packY < 185) {
          page.drawText("Se ordern för resterande packinnehåll.", { x: mm(6), y: mm(packY), font: body, size: 7 });
          break pack;
        }
        page.drawText(line, { x: mm(6), y: mm(packY), font, size });
        packY -= 3.1;
      }
    }

    const firstName = recipient?.trim().normalize("NFC").split(/\s+/)[0] ?? "";
    const personal = /^[\p{L}][\p{L}'’-]*$/u.test(firstName) &&
      [...firstName].every((letter) => allowedNameCharacters.has(letter.codePointAt(0)!));
    const greeting = personal ? `God jul, ${firstName}!` : "God jul!";
    const size = small ? 25 : 14;
    const availableWidth = mm(small ? 93 : 59);
    const text = title.widthOfTextAtSize(greeting, size) <= availableWidth ? greeting : "God jul!";
    const center = mm(small ? 52.5 : 65);
    page.drawText(text, { x: center - title.widthOfTextAtSize(text, size) / 2, y: mm(small ? 95 : 171), font: title, size });

    const thanks = "Tack för din beställning!";
    const bodySize = small ? 11 : 8;
    page.drawText(thanks, { x: center - body.widthOfTextAtSize(thanks, bodySize) / 2, y: mm(small ? 88 : 165), font: body, size: bodySize });
  }

  return output.save();
}
