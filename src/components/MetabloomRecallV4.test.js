import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import MetabloomRecall from './MetabloomRecall';

const button = name => screen.getByRole('button', { name });

function search(texts, query) {
  const messages = texts.flatMap((content, i) => [
    { id: 'user-' + (2 * i + 1), role: 'user', source: 'interface', status: 'complete', content },
    { id: 'assistant-' + (2 * i + 2), role: 'assistant', source: 'model', status: 'complete', content: 'OK.' },
  ]);
  const onJump = jest.fn();
  render(<MetabloomRecall messages={messages} onJump={onJump} />);
  fireEvent.click(button('Recall'));
  fireEvent.click(button('Select all'));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: query } });
  return onJump;
}

test('each revision points to its earlier source even when a price returns to the original amount', () => {
  const onJump = search([
    'Invoice 317 is $90.',
    'The picnic starts at noon.',
    'Correction. Invoice 317 is now $125.',
    'The train platform changed.',
    'Update. Invoice 317 is back to $90.',
  ], 'invoice 317');
  expect(screen.queryByText(/Same reference as message/)).toBeNull();
  fireEvent.click(button('Check up to 3 matches'));
  expect(button('Go to message 5')).toHaveAccessibleDescription(/Same reference as message 1\./);
  expect(button('Go to message 9')).toHaveAccessibleDescription(/Same reference as message 5\./);
  fireEvent.click(button('Go to message 9'));
  expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ position: 9, id: 'user-9' }));

  fireEvent.click(screen.getByText('Choose individual messages'));
  fireEvent.click(screen.getByRole('checkbox', { name: /Message 5/ }));
  expect(screen.queryByText(/Same reference as message 5/)).toBeNull();
  expect(button('Go to message 9')).toHaveAccessibleDescription(/Same reference as message 1\./);
  expect(screen.getByRole('status')).not.toHaveTextContent('Different amounts');
});

test.each([
  ['gallery shipment', 'The gallery shipment for Ada leaves by courier under AR92.',
    'Ada moved AR92 to the evening route instead.', 'Shares details with message 1.'],
  ['tulip rental', 'The Tulip rental is $88.',
    'Back to Tulip, it is now $110.', 'May refer back to message 1.'],
])('explains why a later message without the full query matched %s', (query, first, later, reason) => {
  search([first, 'Sunday looks sunny.', 'We need brown sugar.', later], query);
  expect(screen.getByText(later, { selector: 'blockquote' })).toBeInTheDocument();
  expect(button('Go to message 7')).toHaveAccessibleDescription(expect.stringContaining(reason));
  fireEvent.click(screen.getByText('Choose individual messages'));
  fireEvent.click(screen.getByRole('checkbox', { name: /Message 1/ }));
  expect(screen.queryByText(reason)).toBeNull();
  expect(screen.queryByText(later, { selector: 'blockquote' })).toBeNull();
});

test('warns about an omitted correction and clears the warning when its source is deselected', () => {
  const onJump = search(['The piano lesson is at 9 am.', 'Correction. Cancelled.'], 'piano lesson');
  expect(screen.getByRole('status')).toHaveTextContent('This preview may be missing a later change.');
  expect(screen.queryByText('Correction. Cancelled.', { selector: 'blockquote' })).toBeNull();
  fireEvent.click(button('Review 1 possible correction'));
  fireEvent.click(button(/Go to message 3/));
  expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ position: 3, text: 'Correction. Cancelled.' }));
  fireEvent.click(screen.getByText('Choose individual messages'));
  fireEvent.click(screen.getByRole('checkbox', { name: /Message 3/ }));
  expect(screen.getByRole('status')).not.toHaveTextContent('missing a later change');
  expect(screen.queryByRole('group', { name: 'Review possible corrections' })).toBeNull();
  expect(button('Go to message 1')).not.toHaveAttribute('aria-describedby');
});
