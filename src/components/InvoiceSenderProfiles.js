import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { requestInvoiceSenders } from '../utils/invoiceSendersApiClient';
import { applySenderProfile, emptySenderProfileInput, parseSenderProfileInput, senderProfileInputFromInvoice,
  SENDER_INPUT_FIELDS, sortSenderProfiles } from '../utils/invoiceSenderProfiles';

// Sender profiles ("From your studio"), saved to the signed-in account. Same
// layout and dialog rules as client profiles (and the same styles): one compact
// picker row, management in a modal dialog portalled outside the invoice form.
const newProfileId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : null);
const sameName = (a, b) => a.trim().localeCompare(b.trim(), 'en', { sensitivity: 'base' }) === 0;
export const describeSender = profile => [profile.companyName, profile.email,
  (profile.gstRate || profile.pstRate) && [profile.gstRate && `GST ${profile.gstRate}%`, profile.pstRate && `PST ${profile.pstRate}%`].filter(Boolean).join(' · ')]
  .filter(Boolean).join(' · ');

function SenderEditor({ initial, profile, title, busy, onSubmit, onCancel, onDelete }) {
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState([]);
  const [confirming, setConfirming] = useState(false);
  const firstRef = useRef(null);
  useEffect(() => { firstRef.current?.focus({ preventScroll: true }); }, []);
  const set = key => event => setDraft(value => ({ ...value, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }));
  const submit = event => {
    // Never let submit bubble (through the portal) to the invoice form, which prints.
    event.preventDefault(); event.stopPropagation();
    const parsed = parseSenderProfileInput(draft);
    if (parsed.errors) { setErrors(parsed.errors); return; }
    setErrors([]); onSubmit(parsed.profile);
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
      <fieldset className="invoice-client-group"><legend>Sender details</legend>
        {field('label', 'Profile name', { maxLength: 80, inputRef: firstRef, wide: true, placeholder: 'e.g. My studio' })}
        {field('companyName', 'Company name', { maxLength: 120, wide: true })}
        {field('email', 'Email', { type: 'email', maxLength: 160 })}
        {field('phone', 'Phone', { type: 'tel', maxLength: 60 })}
        {field('website', 'Website', { maxLength: 160, wide: true })}
        {field('address', 'Address', { multiline: true, maxLength: 400, wide: true })}
        {field('businessNumber', 'Business number', { maxLength: 80 })}
        {field('taxNumber', 'Tax registration number', { maxLength: 80 })}
      </fieldset>
      <fieldset className="invoice-client-group invoice-client-terms"><legend>Defaults</legend>
        <div className="invoice-client-rate">
          {field('gstRate', 'GST %', { inputMode: 'decimal', maxLength: 24, placeholder: 'e.g. 5' })}
          {field('pstRate', 'PST %', { inputMode: 'decimal', maxLength: 24, placeholder: 'e.g. 7' })}
          <label className="invoice-field" htmlFor={`${id}-currency`}><span>Currency</span>
            <select id={`${id}-currency`} value={draft.currency} onChange={set('currency')}>
              <option value="CAD">CAD</option><option value="USD">USD</option></select></label>
        </div>
        <label className="invoice-field"><span>Default sender</span>
          <span className="invoice-item-taxes"><label><input type="checkbox" checked={draft.isDefault} onChange={set('isDefault')} />
            New invoices start from this sender</label></span></label>
      </fieldset>
      <details className="invoice-client-group invoice-client-defaults" open={Boolean(initial.invoiceNotes) || undefined}>
        <summary>Payment notes</summary>
        {field('invoiceNotes', 'Invoice notes', { multiline: true, maxLength: 1500, wide: true })}
        <small className="invoice-help">Saved to your account and visible to Metabloom when it prepares invoices. Avoid full account numbers.</small>
      </details>
    </div>
    <div className="invoice-client-editor-footer">
      {confirming ? <div className="invoice-client-confirm" role="group" aria-label={`Delete ${profile.label}`}>
        <p>Delete {profile.label}? Invoices that used it are unchanged.</p>
        <button type="button" onClick={() => setConfirming(false)} disabled={busy} autoFocus>Keep</button>
        <button type="button" className="invoice-client-danger" onClick={() => onDelete(profile)} disabled={busy}>Delete profile</button>
      </div> : <>
        {profile && <button type="button" className="invoice-client-danger invoice-client-quiet" onClick={() => setConfirming(true)}
          disabled={busy} aria-label={`Delete ${profile.label}`}>Delete</button>}
        <span className="invoice-client-spacer" />
        <button type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="invoice-primary" disabled={busy}>{busy ? 'Saving…' : profile ? 'Save changes' : 'Save profile'}</button>
      </>}
    </div>
  </form>;
}

export default function InvoiceSenderProfiles({ invoice, locked = false, activeProfileId, onActiveProfileChange, onApply,
  request = requestInvoiceSenders }) {
  const id = useId();
  const [profiles, setProfiles] = useState([]);
  const [loadState, setLoadState] = useState('loading');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);
  const [editor, setEditor] = useState(null);
  const [dialogStatus, setDialogStatus] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [busy, setBusy] = useState(false);
  const [host, setHost] = useState(null);
  const mounted = useRef(true);
  const rootRef = useRef(null), dialogRef = useRef(null), manageRef = useRef(null), listRef = useRef(null);
  useEffect(() => () => { mounted.current = false; }, []);

  const load = useCallback(async () => {
    setLoadState('loading'); setError('');
    try {
      const result = await request({ action: 'list' });
      if (!mounted.current) return;
      setProfiles(sortSenderProfiles(result.profiles)); setLoadState('ready');
    } catch (failure) {
      if (!mounted.current) return;
      setLoadState('failed'); setError(failure.message);
    }
  }, [request]);
  useEffect(() => { load(); }, [load]);

  // The profile on this invoice: the chosen one, else the one whose company
  // name already matches what the invoice says.
  const active = profiles.find(profile => profile.id === activeProfileId)
    || (!activeProfileId && profiles.find(profile => invoice.companyName && sameName(profile.companyName, invoice.companyName))) || null;
  useEffect(() => {
    if (loadState === 'ready' && activeProfileId && !profiles.some(profile => profile.id === activeProfileId)) onActiveProfileChange?.(null);
  }, [activeProfileId, loadState, onActiveProfileChange, profiles]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return undefined;
    if (!dialog.open) dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [open]);

  const apply = (profile, previous) => {
    const { invoice: next, changed } = applySenderProfile(invoice, profile, previous);
    onApply(next);
    onActiveProfileChange?.(profile);
    setStatus(`${profile.label} applied${changed.length ? '' : ' (no changes)'}.`);
  };
  const choose = event => {
    const profile = profiles.find(item => item.id === event.target.value) || null;
    if (!profile) { onActiveProfileChange?.(null); setStatus('Sender profile cleared. Your sender details are unchanged.'); return; }
    apply(profile, active);
  };
  const editorFor = (mode, profile = null) => {
    setDialogStatus(''); setDialogError('');
    setEditor({ mode, profile, initial: profile ? Object.fromEntries(SENDER_INPUT_FIELDS.map(key => [key, profile[key]]))
      : mode === 'from-invoice' ? { ...senderProfileInputFromInvoice(invoice), isDefault: !profiles.length } : { ...emptySenderProfileInput(), isDefault: !profiles.length } });
  };
  const openManager = mode => {
    setDialogStatus(''); setDialogError('');
    if (mode) editorFor(mode); else setEditor(null);
    setHost(rootRef.current?.closest('.invoice-page') || document.body);
    setOpen(true);
  };
  const closeManager = () => {
    setOpen(false); setEditor(null);
    requestAnimationFrame(() => manageRef.current?.focus({ preventScroll: true }));
  };
  const backToList = () => {
    setEditor(null); setDialogError('');
    requestAnimationFrame(() => listRef.current?.querySelector('button')?.focus({ preventScroll: true }));
  };
  const save = async (input, current) => {
    const existing = current.profile;
    const profileId = existing?.id || newProfileId();
    if (!profileId) { setDialogError('This browser cannot create profile identifiers.'); return; }
    setBusy(true); setDialogError('');
    try {
      const { profile } = await request({ action: 'save', profileId, expectedVersion: existing?.version || 0, profile: input });
      if (!mounted.current) return;
      // Saving a default changes the other profiles' default flag, so reload.
      if (profile.isDefault) await load();
      else setProfiles(items => sortSenderProfiles([...items.filter(item => item.id !== profile.id), profile]));
      if (!mounted.current) return;
      setEditor(null);
      if (existing && active?.id === profile.id) { apply(profile, existing); setDialogStatus(`${profile.label} saved and re-applied to this invoice.`); }
      else if (current.mode === 'from-invoice') { onActiveProfileChange?.(profile); setDialogStatus(`${profile.label} saved. It is now this invoice’s sender.`); }
      else setDialogStatus(`${profile.label} saved.`);
    } catch (failure) { if (mounted.current) setDialogError(failure.message); }
    finally { if (mounted.current) setBusy(false); }
  };
  const remove = async profile => {
    setBusy(true); setDialogError('');
    try {
      await request({ action: 'delete', profileId: profile.id, expectedVersion: profile.version });
      if (!mounted.current) return;
      setProfiles(items => items.filter(item => item.id !== profile.id));
      setEditor(null);
      if (activeProfileId === profile.id) onActiveProfileChange?.(null);
      setDialogStatus(`${profile.label} deleted. Invoices that used it are unchanged.`);
    } catch (failure) { if (mounted.current) setDialogError(failure.message); }
    finally { if (mounted.current) setBusy(false); }
  };

  const companyName = invoice.companyName?.trim() || '';
  const ready = loadState === 'ready';
  const canSave = ready && !locked && companyName && !profiles.some(profile => sameName(profile.companyName, companyName));

  return <div ref={rootRef} className="invoice-client-profiles invoice-sender-profiles invoice-no-print" data-invoice-sender-profiles="">
    <div className="invoice-client-picker">
      <label className="invoice-field" htmlFor={`${id}-select`}><span>Sender profile</span>
        <select id={`${id}-select`} value={active?.id || ''} onChange={choose} disabled={locked || !ready || busy} aria-describedby={`${id}-status`}>
          <option value="">{loadState === 'loading' ? 'Loading profiles…' : profiles.length ? 'Choose a sender…' : 'No saved senders yet'}</option>
          {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.label}{profile.isDefault ? ' (default)' : ''}</option>)}
        </select></label>
      <button ref={manageRef} type="button" className="invoice-client-manage" aria-haspopup="dialog"
        onClick={() => openManager()} disabled={locked || !ready} aria-label="Manage sender profiles">Manage</button>
    </div>
    <p id={`${id}-status`} className="invoice-client-status" role="status">{status}</p>
    {canSave && <button type="button" className="invoice-client-link" onClick={() => openManager('from-invoice')}>
      Save “{companyName}” as a sender profile</button>}
    {error && <div className="invoice-client-error invoice-client-load-error" role="alert"><p>{error}</p>
      {loadState === 'failed' && <button type="button" onClick={load}>Retry</button>}</div>}

    {open && host && createPortal(<dialog ref={dialogRef} className="invoice-client-dialog invoice-no-print" aria-labelledby={`${id}-dialog-title`}
      data-view={editor ? 'editor' : 'list'} onCancel={event => { event.preventDefault(); if (!busy) closeManager(); }}>
      <header className="invoice-client-dialog-header">
        <div><h2 id={`${id}-dialog-title`}>Sender profiles</h2>
          <p>Who your invoices are from. Saved to your account; logos stay on this device.</p></div>
        <button type="button" className="invoice-client-close" onClick={closeManager} disabled={busy} aria-label="Close sender profiles">
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>
      </header>
      <p className="invoice-client-status invoice-client-dialog-status" role="status">{dialogStatus}</p>
      {dialogError && <p className="invoice-client-error invoice-client-dialog-error" role="alert">{dialogError}</p>}
      <div className="invoice-client-dialog-body">
        <section className="invoice-client-index" aria-label="Saved senders">
          <button type="button" className="invoice-add-item invoice-client-new" onClick={() => editorFor('new')} disabled={busy}>+ New sender</button>
          {profiles.length ? <ul ref={listRef} className="invoice-client-list">{profiles.map(profile => <li key={profile.id}>
            <button type="button" data-profile-id={profile.id} onClick={() => editorFor('edit', profile)} disabled={busy}
              aria-current={editor?.profile?.id === profile.id ? 'true' : undefined} aria-label={`Edit ${profile.label}`}>
              {profile.isDefault && <em>Default</em>}<strong>{profile.label}</strong><small>{describeSender(profile)}</small></button>
          </li>)}</ul> : <p ref={listRef} className="invoice-help invoice-client-empty">No saved senders yet.</p>}
        </section>
        <section className="invoice-client-pane" aria-label={editor ? 'Sender profile' : 'Getting started'}>
          {editor ? <>
            <button type="button" className="invoice-client-back invoice-client-quiet" onClick={backToList} disabled={busy}>‹ All senders</button>
            <SenderEditor key={editor.profile?.id || editor.mode} initial={editor.initial} profile={editor.profile} busy={busy}
              title={editor.profile ? editor.profile.label : editor.mode === 'from-invoice' ? 'Save this invoice’s sender' : 'New sender'}
              onCancel={backToList} onSubmit={input => save(input, editor)} onDelete={remove} />
          </> : <div className="invoice-client-placeholder">
            <p>Choose a sender to edit, or add a new one. Your default sender fills new invoices, including ones Metabloom prepares.</p>
            {canSave && <button type="button" onClick={() => editorFor('from-invoice')} disabled={busy}>Save “{companyName}” from this invoice</button>}
          </div>}
        </section>
      </div>
    </dialog>, host)}
  </div>;
}
