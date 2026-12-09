import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import InvoiceSenderProfiles from './InvoiceSenderProfiles';
import { webcrypto } from 'crypto';

beforeAll(() => { Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true }); });

// Fictional sender profiles.
const profile = (overrides = {}) => ({ id: '66666666-6666-4666-8666-666666666666', version: 1, createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z', label: 'Example Studio', companyName: 'Example Studio', email: 'billing@studio.example',
  phone: '', address: '1 Studio Way', website: '', businessNumber: '123', taxNumber: '', invoiceNotes: '', currency: 'CAD',
  gstRate: '5', pstRate: '', isDefault: true, ...overrides });
const invoice = { companyName: 'Old Name', companyEmail: '', companyPhone: '', companyAddress: '', companyWebsite: '', businessNumber: '',
  taxNumber: '', gstRate: '0', pstRate: '7', notes: '', currency: 'CAD', items: [] };

test('choosing a sender fills the sender details and rates it carries', async () => {
  const onApply = jest.fn(), onActive = jest.fn();
  const request = jest.fn(async () => ({ profiles: [profile()] }));
  render(<InvoiceSenderProfiles invoice={invoice} activeProfileId={null} onActiveProfileChange={onActive} onApply={onApply} request={request} />);
  const option = await screen.findByRole('option', { name: 'Example Studio (default)' });
  fireEvent.change(option.closest('select'), { target: { value: profile().id } });
  expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ companyName: 'Example Studio', companyEmail: 'billing@studio.example',
    businessNumber: '123', gstRate: '5', pstRate: '7' }));
  expect(onActive).toHaveBeenCalledWith(expect.objectContaining({ id: profile().id }));
  expect(screen.getByRole('status')).toHaveTextContent('Example Studio applied.');
});

test('the invoice sender can be saved as a profile from the manage dialog', async () => {
  HTMLDialogElement.prototype.showModal = HTMLDialogElement.prototype.showModal || function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = HTMLDialogElement.prototype.close || function close() { this.open = false; };
  const saved = [];
  const request = jest.fn(async input => {
    if (input.action === 'list') return { profiles: saved };
    const value = { ...profile(), ...input.profile, id: input.profileId, version: 1 };
    saved.push(value);
    return { profile: value };
  });
  render(<InvoiceSenderProfiles invoice={{ ...invoice, companyName: 'New Studio' }} activeProfileId={null}
    onActiveProfileChange={jest.fn()} onApply={jest.fn()} request={request} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Save “New Studio” as a sender profile' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save profile' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith(expect.objectContaining({ action: 'save',
    profile: expect.objectContaining({ label: 'New Studio', companyName: 'New Studio', isDefault: true }) })));
  expect(await screen.findByText('New Studio saved. It is now this invoice’s sender.')).toBeInTheDocument();
});
