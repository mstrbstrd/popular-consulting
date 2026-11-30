import { applyClientProfile, clientProfileInputFromInvoice, composeClientAddress, emptyClientProfileInput,
  parseClientProfile, parseClientProfileInput, parseInvoiceClientsRequest, parseInvoiceClientsResponse } from './invoiceClientProfiles';
import { createInvoice, createInvoiceItem } from './invoice';

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const input = (overrides = {}) => ({ ...emptyClientProfileInput(), name: 'DY Concrete Pumps Inc.', contactName: 'Accounts Payable',
  email: 'ap@example.com', phone: '403-555-0100', address: '10720-48 St. SE\nCalgary, AB T2C 3E1', currency: 'CAD',
  rate: '120', rateUnit: 'hour', gst: true, pst: false, paymentTermsDays: 30, defaultDescription: 'Software development',
  invoiceNotes: 'PO 4471', ...overrides });
const stored = (id, overrides = {}) => ({ id, version: 1, createdAt: '2026-11-30T21:00:00.000Z', updatedAt: '2026-11-30T21:00:00.000Z',
  ...parseClientProfileInput(input(overrides)).profile });

test('profile input is validated with actionable messages and trimmed', () => {
  expect(parseClientProfileInput(input({ name: '  Acme  ' })).profile.name).toBe('Acme');
  expect(parseClientProfileInput(input({ name: '' })).errors).toContain('Client name is required.');
  expect(parseClientProfileInput(input({ email: 'not-an-email' })).errors).toContain('Enter a valid client email address.');
  expect(parseClientProfileInput(input({ rate: '12.345' })).errors[0]).toMatch(/^Rate: .*2 decimal places/);
  expect(parseClientProfileInput(input({ rate: '' })).profile.rate).toBe('');
  expect(parseClientProfileInput(input({ currency: 'EUR' })).errors).toContain('Choose CAD or USD.');
  expect(parseClientProfileInput(input({ paymentTermsDays: 400 })).errors[0]).toMatch(/Payment terms/);
  expect(parseClientProfileInput(input({ rateUnit: 'fortnight' })).errors).toContain('Choose what the rate is per.');
  expect(parseClientProfileInput({ ...input(), extra: 1 }).errors).toEqual(['This client profile has an unsupported format.']);
  expect(parseClientProfileInput(input({ name: 'A‮B' })).errors[0]).toMatch(/Client name/);
});

test('stored profiles must already be normalized and complete', () => {
  expect(parseClientProfile(stored(ID_A))).toMatchObject({ id: ID_A, name: 'DY Concrete Pumps Inc.' });
  expect(parseClientProfile({ ...stored(ID_A), name: ' padded ' })).toBeNull();
  expect(parseClientProfile({ ...stored(ID_A), version: 0 })).toBeNull();
  expect(parseClientProfile({ ...stored(ID_A), id: 'nope' })).toBeNull();
});

test('requests and responses are exact', () => {
  expect(parseInvoiceClientsRequest({ action: 'list' })).toEqual({ action: 'list' });
  expect(parseInvoiceClientsRequest({ action: 'list', owner: 'x' })).toBeNull();
  expect(parseInvoiceClientsRequest({ action: 'save', profileId: ID_A, expectedVersion: 0, profile: input() })).toMatchObject({ action: 'save' });
  expect(parseInvoiceClientsRequest({ action: 'save', profileId: ID_A, expectedVersion: 0, profile: input({ name: '' }) })).toBeNull();
  expect(parseInvoiceClientsRequest({ action: 'delete', profileId: ID_A, expectedVersion: 0 })).toBeNull();
  const save = parseInvoiceClientsRequest({ action: 'save', profileId: ID_A, expectedVersion: 0, profile: input() });
  expect(parseInvoiceClientsResponse(save, { profile: stored(ID_A) })).toMatchObject({ profile: { id: ID_A } });
  expect(parseInvoiceClientsResponse(save, { profile: { ...stored(ID_A), version: 3 } })).toBeNull();
  expect(parseInvoiceClientsResponse(save, { profile: stored(ID_B) })).toBeNull();
  expect(parseInvoiceClientsResponse({ action: 'list' }, { profiles: [stored(ID_B, { name: 'Zed' }), stored(ID_A, { name: 'Acme' })] })
    .profiles.map(profile => profile.name)).toEqual(['Acme', 'Zed']);
  expect(parseInvoiceClientsResponse({ action: 'list' }, { profiles: [stored(ID_A), stored(ID_A)] })).toBeNull();
});

test('applying a profile fills Bill to, currency, terms, notes and the rate of unpriced lines', () => {
  const invoice = { ...createInvoice(), invoiceDate: '2026-12-01', dueDate: '', notes: '', currency: 'USD',
    items: [createInvoiceItem('2026-12-01'), { ...createInvoiceItem('2026-12-01'), description: 'Hand-priced design', cost: '80' }] };
  const profile = parseClientProfile(stored(ID_A));
  const { invoice: next, changes } = applyClientProfile(invoice, profile);
  expect(next.clientName).toBe('DY Concrete Pumps Inc.');
  expect(next.clientAddress).toBe('Attn: Accounts Payable\n10720-48 St. SE\nCalgary, AB T2C 3E1\nap@example.com\n403-555-0100');
  expect(next.currency).toBe('CAD');
  expect(next.dueDate).toBe('2026-12-31');
  expect(next.notes).toBe('PO 4471');
  expect(next.items[0]).toMatchObject({ cost: '120', gst: true, pst: false, description: 'Software development' });
  expect(next.items[1]).toEqual(invoice.items[1]); // priced by hand: untouched
  expect(changes).toMatchObject({ currency: true, dueDate: true, notes: true, lines: 1 });
  expect(invoice.items[0].cost).toBe(''); // pure
});

test('switching clients moves the lines the previous client priced, and only those', () => {
  const first = parseClientProfile(stored(ID_A));
  const second = parseClientProfile(stored(ID_B, { name: 'Acme', rate: '95.50', gst: false, pst: true,
    defaultDescription: '', invoiceNotes: '', paymentTermsDays: null, currency: 'USD' }));
  const invoice = { ...createInvoice(), invoiceDate: '2026-12-01', dueDate: '2026-12-15', notes: '',
    items: [createInvoiceItem('2026-12-01'), { ...createInvoiceItem('2026-12-01'), cost: '80', description: 'Custom' }] };
  const withFirst = applyClientProfile(invoice, first).invoice;
  const { invoice: switched, changes } = applyClientProfile(withFirst, second, first);
  expect(switched.items[0]).toMatchObject({ cost: '95.50', gst: false, pst: true, description: 'Software development' });
  expect(switched.items[1]).toMatchObject({ cost: '80', description: 'Custom' });
  expect(switched.notes).toBe(''); // the first client's notes do not follow you
  expect(switched.dueDate).toBe(withFirst.dueDate); // no terms: due date kept
  expect(switched.currency).toBe('USD');
  expect(changes.lines).toBe(1);
  // Edited notes are yours and stay.
  expect(applyClientProfile({ ...withFirst, notes: 'Thanks!' }, second, first).invoice.notes).toBe('Thanks!');
});

test('the open invoice can seed a new profile', () => {
  const invoice = { ...createInvoice(), clientName: 'Acme', currency: 'USD',
    clientAddress: composeClientAddress({ contactName: 'Jo', address: '1 Main St', email: 'jo@acme.test', phone: '+1 604 555 0199' }),
    items: [{ ...createInvoiceItem('2026-12-01'), cost: '150', gst: true }] };
  expect(clientProfileInputFromInvoice(invoice)).toMatchObject({ name: 'Acme', contactName: 'Jo', address: '1 Main St',
    email: 'jo@acme.test', phone: '+1 604 555 0199', currency: 'USD', rate: '150', gst: true, pst: false });
  expect(parseClientProfileInput(clientProfileInputFromInvoice(invoice)).profile).toBeTruthy();
});
