import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import InvoiceClientProfiles, { describeClientRate } from './InvoiceClientProfiles';
import { requestInvoiceClients } from '../utils/invoiceClientsApiClient';
import { createInvoice, createInvoiceItem } from '../utils/invoice';
import { emptyClientProfileInput } from '../utils/invoiceClientProfiles';

expect.extend(toHaveNoViolations);

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';
const ID_NEW = '33333333-3333-4333-8333-333333333333';
const stamp = '2026-11-30T21:00:00.000Z';
const stored = (id, overrides = {}) => ({ id, version: 1, createdAt: stamp, updatedAt: stamp, ...emptyClientProfileInput(),
  name: 'Fictional Pumps Ltd.', address: '1 Fixture Way', currency: 'CAD', rate: '120', rateUnit: 'hour', gst: true,
  paymentTermsDays: 30, ...overrides });

// A fake account: requests are answered from an in-memory list, like the server would.
function account(initial) {
  let profiles = initial.map(profile => ({ ...profile }));
  const calls = [];
  const request = jest.fn(async input => {
    calls.push(input);
    if (input.action === 'list') return { profiles: profiles.map(profile => ({ ...profile })) };
    if (input.action === 'save') {
      const previous = profiles.find(profile => profile.id === input.profileId);
      const profile = { id: input.profileId, version: input.expectedVersion + 1, createdAt: previous?.createdAt || stamp,
        updatedAt: stamp, ...input.profile };
      profiles = [...profiles.filter(item => item.id !== profile.id), profile];
      return { profile };
    }
    profiles = profiles.filter(profile => profile.id !== input.profileId);
    return { profileId: input.profileId, deleted: true };
  });
  return { request, calls, get profiles() { return profiles; } };
}

function Harness({ request, initialInvoice }) {
  const [invoice, setInvoice] = useState(initialInvoice);
  const [active, setActive] = useState(null);
  return <>
    <InvoiceClientProfiles invoice={invoice} request={request} activeProfileId={active?.id || null}
      onActiveProfileChange={setActive} onApply={setInvoice} />
    <pre data-testid="invoice" hidden>{JSON.stringify(invoice)}</pre>
  </>;
}
const spaced = text => text.replace(/\s/g, ' ');
const invoiceNow = () => JSON.parse(screen.getByTestId('invoice').textContent);
const baseInvoice = () => ({ ...createInvoice(), invoiceDate: '2026-12-01', dueDate: '', currency: 'USD',
  items: [createInvoiceItem('2026-12-01')] });

const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
beforeEach(() => {
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { randomUUID: () => ID_NEW } });
});
afterEach(() => {
  if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto); else delete globalThis.crypto;
  jest.restoreAllMocks();
});

test('rate summaries are readable', () => {
  expect(spaced(describeClientRate(stored(ID_A)))).toBe('CAD 120.00 / hour');
  expect(describeClientRate(stored(ID_A, { rate: '' }))).toBe('CAD · no rate set');
});

test('choosing a profile fills the invoice and switching moves the rate', async () => {
  const fake = account([stored(ID_A), stored(ID_B, { name: 'Acme Fixtures', rate: '95', currency: 'USD', gst: false, pst: true })]);
  render(<Harness request={fake.request} initialInvoice={baseInvoice()} />);
  const select = await screen.findByRole('combobox', { name: 'Client profile' });
  await waitFor(() => expect(select).toBeEnabled());
  expect(within(select).getAllByRole('option').map(option => spaced(option.textContent)))
    .toEqual(['Choose a client…', 'Acme Fixtures · USD 95.00 / hour', 'Fictional Pumps Ltd. · CAD 120.00 / hour']);

  fireEvent.change(select, { target: { value: ID_A } });
  expect(invoiceNow()).toMatchObject({ clientName: 'Fictional Pumps Ltd.', currency: 'CAD', dueDate: '2026-12-31' });
  expect(invoiceNow().items[0]).toMatchObject({ cost: '120', gst: true, pst: false });
  expect(spaced(screen.getByRole('status').textContent))
    .toBe('Fictional Pumps Ltd. applied: CAD 120.00 / hour on 1 line · due 2026-12-31 · CAD.');

  fireEvent.change(select, { target: { value: ID_B } });
  expect(invoiceNow()).toMatchObject({ clientName: 'Acme Fixtures', currency: 'USD' });
  expect(invoiceNow().items[0]).toMatchObject({ cost: '95', gst: false, pst: true });
  // A saved client never offers to be saved again.
  expect(screen.queryByRole('button', { name: /as a client profile/ })).not.toBeInTheDocument();
});

test('the invoice client is saved from Bill to in one step and becomes the active profile', async () => {
  const fake = account([stored(ID_A)]);
  render(<Harness request={fake.request}
    initialInvoice={{ ...baseInvoice(), clientName: 'New Client Co.', clientAddress: '9 Fixture Rd' }} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Save “New Client Co.” as a client profile' }));
  const dialog = screen.getByRole('dialog', { name: 'Client profiles' });
  expect(within(dialog).getByLabelText('Client name')).toHaveValue('New Client Co.');
  expect(within(dialog).getByLabelText('Client name')).toHaveFocus();
  fireEvent.change(within(dialog).getByLabelText('Your rate'), { target: { value: '12.345' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
  expect(within(dialog).getByRole('alert')).toHaveTextContent('2 decimal places');
  expect(fake.calls.filter(call => call.action === 'save')).toHaveLength(0);
  fireEvent.change(within(dialog).getByLabelText('Your rate'), { target: { value: '150' } });
  fireEvent.change(within(dialog).getByLabelText('Terms (days)'), { target: { value: '15' } });
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' })); });
  expect(fake.calls.at(-1)).toMatchObject({ action: 'save', profileId: ID_NEW, expectedVersion: 0,
    profile: { name: 'New Client Co.', address: '9 Fixture Rd', rate: '150', paymentTermsDays: 15 } });
  expect(within(dialog).getByText('New Client Co. saved. It is now this invoice’s client profile.')).toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Edit New Client Co.' })).toHaveTextContent('On this invoice');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close client profiles' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Client profile' })).toHaveValue(ID_NEW);
  expect(screen.queryByRole('button', { name: /as a client profile/ })).not.toBeInTheDocument();
});

test('profiles are replaced and deleted in the dialog, and editing the active one re-applies it', async () => {
  const fake = account([stored(ID_A), stored(ID_B, { name: 'Acme Fixtures' })]);
  const { container } = render(<Harness request={fake.request} initialInvoice={baseInvoice()} />);
  const select = await screen.findByRole('combobox', { name: 'Client profile' });
  await waitFor(() => expect(select).toBeEnabled());
  fireEvent.change(select, { target: { value: ID_A } });
  fireEvent.click(screen.getByRole('button', { name: 'Manage' }));
  const dialog = screen.getByRole('dialog', { name: 'Client profiles' });
  expect(await axe(container.ownerDocument.body)).toHaveNoViolations();

  // Replace the active client's rate: the request carries the version you saw,
  // and the lines it priced follow.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Edit Fictional Pumps Ltd.' }));
  fireEvent.change(within(dialog).getByLabelText('Your rate'), { target: { value: '130' } });
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' })); });
  expect(fake.calls.at(-1)).toMatchObject({ action: 'save', profileId: ID_A, expectedVersion: 1, profile: { rate: '130' } });
  expect(within(dialog).getByText('Fictional Pumps Ltd. saved and re-applied to this invoice.')).toBeInTheDocument();
  expect(invoiceNow().items[0].cost).toBe('130');
  expect(spaced(within(dialog).getByRole('button', { name: 'Edit Fictional Pumps Ltd.' }).textContent)).toMatch(/CAD 130\.00 \/ hour · net 30 · GST/);

  // Delete needs a second, explicit confirmation.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Edit Acme Fixtures' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete Acme Fixtures' }));
  const confirm = within(dialog).getByRole('group', { name: 'Delete Acme Fixtures' });
  expect(confirm).toHaveTextContent('Delete Acme Fixtures? Invoices that used it are unchanged.');
  fireEvent.click(within(confirm).getByRole('button', { name: 'Keep' }));
  expect(fake.calls.some(call => call.action === 'delete')).toBe(false);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete Acme Fixtures' }));
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' })); });
  expect(fake.calls.at(-1)).toEqual({ action: 'delete', profileId: ID_B, expectedVersion: 1 });
  expect(fake.profiles.map(profile => profile.name)).toEqual(['Fictional Pumps Ltd.']);
  expect(within(dialog).queryByRole('button', { name: 'Edit Acme Fixtures' })).not.toBeInTheDocument();
  expect(within(dialog).getByText('Acme Fixtures deleted. Invoices that used it are unchanged.')).toBeInTheDocument();
});

test('saving a profile never submits the invoice form around it', async () => {
  const fake = account([]);
  const outerSubmit = jest.fn(event => event.preventDefault());
  render(<form onSubmit={outerSubmit}><fieldset><Harness request={fake.request}
    initialInvoice={{ ...baseInvoice(), clientName: 'Nested Co.' }} /></fieldset></form>);
  fireEvent.click(await screen.findByRole('button', { name: 'Save “Nested Co.” as a client profile' }));
  const dialog = screen.getByRole('dialog', { name: 'Client profiles' });
  expect(dialog.closest('form:not(.invoice-client-editor)')).toBeNull();
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' })); });
  expect(fake.calls.at(-1)).toMatchObject({ action: 'save', profile: { name: 'Nested Co.' } });
  expect(outerSubmit).not.toHaveBeenCalled();
});

test('a failed load explains itself, leaves the invoice alone and can retry', async () => {
  const request = jest.fn().mockRejectedValueOnce(Object.assign(new Error('Client profiles are temporarily unavailable. Your invoice is unchanged; please retry.'),
    { code: 'clients_unavailable' })).mockResolvedValue({ profiles: [stored(ID_A)] });
  render(<Harness request={request} initialInvoice={baseInvoice()} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable');
  expect(screen.getByRole('combobox', { name: 'Client profile' })).toBeDisabled();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })); });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Client profile' })).toBeEnabled();
});

test('the API client posts exact requests and validates receipts', async () => {
  const reply = (status, body) => ({ ok: status < 300, status, headers: { get: () => 'application/json' },
    text: async () => JSON.stringify(body) });
  const fetchImpl = jest.fn().mockResolvedValueOnce(reply(200, { profiles: [stored(ID_A)] }))
    .mockResolvedValueOnce(reply(409, { code: 'clients_conflict' }))
    .mockResolvedValueOnce(reply(200, { profiles: [{ ...stored(ID_A), name: ' bad ' }] }));
  expect((await requestInvoiceClients({ action: 'list' }, { fetchImpl })).profiles[0].id).toBe(ID_A);
  expect(fetchImpl.mock.calls[0][0]).toBe('/api/invoice-clients');
  expect(fetchImpl.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'same-origin', body: '{"action":"list"}' });
  await expect(requestInvoiceClients({ action: 'delete', profileId: ID_A, expectedVersion: 1 }, { fetchImpl }))
    .rejects.toMatchObject({ code: 'clients_conflict' });
  await expect(requestInvoiceClients({ action: 'list' }, { fetchImpl })).rejects.toMatchObject({ code: 'clients_corrupt' });
  await expect(requestInvoiceClients({ action: 'list', owner: 'x' }, { fetchImpl })).rejects.toMatchObject({ code: 'clients_invalid' });
  expect(fetchImpl).toHaveBeenCalledTimes(3);
});
