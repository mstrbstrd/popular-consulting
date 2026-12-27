import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import MetabloomRecall from './MetabloomRecall';

const note = (number, content) => ({
  id: 'user-' + number, role: 'user', status: 'complete', source: 'interface', content,
});
const click = name => fireEvent.click(screen.getByRole('button', { name }));

test('changing the transcript clears the search even when a message ID is reused', () => {
  const onJump = jest.fn();
  const { rerender } = render(<MetabloomRecall messages={[note(1, 'Repair vote deadline')]} onJump={onJump} />);
  click('Recall');
  click('Select all');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'repair vote' } });
  expect(screen.getByRole('button', { name: 'Go to message 1' })).toBeInTheDocument();

  rerender(<MetabloomRecall messages={[note(1, 'Repair vote update')]} onJump={onJump} />);
  expect(screen.queryByRole('searchbox')).toBeNull();
  click('Recall');
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(screen.getByText('0 of 1 selected')).toBeInTheDocument();
  expect(screen.queryByText('Repair vote deadline')).toBeNull();

  rerender(<MetabloomRecall messages={[]} onJump={onJump} />);
  click('Recall');
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.queryByText('Repair vote update')).toBeNull();
  expect(onJump).not.toHaveBeenCalled();
});

test('a three-way tie needs explicit widening and deselection removes the quote immediately', () => {
  const messages = [
    note(1, 'Launch date Monday'), note(2, 'Launch date Tuesday'),
    note(3, 'Launch date <a href="/other">Wednesday</a>'),
  ];
  const onJump = jest.fn();
  render(<MetabloomRecall messages={messages} onJump={onJump} />);
  click('Recall');
  click('Select all');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'launch date' } });
  expect(screen.queryByRole('button', { name: /Go to message/ })).toBeNull();
  click('Check up to 3 matches');
  expect(screen.getAllByRole('button', { name: /Go to message/ })).toHaveLength(3);
  expect(screen.getByText(messages[2].content, { selector: 'blockquote' })).toBeInTheDocument();
  expect(screen.queryByRole('link')).toBeNull();

  fireEvent.click(screen.getByText('Choose individual messages'));
  fireEvent.click(screen.getByRole('checkbox', { name: /Message 3/ }));
  expect(screen.queryByText(messages[2].content, { selector: 'blockquote' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Go to message 3' })).toBeNull();
  expect(screen.getAllByRole('button', { name: /Go to message/ })).toHaveLength(2);
  expect(onJump).not.toHaveBeenCalled();
});

test('the search displays the old statement with the revision and can review omitted sources privately', () => {
  const messages = [
    note(1, 'The repair vote deadline is Friday at 5 pm.'),
    { id: 'assistant-2', role: 'assistant', source: 'model', status: 'complete', content: 'Not eligible' },
    note(3, 'Correction. Polls now close at 6 pm.'),
    note(4, 'Check the volunteer roster.'),
    note(5, 'Excluded note.'),
  ];
  const onJump = jest.fn();
  render(<MetabloomRecall messages={messages} onJump={onJump} />);
  click('Recall');
  fireEvent.click(screen.getByText('Choose individual messages'));
  for (const name of [/Message 1/, /Message 3/, /Message 4/]) {
    fireEvent.click(screen.getByRole('checkbox', { name }));
  }
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'repair vote deadline' } });
  expect(screen.getByRole('status')).toHaveTextContent('Different times found.');
  expect(screen.getByText('Earlier message')).toBeInTheDocument();
  expect(screen.getByText('Possible update')).toBeInTheDocument();
  expect(screen.getByText(messages[2].content, { selector: 'blockquote' })).toBeInTheDocument();
  click('Review 1 other message');
  const review = screen.getByRole('group', { name: 'Review selected sources' });
  expect(review).toHaveTextContent('Check the volunteer roster.');
  expect(review).not.toHaveTextContent('Excluded note.');
  expect(review).not.toHaveTextContent('Not eligible');
  click(/Go to message 4/);
  expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-4', position: 4 }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Message 3/ }));
  expect(screen.queryByText('Possible update')).toBeNull();
  expect(screen.queryByText('Different times found.')).toBeNull();
  expect(screen.queryByRole('group', { name: 'Review selected sources' })).toBeNull();
  expect(screen.queryByText(messages[2].content, { selector: 'blockquote' })).toBeNull();
});

test('an expanded chain stays together and resets on either a query or selection change', () => {
  const messages = [
    note(1, 'The bridge inspection begins at 2 pm.'), note(2, 'Actually, 3 pm.'),
    note(3, 'Correction. 4 pm.'), note(4, 'Update. 5 pm.'),
  ];
  const onJump = jest.fn();
  render(<MetabloomRecall messages={messages} onJump={onJump} />);
  click('Recall');
  click('Select all');
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'bridge inspection' } });
  expect(screen.queryByRole('button', { name: /Go to message/ })).toBeNull();
  click('Check up to 4 matches');
  expect(screen.getByRole('status')).toHaveFocus();
  expect(screen.getAllByRole('button', { name: /Go to message/ })).toHaveLength(4);
  click('Go to message 4');
  expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-4', text: messages[3].content }));
  fireEvent.change(input, { target: { value: 'bridge inspection?' } });
  expect(screen.queryByRole('button', { name: /Go to message/ })).toBeNull();
  click('Check up to 4 matches');
  fireEvent.click(screen.getByText('Choose individual messages'));
  fireEvent.click(screen.getByRole('checkbox', { name: /Message 4/ }));
  expect(screen.getByRole('button', { name: 'Check up to 3 matches' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Go to message/ })).toBeNull();
});

test('a tentative correction has a separate, selection-scoped source review', () => {
  const messages = [
    note(1, 'The repair vote deadline is Friday at 5 pm.'),
    note(2, 'Update. It might be 6 pm after all.'),
    note(3, 'Check the volunteer roster.'),
  ];
  const onJump = jest.fn();
  render(<MetabloomRecall messages={messages} onJump={onJump} />);
  click('Recall');
  click('Select all');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'repair vote deadline' } });
  expect(screen.getByRole('status')).toHaveTextContent('possible correction');
  expect(screen.queryByText(messages[1].content, { selector: 'blockquote' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Go to message 2/ })).toBeNull();
  click('Review 1 possible correction');
  const review = screen.getByRole('group', { name: 'Review possible corrections' });
  expect(review).toHaveTextContent(messages[1].content);
  expect(review).not.toHaveTextContent(messages[2].content);
  click(/Go to message 2/);
  expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-2', text: messages[1].content }));
  click('Review 1 other message');
  expect(screen.queryByRole('group', { name: 'Review possible corrections' })).toBeNull();
  expect(screen.getByRole('group', { name: 'Review selected sources' })).toHaveTextContent(messages[2].content);
  click('Review 1 possible correction');
  fireEvent.click(screen.getByText('Choose individual messages'));
  fireEvent.click(screen.getByRole('checkbox', { name: /Message 2/ }));
  expect(screen.queryByRole('group', { name: 'Review possible corrections' })).toBeNull();
  expect(screen.queryByRole('button', { name: /possible correction/ })).toBeNull();
  expect(screen.getByRole('status')).not.toHaveTextContent('possible correction');
});

test('a chain that cannot fit still offers manual review without a dead-end expansion', () => {
  const messages = Array.from({ length: 7 }, (_, i) => note(i + 1, 'Band practice starts at ' + (i + 1) + ' pm.'));
  const onJump = jest.fn();
  render(<MetabloomRecall messages={messages} onJump={onJump} />);
  click('Recall');
  click('Select all');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'band practice' } });
  expect(screen.queryByRole('button', { name: /Check up to/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /Go to message/ })).toBeNull();
  click('Review 7 selected messages');
  click(/Go to message 7/);
  expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-7', text: messages[6].content }));
});
