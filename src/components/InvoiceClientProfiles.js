import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { requestInvoiceClients } from '../utils/invoiceClientsApiClient';
import { applyClientProfile, clientProfileInputFromInvoice, emptyClientProfileInput, parseClientProfileInput,
  CLIENT_RATE_UNITS, MAX_PAYMENT_TERMS_DAYS, PROFILE_INPUT_FIELDS, sortProfiles } from '../utils/invoiceClientProfiles';
import { formatInvoiceMoney, parseInvoiceDecimal } from '../utils/invoice';

// Client profiles, saved to the signed-in account. The Bill to section keeps
// one compact row (picker + Manage); saving, replacing and deleting happen in
// a modal dialog so the invoice form never jumps. Invoices stay in the browser.
const newProfileId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : null);
const sameName = (a, b) => a.trim().localeCompare(b.trim(), 'en', { sensitivity: 'base' }) === 0;

export const describeClientRate = profile => {
  if (!profile.rate) return `${profile.currency} · no rate set`;
  let amount = `${profile.currency} ${profile.rate}`;
  try { amount = formatInvoiceMoney(Number(parseInvoiceDecimal(profile.rate, 2)), profile.currency); } catch { /* shown as typed */ }
  return `${amount} / ${profile.rateUnit}`;
};

export const describeClientTerms = profile => [describeClientRate(profile),
  profile.paymentTermsDays !== null && `net ${profile.paymentTermsDays}`,
  (profile.gst || profile.pst) && [profile.gst && 'GST', profile.pst && 'PST'].filter(Boolean).join(' + ')]
  .filter(Boolean).join(' · ');

const summarizeApplied = (profile, changes, invoice) => {
  const parts = [];
  if (changes.lines) parts.push(`${profile.rate ? describeClientRate(profile) : 'rate cleared'} on ${changes.lines} ${changes.lines === 1 ? 'line' : 'lines'}`);
  if (changes.dueDate) parts.push(`due ${invoice.dueDate}`);
  if (changes.currency) parts.push(profile.currency);
  if (changes.notes) parts.push('notes');
  return `${profile.name} applied${parts.length ? `: ${parts.join(' · ')}` : ''}.`;
};

function ProfileEditor({ initial, profile, title, busy, onSubmit, onCancel, onDelete }) {
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const [termsText, setTermsText] = useState(initial.paymentTermsDays === null ? '' : String(initial.paymentTermsDays));
  const [errors, setErrors] = useState([]);
  const [confirming, setConfirming] = useState(false);
  const firstRef = useRef(null);
  useEffect(() => { firstRef.current?.focus({ preventScroll: true }); }, []);
  const set = key => event => setDraft(value => ({ ...value, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = event => {
    // React bubbles submit through portals: never let it reach the invoice
    // form, whose submit handler prints the invoice.
    event.preventDefault(); event.stopPropagation();
    const terms = termsText.trim();
    const paymentTermsDays = terms === '' ? null : /^\d+$/.test(terms) ? Number(terms) : NaN;
    const parsed = parseClientProfileInput({ ...draft, paymentTermsDays });
    if (parsed.errors) { setErrors(parsed.errors); return; }
    setErrors([]);
    onSubmit(parsed.profile);
  };
  const field = (key, label, props = {}) => <label className={`invoice-field${props.wide ? ' invoice-client-wide' : ''}`} htmlFor={`${id}-${key}`}>
    <span>{label}</span>
    {props.multiline ? <textarea id={`${id}-${key}`} rows={props.rows || 2} value={draft[key]} onChange={set(key)} maxLength={props.maxLength} />
      : <input id={`${id}-${key}`} ref={props.inputRef} type={props.type || 'text'} value={draft[key]} onChange={set(key)}
        maxLength={props.maxLength} inputMode={props.inputMode} placeholder={props.placeholder} autoComplete="off" />}</label>;
  return <form className="invoice-client-editor" onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
    <div className="invoice-client-editor-body">
      <h3 id={`${id}-title`}>{title}</h3>
      {errors.length > 0 && <ul className="invoice-client-error" role="alert">{errors.map(error => <li key={error}>{error}</li>)}</ul>}
      <fieldset className="invoice-client-group"><legend>Client details</legend>
        {field('name', 'Client name', { maxLength: 120, inputRef: firstRef, wide: true })}
        {field('contactName', 'Contact', { maxLength: 120 })}
        {field('phone', 'Phone', { type: 'tel', maxLength: 60 })}
        {field('email', 'Email', { type: 'email', maxLength: 160, wide: true })}
        {field('address', 'Address', { multiline: true, maxLength: 400, wide: true })}
      </fieldset>
      <fieldset className="invoice-client-group invoice-client-terms"><legend>Your terms</legend>
        <div className="invoice-client-rate">
          {field('rate', 'Your rate', { inputMode: 'decimal', maxLength: 24, placeholder: '0.00' })}
          <label className="invoice-field" htmlFor={`${id}-unit`}><span>Per</span>
            <select id={`${id}-unit`} value={draft.rateUnit} onChange={set('rateUnit')}>
              {CLIENT_RATE_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}</select></label>
          <label className="invoice-field" htmlFor={`${id}-currency`}><span>Currency</span>
            <select id={`${id}-currency`} value={draft.currency} onChange={set('currency')}>
              <option value="CAD">CAD</option><option value="USD">USD</option></select></label>
        </div>
        <div className="invoice-field"><span><label htmlFor={`${id}-terms`}>Terms (days)</label></span>
          <input id={`${id}-terms`} inputMode="numeric" value={termsText} maxLength={3} placeholder="None"
            onChange={event => setTermsText(event.target.value)} aria-describedby={`${id}-terms-help`} />
          <small id={`${id}-terms-help`} className="invoice-help">Sets the due date (0–{MAX_PAYMENT_TERMS_DAYS} days after the invoice date).</small></div>
        <div className="invoice-field"><span id={`${id}-tax`}>Taxes</span>
          <div className="invoice-item-taxes" role="group" aria-labelledby={`${id}-tax`}>
            <label><input type="checkbox" checked={draft.gst} onChange={set('gst')} />GST</label>
            <label><input type="checkbox" checked={draft.pst} onChange={set('pst')} />PST</label>
          </div></div>
      </fieldset>
      <details className="invoice-client-group invoice-client-defaults" open={Boolean(initial.defaultDescription || initial.invoiceNotes) || undefined}>
        <summary>Line description &amp; notes</summary>
        {field('defaultDescription', 'Default line description', { multiline: true, maxLength: 500, wide: true })}
        {field('invoiceNotes', 'Invoice notes', { multiline: true, maxLength: 1500, wide: true })}
      </details>
    </div>
    <div className="invoice-client-editor-footer">
      {confirming ? <div className="invoice-client-confirm" role="group" aria-label={`Delete ${profile.name}`}>
        <p>Delete {profile.name}? Invoices that used it are unchanged.</p>
        <button type="button" onClick={() => setConfirming(false)} disabled={busy} autoFocus>Keep</button>
        <button type="button" className="invoice-client-danger" onClick={() => onDelete(profile)} disabled={busy}>Delete profile</button>
      </div> : <>
        {profile && <button type="button" className="invoice-client-danger invoice-client-quiet" onClick={() => setConfirming(true)}
          disabled={busy} aria-label={`Delete ${profile.name}`}>Delete</button>}
        <span className="invoice-client-spacer" />
        <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="invoice-primary" disabled={busy}>{busy ? 'Saving…' : profile ? 'Save changes' : 'Save profile'}</button>
      </>}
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
  const [open, setOpen] = useState(false);
  const [editor, setEditor] = useState(null); // { mode: 'new' | 'from-invoice' | 'edit', profile?, initial }
  const [dialogStatus, setDialogStatus] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [busy, setBusy] = useState(false);
  const [host, setHost] = useState(null);
  const mounted = useRef(true);
  const rootRef = useRef(null);
  const dialogRef = useRef(null);
  const manageRef = useRef(null);
  const listRef = useRef(null);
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
  // Tell the page when the active profile disappears.
  useEffect(() => {
    if (loadState === 'ready' && activeProfileId && !active) onActiveProfileChange?.(null);
  }, [active, activeProfileId, loadState, onActiveProfileChange]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [open]);

  const apply = (profile, previous) => {
    const { invoice: next, changes } = applyClientProfile(invoice, profile, previous);
    onApply(next);
    onActiveProfileChange?.(profile);
    setStatus(summarizeApplied(profile, changes, next));
  };
  const choose = event => {
    const profile = profiles.find(item => item.id === event.target.value) || null;
    if (!profile) {
      // No client: Bill to empties. Lines and totals stay as they are.
      onActiveProfileChange?.(null);
      if (invoice.clientName || invoice.clientAddress) onApply({ ...invoice, clientName: '', clientAddress: '' });
      setStatus('Client cleared. Choose a profile or enter the client’s details.');
      return;
    }
    apply(profile, active);
  };

  const editorFor = (mode, profile = null) => {
    setDialogStatus(''); setDialogError('');
    setEditor({ mode, profile,
      initial: profile ? Object.fromEntries(PROFILE_INPUT_FIELDS.map(key => [key, profile[key]]))
        : mode === 'from-invoice' ? clientProfileInputFromInvoice(invoice) : emptyClientProfileInput() });
  };
  const openManager = mode => {
    setDialogStatus(''); setDialogError('');
    if (mode) editorFor(mode); else setEditor(null);
    // The dialog lives at the page root, outside the invoice form and its
    // fieldsets, so it keeps the page's glass tokens without nesting forms.
    setHost(rootRef.current?.closest('.invoice-page') || document.body);
    setOpen(true);
  };
  const closeManager = () => {
    setOpen(false); setEditor(null);
    // Return focus to the control that opened the dialog.
    requestAnimationFrame(() => manageRef.current?.focus({ preventScroll: true }));
  };
  const backToList = () => {
    setEditor(null); setDialogError('');
    requestAnimationFrame(() => listRef.current?.querySelector('button')?.focus({ preventScroll: true }));
  };

  const save = async (profileInput, current) => {
    const existing = current.profile;
    const profileId = existing?.id || newProfileId();
    if (!profileId) { setDialogError('This browser cannot create profile identifiers.'); return; }
    setBusy(true); setDialogError('');
    try {
      const { profile } = await request({ action: 'save', profileId, expectedVersion: existing?.version || 0, profile: profileInput });
      if (!mounted.current) return;
      setProfiles(items => sortProfiles([...items.filter(item => item.id !== profile.id), profile]));
      setEditor(null);
      if (existing && activeProfileId === profile.id) {
        // Editing the client on this invoice updates the lines it priced.
        apply(profile, existing);
        setDialogStatus(`${profile.name} saved and re-applied to this invoice.`);
      } else if (current.mode === 'from-invoice') {
        onActiveProfileChange?.(profile);
        setStatus(`${profile.name} saved as a client profile.`);
        setDialogStatus(`${profile.name} saved. It is now this invoice’s client profile.`);
      } else {
        setDialogStatus(`${profile.name} saved.`);
      }
      requestAnimationFrame(() => listRef.current?.querySelector(`[data-profile-id="${profile.id}"]`)?.focus({ preventScroll: true }));
    } catch (failure) {
      if (mounted.current) setDialogError(failure.message);
    } finally { if (mounted.current) setBusy(false); }
  };

  const remove = async profile => {
    setBusy(true); setDialogError('');
    try {
      await request({ action: 'delete', profileId: profile.id, expectedVersion: profile.version });
      if (!mounted.current) return;
      setProfiles(items => items.filter(item => item.id !== profile.id));
      setEditor(null);
      if (activeProfileId === profile.id) { onActiveProfileChange?.(null); setStatus(''); }
      setDialogStatus(`${profile.name} deleted. Invoices that used it are unchanged.`);
      requestAnimationFrame(() => listRef.current?.querySelector('button')?.focus({ preventScroll: true }));
    } catch (failure) {
      if (mounted.current) setDialogError(failure.message);
    } finally { if (mounted.current) setBusy(false); }
  };

  const clientName = invoice.clientName?.trim() || '';
  const canSaveClient = loadState === 'ready' && !locked && clientName && !profiles.some(profile => sameName(profile.name, clientName));
  const ready = loadState === 'ready';

  return <div ref={rootRef} className="invoice-client-profiles invoice-no-print" data-invoice-client-profiles="">
    <div className="invoice-client-picker">
      <label className="invoice-field" htmlFor={`${id}-select`}><span>Client profile</span>
        <select id={`${id}-select`} value={active?.id || ''} onChange={choose}
          disabled={locked || !ready || busy} aria-describedby={`${id}-status`}>
          <option value="">{loadState === 'loading' ? 'Loading profiles…' : profiles.length ? 'Choose a client…' : 'No saved clients yet'}</option>
          {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name} · {describeClientRate(profile)}</option>)}
        </select></label>
      <button ref={manageRef} type="button" className="invoice-client-manage" aria-haspopup="dialog"
        onClick={() => openManager()} disabled={locked || !ready}>Manage</button>
    </div>
    <p id={`${id}-status`} className="invoice-client-status" role="status">{status}</p>
    {canSaveClient && <button type="button" className="invoice-client-link" onClick={() => openManager('from-invoice')}>
      Save “{clientName}” as a client profile</button>}
    {error && <div className="invoice-client-error invoice-client-load-error" role="alert"><p>{error}</p>
      {loadState === 'failed' && <button type="button" onClick={load}>Retry</button>}</div>}

    {open && host && createPortal(<dialog ref={dialogRef} className="invoice-client-dialog invoice-no-print" aria-labelledby={`${id}-dialog-title`}
      data-view={editor ? 'editor' : 'list'} onCancel={event => { event.preventDefault(); if (!busy) closeManager(); }}>
      <header className="invoice-client-dialog-header">
        <div><h2 id={`${id}-dialog-title`}>Client profiles</h2>
          <p>Saved to your account, on every device. Keep bank details out.</p></div>
        <button type="button" className="invoice-client-close" onClick={closeManager} disabled={busy} aria-label="Close client profiles">
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>
      </header>
      <p className="invoice-client-status invoice-client-dialog-status" role="status">{dialogStatus}</p>
      {dialogError && <p className="invoice-client-error invoice-client-dialog-error" role="alert">{dialogError}</p>}
      <div className="invoice-client-dialog-body">
        <section className="invoice-client-index" aria-label="Saved clients">
          <button type="button" className="invoice-add-item invoice-client-new" onClick={() => editorFor('new')} disabled={busy}>+ New client</button>
          {profiles.length ? <ul ref={listRef} className="invoice-client-list">{profiles.map(profile => <li key={profile.id}>
            <button type="button" data-profile-id={profile.id} onClick={() => editorFor('edit', profile)} disabled={busy}
              aria-current={editor?.profile?.id === profile.id ? 'true' : undefined} aria-label={`Edit ${profile.name}`}>
              {profile.id === activeProfileId && <em>On this invoice</em>}<strong>{profile.name}</strong>
              <small>{describeClientTerms(profile)}</small></button>
          </li>)}</ul> : <p ref={listRef} className="invoice-help invoice-client-empty">No saved clients yet.</p>}
        </section>
        <section className="invoice-client-pane" aria-label={editor ? 'Client profile' : 'Getting started'}>
          {editor ? <>
            <button type="button" className="invoice-client-back invoice-client-quiet" onClick={backToList} disabled={busy}>‹ All clients</button>
            <ProfileEditor key={editor.profile?.id || editor.mode} initial={editor.initial} profile={editor.profile} busy={busy}
              title={editor.profile ? editor.profile.name : editor.mode === 'from-invoice' ? 'Save this invoice’s client' : 'New client'}
              onCancel={backToList} onSubmit={profile => save(profile, editor)} onDelete={remove} />
          </> : <div className="invoice-client-placeholder">
            <p>Choose a client to edit their details and your rate, or add a new one.</p>
            {clientName && !profiles.some(profile => sameName(profile.name, clientName)) &&
              <button type="button" onClick={() => editorFor('from-invoice')} disabled={busy}>Save “{clientName}” from this invoice</button>}
          </div>}
        </section>
      </div>
    </dialog>, host)}
  </div>;
}
