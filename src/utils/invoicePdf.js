import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { calculateInvoice, formatInvoiceMoney } from "./invoiceCore";

// Builds the invoice as a real PDF file (vector text, selectable and
// searchable) from the invoice data, mirroring the printable paper. Saving it
// through a normal download puts it in the browser's Downloads list, which the
// print dialog's "Save as PDF" never does. Runs entirely in the browser.
const PAGE = { width: 612, height: 792 }; // US Letter, points
const MARGIN = 54;
const INK = rgb(0.09, 0.09, 0.11);
const MUTED = rgb(0.38, 0.38, 0.43);
const RULE = rgb(0.85, 0.85, 0.88);
const ACCENT = rgb(0.0, 0.42, 0.45);

// Standard PDF fonts cover Western European text (WinAnsi). Anything else is
// replaced, never dropped silently into a broken file.
const REPLACEMENTS = { "−": "-", "‐": "-", "‑": "-", "‒": "-", " ": " ", " ": " ", " ": " " };
function encoder(font) {
  const cache = new Map();
  return (value) => Array.from(String(value ?? "")).map((char) => {
    if (char === "\n" || char === "\r") return char; // line breaks are handled by wrap()
    const candidate = REPLACEMENTS[char] ?? char;
    if (!cache.has(candidate)) {
      try { font.encodeText(candidate); cache.set(candidate, candidate); } catch { cache.set(candidate, "?"); }
    }
    return cache.get(candidate);
  }).join("");
}

function wrap(text, font, size, width, clean) {
  const lines = [];
  for (const paragraph of clean(text).split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
      if (line) lines.push(line);
      // A single word wider than the column is broken by characters.
      let piece = "";
      for (const char of word) {
        if (font.widthOfTextAtSize(piece + char, size) > width && piece) { lines.push(piece); piece = char; } else piece += char;
      }
      line = piece;
    }
    lines.push(line);
  }
  return lines;
}

async function logoBytes(src) {
  if (!src) return null;
  // Logos are PNG data URLs (uploads are re-encoded) or the bundled PNG.
  const response = await fetch(src, { credentials: "same-origin" });
  if (!response.ok) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  return bytes[0] === 137 && bytes[1] === 80 ? { type: "png", bytes } : bytes[0] === 255 && bytes[1] === 216 ? { type: "jpg", bytes } : null;
}

export async function createInvoicePdf(invoice, { logoSrc = "", producer = "Popular Consulting Invoice Generator" } = {}) {
  const calculation = calculateInvoice(invoice);
  const money = (cents) => formatInvoiceMoney(cents, invoice.currency);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const clean = encoder(regular);
  pdf.setTitle(clean(`Invoice ${invoice.invoiceNumber}`));
  pdf.setAuthor(clean(invoice.companyName || ""));
  pdf.setSubject(clean(invoice.clientName ? `Invoice for ${invoice.clientName}` : "Invoice"));
  pdf.setCreator(producer); pdf.setProducer(producer);
  pdf.setCreationDate(new Date()); pdf.setModificationDate(new Date());

  let logo = null;
  try {
    const source = await logoBytes(logoSrc);
    if (source) logo = source.type === "png" ? await pdf.embedPng(source.bytes) : await pdf.embedJpg(source.bytes);
  } catch { logo = null; } // A logo that cannot be embedded never blocks the invoice.

  const pages = [];
  let page, y;
  const newPage = () => { page = pdf.addPage([PAGE.width, PAGE.height]); pages.push(page); y = PAGE.height - MARGIN; };
  const text = (value, x, top, { font = regular, size = 10, color = INK, align = "left", width = 0 } = {}) => {
    const content = clean(value);
    const measured = font.widthOfTextAtSize(content, size);
    const left = align === "right" ? x + width - measured : x;
    page.drawText(content, { x: left, y: top - size, size, font, color });
  };
  const rule = (top, color = RULE, thickness = 0.75) => page.drawLine({ start: { x: MARGIN, y: top }, end: { x: PAGE.width - MARGIN, y: top }, thickness, color });
  const contentWidth = PAGE.width - MARGIN * 2;

  // Header: sender (left), invoice title and facts (right).
  newPage();
  const headerTop = y;
  let left = headerTop;
  if (logo) {
    const scale = Math.min(48 / logo.height, 140 / logo.width, 1);
    page.drawImage(logo, { x: MARGIN, y: left - logo.height * scale, width: logo.width * scale, height: logo.height * scale });
    left -= logo.height * scale + 10;
  }
  const senderWidth = contentWidth * 0.55;
  text(invoice.companyName || "Your company", MARGIN, left, { font: bold, size: 14 }); left -= 20;
  const senderLines = [
    ...wrap(invoice.companyAddress, regular, 9.5, senderWidth, clean),
    [invoice.companyEmail, invoice.companyPhone].filter(Boolean).join(" · "),
    invoice.companyWebsite,
    invoice.businessNumber && `Business number: ${invoice.businessNumber}`,
    invoice.taxNumber && `Tax number: ${invoice.taxNumber}`,
  ].filter(Boolean);
  for (const line of senderLines) { text(line, MARGIN, left, { size: 9.5, color: MUTED }); left -= 13; }

  const metaX = MARGIN + contentWidth * 0.6, metaWidth = contentWidth * 0.4;
  let right = headerTop;
  text("INVOICE", metaX, right, { font: bold, size: 22, color: ACCENT, align: "right", width: metaWidth }); right -= 30;
  text(invoice.invoiceNumber, metaX, right, { font: bold, size: 10, align: "right", width: metaWidth }); right -= 18;
  for (const [label, value] of [["Issued", invoice.invoiceDate], ["Due", invoice.dueDate], ["Currency", invoice.currency]]) {
    if (!value) continue;
    text(label, metaX, right, { size: 9.5, color: MUTED });
    text(value, metaX, right, { size: 9.5, align: "right", width: metaWidth }); right -= 14;
  }
  y = Math.min(left, right) - 14;
  rule(y); y -= 18;

  // Bill to and project description.
  text("BILL TO", MARGIN, y, { font: bold, size: 8, color: MUTED }); y -= 14;
  text(invoice.clientName || "Client name", MARGIN, y, { font: bold, size: 12 }); y -= 17;
  for (const line of wrap(invoice.clientAddress, regular, 9.5, senderWidth, clean)) { text(line, MARGIN, y, { size: 9.5, color: MUTED }); y -= 13; }
  if (invoice.description) {
    y -= 8;
    for (const line of wrap(invoice.description, regular, 10, contentWidth, clean)) { text(line, MARGIN, y, { size: 10 }); y -= 14; }
  }
  y -= 14;

  // Line items. Columns: service/date, qty, rate, discount, tax, amount.
  const columns = [
    { label: "SERVICE / DATE", x: MARGIN, width: contentWidth * 0.38 },
    { label: "QTY", x: MARGIN + contentWidth * 0.40, width: contentWidth * 0.08, align: "right" },
    { label: "RATE", x: MARGIN + contentWidth * 0.49, width: contentWidth * 0.14, align: "right" },
    { label: "DISCOUNT", x: MARGIN + contentWidth * 0.64, width: contentWidth * 0.11, align: "right" },
    { label: "TAX", x: MARGIN + contentWidth * 0.77, width: contentWidth * 0.08 },
    { label: "AMOUNT", x: MARGIN + contentWidth * 0.85, width: contentWidth * 0.15, align: "right" },
  ];
  const tableHeader = () => {
    for (const column of columns) text(column.label, column.x, y, { font: bold, size: 7.5, color: MUTED, align: column.align, width: column.width });
    y -= 12; rule(y, INK, 0.75); y -= 8;
  };
  const bottom = MARGIN + 28;
  tableHeader();
  invoice.items.forEach((item, index) => {
    const line = calculation.lines[index];
    const description = wrap(item.description || "Service", regular, 9.5, columns[0].width, clean);
    // Rows: the wrapped description plus its date; a discount amount needs a second row.
    const height = Math.max(description.length + (item.date ? 1 : 0), line.discount > 0 ? 2 : 1) * 12 + 8;
    if (y - height < bottom) { newPage(); tableHeader(); }
    const top = y;
    description.forEach((part, row) => text(part, columns[0].x, top - row * 12, { size: 9.5 }));
    if (item.date) text(item.date, columns[0].x, top - description.length * 12, { size: 8, color: MUTED });
    text(item.qty, columns[1].x, top, { size: 9.5, align: "right", width: columns[1].width });
    text(money(line.rate), columns[2].x, top, { size: 9.5, align: "right", width: columns[2].width });
    text(`${item.discount || "0"}%`, columns[3].x, top, { size: 9.5, align: "right", width: columns[3].width });
    if (line.discount > 0) text(`-${money(line.discount)}`, columns[3].x, top - 12, { size: 8, color: MUTED, align: "right", width: columns[3].width });
    text([item.gst && "GST", item.pst && "PST"].filter(Boolean).join("+") || "None", columns[4].x, top, { size: 9.5 });
    text(money(line.net), columns[5].x, top, { size: 9.5, align: "right", width: columns[5].width });
    y = top - height;
    rule(y + 4);
  });

  // Totals, notes and the closing line.
  const totals = [
    ...(calculation.discount > 0 ? [["Before discounts", money(calculation.gross)], ["Discounts", `-${money(calculation.discount)}`]] : []),
    ["Subtotal", money(calculation.net)],
    [`GST (${invoice.gstRate}%)`, money(calculation.gst)],
    [`PST (${invoice.pstRate}%)`, money(calculation.pst)],
  ];
  const notes = invoice.notes ? wrap(invoice.notes, regular, 9.5, contentWidth * 0.5, clean) : [];
  const closingHeight = Math.max(totals.length * 15 + 34, notes.length * 13 + 20) + 40;
  if (y - closingHeight < bottom) newPage();
  y -= 10;
  const totalsX = MARGIN + contentWidth * 0.55, totalsWidth = contentWidth * 0.45;
  let totalsY = y;
  for (const [label, value] of totals) {
    text(label, totalsX, totalsY, { size: 9.5, color: MUTED });
    text(value, totalsX, totalsY, { size: 9.5, align: "right", width: totalsWidth }); totalsY -= 15;
  }
  page.drawLine({ start: { x: totalsX, y: totalsY + 4 }, end: { x: PAGE.width - MARGIN, y: totalsY + 4 }, thickness: 1, color: INK });
  totalsY -= 6;
  text("Total due", totalsX, totalsY, { font: bold, size: 12 });
  text(money(calculation.total), totalsX, totalsY, { font: bold, size: 12, align: "right", width: totalsWidth });
  totalsY -= 20;
  let notesY = y;
  if (notes.length) {
    text("PAYMENT & NOTES", MARGIN, notesY, { font: bold, size: 8, color: MUTED }); notesY -= 14;
    for (const part of notes) { text(part, MARGIN, notesY, { size: 9.5 }); notesY -= 13; }
  }
  y = Math.min(totalsY, notesY) - 20;
  text("Thank you for your business.", MARGIN, y, { size: 9.5, color: MUTED });

  pages.forEach((item, index) => {
    page = item;
    text(`${invoice.invoiceNumber} · Page ${index + 1} of ${pages.length}`, MARGIN, MARGIN - 12, { size: 7.5, color: MUTED, align: "right", width: contentWidth });
  });
  return pdf.save();
}

export const invoicePdfFileName = (invoice) => `Invoice_${String(invoice.invoiceNumber || "draft").replace(/[^a-z0-9_-]/gi, "_")}.pdf`;
