import React from 'react';
import { getRecallNotes, previewRecall, MAX_RECALL_CHARS } from './metabloomRecallSearch';
import './MetabloomRecall.css';

function RecallSearch({ notes, onJump }) {
  const [selected, setSelected] = React.useState(new Set());
  const [query, setQuery] = React.useState('');
  const [limit, setLimit] = React.useState(2);
  const search = React.useRef(null);
  const chosen = notes.filter(note => selected.has(note.id));
  const result = previewRecall(chosen, query, limit);
  const all = chosen.length === notes.length;

  // Make room for results below the keyboard. Leave focus and the surrounding
  // transcript alone, especially when someone is changing individual choices.
  React.useLayoutEffect(() => {
    const input = search.current;
    if (!input || input !== document.activeElement || !result.quotes.length) return;
    const content = input.closest('.metabloom-reactions__content');
    if (content) content.scrollTop += Math.max(0, input.getBoundingClientRect().top - content.getBoundingClientRect().top - 44);
  }, [result.quotes.length]);

  if (!notes.length) return <p>No messages you typed in this chat are available to search.</p>;

  const toggleNote = id => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  return <>
    <p>Search runs on this device. Nothing goes to the model. Close Recall to clear your search.</p>
    <div className="metabloom-recall__selection">
      <button type="button" onClick={() => setSelected(new Set(all ? [] : notes.map(note => note.id)))}>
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
        onChange={event => { setQuery(event.target.value); setLimit(2); }} />
    </label>
    <div role="status">
      {query.trim() && result.status === 'none' && 'Select at least one message to search.'}
      {query.trim() && result.status === 'weak' && 'Try two different keywords from the original message.'}
      {result.status === 'too-long' && 'The matches are too long to show together. Narrow your search.'}
      {result.status === 'widen' && 'Several messages could match. Try more specific words.'}
      {result.status === 'preview' && (result.quotes.length === 1 ? '1 match' : result.quotes.length + ' matches')}
    </div>
    {result.status === 'widen' && limit === 2 && chosen.length > 2 &&
      <button type="button" onClick={() => setLimit(3)}>Check up to 3 matches</button>}
    {result.quotes.map(note => <div key={note.id} className="metabloom-recall__result">
      <blockquote dir="auto">{note.text}</blockquote>
      <button type="button" onClick={() => onJump(note)}>Go to message {note.position}</button>
    </div>)}
    {result.status === 'preview' && <details>
      <summary>How these matches were chosen</summary>
      <p>Recall looks for the same words. These messages account for {(100 * result.mass).toFixed(1)}% of
        the search weight across your selection. This measures word overlap. It cannot tell which message is correct.</p>
    </details>}
  </>;
}

export default function MetabloomRecall({ messages, onJump }) {
  // Orb publishes a fresh array on every transcript change. Never carry a
  // selection across revisions, even when an old message ID is reused.
  const [openedFor, setOpenedFor] = React.useState(null);
  const expanded = openedFor === messages;
  const panelId = React.useId();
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
      <span><strong>Recall</strong><span>Find your earlier messages in this chat</span></span>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
        <path d={expanded ? 'm4 10 4-4 4 4' : 'm4 6 4 4 4-4'} stroke="currentColor" strokeWidth="1.5"
          strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
    {expanded && <section id={panelId} className="metabloom-recall" aria-label="Recall preview">
      <RecallSearch notes={getRecallNotes(messages)} onJump={onJump} />
    </section>}
  </>;
}
