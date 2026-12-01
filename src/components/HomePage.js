import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { ThemeProvider, useThemeMode } from '../contexts/ThemeContext';
import { useAppNavigation } from '../contexts/AppNavigationContext';
import NavMenu from './NavMenu';
import HomeBackground from './HomeBackground';
import HeroLogo from './HeroLogo';
import HomeOrbField from './HomeOrbField';
import HomeCalendarWidget from './HomeCalendarWidget';
import logo from '../assets/icons/logo2026_128.png';
import { useHomeLiquidGlass } from './liquidGlassRefraction';
import './HomePage.css';
import './LiquidGlass.css';
import './HomeLiquidGlass.css';

const TOOLS = [
  { id: 'orb', title: 'Orb', category: 'A more expressive conversation', href: '/orb',
    description: 'Think out loud with a little character that responds in kind, and builds charts, tables and tools as you talk.', action: 'Start a conversation' },
  { id: 'popcan', title: 'Canvas', category: 'Drawing studio', href: '/popcan',
    description: 'Follow a colour. Make a mark. See where it takes you.', action: 'Open canvas' },
  { id: 'dither', title: 'Dither Canvas', category: 'Generative playground', href: '/dither-canvas',
    description: 'Explore living fields, shifting patterns, and spectral worlds.', action: 'Explore the lab' },
  { id: 'invoice', title: 'Invoice Generator', category: 'Back to business', href: '/invoice-generator',
    description: 'Bring the details together. Preview, polish, and print your invoice.', action: 'Create an invoice' },
];

// With Calendar enabled, its live widget takes the first slot in place of the
// Orb card (Metabloom is reachable from every page through the companion), so
// Home stays an even 2x2. Without Calendar, the Orb card keeps that slot.
const CALENDAR_WIDGET = { id: 'calendar-widget' };

// One spectral palette for every feature illustration, matching the site's
// structural gradient (cyan, violet, magenta, amber).
const SPECTRUM = [['#00d9ef', 0], ['#8b6cff', 0.38], ['#ff65c9', 0.7], ['#ffc94a', 1]];
const Spectrum = ({ id, x1 = 0, y1 = 0, x2 = 1, y2 = 1, units }) => <linearGradient id={id} x1={x1} y1={y1} x2={x2} y2={y2} gradientUnits={units}>
  {SPECTRUM.map(([color, offset]) => <stop key={offset} offset={offset} stopColor={color} />)}
</linearGradient>;

// Halftone wave field: dot radius follows diagonal travelling bands inside a
// soft elliptical falloff, so the mark reads as a living dithered field.
const DITHER_DOTS = (() => {
  const dots = [];
  const step = 11;
  for (let row = 0; row < 17; row++) {
    for (let col = 0; col < 23; col++) {
      const x = 10 + col * step;
      const y = 12 + row * step;
      const nx = (x - 131) / 124;
      const ny = (y - 100) / 92;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      const falloff = Math.cos(Math.min(1, d) * Math.PI / 2) ** 0.8;
      const band = 0.5 + 0.5 * Math.sin(x * 0.055 + y * 0.03 + Math.sin(y * 0.045) * 1.8);
      const r = 4.6 * (0.18 + 0.82 * band) * falloff;
      if (r > 0.7) dots.push([x, y, Math.round(r * 10) / 10]);
    }
  }
  return dots;
})();

// Metabloom silhouette: one lobed body (the field's metaball potential reads as
// soft rounded lobes) plus a budding droplet. Faceless, like the live creature.
const ORB_BODY = 'M64 128C40 86 82 44 124 60C150 26 216 36 214 90C246 112 236 176 186 180C164 212 102 210 92 180C52 186 34 152 64 128Z';

// Canvas has no icon. With a mouse or pen, hovering the card paints on it the
// way dragging does in the studio (CanvasCardSketch, below). Keyboard focus,
// which has no pointer to follow, draws one stroke of the same brush by itself,
// and touch screens simply show that stroke. The pigment comes from the Canvas
// engine itself, painted once when the card is first on screen and the browser
// is idle (its chunk is shared with /popcan); until then, and wherever a 2D
// canvas is unavailable, a plain gradient between the same two inks stands in.
// The stroke is a mask path that draws itself with stroke-dashoffset (CSS).
const CANVAS_STROKE = 'M25 144C40 45 173 4 176 54S63 175 94 165S240 49 228 89S146 183 200 166';
const CANVAS_INK = ['#24ccff', '#ff56d6'];

function CanvasStrokePreview() {
  const id = useId();
  const svgRef = useRef(null);
  const [pigment, setPigment] = useState(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof IntersectionObserver !== 'function') return undefined;
    let cancelled = false, idle = 0, timer = 0;
    const paint = () => import('./popcan/popcanEngine').then(({ pigment: paintPigment, DEFAULT_INK }) => {
      if (cancelled) return;
      try {
        // Half-resolution Bayer cells, as in the studio: 260 x 200 cells over the
        // art box, cut from a stretch of the flow field where the stroke runs
        // from cyan through violet to magenta, as a first mark in the studio does.
        setPigment(paintPigment(520, 400, DEFAULT_INK, 2280, 1200, 780, 600).toDataURL('image/png'));
      } catch { /* the gradient stands in */ }
    }).catch(() => {});
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(paint, { timeout: 2000 });
      else timer = window.setTimeout(paint, 300);
    });
    observer.observe(svg);
    return () => {
      cancelled = true; observer.disconnect(); window.clearTimeout(timer);
      if (idle) window.cancelIdleCallback?.(idle);
    };
  }, []);
  return <svg ref={svgRef} className="home-art home-art--popcan" viewBox="0 0 260 200" focusable="false">
    <defs>
      <linearGradient id={`${id}-ink`} x1="0" y1="0" x2="1" y2=".6">
        <stop offset="0" stopColor={CANVAS_INK[0]} /><stop offset="1" stopColor={CANVAS_INK[1]} />
      </linearGradient>
      <mask id={`${id}-stroke`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="300" height="240">
        <path className="home-art-stroke" d={CANVAS_STROKE} pathLength="1" fill="none" stroke="#fff"
          strokeWidth="26" strokeLinecap="round" strokeLinejoin="round" />
      </mask>
    </defs>
    <g mask={`url(#${id}-stroke)`}>
      <rect x="-20" y="-20" width="300" height="240" fill={`url(#${id}-ink)`} />
      {pigment && <image className="home-art-pigment" href={pigment} x="0" y="0" width="260" height="200" preserveAspectRatio="none" />}
    </g>
  </svg>;
}

// Hovering the Canvas card paints on it as dragging does in the studio: the
// engine's own sand brush (soft round stamps every 8% of the brush size into a
// mask, filled with the engine's pigment through source-in, pigment cells kept
// crisp). The pigment spans the card on a stretch of the flow field that runs
// cyan at the left to magenta at the right, so a scribble shifts colour as it
// travels. Leaving the card lets the marks rest a moment, then fade away.
// Mouse and pen only (touch drags scroll the page); the card stays one link,
// the layer never takes input, and it does nothing without a fine hover pointer.
const SKETCH_FIELD = Object.freeze({ span: 0.9, u: 2, v: 1 });
const SKETCH_REST_MS = 900;
const SKETCH_FADE_MS = 650;

const canHoverPaint = () => typeof window !== 'undefined'
  && Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);

function CanvasCardSketch() {
  const canvasRef = useRef(null);
  // No canvas at all without a mouse or pen: touch screens keep the drawn stroke.
  const [enabled] = useState(canHoverPaint);
  useEffect(() => {
    const canvas = canvasRef.current;
    const card = canvas?.parentElement;
    if (!canvas || !card || typeof ResizeObserver !== 'function') return undefined;
    const ctx = canvas.getContext('2d');
    const mask = document.createElement('canvas');
    const maskCtx = mask.getContext('2d');
    if (!ctx || !maskCtx) return undefined;
    let engine = null, texture = null, painted = '', last = null, frame = 0, idle = 0, rest = 0, fade = 0;
    let scale = 1, brush = 24;

    const render = () => {
      frame = 0;
      if (!texture) {
        // Until the engine's pigment is ready: the same two inks, unpainted.
        texture = document.createElement('canvas');
        texture.width = canvas.width; texture.height = canvas.height;
        const fill = texture.getContext('2d');
        const ink = fill.createLinearGradient(0, 0, texture.width, texture.height * 0.6);
        ink.addColorStop(0, CANVAS_INK[0]); ink.addColorStop(1, CANVAS_INK[1]);
        fill.fillStyle = ink; fill.fillRect(0, 0, texture.width, texture.height);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(mask, 0, 0);
      ctx.globalCompositeOperation = 'source-in';
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(texture, 0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'source-over';
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(render); };
    const paintPigment = () => {
      idle = 0;
      const size = `${canvas.width}x${canvas.height}`;
      if (!engine || painted === size || !canvas.width || !canvas.height) return;
      try {
        const unit = canvas.width / SKETCH_FIELD.span;
        texture = engine.pigment(canvas.width, canvas.height, engine.DEFAULT_INK,
          SKETCH_FIELD.u * unit, SKETCH_FIELD.v * unit, unit, unit);
        painted = size;
        schedule();
      } catch { /* the plain inks stand in */ }
    };
    const whenIdle = () => {
      if (idle) return;
      idle = typeof window.requestIdleCallback === 'function'
        ? window.requestIdleCallback(paintPigment, { timeout: 2000 })
        : window.setTimeout(paintPigment, 300);
    };
    const cancelIdle = () => {
      if (!idle) return;
      if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idle); else window.clearTimeout(idle);
      idle = 0;
    };

    const resize = () => {
      scale = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(card.clientWidth * scale));
      const height = Math.max(1, Math.round(card.clientHeight * scale));
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = mask.width = width; canvas.height = mask.height = height;
      brush = Math.min(32, Math.max(18, card.clientWidth * 0.05)) * scale;
      if (texture) texture.width = texture.height = 0;
      texture = null; painted = ''; last = null;
      if (engine) whenIdle();
    };
    const stamp = (x, y) => {
      const radius = brush / 2;
      const soft = maskCtx.createRadialGradient(x, y, radius * 0.65, x, y, radius);
      soft.addColorStop(0, '#fff'); soft.addColorStop(1, 'rgba(255,255,255,0)');
      maskCtx.fillStyle = soft;
      maskCtx.beginPath(); maskCtx.arc(x, y, radius, 0, Math.PI * 2); maskCtx.fill();
    };
    const pointOf = (event, rect) => ({
      x: (event.clientX - rect.left) * canvas.width / Math.max(1, rect.width),
      y: (event.clientY - rect.top) * canvas.height / Math.max(1, rect.height),
    });
    const drawTo = point => {
      if (!last) { stamp(point.x, point.y); last = point; return; }
      const steps = Math.min(512, Math.max(1, Math.ceil(Math.hypot(point.x - last.x, point.y - last.y) / Math.max(1, brush * 0.08))));
      for (let i = 1; i <= steps; i++) stamp(last.x + (point.x - last.x) * i / steps, last.y + (point.y - last.y) * i / steps);
      last = point;
    };
    const keep = () => {
      window.clearTimeout(rest); window.clearTimeout(fade); rest = fade = 0;
      canvas.classList.remove('is-fading');
    };
    const clear = () => {
      fade = 0;
      maskCtx.clearRect(0, 0, mask.width, mask.height);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      canvas.classList.remove('is-fading');
    };
    const draw = event => {
      if (event.pointerType === 'touch') return;
      keep();
      const rect = card.getBoundingClientRect();
      const events = event.getCoalescedEvents?.() || [];
      (events.length ? events : [event]).forEach(item => drawTo(pointOf(item, rect)));
      schedule();
    };
    const lift = event => {
      if (event.pointerType === 'touch') return;
      last = null;
      window.clearTimeout(rest);
      rest = window.setTimeout(() => {
        rest = 0;
        canvas.classList.add('is-fading');
        const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        fade = window.setTimeout(clear, reduced ? 0 : SKETCH_FADE_MS);
      }, SKETCH_REST_MS);
    };

    const sizes = new ResizeObserver(resize);
    sizes.observe(card);
    resize();
    let loading = false;
    const load = () => {
      if (loading) return;
      loading = true;
      import('./popcan/popcanEngine').then(module => { engine = module; whenIdle(); }).catch(() => {});
    };
    const visible = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { visible.disconnect(); load(); } })
      : null;
    if (visible) visible.observe(card); else load();
    card.addEventListener('pointerenter', draw);
    card.addEventListener('pointermove', draw);
    card.addEventListener('pointerleave', lift);
    return () => {
      card.removeEventListener('pointerenter', draw);
      card.removeEventListener('pointermove', draw);
      card.removeEventListener('pointerleave', lift);
      sizes.disconnect(); visible?.disconnect(); cancelIdle();
      window.cancelAnimationFrame(frame); window.clearTimeout(rest); window.clearTimeout(fade);
      if (texture) texture.width = texture.height = 0;
      mask.width = mask.height = 0;
    };
  }, []);
  return enabled ? <canvas ref={canvasRef} className="home-tool-sketch" aria-hidden="true" /> : null;
}

function ToolArtwork({ kind }) {
  const id = useId();
  if (kind === 'orb') return <svg className="home-art home-art--orb" viewBox="0 0 260 230" focusable="false">
    <defs>
      <Spectrum id={`${id}-sp`} x1="52" y1="46" x2="226" y2="204" units="userSpaceOnUse" />
      <radialGradient id={`${id}-sheen`} cx=".36" cy=".3" r=".62">
        <stop offset="0" stopColor="#fff" stopOpacity=".9" /><stop offset=".4" stopColor="#fff" stopOpacity=".2" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${id}-depth`} cx=".7" cy=".8" r=".7">
        <stop offset="0" stopColor="#3a1a6e" stopOpacity=".28" /><stop offset="1" stopColor="#3a1a6e" stopOpacity="0" />
      </radialGradient>
      <pattern id={`${id}-bayer`} width="7" height="7" patternUnits="userSpaceOnUse">
        <circle cx="3.5" cy="3.5" r="1.25" fill="#fff" fillOpacity=".55" />
      </pattern>
      <clipPath id={`${id}-clip`}><path d={ORB_BODY} /><circle cx="226" cy="54" r="11" /></clipPath>
    </defs>
    <path className="home-art-glow" d={ORB_BODY} fill={`url(#${id}-sp)`} />
    <g clipPath={`url(#${id}-clip)`}>
      <rect width="260" height="230" fill={`url(#${id}-sp)`} />
      <rect width="260" height="230" fill={`url(#${id}-depth)`} />
      <rect width="260" height="230" fill={`url(#${id}-bayer)`} />
      <rect width="260" height="230" fill={`url(#${id}-sheen)`} />
    </g>
  </svg>;
  if (kind === 'popcan') return <CanvasStrokePreview />;
  if (kind === 'dither') return <svg className="home-art home-art--dither" viewBox="0 0 260 200" focusable="false">
    <defs><Spectrum id={id} x2="1" y2=".55" /></defs>
    <g fill={`url(#${id})`}>{DITHER_DOTS.map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} />)}</g>
  </svg>;
  return <svg className="home-art home-art--invoice" viewBox="0 0 260 200" focusable="false">
    <defs><Spectrum id={id} x2="1" y2="0" /></defs>
    <rect className="home-art-sheet home-art-sheet--back" x="78" y="22" width="112" height="146" rx="10" transform="rotate(-9 134 95)" />
    <g transform="rotate(6 140 100)">
      <rect className="home-art-sheet" x="84" y="24" width="112" height="146" rx="10" />
      <text className="home-art-label" x="100" y="50">INVOICE</text>
      <rect className="home-art-line" x="100" y="62" width="58" height="3" rx="1.5" />
      <rect className="home-art-line" x="100" y="70" width="34" height="3" rx="1.5" />
      <rect className="home-art-rule" x="100" y="90" width="80" height="1" />
      <rect className="home-art-line" x="100" y="100" width="80" height="3" rx="1.5" />
      <rect className="home-art-line" x="100" y="110" width="80" height="3" rx="1.5" />
      <rect className="home-art-line" x="100" y="120" width="62" height="3" rx="1.5" />
      <rect x="138" y="140" width="42" height="4" rx="2" fill={`url(#${id})`} />
    </g>
    <g transform="translate(196 146)">
      <circle r="19" fill={`url(#${id})`} />
      <path d="M-8 0.5 -2.5 6 8.5 -6" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </svg>;
}

function HomeContent() {
  const navigation = useAppNavigation();
  const { status, refresh } = useAuth();
  const { isDark } = useThemeMode();
  const signedIn = status === 'authenticated';
  const tools = process.env.REACT_APP_METABLOOM_CALENDAR_ENABLED === '1'
    ? [CALENDAR_WIDGET, ...TOOLS.filter(tool => tool.id !== 'orb')]
    : TOOLS;
  // Home's Welcome is the screen right after signing in, and only then: the
  // sign-in callback lands on /home?signed-in=1. Every other visit opens the
  // workspace directly.
  const [welcome] = useState(() => !navigation?.hasEnteredWorkspace() && justSignedIn());
  const [entryRequested, setEntryRequested] = useState(false);
  const [entry, setEntry] = useState(welcome ? 'intro' : 'open');
  const mainRef = useRef(null);
  const pageRef = useRef(null);
  useHomeLiquidGlass(pageRef);
  const requestEntry = useCallback(() => setEntryRequested(true), []);

  const setImmersiveSection = navigation?.setImmersiveSection;
  React.useLayoutEffect(() => { setImmersiveSection?.(entry === 'intro' ? 0 : 1); }, [entry, setImmersiveSection]);

  // Read in the initializer, removed after mount (StrictMode renders twice). The
  // marker is presentation only and never establishes a session.
  useEffect(() => { forgetSignInMarker(); }, []);
  useEffect(() => { if (signedIn && entry === 'open') navigation?.enterWorkspace(); }, [signedIn, entry, navigation]);

  useEffect(() => {
    if (entry === 'open' || status === 'loading') return;
    if (!signedIn) setEntry('open'); // Failed checks must expose recovery actions.
    else if (entry === 'intro' && entryRequested) setEntry('revealing');
  }, [entry, entryRequested, signedIn, status]);

  useEffect(() => {
    if (entry !== 'revealing') return undefined;
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const finish = () => setEntry('open');
    const sync = () => { if (query?.matches) finish(); };
    if (query?.matches) { finish(); return undefined; }
    // A bounded fallback also completes entry if animation events are suppressed.
    const timer = window.setTimeout(finish, 1200);
    query?.addEventListener?.('change', sync);
    return () => { window.clearTimeout(timer); query?.removeEventListener?.('change', sync); };
  }, [entry]);

  useEffect(() => {
    if (entry === 'open') { mainRef.current?.focus({ preventScroll: true }); return undefined; }
    document.documentElement.classList.add('home-intro-active');
    return () => document.documentElement.classList.remove('home-intro-active');
  }, [entry]);

  useEffect(() => {
    if (entry !== 'intro') return undefined;
    const wheel = event => { event.preventDefault(); if (Math.abs(event.deltaY) + Math.abs(event.deltaX) > 1) requestEntry(); };
    const key = event => {
      const entryKey = event.key.length === 1 || ['Enter', 'Tab', 'Escape', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', 'Home', 'End'].includes(event.key);
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || !entryKey) return;
      event.preventDefault(); requestEntry();
    };
    window.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('wheel', wheel); window.removeEventListener('keydown', key); };
  }, [entry, requestEntry]);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const previous = { html: html.style.cssText, body: body.style.cssText, title: document.title };
    html.classList.add('home-route');
    html.style.fontSize = '62.5%'; html.style.overflow = 'auto'; html.style.height = 'auto';
    body.style.overflow = 'visible'; body.style.height = 'auto';
    document.title = 'Home | Popular Consulting';
    return () => {
      html.classList.remove('home-route');
      html.style.cssText = previous.html; body.style.cssText = previous.body; document.title = previous.title;
    };
  }, []);

  return <div ref={pageRef} className="home-page" data-entry={entry}>
    {!navigation?.persistentImmersiveBackground && <HomeBackground activeSection={entry === 'intro' ? 0 : 1} />}
    {entry !== 'open' && <section className="home-intro" aria-label="Welcome"
      onTouchEnd={event => {
        // Complete the gesture before removing its target. In reduced motion,
        // a synthesized click could otherwise land on a newly revealed card.
        event.preventDefault(); requestEntry();
      }} onClick={requestEntry}>
      <HeroLogo active={entry === 'intro'} onEnter={requestEntry} immediate={false}
        label="Popular Consulting, enter your workspace" />
      <p className="home-intro-status" role="status">{status === 'loading' || entryRequested ? 'Opening your workspace.' : 'Interact to enter your workspace.'}</p>
    </section>}
    <div className="home-stage" aria-hidden={entry !== 'open' ? true : undefined} inert={entry !== 'open' ? '' : undefined}>
    <a className="home-skip" href="#workspace">Skip to workspace</a>
    <NavMenu standalone />
    <main ref={mainRef} id="workspace" className="home-main" tabIndex={-1} aria-labelledby="home-title">
      {signedIn ? <div className="auth-protected-content">
        <header className="home-welcome">
          <h1 id="home-title">Welcome back.</h1>
        </header>
        <section className="home-bento" aria-label="Your tools">
          {tools.map(tool => tool === CALENDAR_WIDGET ? <HomeCalendarWidget key={tool.id} /> : <a key={tool.id} className={`aetheris-card home-tool home-tool--${tool.id}`} href={tool.href}
            aria-labelledby={`home-${tool.id}-title`} aria-describedby={`home-${tool.id}-description`}>
            {tool.id === 'popcan' && <CanvasCardSketch />}
            <div className="home-tool-top"><span>{tool.category}</span></div>
            <div className="home-tool-art" aria-hidden="true">{tool.id === 'orb'
              ? <HomeOrbField active={entry === 'open'} isDark={isDark} fallback={<ToolArtwork kind="orb" />} />
              : <ToolArtwork kind={tool.id} />}</div>
            <div className="home-tool-copy"><h2 id={`home-${tool.id}-title`}>{tool.title}</h2>
              <p id={`home-${tool.id}-description`}>{tool.description}</p>
              <span className="home-tool-action" aria-hidden="true">{tool.action}<span>→</span></span>
            </div>
          </a>)}
        </section>
      </div> : <section className="home-session" aria-busy={status === 'loading'}>
        <p className="home-eyebrow">Popular Consulting / Your workspace</p>
        <h1 id="home-title">{status === 'loading' ? 'Opening your workspace.' : status === 'unavailable' ? 'Unable to check your session.' : 'Sign in to your workspace.'}</h1>
        <p role="status">{status === 'loading' ? 'Checking your session…' : status === 'unavailable' ? 'Please try again to open your tools.' : 'Your session has ended. Sign in to continue.'}</p>
        {status === 'unavailable' && <button className="home-session-action" type="button" onClick={refresh}>Try again</button>}
        {status === 'anonymous' && <a className="home-session-action" href="/login">Sign in <span aria-hidden="true">↗</span></a>}
        {status !== 'loading' && <a className="home-return" href="/">Back to the main site</a>}
      </section>}
    </main>
    <footer className="home-footer">
      <div className="home-footer-pill">
        <span>Popular Consulting © {new Date().getFullYear()}</span>
        <div className="home-footer-separator" aria-hidden="true" />
        <img src={logo} width="26" height="26" alt="" aria-hidden="true" />
      </div>
    </footer>
    </div>
  </div>;
}

const SIGNED_IN_MARKER = 'signed-in';
const justSignedIn = () => {
  try { return new URLSearchParams(window.location.search).get(SIGNED_IN_MARKER) === '1'; } catch { return false; }
};
const forgetSignInMarker = () => {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(SIGNED_IN_MARKER)) return;
    url.searchParams.delete(SIGNED_IN_MARKER);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch { /* The marker only selects the intro. */ }
};

export default function HomePage() {
  return <ThemeProvider enableBackground={false}><HomeContent /></ThemeProvider>;
}
