import { PDFDocument } from 'pdf-lib';
import { createInvoicePdf, invoicePdfFileName } from './invoicePdf';
import { calculateInvoice } from './invoiceCore';

const { TextEncoder, TextDecoder } = require('util');
Object.assign(global, { TextEncoder, TextDecoder });

// Fictional invoice with long text, a discount, non-Latin characters and enough
// lines to need a second page.
const invoice = () => ({
  version: 1, invoiceNumber: 'INV-PDF-1', invoiceDate: '2026-12-09', dueDate: '2027-01-08', currency: 'CAD',
  businessNumber: '123', taxNumber: '', companyName: 'Example Studio', companyEmail: 'billing@studio.example',
  companyAddress: '1 Studio Way\nKelowna, BC', companyWebsite: 'studio.example', companyPhone: '555-0100',
  clientName: 'Fictional Pumps Inc. — Ωmega division', clientAddress: '10 Fixture Rd', description: 'Crew training − December',
  notes: 'E-transfer to billing@studio.example. Thank you!', gstRate: '5', pstRate: '7', logoDataUrl: '',
  items: Array.from({ length: 30 }, (_, index) => ({ date: '2026-12-02', description: `Line ${index + 1}: ${'very long description '.repeat(index === 0 ? 12 : 1)}`,
    qty: '1.5', cost: '65', discount: index === 1 ? '10' : '0', gst: true, pst: index % 2 === 0 })),
});

test('builds a multi-page vector PDF with metadata and replaces characters the standard font lacks', async () => {
  const source = invoice();
  const bytes = await createInvoicePdf(source);
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  const parsed = await PDFDocument.load(bytes);
  expect(parsed.getPageCount()).toBeGreaterThan(1);
  expect(parsed.getTitle()).toBe('Invoice INV-PDF-1');
  expect(parsed.getAuthor()).toBe('Example Studio');
  expect(calculateInvoice(source).total).toBeGreaterThan(0);
  expect(invoicePdfFileName(source)).toBe('Invoice_INV-PDF-1.pdf');
});

test('address line breaks start new lines instead of printing a replacement character', async () => {
  const drawn = [];
  const { PDFPage } = require('pdf-lib');
  const spy = jest.spyOn(PDFPage.prototype, 'drawText').mockImplementation(function record(text) { drawn.push(text); });
  try { await createInvoicePdf({ ...invoice(), items: invoice().items.slice(0, 1) }); } finally { spy.mockRestore(); }
  expect(drawn).toEqual(expect.arrayContaining(['1 Studio Way', 'Kelowna, BC']));
  expect(drawn.some(text => /[\r\n]/.test(text))).toBe(false);
  // The em dash is in the standard font's character set; Greek is not.
  expect(drawn).toContain('Fictional Pumps Inc. — ?mega division');
});

test('a logo that cannot be fetched never blocks the PDF', async () => {
  global.fetch = jest.fn(async () => ({ ok: false }));
  const bytes = await createInvoicePdf({ ...invoice(), items: invoice().items.slice(0, 1) }, { logoSrc: '/missing.png' });
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
});
