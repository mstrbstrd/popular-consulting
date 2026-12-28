import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import MetabloomRecall from './MetabloomRecall';
import { createRecallWorker } from './metabloomRecallWorker';

jest.mock('./metabloomRecallWorker', () => ({ createRecallWorker: jest.fn() }));
const notes = texts => texts.map((content, i) => ({
  id: 'user-' + (i + 1), role: 'user', source: 'interface', status: 'complete', content,
}));
const messages = notes(['Our portrait is going on the cover in grayscale.',
  'Grocery list for tomorrow.', 'Lend me your book.', 'Correction. Use the full colour headshot instead.']);
const click = name => fireEvent.click(screen.getByRole('button', { name }));
const search = value => fireEvent.change(screen.getByRole('searchbox'), { target: { value } });
const encode = async texts => texts.map(() => {
  const vector = new Float32Array(384);
  vector[0] = 1;
  return vector;
});

function open(transcript = messages) {
  const onJump = jest.fn();
  const view = render(<MetabloomRecall messages={transcript} onJump={onJump} />);
  click('Recall');
  click('Select all');
  search('portrait grayscale');
  return { ...view, onJump };
}

function client() {
  const worker = { dispose: jest.fn(), encode: jest.fn(encode) };
  createRecallWorker.mockReturnValueOnce(worker);
  return worker;
}

test('opt-in indexes only selected typed messages, offers an exact quote and discards the index on close', async () => {
  const worker = client();
  const { onJump } = open([...messages, {
    id: 'assistant-5', role: 'assistant', status: 'complete', source: 'model', content: 'never sent',
  }]);
  expect(createRecallWorker).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Choose individual messages'));
  fireEvent.click(screen.getByRole('checkbox', { name: /Message 3/ }));
  click('Search by meaning');
  expect(worker.encode).toHaveBeenNthCalledWith(1, [messages[0].content, messages[1].content, messages[3].content]);
  await screen.findByText(/Checked by meaning/);
  expect(worker.encode).toHaveBeenLastCalledWith(['portrait grayscale']);
  click('Review 1 possible correction');
  expect(screen.getByRole('group', { name: 'Review possible corrections' })).toHaveTextContent(/Similar in meaning to message 1/);
  click(/Go to message 4/);
  expect(onJump).toHaveBeenCalledWith({ id: 'user-4', text: messages[3].content, position: 4 });
  click('Recall');
  expect(worker.dispose).toHaveBeenCalledTimes(1);
  click('Recall');
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Search by meaning' })).toBeDisabled();
});

test('late model results are ignored on selection changes and transcript replacement', async () => {
  const old = client(), current = client();
  let resolve;
  old.encode.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const { rerender } = open();
  click('Search by meaning');
  fireEvent.click(screen.getByText('Choose individual messages'));
  fireEvent.click(screen.getByRole('checkbox', { name: /Message 4/ }));
  expect(old.dispose).toHaveBeenCalledTimes(1);
  await act(async () => resolve(await encode(messages)));
  await screen.findByText(/Checked by meaning/);
  expect(screen.queryByRole('button', { name: /possible correction/ })).toBeNull();
  expect(current.encode).toHaveBeenNthCalledWith(1, messages.slice(0, 3).map(m => m.content));
  rerender(<MetabloomRecall messages={notes(['Another conversation'])} onJump={jest.fn()} />);
  expect(current.dispose).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('searchbox')).toBeNull();
});

test('a query change removes any semantic-only suggestion immediately and keeps the index', async () => {
  const worker = client();
  open();
  search('picture design');
  click('Search by meaning');
  await screen.findByText(/No direct match/);
  click('Review 3 related messages');
  expect(screen.getByRole('group', { name: 'Review related messages' })).toBeInTheDocument();
  search('invoice 778');
  expect(screen.queryByRole('group', { name: 'Review related messages' })).toBeNull();
  await screen.findByText(/Insufficient evidence/);
  expect(worker.encode).toHaveBeenCalledTimes(3);
  click('Search by meaning');
  expect(worker.dispose).toHaveBeenCalled();
});

test('keyword search remains available during initialization and after a model error', async () => {
  const worker = client();
  worker.encode.mockRejectedValueOnce(new Error('private internal detail'));
  open();
  click('Search by meaning');
  expect(screen.getByRole('status')).toHaveTextContent('Preparing local search');
  await screen.findByText(/Local model unavailable/);
  expect(screen.getByRole('button', { name: 'Go to message 1' })).toBeInTheDocument();
  expect(screen.queryByText(/private internal detail/)).toBeNull();
  expect(worker.dispose).toHaveBeenCalled();
});

test('a verified reversal identifies both earlier messages and clears when toggled off', async () => {
  client();
  open(notes(['Invoice 21 is $800.', 'Correction. Invoice 21 is now $900.', 'Update. Invoice 21 is back to $800.']));
  search('invoice 21');
  click('Search by meaning');
  await screen.findByText(/Checked by meaning/);
  click('Check up to 3 matches');
  expect(screen.getByRole('button', { name: 'Go to message 3' })).toHaveAccessibleDescription(
    /Verified correction link.*Same reference as message 2.*Same amount as message 1 again/);
  click('Search by meaning');
  expect(screen.queryByText('Verified correction link')).toBeNull();
});
