import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import MetabloomRecall from './MetabloomRecall';
import { createRecallWorker } from './metabloomRecallWorker';

expect.extend(toHaveNoViolations);
jest.mock('./metabloomRecallWorker', () => ({ createRecallWorker: jest.fn() }));

const message = (id, content) => ({ id: 'user-' + id, role: 'user', source: 'interface', status: 'complete', content });
const messages = [
  message(1, 'Invoice 51 total CAD $90.'),
  { ...message(2, 'Invoice 51 total CAD $500.'), id: 'assistant-2', source: 'model', role: 'assistant' },
  message(3, 'Invoice 51 total 90 CAD.'),
  message(4, 'Invoice 51 total 100 CAD.'),
  message(5, 'I prefer CSV for reports.'),
];
const button = name => screen.getByRole('button', { name });
const click = name => fireEvent.click(button(name));
const type = (input, value) => fireEvent.change(input, { target: { value } });

function open(transcript = messages) {
  const onJump = jest.fn();
  const view = render(<MetabloomRecall messages={transcript} onJump={onJump} />);
  click('Recall');
  expect(screen.queryByRole('button', { name: /patterns/ })).toBeNull();
  click('Select all');
  click(/Review patterns/);
  return { ...view, onJump };
}

test('automatic review groups a repeat, preserves citations and waits for a choice on conflicts', async () => {
  const { onJump, container } = open();
  expect(screen.getByText('1 conflict to review.')).toBeVisible();
  fireEvent.click(screen.getByText('Invoice 51 · amount (CAD)'));
  expect(screen.getByText('Conflicting statements')).toBeVisible();
  expect(screen.queryByText(/500/)).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button', { name: /Remove check/ })).toBeNull();
  click('Message 3, open original');
  expect(onJump).toHaveBeenCalledWith({ id: 'user-3', text: messages[2].content, position: 3, after: 1 });
  click('Use as check for message 4');
  expect(screen.getByText('Conflicts with message 4.')).toBeVisible();
  const draft = screen.getByRole('textbox', { name: 'Compare a statement with message 4' });
  type(draft, 'Invoice 51 total CAD $90.');
  expect(screen.getByText('Conflicts with your check.')).toBeVisible();
  type(draft, 'Invoice 51 total 100 USD.');
  expect(screen.getByText(/^Cannot compare/)).toBeVisible();
  type(draft, 'Bill 51 total CAD 100.00');
  expect(screen.getByText('Matches your check.')).toBeVisible();
  expect(await axe(container)).toHaveNoViolations();
  expect(createRecallWorker).not.toHaveBeenCalled();
});

test('search shows checks on both matching and conflicting sources, even after hiding review', () => {
  open();
  fireEvent.click(screen.getByText('Invoice 51 · amount (CAD)'));
  click('Use as check for message 4');
  click(/Hide patterns/);
  const input = screen.getByRole('searchbox');
  type(input, 'invoice 51');
  click('Check up to 3 matches');
  expect(button('Go to message 1')).toHaveAccessibleDescription(/Conflicts with your check from message 4/);
  expect(button('Go to message 3')).toHaveAccessibleDescription(/Conflicts with your check from message 4/);
  expect(button('Go to message 4')).toHaveAccessibleDescription(/Matches your check from message 4/);
  click(/Review patterns/);
  fireEvent.click(screen.getByText('Invoice 51 · amount (CAD)'));
  click('Remove check for message 4');
  expect(screen.queryByText(/your check from message/)).toBeNull();
  expect(button('Go to message 1')).toBeVisible();
});

test('checks never survive a source change, close or transcript replacement with reused IDs', () => {
  const { rerender } = open();
  fireEvent.click(screen.getByText('Invoice 51 · amount (CAD)'));
  click('Use as check for message 4');
  type(screen.getByRole('textbox'), 'Private draft');
  fireEvent.click(screen.getByText('Choose individual messages'));
  fireEvent.click(screen.getByRole('checkbox', { name: /Message 4/ }));
  expect(screen.queryByDisplayValue('Private draft')).toBeNull();
  expect(screen.queryByText(/active check|conflict to review/)).toBeNull();
  expect(screen.queryByRole('button', { name: /message 4/i })).toBeNull();
  click('Recall');
  click('Recall');
  click('Select all');
  expect(screen.queryByText(/active check/)).toBeNull();
  click(/Review patterns/);
  fireEvent.click(screen.getByText('Preference · reports'));
  click('Use as check for message 5');
  rerender(<MetabloomRecall messages={[message(5, 'I prefer PDF for reports.')]} onJump={jest.fn()} />);
  click('Recall');
  click('Select all');
  expect(screen.queryByText(/active check|CSV/)).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('an explicit correction can become a check without changing chat, writing storage or calling a model', () => {
  const storage = jest.spyOn(Storage.prototype, 'setItem');
  try {
    const transcript = Object.freeze([Object.freeze(message(1, 'Calculate GST on each line.')),
      Object.freeze(message(2, 'Correction. Always calculate GST on the subtotal.'))]);
    open(transcript);
    fireEvent.click(screen.getByText('GST · calculation basis'));
    expect(screen.getByText('Explicit change')).toBeVisible();
    click('Use as check for message 2');
    type(screen.getByRole('textbox'), 'Calculate GST on each line.');
    expect(screen.getByText('Conflicts with your check.')).toBeVisible();
    click('Use as check for message 1');
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(button('Remove check for message 1')).toHaveAttribute('aria-pressed', 'true');
    expect(button('Use as check for message 2')).toHaveAttribute('aria-pressed', 'false');
    expect(createRecallWorker).not.toHaveBeenCalled();
    expect(storage).not.toHaveBeenCalled();
  } finally {
    storage.mockRestore();
  }
});

test('a failed explicit download never discloses a draft or prevents another check', () => {
  const original = URL.createObjectURL;
  URL.createObjectURL = jest.fn(() => { throw new Error('private failure'); });
  try {
    open();
    fireEvent.click(screen.getByText('Invoice 51 · amount (CAD)'));
    click('Use as check for message 4');
    type(screen.getByRole('textbox'), 'Other personal material');
    fireEvent.click(screen.getByText('Save a regression check'));
    const data = screen.getByText(/"version"/);
    expect(JSON.parse(data.textContent)).toEqual({ version: 1, key: 'invoice:51:amount:cad', value: 'cad:100.' });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    click('Download check');
    expect(screen.getByRole('alert')).toHaveTextContent('Could not prepare');
    expect(screen.queryByText('private failure')).toBeNull();
    click('Remove check for message 4');
    expect(screen.queryByRole('alert')).toBeNull();
  } finally {
    URL.createObjectURL = original;
  }
});
