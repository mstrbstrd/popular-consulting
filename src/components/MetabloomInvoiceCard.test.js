import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import MetabloomInvoiceCard from './MetabloomInvoiceCard';
import { applyInvoiceOperations, buildInvoiceCard, createInvoiceDocument } from '../utils/invoiceDocument';

expect.extend(toHaveNoViolations);

// Fictional invoice: 6 h at $95 with GST, from a client profile.
const card = () => {
  const doc = createInvoiceDocument({ id: 'c'.repeat(32), invoiceNumber: 'INV-FIXTURE', now: 1 });
  const outcome = applyInvoiceOperations(doc, { baseRevision: 0, undo: false, newLineId: () => 'd'.repeat(16), ops: [
    { path: 'fields.companyName', value: 'Example Studio', source: 'profile:sender' },
    { path: 'fields.clientName', value: 'Fictional Pumps Inc.', source: 'profile:client' },
    { path: 'fields.invoiceDate', value: '2026-12-09', source: 'default' }, { path: 'fields.currency', value: 'CAD' },
    { path: 'fields.gstRate', value: '5' }, { path: 'fields.pstRate', value: '7' },
    { path: 'lines.+', value: { description: 'Pump diagnostics', qty: '6', date: '2026-12-04', pst: false } },
    { path: `lines.${'d'.repeat(16)}.cost`, value: '95', source: 'profile:client' },
    { path: `lines.${'d'.repeat(16)}.gst`, value: true, source: 'profile:client' }] });
  return buildInvoiceCard(outcome.doc, { action: 'created', applied: outcome.applied });
};

test('the live card shows engine totals, defaults and actions, and is accessible', async () => {
  const onUndo = jest.fn(async () => 'Undone.'), onOpen = jest.fn(async () => '');
  const { container } = render(<MetabloomInvoiceCard card={card()} onUndo={onUndo} onOpen={onOpen} />);
  expect(screen.getByRole('region', { name: 'Invoice INV-FIXTURE' })).toBeInTheDocument();
  expect(screen.getAllByText('CAD 598.50').length).toBeGreaterThan(0);
  expect(screen.getByText(/item 1 price, item 1 GST from client profile/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Undo last change' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open in editor' }));
  await waitFor(() => expect(onOpen).toHaveBeenCalled());
  expect(await axe(container)).toHaveNoViolations();
});

test('a superseded card folds to one line with no actions', () => {
  render(<MetabloomInvoiceCard card={card()} live={false} onUndo={jest.fn()} onOpen={jest.fn()} />);
  expect(screen.getByText(/superseded below/)).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
});

test('undo reports the server outcome on the card', async () => {
  const value = { ...card(), canUndo: true, action: 'updated' };
  render(<MetabloomInvoiceCard card={value} onUndo={async () => 'Nothing to undo.'} onOpen={jest.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Undo last change' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Nothing to undo.');
});

test('a deleted invoice card says so and offers no actions', () => {
  render(<MetabloomInvoiceCard card={card()} deleted onUndo={jest.fn()} onOpen={jest.fn()} />);
  expect(screen.getByText(/Invoice INV-FIXTURE · deleted/)).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
});
