const { describeFacts } = require('./metabloomRecallFacts');

test('equivalent values compare exactly without rounding large amounts or converting currencies', () => {
  for (const [first, second, field] of [
    ['$42.50', '$42.5', 'amount'],
    ['£55', '55 gbp', 'amount'],
    ['€1,200.00', 'eur 1200', 'amount'],
    ['cad $005.00', '$5 cad', 'amount'],
    ['12 pm est', '9 am pst', 'time'],
    ['midnight', '00:00', 'time'],
    ['noon', '12 pm', 'time'],
    ['half past three in the afternoon', '15:30', 'time'],
    ['quarter past eight in the evening', '20:15', 'time'],
    ['quarter to twelve in the afternoon', '11:45', 'time'],
    ['fri.', 'friday', 'date'],
    ['2028-02-29', 'february 29th, 2028', 'date'],
  ]) {
    const facts = describeFacts(first);
    expect(Object.keys(facts)).toEqual([field]);
    expect(describeFacts(second)).toEqual(facts);
  }
  for (const [first, second] of [
    ['900 cad', '900 usd'], ['cad 900', 'cad 950'], ['-$50', '$50'],
    ['9007199254740992 eur', '9007199254740993 eur'],
  ]) {
    expect(describeFacts(first).amount === describeFacts(second).amount).toBe(false);
  }
});

test('explicit moves select the new value, ambiguous ranges and invalid dates do not', () => {
  expect(describeFacts('opening moved from 6 pm to 8 pm')).toEqual(describeFacts('20:00'));
  expect(describeFacts('price changed from £30 to £31')).toEqual(describeFacts('31 gbp'));
  expect(describeFacts('rescheduled from april 1 to april 15')).toEqual(describeFacts('apr 15'));
  expect(describeFacts('april 1').date === describeFacts('april 15').date).toBe(false);
  for (const text of [
    'from 6 pm to 8 pm', 'not moved from 6 pm to 8 pm', '6 pm or 8 pm', '9 am utc+3',
    'between $35 and $60', '$1,23', '12,34 cad', '2027-02-29', 'april 31', '25:00', '0 pm',
  ]) expect(describeFacts(text)).toEqual({});
});

test('questions, negations and mixed opinions do not assert a reversal', () => {
  for (const text of [
    "the concert hasn't been cancelled.", 'has the lesson been canceled?', 'it might be cancelled.',
    'the booking is not yet confirmed.', 'i never rejected it.', 'i never approved it.',
    'i don’t disagree.', 'i approve one motion and oppose the other.', 'do we agree?',
  ]) expect(describeFacts(text)).toEqual({});
  expect(describeFacts('i no longer support it.')).toEqual({ stance: 'against' });
  expect(describeFacts('i disagree.')).toEqual({ stance: 'against' });
  expect(describeFacts('i am in favour.')).toEqual({ stance: 'for' });
  expect(describeFacts('the concert was canceled.')).toEqual({ status: 'cancelled' });
  expect(describeFacts('the concert is confirmed.')).toEqual({ status: 'confirmed' });
});
