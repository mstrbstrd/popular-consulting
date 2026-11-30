import { CALENDAR_MONTH_COLORWAYS, getCalendarMonthColorway, hexToOklch, stepSeasonPalette } from './calendarMonthColorways';

test('one named colorway per month, in calendar order, each with four distinct stops', () => {
  expect(CALENDAR_MONTH_COLORWAYS.map(item => item.month)).toEqual(['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December']);
  expect(new Set(CALENDAR_MONTH_COLORWAYS.map(item => item.id)).size).toBe(12);
  for (const colorway of CALENDAR_MONTH_COLORWAYS) {
    expect(colorway.stops).toHaveLength(4);
    expect(new Set(colorway.stops).size).toBe(4);
    expect(colorway.lch).toHaveLength(12);
    expect(colorway.label && colorway.mood && colorway.harmony).toBeTruthy();
    expect(Object.isFrozen(colorway)).toBe(true);
  }
});

test('every stop sits in the shared lightness band with real chroma, so each month reads on both themes', () => {
  for (const { month, stops } of CALENDAR_MONTH_COLORWAYS) {
    for (const stop of stops) {
      const [lightness, chroma] = hexToOklch(stop);
      expect({ month, stop, inBand: lightness >= 0.56 && lightness <= 0.89 }).toEqual({ month, stop, inBand: true });
      expect({ month, stop, vivid: chroma >= 0.06 }).toEqual({ month, stop, vivid: true });
    }
  }
});

test('Oklab conversion matches reference values', () => {
  const [l, c] = hexToOklch('#ffffff');
  expect(l).toBeCloseTo(1, 3);
  expect(c).toBeCloseTo(0, 3);
  const [, , redHue] = hexToOklch('#ff0000');
  expect(redHue * 360).toBeCloseTo(29.2, 0);
});

test('the colorway follows the month a view is anchored on', () => {
  expect(getCalendarMonthColorway('2026-12-04').label).toBe('Candlelight Pine');
  expect(getCalendarMonthColorway('2027-01-01').label).toBe('First Frost');
  expect(getCalendarMonthColorway(new Date(2026, 6, 15)).label).toBe('High Summer');
  expect(getCalendarMonthColorway(null).month).toBe(CALENDAR_MONTH_COLORWAYS[new Date().getMonth()].month);
  expect(getCalendarMonthColorway('nonsense').month).toBe(CALENDAR_MONTH_COLORWAYS[new Date().getMonth()].month);
});

test('gliding between months takes the shorter hue arc and lands exactly', () => {
  const rendered = new Float32Array([0.7, 0.1, 0.95, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const target = new Float32Array([0.7, 0.1, 0.05, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  stepSeasonPalette(rendered, target, 0.5);
  // Through 0 (equivalently 1), not back across 0.5.
  const turnsFromZero = Math.min(rendered[2], 1 - rendered[2]);
  expect(turnsFromZero).toBeLessThan(1e-5);
  stepSeasonPalette(rendered, target, 1);
  expect([...rendered]).toEqual([...target]);
});

test('each month grounds the page in tones of its own colours, keeping text contrast on both themes', () => {
  const { getCalendarMonthTones, oklchToHex } = require('./calendarMonthColorways');
  expect(oklchToHex(hexToOklch('#5aa9e6'))).toBe('#5aa9e6');
  for (const colorway of CALENDAR_MONTH_COLORWAYS) {
    const dark = getCalendarMonthTones(colorway, true);
    const light = getCalendarMonthTones(colorway, false);
    for (const tone of [dark.base, ...dark.tones]) {
      const [lightness, chroma] = hexToOklch(tone);
      expect({ month: colorway.month, tone, deep: lightness <= 0.27 }).toEqual({ month: colorway.month, tone, deep: true });
      expect(chroma).toBeGreaterThan(0.015); // a colour, not black
    }
    for (const tone of [light.base, ...light.tones]) {
      const [lightness, chroma] = hexToOklch(tone);
      expect({ month: colorway.month, tone, pale: lightness >= 0.92 }).toEqual({ month: colorway.month, tone, pale: true });
      expect(chroma).toBeGreaterThan(0.008); // a tint, not white
    }
    // Each regional tone keeps the hue of the stop it comes from.
    dark.tones.forEach((tone, index) => {
      const difference = Math.abs(hexToOklch(tone)[2] - hexToOklch(colorway.stops[index])[2]);
      expect(Math.min(difference, 1 - difference)).toBeLessThan(0.03);
    });
  }
});
