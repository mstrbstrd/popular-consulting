// Month colorways for the Calendar's ambient field (Quasicrystal Chorus).
// Display only: a palette never changes the scene's mathematics, clock, motion
// or renderer count. Each month has four stops that the shader cycles through
// in OkLCh (lightness, chroma, hue along the shorter arc), so warm-to-cool
// neighbours travel through clear intermediate hues instead of greying out.
//
// The palettes follow the Northern Hemisphere year as it feels on the Pacific
// coast. Every stop sits inside one lightness band (Oklab L 0.56 to 0.89) with
// real chroma, so each month reads on both the light and dark themes and none
// overpowers the frosted panes above it.
const COLORWAYS = [
  { id: 'first-frost', month: 'January', label: 'First Frost',
    mood: 'A clean slate: still, crisp, quietly luminous.',
    harmony: 'Cool analogous blues and violets, glacier to frost lilac',
    stops: ['#5aa9e6', '#8fe3f0', '#8f8cff', '#c3b5ff'] },
  { id: 'ember-hearts', month: 'February', label: 'Ember Hearts',
    mood: 'Warmth held close against the last of the cold.',
    harmony: 'Warm rose and crimson against cool violet (temperature contrast)',
    stops: ['#ff5c8a', '#e0306e', '#6f6bff', '#b98cff'] },
  { id: 'thaw', month: 'March', label: 'Thaw',
    mood: 'Melt and first shoots: fresh, damp, waking up.',
    harmony: 'Analogous yellow-green to teal, with a daffodil accent and rain blue',
    stops: ['#a6e35b', '#3cc9b3', '#74c7f2', '#f7cf3c'] },
  { id: 'blossom-rain', month: 'April', label: 'Blossom Rain',
    mood: 'Soft and hopeful: cherry blossom between showers.',
    harmony: 'Pastel triad: blossom pink, lilac, new mint',
    stops: ['#ff9fc8', '#b9a0ff', '#8fcfff', '#7fe3b4'] },
  { id: 'full-bloom', month: 'May', label: 'Full Bloom',
    mood: 'Lush abundance: everything growing at once.',
    harmony: 'Split complementary: leaf and jade greens with peony and buttercup',
    stops: ['#45d483', '#12bfa5', '#ff78b5', '#ffd447'] },
  { id: 'solstice', month: 'June', label: 'Solstice',
    mood: 'The longest light: open water and bright, easy evenings.',
    harmony: 'Warm-cool triad: sun yellow, coral, turquoise, sky',
    stops: ['#ffd23f', '#ff8357', '#57a9ff', '#1fd1c4'] },
  { id: 'high-summer', month: 'July', label: 'High Summer',
    mood: 'Peak heat and saltwater: the most energetic month.',
    harmony: 'High-chroma complementary orange and cyan, with hot pink',
    stops: ['#ff6a1f', '#ffbe3b', '#00b9e0', '#ff3d7f'] },
  { id: 'golden-hour', month: 'August', label: 'Golden Hour',
    mood: 'Late-summer haze: long gold light easing into dusk.',
    harmony: 'Warm analogous amber, peach and rose, resolving into lavender sky',
    stops: ['#ffb21a', '#ff8a5c', '#ec6c98', '#a07cff'] },
  { id: 'turning-leaf', month: 'September', label: 'Turning Leaf',
    mood: 'Transition and focus: the first leaves and a new season of work.',
    harmony: 'Muted tetradic: ochre, rust, plum and deep teal',
    stops: ['#d1b23a', '#e3743a', '#9a68d4', '#2aa592'] },
  { id: 'harvest-fire', month: 'October', label: 'Harvest Fire',
    mood: 'Autumn at full blaze: maple, pumpkin and a little mischief.',
    harmony: 'Warm analogous orange, crimson and gold, with a violet complement',
    stops: ['#ff7a1a', '#e2343f', '#8b55e3', '#ffb72b'] },
  { id: 'rain-and-ember', month: 'November', label: 'Rain & Ember',
    mood: 'Coastal rain and early dusk, with a fire going inside.',
    harmony: 'Cool, softened slate, moss and sea-glass, with an ember complement',
    stops: ['#6f86e6', '#78b8be', '#4fa58a', '#ea7a45'] },
  { id: 'candlelight-pine', month: 'December', label: 'Candlelight Pine',
    mood: 'Evergreen, cranberry and candlelight on a long winter night.',
    harmony: 'Complementary pine and cranberry, warmed by gold and cooled by ice',
    stops: ['#2fae78', '#d8344a', '#ffc95a', '#94c6ff'] },
];

const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

// W3C CSS Color 4 Oklab, then polar. Returns [L, C, hue in turns (0-1)].
export function hexToOklch(hex) {
  const [r, g, b] = [1, 3, 5].map(offset => srgbToLinear(parseInt(hex.slice(offset, offset + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const turns = Math.atan2(B, A) / (2 * Math.PI);
  return [L, Math.hypot(A, B), turns < 0 ? turns + 1 : turns];
}

export const CALENDAR_MONTH_COLORWAYS = Object.freeze(COLORWAYS.map((colorway, index) => Object.freeze({
  ...colorway,
  index,
  stops: Object.freeze([...colorway.stops]),
  // Uploaded once per change as four OkLCh triples (12 floats).
  lch: Object.freeze(colorway.stops.flatMap(hexToOklch)),
})));

// The colorway for the month a calendar view is anchored on (YYYY-MM-DD or a
// Date). Unknown input falls back to the current month.
export function getCalendarMonthColorway(value) {
  let month = null;
  if (typeof value === 'string' && /^\d{4}-\d{2}/.test(value)) month = Number(value.slice(5, 7)) - 1;
  else if (value instanceof Date && Number.isFinite(value.getTime())) month = value.getMonth();
  if (!Number.isInteger(month) || month < 0 || month > 11) month = new Date().getMonth();
  return CALENDAR_MONTH_COLORWAYS[month];
}

// Glides the rendered palette toward the target by fraction k (0-1): lightness
// and chroma linearly, hue along the shorter arc. Mutates and returns rendered.
export function stepSeasonPalette(rendered, target, k) {
  const amount = Math.min(1, Math.max(0, k));
  for (let index = 0; index < rendered.length; index += 3) {
    rendered[index] += (target[index] - rendered[index]) * amount;
    rendered[index + 1] += (target[index + 1] - rendered[index + 1]) * amount;
    const hueStep = ((target[index + 2] - rendered[index + 2] + 1.5) % 1) - 0.5;
    rendered[index + 2] = (((rendered[index + 2] + hueStep * amount) % 1) + 1) % 1;
  }
  return rendered;
}

function oklchToLinear([L, C, turns]) {
  const angle = turns * 2 * Math.PI;
  const a = C * Math.cos(angle), b = C * Math.sin(angle);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
const inGamut = linear => linear.every(value => value >= -0.0005 && value <= 1.0005);

// OkLCh -> sRGB hex, the inverse of hexToOklch. Out-of-gamut colours keep their
// lightness and hue and give up chroma (binary search) instead of clipping
// channels, which would shift lightness and break the tone's contrast.
export function oklchToHex([L, C, turns]) {
  let chroma = C;
  if (!inGamut(oklchToLinear([L, chroma, turns]))) {
    let low = 0, high = C;
    for (let step = 0; step < 24; step += 1) {
      const middle = (low + high) / 2;
      if (inGamut(oklchToLinear([L, middle, turns]))) low = middle; else high = middle;
    }
    chroma = low;
  }
  const linear = oklchToLinear([L, chroma, turns]);
  return `#${linear.map(value => {
    const c = Math.min(1, Math.max(0, value));
    const encoded = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(encoded * 255).toString(16).padStart(2, '0');
  }).join('')}`;
}

// The field's ground: instead of black or white, deep shades (dark theme) or
// pale tints (light theme) of the month's own four colours, at the same hue.
// Lightness stays at the page's original extremes so text contrast holds; the
// chroma is what carries the season. `base` is the quietest tone, used where
// the four regional tones fade out and at the page edges.
const DARK_TONE_LIGHTNESS = [0.255, 0.215, 0.24, 0.2];
const LIGHT_TONE_LIGHTNESS = [0.925, 0.945, 0.93, 0.95];
export function getCalendarMonthTones(colorway, isDark) {
  const stops = colorway.stops.map(hexToOklch);
  const hueOf = index => stops[index][2];
  const chromaOf = index => stops[index][1];
  const tones = stops.map((_, index) => oklchToHex(isDark
    ? [DARK_TONE_LIGHTNESS[index], Math.min(chromaOf(index) * 0.5, 0.075), hueOf(index)]
    : [LIGHT_TONE_LIGHTNESS[index], Math.min(chromaOf(index) * 0.3, 0.05), hueOf(index)]));
  const base = oklchToHex(isDark
    ? [0.17, Math.min(chromaOf(0) * 0.3, 0.04), hueOf(0)]
    : [0.968, Math.min(chromaOf(0) * 0.14, 0.022), hueOf(0)]);
  return { base, tones };
}
