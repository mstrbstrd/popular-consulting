import { createInvoice, normalizeInvoiceDraft, parseInvoiceDraft } from './invoice';

test('new Popular Consulting invoices use the supplied sender business number exactly once', () => {
  const invoice = createInvoice({ ownerDefaults: true });
  expect(invoice.companyName).toBe('Popular Consulting');
  expect(invoice.businessNumber).toBe('79078225');
  expect(invoice.taxNumber).toBe('');
  // Bill to starts empty for everyone: clients are saved profiles.
  expect(invoice.clientName).toBe('');
  expect(invoice.clientAddress).toBe('');
  expect(createInvoice({ ownerDefaults: true }).businessNumber).toBe('79078225');
});

test('saved and exported drafts round-trip the sender identifier without coercion', () => {
  const invoice = createInvoice({ ownerDefaults: true });
  expect(parseInvoiceDraft(JSON.stringify(normalizeInvoiceDraft(invoice)))).toEqual(invoice);
});

test.each(['', '001234567', 'custom-registration'])('importing a draft preserves its explicit number %s', businessNumber => {
  const invoice = { ...createInvoice({ ownerDefaults: true }), businessNumber };
  expect(parseInvoiceDraft(JSON.stringify(invoice)).businessNumber).toBe(businessNumber);
});

test('the Popular Consulting default never rewrites another sender or tax registration', () => {
  const invoice = { ...createInvoice({ ownerDefaults: true }), companyName: 'Another studio', businessNumber: '000123456', taxNumber: '000123456RT0001' };
  expect(normalizeInvoiceDraft(invoice)).toEqual(invoice);
});


test('new invoices have no owner business or client defaults unless explicitly requested', () => {
  const invoice = createInvoice();
  for (const field of ['businessNumber', 'taxNumber', 'companyName', 'companyEmail', 'companyAddress', 'companyPhone', 'companyWebsite', 'clientName', 'clientAddress']) {
    expect(invoice[field]).toBe('');
  }
});
