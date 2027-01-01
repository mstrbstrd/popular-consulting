import React from 'react';
import { checkStatement, reflectOnSelection, MAX_RECALL_CHARS } from './metabloomRecallReflection';
import { exportRecallCheck } from './metabloomRecallCheck';

function summary(group) {
  const last = group.entries[group.entries.length - 1];
  if (group.conflict) return 'Conflicting statements';
  if (last.restored) return 'Returned to an earlier value';
  if (last.revised) return 'Explicit change';
  if (last.notes.length > 1) return 'Repeated';
  return group.field === 'preference' ? 'Preference' : 'Rule';
}

function StatementCheck({ check }) {
  const [draft, setDraft] = React.useState('');
  const outcome = checkStatement(check, draft);
  const [failed, setFailed] = React.useState(false);
  const data = exportRecallCheck(check);
  const download = () => {
    let url;
    try {
      url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'private.recall-check.json';
      link.click();
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      if (url) window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  return <div className="metabloom-recall__check">
    <label className="metabloom-recall__query">
      Compare a statement with message {check.note.position}
      <input autoComplete="off" spellCheck={false} maxLength={MAX_RECALL_CHARS} value={draft}
        placeholder="Type one statement in the same form" onChange={event => setDraft(event.target.value)} />
    </label>
    <p aria-live="polite">{draft.trim() && (outcome === 'match' ? 'Matches your check.'
      : outcome === 'conflict' ? 'Conflicts with your check.'
        : 'Cannot compare. Check the wording, subject and units.')}</p>
    <details>
      <summary>Save a regression check</summary>
      <small>Optional for developers. This file contains the subject and value below.
        Keep it private. It remains on your device after you close Recall.</small>
      <pre dir="ltr">{data}</pre>
      <button type="button" onClick={download}>Download check</button>
      {failed && <p role="alert">Could not prepare the download. You can copy the JSON above.</p>}
    </details>
  </div>;
}

export default function MetabloomRecallReview({ chosen, checks, onChecks, onJump }) {
  const groups = React.useMemo(() => reflectOnSelection(chosen), [chosen]);
  const [open, setOpen] = React.useState(false);
  const conflicts = groups.filter(group => group.conflict).length;
  if (!groups.length) return null;

  const toggle = (key, value, note) => {
    const next = new Map(checks);
    if (next.get(key)?.note === note) next.delete(key);
    else next.set(key, { key, value, note });
    onChecks(next);
  };
  return <div className="metabloom-recall__review">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? 'Hide' : 'Review'} patterns in this selection ({groups.length})
    </button>
    <small>
      {conflicts > 0 && <strong>{conflicts} {conflicts === 1 ? 'conflict' : 'conflicts'} to review. </strong>}
      {checks.size > 0 && <>{checks.size} active {checks.size === 1 ? 'check' : 'checks'}. </>}
    </small>
    {open && <>
      <p>Compare repeated statements and changes. Choose a source to check other messages against it.
        Checks clear when you change the selection or close Recall.</p>
      {groups.map(group => {
        const check = checks.get(group.key);
        return <details key={group.key} className="metabloom-recall__history">
          <summary><bdi>{group.title}</bdi><small>{summary(group)}
            {check && ' · Checking against message ' + check.note.position}</small></summary>
          <div className="metabloom-recall__timeline">
            {group.entries.map(entry => {
              const note = entry.notes[0];
              const active = check?.note === note;
              return <div key={note.id} className="metabloom-recall__entry">
                {entry.restored && <small>Same value as message {entry.restored}.</small>}
                {check && <small className="metabloom-recall__verdict">
                  {active ? 'Chosen for comparison' : (check.value === entry.value ? 'Matches' : 'Conflicts with') + ' message ' + check.note.position + '.'}
                </small>}
                <blockquote dir="auto">{note.text}</blockquote>
                <div className="metabloom-recall__sources">
                  {entry.notes.map(source => <button type="button" key={source.id}
                    aria-label={'Message ' + source.position + ', open original'}
                    onClick={() => onJump(source)}>Message {source.position}</button>)}
                  <button type="button" aria-pressed={active}
                    aria-label={(active ? 'Remove check' : 'Use as check') + ' for message ' + note.position}
                    onClick={() => toggle(group.key, entry.value, note)}>
                    {active ? 'Remove check' : 'Use as check'}
                  </button>
                </div>
              </div>;
            })}
          </div>
          {check && <StatementCheck key={check.note.id} check={check} />}
        </details>;
      })}
    </>}
  </div>;
}
