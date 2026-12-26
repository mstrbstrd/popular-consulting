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
