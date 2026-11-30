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
  expect(screen.getByRole('status')).toHaveTextContent('Applied Fictional Pumps Ltd.: client details, CAD, rate 120 on 1 line, due in 30 days.');

  fireEvent.change(select, { target: { value: ID_B } });
  expect(invoiceNow()).toMatchObject({ clientName: 'Acme Fixtures', currency: 'USD' });
  expect(invoiceNow().items[0]).toMatchObject({ cost: '95', gst: false, pst: true });
});

test('profiles can be created from the invoice, replaced and deleted with confirmation', async () => {
  const fake = account([stored(ID_A)]);
  const { container } = render(<Harness request={fake.request}
    initialInvoice={{ ...baseInvoice(), clientName: 'New Client Co.', clientAddress: '9 Fixture Rd' }} />);
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Client profile' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Manage profiles' }));
  const manager = screen.getByRole('region', { name: 'Client profiles' });
  expect(await axe(container)).toHaveNoViolations();

  // Save the client on this invoice.
  fireEvent.click(within(manager).getByRole('button', { name: "Save this invoice's client" }));
  expect(screen.getByLabelText('Client name')).toHaveValue('New Client Co.');
  expect(screen.getByLabelText('Client name')).toHaveFocus();
  fireEvent.change(screen.getByLabelText('Your rate'), { target: { value: '12.345' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
  expect(screen.getByRole('alert')).toHaveTextContent('2 decimal places');
  expect(fake.calls.filter(call => call.action === 'save')).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Your rate'), { target: { value: '150' } });
  fireEvent.change(screen.getByLabelText('Terms (days)'), { target: { value: '15' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save profile' })); });
  expect(fake.calls.at(-1)).toMatchObject({ action: 'save', profileId: ID_NEW, expectedVersion: 0,
    profile: { name: 'New Client Co.', address: '9 Fixture Rd', rate: '150', paymentTermsDays: 15 } });
  expect(screen.getByRole('status')).toHaveTextContent('New Client Co. saved to your client profiles.');

  // Replace: the request carries the version you saw.
  fireEvent.click(screen.getByRole('button', { name: 'Edit Fictional Pumps Ltd.' }));
  fireEvent.change(screen.getByLabelText('Your rate'), { target: { value: '130' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save changes' })); });
  expect(fake.calls.at(-1)).toMatchObject({ action: 'save', profileId: ID_A, expectedVersion: 1, profile: { rate: '130' } });
  expect(screen.getByText(/CAD 130\.00 \/ hour · net 30 · GST/)).toBeInTheDocument();

  // Delete needs a second, explicit confirmation.
  fireEvent.click(screen.getByRole('button', { name: 'Delete Fictional Pumps Ltd.' }));
  const confirm = screen.getByRole('group', { name: 'Delete Fictional Pumps Ltd.' });
  expect(confirm).toHaveTextContent('Delete Fictional Pumps Ltd.? Invoices that used it are unchanged.');
  fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
  expect(fake.calls.some(call => call.action === 'delete')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Delete Fictional Pumps Ltd.' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete profile' })); });
  expect(fake.calls.at(-1)).toEqual({ action: 'delete', profileId: ID_A, expectedVersion: 2 });
  expect(fake.profiles.map(profile => profile.name)).toEqual(['New Client Co.']);
  expect(screen.queryByRole('button', { name: 'Edit Fictional Pumps Ltd.' })).not.toBeInTheDocument();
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
