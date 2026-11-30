import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { requestInvoiceClients } from '../utils/invoiceClientsApiClient';
import { applyClientProfile, clientProfileInputFromInvoice, emptyClientProfileInput, parseClientProfileInput,
  CLIENT_RATE_UNITS, MAX_PAYMENT_TERMS_DAYS, PROFILE_INPUT_FIELDS, sortProfiles } from '../utils/invoiceClientProfiles';
import { formatInvoiceMoney, parseInvoiceDecimal } from '../utils/invoice';

// Client profiles, saved to the signed-in account: pick one to fill Bill to,
// currency, payment terms and your rate on the lines it governs; manage them
// in place. Invoices themselves still stay in this browser.
const newProfileId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : null);

export const describeClientRate = profile => {
  if (!profile.rate) return `${profile.currency} · no rate set`;
  let amount = `${profile.currency} ${profile.rate}`;
  try { amount = formatInvoiceMoney(Number(parseInvoiceDecimal(profile.rate, 2)), profile.currency); } catch { /* shown as typed */ }
  return `${amount} / ${profile.rateUnit}`;
};

const summarizeApplied = (profile, changes) => {
  const parts = ['client details'];
  if (changes.currency) parts.push(profile.currency);
  if (changes.lines) parts.push(`${profile.rate ? `rate ${profile.rate}` : 'rate cleared'} on ${changes.lines} ${changes.lines === 1 ? 'line' : 'lines'}`);
  if (changes.dueDate) parts.push(`due in ${profile.paymentTermsDays} ${profile.paymentTermsDays === 1 ? 'day' : 'days'}`);
  if (changes.notes) parts.push('notes');
  return `Applied ${profile.name}: ${parts.join(', ')}. Lines you priced yourself were left as they are.`;
};

function ProfileEditor({ initial, title, submitLabel, busy, onSubmit, onCancel }) {
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const [termsText, setTermsText] = useState(initial.paymentTermsDays === null ? '' : String(initial.paymentTermsDays));
  const [errors, setErrors] = useState([]);
  const firstRef = useRef(null);
  useEffect(() => { firstRef.current?.focus(); }, []);
  const set = key => event => setDraft(value => ({ ...value, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = event => {
    event.preventDefault();
    const terms = termsText.trim();
    const paymentTermsDays = terms === '' ? null : /^\d+$/.test(terms) ? Number(terms) : NaN;
    const parsed = parseClientProfileInput({ ...draft, paymentTermsDays });
    if (parsed.errors) { setErrors(parsed.errors); return; }
    setErrors([]);
    onSubmit(parsed.profile);
  };
  const text = (key, label, props = {}) => <label className="invoice-field" htmlFor={`${id}-${key}`}><span>{label}</span>
    {props.multiline ? <textarea id={`${id}-${key}`} rows={2} value={draft[key]} onChange={set(key)} maxLength={props.maxLength} />
      : <input id={`${id}-${key}`} ref={props.inputRef} type={props.type || 'text'} value={draft[key]} onChange={set(key)}
        maxLength={props.maxLength} inputMode={props.inputMode} placeholder={props.placeholder} autoComplete="off" />}</label>;
  return <form className="invoice-client-editor" onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
    <h4 id={`${id}-title`}>{title}</h4>
    {errors.length > 0 && <ul className="invoice-error" role="alert">{errors.map(error => <li key={error}>{error}</li>)}</ul>}
    <div className="invoice-fields">
      {text('name', 'Client name', { maxLength: 120, inputRef: firstRef })}
      {text('contactName', 'Contact (optional)', { maxLength: 120 })}
      {text('email', 'Email (optional)', { type: 'email', maxLength: 160 })}
      {text('phone', 'Phone (optional)', { type: 'tel', maxLength: 60 })}
    </div>
    {text('address', 'Address (optional)', { multiline: true, maxLength: 400 })}
    <div className="invoice-fields invoice-client-rate">
      {text('rate', 'Your rate', { inputMode: 'decimal', maxLength: 24, placeholder: '0.00' })}
      <label className="invoice-field" htmlFor={`${id}-unit`}><span>Per</span>
        <select id={`${id}-unit`} value={draft.rateUnit} onChange={set('rateUnit')}>
          {CLIENT_RATE_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}</select></label>
      <label className="invoice-field" htmlFor={`${id}-currency`}><span>Currency</span>
        <select id={`${id}-currency`} value={draft.currency} onChange={set('currency')}>
          <option value="CAD">CAD</option><option value="USD">USD</option></select></label>
      <label className="invoice-field" htmlFor={`${id}-terms`}><span>Terms (days)</span>
        <input id={`${id}-terms`} inputMode="numeric" value={termsText} maxLength={3} placeholder="e.g. 30"
          onChange={event => setTermsText(event.target.value)} aria-describedby={`${id}-terms-help`} /></label>
    </div>
    <p id={`${id}-terms-help`} className="invoice-help">Terms set the due date from the invoice date (0 to {MAX_PAYMENT_TERMS_DAYS}). Leave blank to keep the due date as it is.</p>
    <div className="invoice-tax-all">
      <label><input type="checkbox" checked={draft.gst} onChange={set('gst')} />GST applies to this client's lines</label>
      <label><input type="checkbox" checked={draft.pst} onChange={set('pst')} />PST applies to this client's lines</label>
    </div>
    {text('defaultDescription', 'Default line description (optional)', { multiline: true, maxLength: 500 })}
    {text('invoiceNotes', 'Invoice notes for this client (optional)', { multiline: true, maxLength: 1500 })}
    <p className="invoice-help">Saved to your account so it is available on any device. Keep bank details out of profiles.</p>
    <div className="invoice-client-actions">
      <button type="submit" className="invoice-primary" disabled={busy}>{submitLabel}</button>
      <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>
    </div>
  </form>;
}

export default function InvoiceClientProfiles({ invoice, locked = false, activeProfileId, onActiveProfileChange, onApply,
  request = requestInvoiceClients }) {
  const id = useId();
  const [profiles, setProfiles] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [managing, setManaging] = useState(false);
  const [editor, setEditor] = useState(null); // { mode: 'new' | 'edit', profile?, initial }
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  const manageRef = useRef(null);
  useEffect(() => () => { mounted.current = false; }, []);

  const load = useCallback(async () => {
    setLoadState('loading'); setError('');
    try {
      const result = await request({ action: 'list' });
      if (!mounted.current) return;
      setProfiles(sortProfiles(result.profiles)); setLoadState('ready');
    } catch (failure) {
      if (!mounted.current) return;
      setLoadState('failed'); setError(failure.message);
    }
  }, [request]);
  useEffect(() => { load(); }, [load]);

  const active = profiles.find(profile => profile.id === activeProfileId) || null;
  // Tell the page when the active profile disappears or changes version.
  useEffect(() => {
    if (loadState === 'ready' && activeProfileId && !active) onActiveProfileChange?.(null);
  }, [active, activeProfileId, loadState, onActiveProfileChange]);

  const choose = event => {
    const profile = profiles.find(item => item.id === event.target.value) || null;
    if (!profile) { onActiveProfileChange?.(null); setStatus('No client profile selected. The invoice is unchanged.'); return; }
    const { invoice: next, changes } = applyClientProfile(invoice, profile, active);
    onApply(next);
    onActiveProfileChange?.(profile);
    setStatus(summarizeApplied(profile, changes));
  };

  const save = async (profileInput, existing) => {
    const profileId = existing?.id || newProfileId();
    if (!profileId) { setError('This browser cannot create profile identifiers.'); return; }
    setBusy(true); setError('');
    try {
      const { profile } = await request({ action: 'save', profileId, expectedVersion: existing?.version || 0, profile: profileInput });
      if (!mounted.current) return;
      setProfiles(items => sortProfiles([...items.filter(item => item.id !== profile.id), profile]));
      setEditor(null);
      if (existing && activeProfileId === profile.id) onActiveProfileChange?.(profile);
      setStatus(existing ? `${profile.name} updated. Choose it again to apply the changes to this invoice.` : `${profile.name} saved to your client profiles.`);
      manageRef.current?.focus();
    } catch (failure) {
      if (mounted.current) setError(failure.message);
    } finally { if (mounted.current) setBusy(false); }
  };

  const remove = async profile => {
    setBusy(true); setError('');
    try {
      await request({ action: 'delete', profileId: profile.id, expectedVersion: profile.version });
      if (!mounted.current) return;
      setProfiles(items => items.filter(item => item.id !== profile.id));
      setConfirmDelete(null);
      if (activeProfileId === profile.id) onActiveProfileChange?.(null);
      setStatus(`${profile.name} deleted. Invoices that used it are unchanged.`);
      manageRef.current?.focus();
    } catch (failure) {
      if (mounted.current) setError(failure.message);
    } finally { if (mounted.current) setBusy(false); }
  };

  const editorFor = (mode, profile = null) => setEditor({ mode, profile,
    initial: profile ? Object.fromEntries(PROFILE_INPUT_FIELDS.map(key => [key, profile[key]]))
      : mode === 'from-invoice' ? clientProfileInputFromInvoice(invoice) : emptyClientProfileInput() });

  return <div className="invoice-client-profiles invoice-no-print" data-invoice-client-profiles="">
    <div className="invoice-client-picker">
      <label className="invoice-field" htmlFor={`${id}-select`}><span>Client profile</span>
        <select id={`${id}-select`} value={active?.id || ''} onChange={choose}
          disabled={locked || loadState !== 'ready' || busy} aria-describedby={`${id}-status`}>
          <option value="">{loadState === 'loading' ? 'Loading profiles…' : profiles.length ? 'Choose a client…' : 'No saved clients yet'}</option>
          {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name} · {describeClientRate(profile)}</option>)}
        </select></label>
      <button ref={manageRef} type="button" className="invoice-client-manage" aria-expanded={managing}
        aria-controls={`${id}-manager`} onClick={() => setManaging(value => !value)}>{managing ? 'Done' : 'Manage profiles'}</button>
    </div>
    <p id={`${id}-status`} className="invoice-help" role="status">{status}</p>
    {error && <div className="invoice-error" role="alert"><p>{error}</p>
      {loadState === 'failed' && <button type="button" onClick={load}>Retry</button>}</div>}
    {managing && <section id={`${id}-manager`} className="invoice-client-manager" aria-label="Client profiles">
      {!editor && <>
        {profiles.length ? <ul className="invoice-client-list">{profiles.map(profile => <li key={profile.id}>
          <div><strong>{profile.name}</strong><small>{describeClientRate(profile)}{profile.paymentTermsDays !== null ? ` · net ${profile.paymentTermsDays}` : ''}{profile.gst || profile.pst ? ` · ${[profile.gst && 'GST', profile.pst && 'PST'].filter(Boolean).join(' + ')}` : ''}</small></div>
          {confirmDelete === profile.id ? <div className="invoice-client-confirm" role="group" aria-label={`Delete ${profile.name}`}>
            <p>Delete {profile.name}? Invoices that used it are unchanged.</p>
            <div className="invoice-client-actions">
              <button type="button" onClick={() => setConfirmDelete(null)} disabled={busy} autoFocus>Cancel</button>
              <button type="button" className="invoice-remove-item" onClick={() => remove(profile)} disabled={busy}>Delete profile</button>
            </div></div>
            : <div className="invoice-client-actions">
              <button type="button" onClick={() => editorFor('edit', profile)} disabled={busy} aria-label={`Edit ${profile.name}`}>Edit</button>
              <button type="button" onClick={() => setConfirmDelete(profile.id)} disabled={busy} aria-label={`Delete ${profile.name}`}>Delete</button>
            </div>}
        </li>)}</ul> : loadState === 'ready' && <p className="invoice-help">No saved clients yet. Create one, or save the client on this invoice.</p>}
        <div className="invoice-client-actions">
          <button type="button" onClick={() => editorFor('new')} disabled={busy || loadState !== 'ready'}>New client profile</button>
          <button type="button" onClick={() => editorFor('from-invoice')} disabled={busy || loadState !== 'ready' || !invoice.clientName?.trim()}>Save this invoice's client</button>
        </div>
      </>}
      {editor && <ProfileEditor key={editor.profile?.id || editor.mode} initial={editor.initial} busy={busy}
        title={editor.profile ? `Edit ${editor.profile.name}` : editor.mode === 'from-invoice' ? 'Save this client as a profile' : 'New client profile'}
        submitLabel={editor.profile ? 'Save changes' : 'Save profile'}
        onCancel={() => { setEditor(null); setError(''); manageRef.current?.focus(); }}
        onSubmit={profile => save(profile, editor.profile)} />}
    </section>}
  </div>;
}
