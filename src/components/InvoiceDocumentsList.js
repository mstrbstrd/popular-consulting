import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatInvoiceMoney } from '../utils/invoiceCore';
import { requestInvoiceDocuments } from '../utils/invoiceDocumentsApiClient';

// The account's saved invoices (newest first), loaded when the list is opened.
// Open hands the invoice to the editor; Delete is permanent and confirmed
// inline (never a browser dialog).
const money = (total, currency) => {
  if (total === null || total === undefined) return '';
  try { return formatInvoiceMoney(Math.round(Number(total) * 100), currency || 'CAD'); } catch { return ''; }
};

export default function InvoiceDocumentsList({ currentId = null, disabled = false, onOpen, onDeleted, request = requestInvoiceDocuments }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ status: 'idle', invoices: [], error: '' });
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState('');
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  const load = useCallback(async () => {
    setState(value => ({ ...value, status: 'loading', error: '' }));
    try {
      const { invoices } = await request({ action: 'list', conversationId: null });
      if (mounted.current) setState({ status: 'ready', invoices, error: '' });
    } catch (error) { if (mounted.current) setState({ status: 'failed', invoices: [], error: error.message }); }
  }, [request]);
  useEffect(() => { if (open) load(); }, [open, load]);

  const remove = async entry => {
    setBusy(entry.id); setNotice('');
    try {
      await request({ action: 'delete', id: entry.id });
      if (!mounted.current) return;
      setState(value => ({ ...value, invoices: value.invoices.filter(item => item.id !== entry.id) }));
      setConfirming(null);
      setNotice(`${entry.invoiceNumber || 'Invoice'} deleted.`);
      onDeleted?.(entry.id);
    } catch (error) { if (mounted.current) setNotice(error.message); }
    finally { if (mounted.current) setBusy(null); }
  };
  const openEntry = async entry => {
    setBusy(entry.id); setNotice('');
    try { const message = await onOpen?.(entry.id); if (mounted.current && message) setNotice(message); }
    finally { if (mounted.current) setBusy(null); }
  };

  return <details className="invoice-documents" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Your saved invoices</summary>
    <p className="invoice-documents-status" role="status">{state.status === 'loading' ? 'Loading invoices…' : notice}</p>
    {state.status === 'failed' && <p role="alert" className="invoice-documents-error">{state.error} <button type="button" onClick={load}>Retry</button></p>}
    {state.status === 'ready' && !state.invoices.length && <p className="invoice-help">No saved invoices yet. Ask Metabloom to start one, or use Use in chat.</p>}
    {state.invoices.length > 0 && <ul className="invoice-documents-list">{state.invoices.map(entry => {
      const name = entry.invoiceNumber || 'Untitled invoice';
      const current = entry.id === currentId;
      return <li key={entry.id} data-current={current || undefined}>
        <div className="invoice-documents-meta">
          <strong>{name}</strong>
          <span>{[entry.clientName || 'No client', entry.invoiceDate, money(entry.total, entry.currency)].filter(Boolean).join(' · ')}</span>
          {entry.items?.length > 0 && <small>{entry.items.join(', ')}</small>}
        </div>
        {confirming === entry.id ? <div className="invoice-documents-confirm" role="group" aria-label={`Delete ${name}`}>
          <span>Delete {name}? This cannot be undone.</span>
          <button type="button" onClick={() => setConfirming(null)} disabled={Boolean(busy)} autoFocus>Keep</button>
          <button type="button" className="invoice-client-danger" onClick={() => remove(entry)} disabled={Boolean(busy)}>
            {busy === entry.id ? 'Deleting…' : 'Delete invoice'}</button>
        </div> : <div className="invoice-documents-actions">
          {current ? <span className="invoice-documents-open">Open now</span>
            : <button type="button" onClick={() => openEntry(entry)} disabled={disabled || Boolean(busy)} aria-label={`Open ${name}`}>Open</button>}
          <button type="button" className="invoice-client-quiet" onClick={() => setConfirming(entry.id)} disabled={disabled || Boolean(busy)}
            aria-label={`Delete ${name}`}>Delete</button>
        </div>}
      </li>;
    })}</ul>}
  </details>;
}
