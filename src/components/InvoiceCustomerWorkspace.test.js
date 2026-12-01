import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { AuthContext } from '../contexts/AuthContext';
import { InvoiceGeneratorContent } from './InvoiceGeneratorPage';
import { createInvoice } from '../utils/invoice';
import { getInvoiceDraftKey, INVOICE_DRAFT_KEY } from '../utils/invoiceDraftKey';

jest.mock('./NavMenu', () => () => null);
jest.mock('./InvoiceGeneratorBackground', () => () => null);
const user = (id, role = 'customer') => ({ id: id.repeat(64), role });
const customerA = user('b'), customerB = user('c'), admin = user('a', 'admin');
const mount = account => render(<AuthContext.Provider value={{ status: 'authenticated', user: account }}>
  <InvoiceGeneratorContent />
</AuthContext.Provider>);
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
beforeEach(() => { localStorage.clear(); window.confirm = jest.fn(() => true); });

test('customers start with blank business/client details and no owner logo, including New invoice', () => {
  mount(customerA);
  for (const label of ['Company name', 'Company email', 'Company address', 'Phone', 'Website', 'Business number (optional)', 'Client name', 'Client address']) {
    expect(screen.getByLabelText(label)).toHaveValue('');
  }
  expect(within(screen.getByRole('article', { name: 'Invoice preview' })).queryByRole('img')).not.toBeInTheDocument();
  change('Company name', 'Customer studio');
  fireEvent.click(screen.getByRole('button', { name: 'New invoice', exact: true }));
  expect(screen.getByLabelText('Company name')).toHaveValue('');
  expect(screen.getByLabelText('Client name')).toHaveValue('');
});

test('separate customers cannot load or delete the owner or another customer draft', () => {
  const legacy = JSON.stringify(createInvoice({ ownerDefaults: true }));
  localStorage.setItem(INVOICE_DRAFT_KEY, legacy);
  const first = mount(customerA);
  fireEvent.click(screen.getByRole('button', { name: 'Load saved' }));
  expect(screen.getByText('No saved invoice draft on this device.')).toBeInTheDocument();
  expect(screen.getByLabelText('Company name')).toHaveValue('');
  change('Company name', 'PRIVATE A');
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  const savedA = localStorage.getItem(getInvoiceDraftKey(customerA));
  expect(JSON.parse(savedA).companyName).toBe('PRIVATE A');
  expect(localStorage.getItem(INVOICE_DRAFT_KEY)).toBe(legacy);
  first.unmount();
  const second = mount(customerB);
  fireEvent.click(screen.getByRole('button', { name: 'Load saved' }));
  expect(screen.getByLabelText('Company name')).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'Delete saved draft' }));
  expect(localStorage.getItem(getInvoiceDraftKey(customerA))).toBe(savedA);
  expect(localStorage.getItem(INVOICE_DRAFT_KEY)).toBe(legacy);
  second.unmount();
  mount(customerA);
  fireEvent.click(screen.getByRole('button', { name: 'Load saved' }));
  expect(screen.getByLabelText('Company name')).toHaveValue('PRIVATE A');
});

test('the existing owner can still explicitly load their legacy draft', () => {
  const legacy = { ...createInvoice({ ownerDefaults: true }), companyName: 'Original saved business' };
  localStorage.setItem(INVOICE_DRAFT_KEY, JSON.stringify(legacy));
  mount(admin);
  expect(screen.getByLabelText('Company name')).toHaveValue('Popular Consulting');
  fireEvent.click(screen.getByRole('button', { name: 'Load saved' }));
  expect(screen.getByLabelText('Company name')).toHaveValue('Original saved business');
});

test('invalid account identities never select a device draft', () => {
  expect(getInvoiceDraftKey(null)).toBeNull();
  expect(getInvoiceDraftKey({ role: 'customer', id: '../../admin' })).toBeNull();
  expect(getInvoiceDraftKey(user('a', 'owner'))).toBeNull();
});
