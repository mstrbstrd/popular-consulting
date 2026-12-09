import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import InvoiceDocumentsList from './InvoiceDocumentsList';

// Fictional saved invoices.
const entries = () => [
  { id: 'a'.repeat(32), invoiceNumber: 'INV-ONE', clientName: 'Fictional Pumps', invoiceDate: '2026-12-09', currency: 'CAD', total: '273.00', items: ['Site training', 'Travel'] },
  { id: 'b'.repeat(32), invoiceNumber: 'INV-TWO', clientName: 'Example Co', invoiceDate: '2026-12-01', currency: 'USD', total: null, items: [] },
];

test('lists saved invoices when opened, opens one, and deletes only after inline confirmation', async () => {
  const request = jest.fn(async body => (body.action === 'list' ? { invoices: entries() } : { deleted: true, id: body.id }));
  const onOpen = jest.fn(async () => ''), onDeleted = jest.fn();
  const { container } = render(<InvoiceDocumentsList currentId={'a'.repeat(32)} request={request} onOpen={onOpen} onDeleted={onDeleted} />);
  const details = container.querySelector('details');
  details.open = true; fireEvent(details, new Event('toggle'));
  expect(await screen.findByText('INV-ONE')).toBeInTheDocument();
  expect(screen.getByText(/Fictional Pumps · 2026-12-09 · CAD 273\.00/)).toBeInTheDocument();
  expect(screen.getByText('Open now')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Open INV-TWO' }));
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith('b'.repeat(32)));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Delete INV-TWO' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Delete INV-TWO' }));
  expect(request).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'delete' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete invoice' }));
  await waitFor(() => expect(onDeleted).toHaveBeenCalledWith('b'.repeat(32)));
  expect(screen.queryByText('INV-TWO')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('INV-TWO deleted.');
});
