import React from 'react';
import { formatInvoiceMoney } from '../utils/invoiceCore';
import './MetabloomInvoiceCard.css';

// The live invoice card in chat (native invoices). It shows one committed
// revision, what this turn changed and where defaulted values came from. Only
// the newest card for an invoice is live (Undo, Open in editor); earlier ones
// fold into a one-line summary. Restoring a thread never replays an action.
const PROVENANCE_LABELS = { default: 'default', 'profile:client': 'client profile', 'profile:sender': 'sender profile' };
const FIELD_NAMES = { invoiceDate: 'Invoice date', dueDate: 'Due date', currency: 'Currency', gstRate: 'GST rate', pstRate: 'PST rate',
  clientName: 'Client', clientAddress: 'Client address', companyName: 'Sender', notes: 'Notes', invoiceNumber: 'Invoice number' };
const LINE_FIELD_NAMES = { cost: 'price', gst: 'GST', pst: 'PST', date: 'date', description: 'description' };
const show = value => (value === null || value === undefined || value === '' ? '—' : value === true ? 'yes' : value === false ? 'no' : String(value));

const money = (amount, currency) => {
  if (amount === null || amount === undefined) return '—';
  try { return formatInvoiceMoney(Math.round(Number(amount) * 100), currency || 'CAD'); } catch { return amount; }
};

function describeDefaults(card) {
  const groups = new Map();
  for (const [path, source] of Object.entries(card.provenance)) {
    const [kind, name, field] = path.split('.');
    let label = null;
    if (kind === 'fields') label = FIELD_NAMES[name] || null;
    else if (field && LINE_FIELD_NAMES[field]) {
      const index = card.lines.findIndex(line => line.id === name);
      if (index >= 0) label = `item ${index + 1} ${LINE_FIELD_NAMES[field]}`;
    }
    if (!label) continue;
    const key = PROVENANCE_LABELS[source];
    if (!key) continue;
    groups.set(key, [...(groups.get(key) || []), label]);
  }
  return [...groups.entries()].map(([source, labels]) => `${labels.slice(0, 6).join(', ')}${labels.length > 6 ? '…' : ''} from ${source}`);
}

export default function MetabloomInvoiceCard({ card, live = true, deleted = false, disabled = false, onUndo, onOpen }) {
  const [busy, setBusy] = React.useState(null);
  const [status, setStatus] = React.useState('');
  const mounted = React.useRef(true);
  React.useEffect(() => () => { mounted.current = false; }, []);
  const { fields, currency } = card;
  const title = `Invoice ${fields.invoiceNumber || ''}`.trim();
  const run = async (name, action) => {
    if (busy || !action) return;
    setBusy(name); setStatus('');
    try { const message = await action(card); if (mounted.current && message) setStatus(message); }
    catch (error) { if (mounted.current) setStatus(error?.message || 'That did not work. Please try again.'); }
    finally { if (mounted.current) setBusy(null); }
  };

  if (!live || deleted) {
    return <details className="metabloom-invoice-card" data-live="false" data-deleted={deleted || undefined}>
      <summary>{title} · {deleted ? 'deleted' : 'earlier version, superseded below'}</summary>
      <p className="metabloom-invoice-card__meta">{fields.clientName || 'No client yet'}{card.totals ? ` · ${money(card.totals.total, currency)}` : ''}</p>
    </details>;
  }
  const defaults = describeDefaults(card);
  // A new invoice lists what was filled in, not every field as a change.
  const changes = card.action === 'created' ? [] : card.diff;
  const priced = card.lines.length > 0 && card.lines.every(line => line.lineTotal !== null);
  return <section className="metabloom-invoice-card" data-live="true" data-action={card.action} aria-label={title}>
    <header className="metabloom-invoice-card__header">
      <div><strong>{title}</strong>
        <span>{card.action === 'created' ? 'New invoice' : card.action === 'undone' ? 'Change undone' : card.action === 'viewed' ? 'Current invoice' : 'Updated'}</span></div>
      {card.totals && <div className="metabloom-invoice-card__total"><span>{card.totals.complete || priced ? 'Total' : 'Total so far'}</span>
        <strong>{money(card.totals.total, currency)}</strong></div>}
    </header>
    <dl className="metabloom-invoice-card__parties">
      {[['From', fields.companyName], ['Bill to', fields.clientName], ['Date', fields.invoiceDate], ['Due', fields.dueDate || null], ['Currency', fields.currency]]
        .map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{show(value)}</dd></div>)}
    </dl>
    {card.lines.length > 0 ? <ol className="metabloom-invoice-card__lines">{card.lines.map((line, index) => {
      const changed = card.diff.some(entry => entry.path === `lines.${line.id}` || entry.path.startsWith(`lines.${line.id}.`));
      return <li key={line.id} data-changed={changed || undefined}>
        <div><strong>{line.description || `Item ${index + 1}`}</strong>
          <small>{show(line.date)} · {show(line.qty)} × {line.cost === null ? 'price needed' : money(line.cost, currency)}
            {line.discount && line.discount !== '0' ? ` · ${line.discount}% off` : ''}
            {' · '}{line.gst === null ? 'GST?' : line.gst ? 'GST' : 'no GST'}{line.pst === true ? ' · PST' : line.pst === null ? ' · PST?' : ''}</small></div>
        <span>{line.lineTotal === null ? '—' : money(line.lineTotal, currency)}</span>
      </li>;
    })}</ol> : <p className="metabloom-invoice-card__empty">No line items yet.</p>}
    {card.totals && <dl className="metabloom-invoice-card__totals">
      <div><dt>Subtotal</dt><dd>{money(card.totals.subtotal, currency)}</dd></div>
      {card.totals.gst !== '0.00' && <div><dt>GST {fields.gstRate ? `${fields.gstRate}%` : ''}</dt><dd>{money(card.totals.gst, currency)}</dd></div>}
      {card.totals.pst !== '0.00' && <div><dt>PST {fields.pstRate ? `${fields.pstRate}%` : ''}</dt><dd>{money(card.totals.pst, currency)}</dd></div>}
      <div><dt>Total</dt><dd>{money(card.totals.total, currency)}</dd></div>
    </dl>}
    {changes.length > 0 && <div className="metabloom-invoice-card__changes"><span>{card.action === 'undone' ? 'Restored' : 'Changed'}</span>
      <ul>{changes.slice(0, 8).map((entry, index) => <li key={`${entry.path}-${index}`}>
        {entry.kind === 'add' ? `Added ${entry.after || entry.label}` : entry.kind === 'remove' ? `Removed ${entry.before || entry.label}`
          : <>{entry.label}: <s>{show(entry.before)}</s> → <ins>{show(entry.after)}</ins></>}</li>)}
        {changes.length > 8 && <li>and {changes.length - 8} more</li>}</ul></div>}
    {defaults.length > 0 && <p className="metabloom-invoice-card__defaults">Filled in: {defaults.join('; ')}.</p>}
    {card.conflicts.length > 0 && <p className="metabloom-invoice-card__conflicts" role="note">Kept newer edits to {card.conflicts.map(entry => entry.label).join(', ')}.</p>}
    {card.missing.length > 0 && <details className="metabloom-invoice-card__missing"><summary>Still needed ({card.missing.length})</summary>
      <ul>{card.missing.slice(0, 8).map(item => <li key={item}>{item}</li>)}</ul></details>}
    <div className="metabloom-invoice-card__actions">
      {card.canUndo && onUndo && <button type="button" onClick={() => run('undo', onUndo)} disabled={disabled || Boolean(busy)}>
        {busy === 'undo' ? 'Undoing…' : 'Undo last change'}</button>}
      {onOpen && <button type="button" onClick={() => run('open', onOpen)} disabled={disabled || Boolean(busy)}>
        {busy === 'open' ? 'Opening…' : 'Open in editor'}</button>}
    </div>
    <p className="metabloom-invoice-card__note">Saved to your account. Nothing is sent or issued; print or save a PDF from the editor.</p>
    {status && <p className="metabloom-invoice-card__status" role="status">{status}</p>}
  </section>;
}
