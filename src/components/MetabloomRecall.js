import React from 'react';
import { getRecallNotes, createRecallSearch, MAX_RECALL_CHARS } from './metabloomRecallSearch';
import './MetabloomRecall.css';

const comparison = { time: 'times', date: 'dates', amount: 'amounts', stance: 'positions', status: 'statuses' };
const connection = {
  reference: 'Same reference as message',
  return: 'May refer back to message',
  details: 'Shares details with message',
  revision: 'May revise message',
};

function RecallSearch({ notes, onJump }) {
  const [selected, setSelected] = React.useState(new Set());
  const [query, setQuery] = React.useState('');
  const [limit, setLimit] = React.useState(2);
  const [review, setReview] = React.useState(null);
  const search = React.useRef(null);
  const status = React.useRef(null);
  const previewId = React.useId();
  const chosen = React.useMemo(() => notes.filter(note => selected.has(note.id)), [notes, selected]);
  const find = React.useMemo(() => createRecallSearch(chosen), [chosen]);
  const result = find(query, limit);
  const lastQuote = result.quotes[result.quotes.length - 1];
  const remaining = chosen.filter(note => !result.quotes.includes(note));
  const possible = remaining.filter(note => result.unresolved?.includes(note));
  const others = remaining.filter(note => !possible.includes(note));
  const all = chosen.length === notes.length;

  // Expanding removes the focused button. Continue at the result summary so
  // the next Tab reaches a source instead of leaving the panel.
  React.useLayoutEffect(() => {
    if (limit > 2) status.current?.focus();
  }, [limit]);

  // Make room for results below the keyboard. Leave focus and the surrounding
  // transcript alone, especially when someone is changing individual choices.
  React.useLayoutEffect(() => {
    const input = search.current;
    if (!input || input !== document.activeElement || !result.quotes.length) return;
    const content = input.closest('.metabloom-reactions__content');
    if (content) content.scrollTop += Math.max(0, input.getBoundingClientRect().top - content.getBoundingClientRect().top - 44);
  }, [result.quotes.length]);

  if (!notes.length) return <p>No messages you typed in this chat are available to search.</p>;

  const changeSelection = next => {
    setReview(null);
    setLimit(2);
    setSelected(next);
  };
  const toggleNote = id => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    changeSelection(next);
  };
  const reviewSources = (sources, kind) => {
    if (!query.trim() || !sources.length) return null;
    const expanded = review === kind;
    const tentative = kind === 'possible';
    const message = result.quotes.length || possible.length ? 'other message' : 'selected message';
    const noun = tentative ? 'possible correction' : message;
    return <>
      <button type="button" aria-expanded={expanded} onClick={() => setReview(expanded ? null : kind)}>
        {expanded ? 'Hide' : 'Review'} {sources.length} {noun}{sources.length === 1 ? '' : 's'}
      </button>
      {expanded && <div className="metabloom-recall__notes" role="group"
        aria-label={tentative ? 'Review possible corrections' : 'Review selected sources'}>
        {sources.map(note => <button type="button" className="metabloom-recall__source"
          key={note.id} onClick={() => onJump(note)}>
          <strong>Go to message {note.position}</strong>
          {tentative ? <span dir="auto">{note.text}</span> : <bdi>{note.text}</bdi>}
        </button>)}
      </div>}
    </>;
  };

  return <>
    <p>Recall searches on this device and sends nothing to the model. Close Recall to clear your search.</p>
    <div className="metabloom-recall__selection">
      <button type="button" onClick={() => changeSelection(new Set(all ? [] : notes.map(note => note.id)))}>
        {all ? 'Clear selection' : 'Select all'}
      </button>
      <span>{chosen.length} of {notes.length} selected</span>
    </div>
    <details>
      <summary>Choose individual messages</summary>
      <div className="metabloom-recall__notes">
        {notes.map(note => <label key={note.id}>
          <input type="checkbox" checked={selected.has(note.id)} onChange={() => toggleNote(note.id)} />
          <span><strong>Message {note.position}</strong> <bdi>{note.text}</bdi></span>
        </label>)}
      </div>
    </details>
    <label className="metabloom-recall__query">
      Search selected messages
      <input type="search" ref={search} autoComplete="off" spellCheck={false} maxLength={MAX_RECALL_CHARS}
        placeholder="Try two or more keywords" value={query}
        onChange={event => { setQuery(event.target.value); setLimit(2); setReview(null); }} />
    </label>
    <div role="status" ref={status} tabIndex={-1}>
      {query.trim() && result.status === 'none' && 'Select at least one message to search.'}
      {query.trim() && result.status === 'weak' && 'Try two different keywords from the original message.'}
      {result.status === 'too-long' && 'The matches are too long to show together. Narrow your search.'}
      {result.status === 'widen' && (result.nextLimit
        ? 'Expand the preview to see the related messages together.'
        : 'A short list could leave out useful context. Try more specific words.')}
      {result.status === 'preview' && <>
        {result.quotes.length === 1 ? '1 match' : result.quotes.length + ' matches · earliest first'}
        {result.changes.length > 0 && <p className="metabloom-recall__compare">
          <strong>Different {result.changes.map(field => comparison[field]).join(', ')} found.</strong>{' '}
          Check the originals before deciding which applies.
        </p>}
      </>}
      {possible.length > 0 && <p className="metabloom-recall__compare">
        <strong>{lastQuote && possible.some(note => note.position > lastQuote.position)
          ? 'This preview may be missing a later change.'
          : 'This preview may be incomplete.'}</strong>{' '}
        Check the possible {possible.length === 1 ? 'correction' : 'corrections'} below before relying on these results.
      </p>}
    </div>
    {result.status === 'widen' && result.nextLimit > limit &&
      <button type="button" onClick={() => { setLimit(result.nextLimit); setReview(null); }}>
        Check up to {result.nextLimit} matches
      </button>}
    {reviewSources(possible, 'possible')}
    {result.quotes.map((note, index) => {
      const link = result.links?.find(item => item.to === note.id);
      const earlier = link && result.quotes.find(item => item.id === link.from && item.position < note.position);
      const labelId = result.quotes.length > 1 ? previewId + '-' + note.position : undefined;
      return <div key={note.id} className="metabloom-recall__result">
        {labelId && <div id={labelId} className="metabloom-recall__label">
          <strong>
            {index === 0 ? 'Earlier message' : result.updates.includes(note.id) ? 'Possible update' : 'Later message'}
          </strong>
          {earlier && <span> {connection[link.reason]} {earlier.position}.</span>}
        </div>}
        <blockquote dir="auto">{note.text}</blockquote>
        <button type="button" aria-describedby={labelId} onClick={() => onJump(note)}>Go to message {note.position}</button>
      </div>;
    })}
    {reviewSources(others, 'other')}
    {result.status === 'preview' && <details>
      <summary>How these matches were chosen</summary>
      <p>Recall searches only your selected messages on this device. It checks keywords and common
        English alternatives, then uses details from matches, like names and reference numbers,
        to look for changes across topics. Uncertain corrections appear separately for review.
        Recall can miss changes or link unrelated messages. A later statement can still be wrong.</p>
    </details>}
  </>;
}

export default function MetabloomRecall({ messages, onJump }) {
  // Orb publishes a fresh array on every transcript change. Never carry a
  // selection across revisions, even when an old message ID is reused.
  const [openedFor, setOpenedFor] = React.useState(null);
  const expanded = openedFor === messages;
  const panelId = React.useId();
  const notes = React.useMemo(() => expanded ? getRecallNotes(messages) : [], [expanded, messages]);
  const trigger = React.useRef(null);
  React.useLayoutEffect(() => {
    if (!expanded) return;
    const content = trigger.current.closest('.metabloom-reactions__content');
    if (content) content.scrollTop += trigger.current.getBoundingClientRect().top - content.getBoundingClientRect().top;
  }, [expanded]);
  if (openedFor && !expanded) setOpenedFor(null);

  return <>
    <button type="button" ref={trigger} className="metabloom-reactions__saved-tool" aria-label="Recall"
      aria-expanded={expanded} aria-controls={expanded ? panelId : undefined}
      onClick={() => setOpenedFor(expanded ? null : messages)}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" focusable="false">
        <circle cx="10" cy="10" r="6.5" /><path d="m15 15 5.5 5.5M10 6.5V10l2.5 1.5" />
      </svg>
      <span><strong>Recall</strong><span>Find earlier messages and possible corrections</span></span>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
        <path d={expanded ? 'm4 10 4-4 4 4' : 'm4 6 4 4 4-4'} stroke="currentColor" strokeWidth="1.5"
          strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
    {expanded && <section id={panelId} className="metabloom-recall" aria-label="Recall preview">
      <RecallSearch notes={notes} onJump={onJump} />
    </section>}
  </>;
}
