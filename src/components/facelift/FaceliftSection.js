// The /faceliftpreview homepage sections. They are foreground only: the live
// field (or the dark black hole), the logo's flip and zoom-through, the section
// snapping and the section dots all come from the existing immersive shell.
//
// Composition follows the commercials: type set directly on the field, one
// idea per section, the chromatic offset reserved for the hero line and
// "pop!". The only renderer this page adds is the Services field: one
// localized, half-resolution CreatorOSFieldCanvas (the Home Orb card's
// pattern), paused whenever Services is not the active section.
import React, { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { useThemeMode } from "../../contexts/ThemeContext";
import { hasHardwareWebGL, isMobileTier } from "../../utils/deviceTier";
import { METABLOOM_ACTION_IDS, getDefaultMetabloomAction, resolveMetabloomAction } from "../metabloomActions";
import METABLOOM_PROTOCOL from "../metabloomProtocol.json";
import {
  FACELIFT_ADOPTION,
  FACELIFT_APPS,
  FACELIFT_CONTACT,
  FACELIFT_DEMO,
  FACELIFT_FLOWS,
  FACELIFT_HERO,
  FACELIFT_SECTIONS,
  FACELIFT_SERVICES,
  FACELIFT_STORY,
  goToFaceliftSection,
} from "./faceliftContent";
import { END_CARD_COLOURS, POP_PERIOD_MS, PopBloom, PopButton, PopWord } from "./FaceliftPop";
import streakLogo from "../../assets/icons/logo2026-streak.webp";
import "./FaceliftPreview.css";

const CreatorOSFieldCanvas = React.lazy(() => Promise.all([
  import("../CreatorOSFieldCanvas"),
  import("../CreatorOSFieldCanvas.css"),
]).then(([module]) => module));

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export const useReducedMotion = () => {
  const [reduced, setReduced] = useState(
    () => Boolean(window.matchMedia?.(REDUCED_MOTION_QUERY)?.matches),
  );
  useEffect(() => {
    const query = window.matchMedia?.(REDUCED_MOTION_QUERY);
    const sync = () => setReduced(Boolean(query?.matches));
    query?.addEventListener?.("change", sync);
    return () => query?.removeEventListener?.("change", sync);
  }, []);
  return reduced;
};

const Arrow = ({ direction = "right" }) => (
  <svg
    className={`fl-icon fl-icon--${direction}`}
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M5 12h14m-6-6 6 6-6 6"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

// An SVG like Arrow: a text glyph inside the inline-flex link picked up its
// own, separate underline.
const ReplayIcon = () => (
  <svg className="fl-icon fl-icon--replay" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.3h4.3"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const External = () => (
  <span className="fl-external" aria-hidden="true">↗</span>
);

const NewTab = () => <span className="fl-visually-hidden"> (opens in a new tab)</span>;

const INTERACTIVE = "a, button, input, textarea, select, summary, label";

/* The Popular Consulting mark: a centre ring and three rings at 120°, merged
   into one even-odd path (identical to src/assets/icons/popcon_svg.svg). */
export const LOGO_PATH = `M 59.38955 76.235598 A 41.25 41.25 0 1 1 140.61045 76.235598 A 2.5 2.5 0 0 0 142.439021 79.092741 A 41.25 41.25 0 1 1 101.828571 147.12912 A 2.5 2.5 0 0 0 98.171429 147.12912 A 41.25 41.25 0 1 1 57.560979 79.092741 A 2.5 2.5 0 0 0 59.38955 76.235598 Z
M 66.252483 69.409355 A 33.75 33.75 0 1 1 133.747517 69.409355 A 2.5 2.5 0 0 1 129.462118 71.128802 A 41.25 41.25 0 0 0 70.537882 71.128802 A 2.5 2.5 0 0 1 66.252483 69.409355 Z
M 143.325531 87.207 A 33.75 33.75 0 1 1 109.507971 144.162892 A 2.5 2.5 0 0 1 110.53553 139.881889 A 41.25 41.25 0 0 0 140.058797 90.158492 A 2.5 2.5 0 0 1 143.325531 87.207 Z
M 90.492029 144.162892 A 33.75 33.75 0 1 1 56.674469 87.207 A 2.5 2.5 0 0 1 59.941203 90.158492 A 41.25 41.25 0 0 0 89.46447 139.881889 A 2.5 2.5 0 0 1 90.492029 144.162892 Z
M 133.75 100 A 33.75 33.75 0 1 1 66.25 100 A 33.75 33.75 0 1 1 133.75 100 Z`;

/* ── 0 · Hero ─────────────────────────────────────────────────────────────
   The field and the flipping mark open alone, as they always have; the line
   arrives after the mark. Clicks and taps anywhere but a control ripple the
   live field. */
// The brand mark as a flat, static badge (phones, where the animated logo is
// not used): lime face with the commercial's pink and blue offsets.
const StaticMark = () => (
  <svg className="fl-static-mark" viewBox="20 20 160 150" aria-hidden="true">
    <path d={LOGO_PATH} fill="var(--pc-blue)" fillRule="evenodd" transform="translate(-6 6)" />
    <path d={LOGO_PATH} fill="var(--pc-pink)" fillRule="evenodd" transform="translate(-3 3)" />
    <path d={LOGO_PATH} fill="var(--pc-lime)" fillRule="evenodd" />
  </svg>
);

// The first visit opens like the live site: the centred mark (HeroLogo) alone. Once the mark has faded in (1.7 s, over 1 s) and held a
// moment, it glides up into the hero and the new page rises in after it.
export const FACELIFT_INTRO_SETTLE_MS = 3300;

const setIntroPhase = (phase) => {
  if (phase) document.documentElement.dataset.flIntro = phase;
  else delete document.documentElement.dataset.flIntro;
};

const FaceliftHero = ({ isActive, simple }) => {
  const touchStart = useRef(null);
  const reduced = useReducedMotion();
  const [firstEntry, setFirstEntry] = useState(true);
  // Phones, reduced motion and a visit that opens on another section skip the
  // live-site opening and start settled.
  const [settled, setSettled] = useState(() => simple || !isActive || reduced);
  useEffect(() => {
    if (!isActive) {
      setFirstEntry(false);
      setSettled(true);
    }
  }, [isActive]);
  useEffect(() => {
    if (reduced) setSettled(true);
  }, [reduced]);
  useEffect(() => {
    if (settled) return undefined;
    const timer = window.setTimeout(() => setSettled(true), FACELIFT_INTRO_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [settled]);
  React.useLayoutEffect(() => {
    setIntroPhase(settled ? "settled" : "welcome");
  }, [settled]);
  useEffect(() => () => setIntroPhase(null), []);

  const ripple = (x, y) => window.__addDitherRipple?.(x, y);
  const onClick = (event) => {
    if (event.target.closest?.(INTERACTIVE)) return;
    ripple(event.clientX, event.clientY);
  };
  const onTouchStart = (event) => {
    touchStart.current = event.touches[0];
  };
  const onTouchEnd = (event) => {
    const start = touchStart.current;
    touchStart.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch || event.target.closest?.(INTERACTIVE)) return;
    if (Math.hypot(touch.clientX - start.clientX, touch.clientY - start.clientY) < 10) {
      ripple(touch.clientX, touch.clientY);
    }
  };

  return (
    <section
      className="fl fl-section fl-hero"
      aria-labelledby="fl-hero-title"
      data-active={isActive ? "true" : "false"}
      data-intro={firstEntry ? "first" : "return"}
      data-settled={settled ? "true" : "false"}
      onClick={onClick}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="fl-hero__copy">
        {simple && <StaticMark />}
        <h1 id="fl-hero-title" className="fl-display fl-chroma fl-reveal" style={{ "--i": 0 }}>
          {FACELIFT_HERO.title}
        </h1>
        <p className="fl-hero__lede fl-halo fl-reveal" style={{ "--i": 1 }}>
          {FACELIFT_HERO.lede}
        </p>
        <div className="fl-actions fl-reveal" style={{ "--i": 2 }}>
          <PopButton
            variant="pill"
            reduced={reduced}
            className="fl-pill fl-pill--ink"
            leaves
            onClick={() => goToFaceliftSection(FACELIFT_SECTIONS.CONTACT)}
          >
            {FACELIFT_HERO.primaryAction}
            <Arrow />
          </PopButton>
          <PopButton
            variant="text"
            reduced={reduced}
            className="fl-textlink fl-halo"
            leaves
            onClick={() => goToFaceliftSection(FACELIFT_SECTIONS.STORY)}
          >
            {FACELIFT_HERO.secondaryAction}
            <Arrow direction="down" />
          </PopButton>
        </div>
      </div>
    </section>
  );
};

/* ── 1 · Story ────────────────────────────────────────────────────────────
   The commercial's turn, full-bleed: the lights are out while three systems
   sit apart and a data blip shuttles between them (Copy. Retype. Repeat.).
   Then they move onto the mark's own ring centres, the real mark resolves
   over them, and the lights come on. */
const MARK_ORIGIN = { x: 0, y: -10, scale: 2 }; // mark centre lands at (200, 190)
const markPoint = (x, y) => ({
  x: MARK_ORIGIN.x + x * MARK_ORIGIN.scale,
  y: MARK_ORIGIN.y + y * MARK_ORIGIN.scale,
});
const RING_CENTERS = {
  top: markPoint(100, 69),
  left: markPoint(73.153, 115.5),
  right: markPoint(126.847, 115.5),
};
const SYSTEM_LAYOUT = Object.freeze({
  problem: [
    { x: 78, y: 190, scale: 0.86, label: [0, 4] },
    { x: 200, y: 120, scale: 0.86, label: [0, 4] },
    { x: 322, y: 190, scale: 0.86, label: [0, 4] },
  ],
  fixed: [
    { ...RING_CENTERS.left, scale: 1.5, label: [-30, 128] },
    { ...RING_CENTERS.top, scale: 1.5, label: [0, -106] },
    { ...RING_CENTERS.right, scale: 1.5, label: [30, 128] },
  ],
});

const FaceliftStory = ({ isActive }) => {
  const reduced = useReducedMotion();
  const [connected, setConnected] = useState(reduced);
  const [userChose, setUserChose] = useState(false);
  const titleId = useId();
  const markId = useId().replace(/:/g, "");
  const { problem, fix } = FACELIFT_STORY;

  // Each visit replays the beat once: problem, then the fix. Leaving resets it.
  // Reduced motion opens on the fix with no timer.
  useEffect(() => {
    if (!isActive) {
      setUserChose(false);
      setConnected(reduced);
      return undefined;
    }
    if (reduced || userChose) return undefined;
    const timer = window.setTimeout(() => setConnected(true), 4600);
    return () => window.clearTimeout(timer);
  }, [isActive, reduced, userChose]);

  const toggle = () => {
    setUserChose(true);
    setConnected((value) => !value);
  };

  const layout = connected ? SYSTEM_LAYOUT.fixed : SYSTEM_LAYOUT.problem;
  const state = connected ? "fixed" : "problem";
  const diagramLabel = connected
    ? "Invoices, orders and inventory joined around one accountable person, forming the Popular Consulting mark."
    : "Invoices, orders and inventory sitting apart, with data being copied between them by hand.";

  return (
    <section
      className="fl fl-section fl-story"
      aria-labelledby={titleId}
      data-state={state}
      data-active={isActive ? "true" : "false"}
    >
      <span className="fl-story__day" aria-hidden="true" />
      <div className="fl-wrap fl-story__grid">
        <div className="fl-story__copy fl-reveal" style={{ "--i": 0 }}>
          <div className="fl-story__states">
            <div
              className="fl-story__state fl-story__state--problem"
              aria-hidden={connected}
              inert={connected ? "" : undefined}
            >
              <p className="fl-eyebrow">{problem.eyebrow}</p>
              <h2 className="fl-heading" id={connected ? undefined : titleId}>
                {problem.title}
                <span className="fl-heading__follow">{problem.follow}</span>
              </h2>
              <p className="fl-beats">
                {FACELIFT_STORY.beats.map((beat, index) => (
                  <React.Fragment key={beat}>
                    {index > 0 && " "}
                    <span style={{ "--beat": index }}>{beat}</span>
                  </React.Fragment>
                ))}
              </p>
              <p className="fl-body">{problem.body}</p>
            </div>
            <div
              className="fl-story__state fl-story__state--fix"
              aria-hidden={!connected}
              inert={!connected ? "" : undefined}
            >
              <p className="fl-eyebrow">{fix.eyebrow}</p>
              <h2 className="fl-heading" id={connected ? titleId : undefined}>
                {fix.title}
                <span className="fl-heading__follow">{fix.follow}</span>
              </h2>
              <p className="fl-body">{fix.body}</p>
              <p className="fl-proof-line">
                <span className="fl-eyebrow">{fix.proofEyebrow}</span>
                <a className="fl-proof" href={fix.proofHref} target="_blank" rel="noopener noreferrer">
                  {fix.proofLabel}
                  <External />
                  <NewTab />
                </a>
              </p>
            </div>
          </div>
          <PopButton
            variant="text"
            reduced={reduced}
            className="fl-textlink fl-story__toggle"
            aria-pressed={connected}
            onClick={toggle}
          >
            {connected ? FACELIFT_STORY.replayAction : FACELIFT_STORY.connectAction}
            {connected
              ? <ReplayIcon />
              : <Arrow />}
          </PopButton>
        </div>

        <figure className="fl-stage fl-reveal" style={{ "--i": 1 }}>
          <svg
            className="fl-stage__svg"
            viewBox="0 0 400 360"
            role="img"
            aria-label={diagramLabel}
          >
            <defs>
              <path id={`${markId}-mark`} d={LOGO_PATH} fillRule="evenodd" />
            </defs>
            <g className="fl-links" aria-hidden="true">
              <path d="M112 172 C 130 152, 146 138, 163 130" />
              <path d="M237 130 C 254 138, 270 152, 288 172" />
              <path d="M110 222 C 170 254, 230 254, 290 222" />
            </g>
            <g
              className="fl-mark"
              transform={`translate(${MARK_ORIGIN.x} ${MARK_ORIGIN.y}) scale(${MARK_ORIGIN.scale})`}
              aria-hidden="true"
            >
              <g className="fl-mark__inner">
                <use href={`#${markId}-mark`} className="fl-mark__blue" transform="translate(-4 4)" />
                <use href={`#${markId}-mark`} className="fl-mark__pink" transform="translate(-2 2)" />
                <use href={`#${markId}-mark`} className="fl-mark__lime" />
              </g>
            </g>
            {FACELIFT_STORY.systems.map((name, index) => {
              const node = layout[index];
              return (
                <g
                  key={name}
                  className="fl-node"
                  style={{ transform: `translate(${node.x}px, ${node.y}px)` }}
                  aria-hidden="true"
                >
                  <g className="fl-node__scale" style={{ transform: `scale(${node.scale})` }}>
                    <circle className="fl-node__ring" r="50" />
                  </g>
                  <text
                    className="fl-node__label"
                    style={{ transform: `translate(${node.label[0]}px, ${node.label[1]}px)` }}
                  >
                    {name.toUpperCase()}
                  </text>
                </g>
              );
            })}
            <rect className="fl-blip" x="-5" y="-5" width="10" height="10" rx="2.5" aria-hidden="true" />
          </svg>
          <figcaption className="fl-stage__caption">{fix.promise.join(" · ")}</figcaption>
        </figure>
      </div>
    </section>
  );
};

/* ── 2 · Services ─────────────────────────────────────────────────────────
   Four sections, one per service, AI first. Each has its own visual, with no
   porthole: Metabloom is the focal point of a condensed chat, the contour
   terrain fills an app window that draws itself, the water study runs as a
   river carrying a custom flow, and Forward Pass runs as a band that a
   team's adoption crosses. A section's field exists only while it is active,
   so the page never holds more than one field context. */
export const canRenderServiceField = () => hasHardwareWebGL && !isMobileTier;
export const canRenderPortholeField = canRenderServiceField;
// A section's field arrives after the previous section's has faded out and
// unmounted, so the page never holds two field contexts.
const FIELD_ARRIVAL_DELAY_MS = 550;
const FIELD_LEAVE_MS = 450;
// Every animation in Services runs at this pace (1.25 = 20% slower than the
// first cut). CSS durations in the section carry the same factor.
const SERVICES_PACE = 1.25;
const FLOW_LOOP_MS = Math.round(6400 * SERVICES_PACE);
const APP_ROTATION_MS = Math.round(6500 * SERVICES_PACE);

// Expressions are the /orb page's emotes: each names a Metabloom action and
// carries its own intensity and duration. Like MetabloomAvatar, the field
// needs the action's code and colourway plus that intensity and duration; an
// expression sent without its intensity plays at zero and shows nothing.
const EMOTES = new Map(METABLOOM_PROTOCOL.emotes.map((emote) => [emote.id, emote]));
const actionIndex = (id) => Math.max(0, METABLOOM_ACTION_IDS.indexOf(id));
const avatarEmote = (id) => {
  const emote = EMOTES.get(id) || EMOTES.get("neutral");
  const action = resolveMetabloomAction(emote.action) || getDefaultMetabloomAction();
  return {
    code: actionIndex(action.id),
    intensity: emote.intensity,
    duration: Math.round(emote.duration * SERVICES_PACE),
    colors: action.colors,
  };
};
const emoteDuration = (id) => Math.round((EMOTES.get(id)?.duration || 1800) * SERVICES_PACE);

/* The river: five steps on a Catmull-Rom curve in a 500-unit box. The blip's
   keyframes are sampled at constant speed with a pause at each step, so the
   CSS (user-unit translates, which scale with the viewBox) matches the drawn
   curve in every browser. */
const FLOW_POINTS = [[92, 74], [384, 132], [138, 252], [386, 334], [206, 440]];

const buildFlowGeometry = () => {
  const p = FLOW_POINTS;
  const at = (i) => p[Math.max(0, Math.min(p.length - 1, i))];
  const segments = [];
  for (let i = 0; i < p.length - 1; i += 1) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    segments.push([
      p1,
      [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
      [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6],
      p2,
    ]);
  }
  const bez = ([a, b, c, d], t) => {
    const u = 1 - t;
    return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]);
  };
  const path = `M ${p[0].join(" ")} ${segments.map(([, b, c, d]) => `C ${b.join(" ")}, ${c.join(" ")}, ${d.join(" ")}`).join(" ")}`;
  const SAMPLES = 14;
  const runs = segments.map((seg) => {
    const pts = Array.from({ length: SAMPLES + 1 }, (_, j) => bez(seg, j / SAMPLES));
    let length = 0;
    const cumulative = [0];
    for (let j = 1; j < pts.length; j += 1) {
      length += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]);
      cumulative.push(length);
    }
    return { pts, cumulative, length };
  });
  const totalLength = runs.reduce((sum, run) => sum + run.length, 0);
  const PAUSE = 0.07; // share of the loop spent at each step
  const FADE = 0.05; // tail of the loop where the lights reset
  const travel = 1 - PAUSE * p.length - FADE;
  const frames = [];
  const arrivals = [];
  let time = 0;
  const pct = (t) => `${(t * 100).toFixed(2)}%`;
  const move = ([x, y]) => `transform: translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  p.forEach((point, i) => {
    arrivals.push(time);
    frames.push(`${pct(time)} { ${move(point)} }`);
    time += PAUSE;
    frames.push(`${pct(time)} { ${move(point)} }`);
    const run = runs[i];
    if (!run) return;
    run.pts.slice(1).forEach((pt, j) => {
      frames.push(`${pct(time + (run.cumulative[j + 1] / totalLength) * travel)} { ${move(pt)} }`);
    });
    time += (run.length / totalLength) * travel;
  });
  frames.push(`100% { ${move(p[p.length - 1])} }`);
  const lights = arrivals.map((t, i) => `@keyframes fl-flow-lit-${i} {
  0%, ${pct(Math.max(0, t - 0.001))} { opacity: 0; }
  ${pct(t + 0.02)}, ${pct(1 - FADE)} { opacity: 1; }
  100% { opacity: 0; }
}`).join("\n");
  const css = `@keyframes fl-flow-blip {\n${frames.join("\n")}\n}\n${lights}`;
  return { path, css };
};

const FLOW = buildFlowGeometry();

const riverMask = (() => {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 500 500'><filter id='f' x='-20%' y='-20%' width='140%' height='140%'><feGaussianBlur stdDeviation='18'/></filter><path d='${FLOW.path}' fill='none' stroke='#000' stroke-width='112' stroke-linecap='round' stroke-linejoin='round' filter='url(#f)'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();

// The app window the contour terrain fills (custom software).
const screenMask = (() => {
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 500 500'><filter id='f'><feGaussianBlur stdDeviation='6'/></filter><rect x='34' y='70' width='432' height='360' rx='20' fill='#000' filter='url(#f)'/></svg>";
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
})();

const FlowOverlay = ({ isActive, reduced }) => {
  const [flowIndex, setFlowIndex] = useState(0);
  const flow = FACELIFT_FLOWS[flowIndex];
  const animate = isActive && !reduced;
  const next = () => setFlowIndex((value) => (value + 1) % FACELIFT_FLOWS.length);
  return (
    <div className="fl-flow">
      <style>{FLOW.css}</style>
      <svg className="fl-flow__svg" viewBox="0 0 500 500" aria-hidden="true">
        <path className="fl-flow__line" d={FLOW.path} />
        {FLOW_POINTS.map(([x, y], i) => (
          <g key={i} className="fl-flow__node" transform={`translate(${x} ${y})`}>
            <circle className="fl-flow__ring fl-flow__ring--blue" r="20" transform="translate(-5 5)" />
            <circle className="fl-flow__ring fl-flow__ring--pink" r="20" transform="translate(-2.5 2.5)" />
            <circle className="fl-flow__ring fl-flow__ring--lime" r="20" />
            <circle
              className="fl-flow__lit"
              r="9"
              style={animate ? { animation: `fl-flow-lit-${i} ${FLOW_LOOP_MS}ms linear infinite` } : undefined}
            />
          </g>
        ))}
        <g key={flowIndex} className="fl-flow__labels">
          {FLOW_POINTS.map(([x, y], i) => (
            <text key={i} x={x} y={y + 44} textAnchor="middle" className="fl-flow__label">
              {flow.steps[i]}
            </text>
          ))}
        </g>
        {animate && (
          <g
            className="fl-flow__blip"
            style={{ animation: `fl-flow-blip ${FLOW_LOOP_MS}ms linear infinite` }}
            onAnimationIteration={next}
          >
            <rect x="-6" y="-6" width="12" height="12" rx="3" />
          </g>
        )}
      </svg>
      <ExampleCaption eyebrow="Example flow" name={flow.name} onNext={next} />
      <ol className="fl-visually-hidden">
        {flow.steps.map((step) => <li key={step}>{step}</li>)}
      </ol>
    </div>
  );
};

const Tick = () => (
  <span className="fl-demo__tick" aria-hidden="true">
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none">
      <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </span>
);

/* Demo timing, in ms from the start of a scene, at the section's pace
   (SERVICES_PACE stretches every beat). */
const sceneBeats = () => {
  const at = (ms) => Math.round(ms * SERVICES_PACE);
  const sent = at(600);
  return {
    sent,
    thinking: sent + at(450),
    reply: sent + at(2100),
    card: sent + at(2800),
    quiet: sent + at(4000),
    press: sent + at(4250),
    done: sent + at(4650),
    next: sent + at(6900),
  };
};

// Condensed versions of the real chat cards: the same parts, fewer rows.
const DemoCard = ({ scene, phase }) => {
  const { card } = scene;
  return (
    <div className="fl-chat__card">
      <p className="fl-chat__card-head">
        <span className="fl-chat__kind">{card.kind}</span>
        <span className="fl-chat__meta">{card.meta}</span>
      </p>
      <p className="fl-chat__card-title">{card.title}</p>
      {card.stories && (
        <ul className="fl-chat__stories">
          {card.stories.slice(0, 2).map((story, i) => (
            <li key={story.head} className="fl-chat__story">
              <span className={`fl-chat__thumb fl-chat__thumb--${i}`} aria-hidden="true" />
              <span className="fl-chat__story-text">
                <span className="fl-chat__story-head">{story.head}</span>
                <span className="fl-chat__why">{story.why}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {card.lines && (
        <>
          <ul className="fl-chat__lines">
            {card.lines.map((line) => (
              <li key={line.item}><span>{line.item}<small>{line.qty}</small></span><span className="fl-chat__mono">{line.amount}</span></li>
            ))}
          </ul>
          <p className="fl-chat__total"><span>Total incl. {card.tax[0]}</span><strong className="fl-chat__mono">{card.total}</strong></p>
        </>
      )}
      {card.days && (
        <>
          <div className="fl-chat__week" aria-hidden="true">
            {card.days.map((day, d) => (
              <span key={day} className="fl-chat__day">
                <span className="fl-chat__day-label">{day}</span>
                {card.busy[d].map((busy, slot) => (
                  <span key={slot} className={`fl-chat__slot${busy ? " is-busy" : ""}${card.pick[0] === d && card.pick[1] === slot ? " is-picked" : ""}`} />
                ))}
              </span>
            ))}
          </div>
          <p className="fl-chat__receipt"><Tick />{card.details[0][1]} · {card.receipt}</p>
        </>
      )}
      {card.fields && (
        <>
          <dl className="fl-chat__fields">
            {card.fields.map(([term, value]) => (
              <React.Fragment key={term}><dt>{term}</dt><dd>{value}</dd></React.Fragment>
            ))}
          </dl>
          <p className="fl-chat__send">
            {phase === "sent" ? (
              <span className="fl-chat__receipt fl-chat__enter"><Tick />{card.sent}</span>
            ) : (
              <>
                <span className={`fl-chat__button${phase === "press" ? " is-pressed" : ""}`} aria-hidden="true">{card.send}</span>
                <span className="fl-chat__guard">{card.guard}</span>
              </>
            )}
          </p>
        </>
      )}
    </div>
  );
};

// Each visit opens with a greeting: once the creature has arrived it does
// the /orb "warm" emote (welcome), then the chat stays empty for a moment so
// the visitor can take in the section before the first message is sent.
const GREETING_MS = 2000;
const GREETING_TALK_MS = 1200;
const DEMO_START_MS = 6000;

const MetabloomChat = ({ isActive, reduced, onExpression }) => {
  const scenes = FACELIFT_DEMO.scenes;
  const [sceneIndex, setSceneIndex] = useState(0);
  const [greeting, setGreeting] = useState(true);
  const [now, setNow] = useState(0);
  const scene = scenes[sceneIndex];
  const beats = sceneBeats(scene);
  const playing = isActive && !reduced;

  useEffect(() => {
    if (!isActive) {
      setSceneIndex(0);
      setGreeting(true);
    }
  }, [isActive]);

  useEffect(() => {
    if (!isActive || !greeting) return undefined;
    if (reduced) {
      setGreeting(false);
      return undefined;
    }
    const timers = [
      window.setTimeout(() => onExpression({ emote: "warm", talking: true }), GREETING_MS),
      window.setTimeout(() => onExpression({ talking: false }), GREETING_MS + GREETING_TALK_MS),
      window.setTimeout(() => setGreeting(false), DEMO_START_MS),
    ];
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [isActive, greeting, reduced, onExpression]);

  // One clock per scene drives every beat; Metabloom notices, listens,
  // thinks, answers with the scene's expression, and settles.
  useEffect(() => {
    if (!isActive || greeting) return undefined;
    if (reduced) {
      setNow(Number.POSITIVE_INFINITY);
      onExpression({ emote: scene.emotes[scene.emotes.length - 1], talking: false });
      return undefined;
    }
    const timers = [];
    const at = (ms, fn) => timers.push(window.setTimeout(fn, ms));
    setNow(0);
    const start = performance.now();
    const tick = window.setInterval(() => setNow(performance.now() - start), 50);
    at(beats.sent, () => onExpression({ emote: "listening", talking: false }));
    at(beats.thinking, () => onExpression({ emote: "reflective", talking: false }));
    // The reply plays its chain of emotes, each for its own duration.
    let offset = beats.reply;
    scene.emotes.forEach((emote, i) => {
      at(offset, () => onExpression({ emote, talking: i === 0 }));
      offset += emoteDuration(emote);
    });
    at(beats.quiet, () => onExpression({ talking: false }));
    if (scene.id === "email") at(beats.done, () => onExpression({ emote: "relieved", talking: false }));
    at(beats.next - 60, () => window.clearInterval(tick));
    at(beats.next, () => setSceneIndex((value) => (value + 1) % scenes.length));
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.clearInterval(tick);
    };
  }, [isActive, greeting, reduced, scene, beats.sent, beats.thinking, beats.reply, beats.quiet, beats.done, beats.next, scenes.length, onExpression]);

  const show = (beat) => !(playing && greeting) && (!playing || now >= beat);

  return (
    <div className="fl-chat" role="group" aria-label={FACELIFT_DEMO.label}>
      <div key={scene.id} className="fl-chat__thread" aria-hidden={playing ? "true" : undefined}>
        {show(beats.sent) && <p className="fl-chat__user fl-chat__enter">{scene.prompt}</p>}
        {playing && !greeting && now >= beats.thinking && now < beats.reply && (
          <p className="fl-chat__thinking fl-chat__enter"><span /><span /><span /><span className="fl-visually-hidden">{scene.working}</span></p>
        )}
        {show(beats.reply) && (
          <div className="fl-chat__reply fl-chat__enter">
            <p>{scene.reply}</p>
            {show(beats.card) && (
              <div className="fl-chat__enter">
                <DemoCard
                  scene={scene}
                  phase={scene.id !== "email" ? "idle" : show(beats.done) ? "sent" : playing && now >= beats.press ? "press" : "idle"}
                />
              </div>
            )}
          </div>
        )}
      </div>
      {playing && <p className="fl-visually-hidden">{`${scene.prompt} ${scene.reply}`}</p>}
      <p className={`fl-flow__caption fl-chat__caption${playing && greeting ? " is-waiting" : ""}`}>
        <span className="fl-flow__eyebrow">{FACELIFT_DEMO.caption}</span>
        <span className="fl-flow__name">{scene.title}</span>
      </p>
      <p className="fl-visually-hidden">{FACELIFT_DEMO.note}</p>
    </div>
  );
};

const useRotation = (length, intervalMs, running) => {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % length), intervalMs);
    return () => window.clearInterval(timer);
  }, [length, intervalMs, running]);
  return [index, () => setIndex((value) => (value + 1) % length)];
};

const ExampleCaption = ({ eyebrow, name, onNext }) => {
  const reduced = useReducedMotion();
  return (
    <p className="fl-flow__caption">
      <span className="fl-flow__eyebrow">{eyebrow}</span>
      <span className="fl-flow__name">{name}</span>
      <PopButton variant="text" reduced={reduced} className="fl-flow__next" onClick={onNext}>
        Show another
      </PopButton>
    </p>
  );
};

// Custom software: a wireframe that draws itself over the contour terrain.
const APP_ROWS = [128, 212, 296];
const AppOverlay = ({ isActive, reduced }) => {
  const [appIndex, next] = useRotation(FACELIFT_APPS.length, APP_ROTATION_MS, isActive && !reduced);
  const app = FACELIFT_APPS[appIndex];
  return (
    <div className="fl-flow fl-app">
      <svg key={appIndex} className={`fl-flow__svg${isActive && !reduced ? " is-drawing" : ""}`} viewBox="0 0 500 500" aria-hidden="true">
        <rect className="fl-app__line" pathLength="1" x="30" y="66" width="440" height="368" rx="20" style={{ "--d": 0 }} />
        <path className="fl-app__line" pathLength="1" d="M30 110 H470" style={{ "--d": 1 }} />
        <path className="fl-app__line" pathLength="1" d="M138 110 V434" style={{ "--d": 2 }} />
        <circle className="fl-app__dot" cx="54" cy="88" r="5" />
        <circle className="fl-app__dot fl-app__dot--pink" cx="72" cy="88" r="5" />
        <circle className="fl-app__dot fl-app__dot--blue" cx="90" cy="88" r="5" />
        <text className="fl-app__title fl-app__fade" x="156" y="94" style={{ "--d": 2 }}>{app.name}</text>
        {app.nav.map((item, i) => (
          <text key={item} className="fl-app__nav fl-app__fade" x="52" y={150 + i * 40} style={{ "--d": 3 + i * 0.5 }}>{item}</text>
        ))}
        {app.cards.map((card, i) => (
          <g key={card} className="fl-app__fade" style={{ "--d": 4 + i }}>
            <rect className="fl-app__card" x="156" y={APP_ROWS[i]} width="296" height="68" rx="12" />
            <rect className="fl-app__chip" x="172" y={APP_ROWS[i] + 22} width="24" height="24" rx="7" />
            <text className="fl-app__card-text" x="208" y={APP_ROWS[i] + 39}>{card}</text>
          </g>
        ))}
      </svg>
      <ExampleCaption eyebrow="Example build" name={app.name} onNext={next} />
      <ul className="fl-visually-hidden">
        {app.cards.map((card) => <li key={card}>{card}</li>)}
      </ul>
    </div>
  );
};

// AI strategy & training: text over the Forward Pass band. The network
// itself is the motion; the overlay only names the stages of adoption.
const BandOverlay = () => (
  <div className="fl-flow fl-band">
    <ol className="fl-band__steps">
      {FACELIFT_ADOPTION.steps.map((step) => (
        <li key={step} className="fl-band__step">{step}</li>
      ))}
    </ol>
  </div>
);

// The section's field: shaped by masks inside the service visual, or, for a
// full-bleed service, filling the whole section behind the copy.
const ServiceField = ({ service, isActive, avatar }) => {
  const { isDark } = useThemeMode();
  const [enabled] = useState(canRenderServiceField);
  const [armed, setArmed] = useState(false);
  const [fieldState, setFieldState] = useState("loading");

  // Arriving: mount after a delay and fade in once the field presents.
  // Leaving: fade out with the section, then unmount (releasing the context).
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = isActive
      ? window.setTimeout(() => setArmed(true), FIELD_ARRIVAL_DELAY_MS)
      : window.setTimeout(() => {
        setArmed(false);
        setFieldState((current) => (current === "fallback" ? current : "loading"));
      }, FIELD_LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, isActive]);

  const live = enabled && fieldState !== "fallback";
  const avatarOn = Boolean(service.scene.avatar);
  const shown = live && armed && isActive && fieldState === "ready";
  return (
    <div className="fl-visual__stage" aria-hidden="true">
      <span className="fl-visual__window" data-field={live ? (shown ? "ready" : "waiting") : "fallback"}>
        {service.fallback && (
          <span className={`fl-porthole__fallback fl-porthole__fallback--${service.fallback}`} />
        )}
        {live && armed && (
          <span className="fl-porthole__field">
            <Suspense fallback={null}>
              <CreatorOSFieldCanvas
                isDark={isDark}
                mode={service.scene.mode}
                metabloomSceneTransitions
                metabloomPalette={service.scene.metabloomPalette || "spectral"}
                tidalPalette={service.scene.tidalPalette || "water"}
                contourPalette={service.scene.contourPalette || "spectral"}
                metabloomAvatarEnabled={avatarOn}
                clearGround={avatarOn || Boolean(service.clearGround)}
                skipIntro={Boolean(service.skipIntro)}
                metabloomAvatarAction={avatar.action.code}
                metabloomAvatarIntensity={avatar.action.intensity}
                metabloomAvatarDuration={avatar.action.duration}
                metabloomAvatarColorA={avatar.action.colors[0]}
                metabloomAvatarColorB={avatar.action.colors[1]}
                metabloomAvatarColorC={avatar.action.colors[2]}
                metabloomAvatarVersion={avatar.version}
                metabloomAvatarTalking={avatarOn && avatar.talking}
                pointerReactive={false}
                onReady={() => setFieldState((current) => (current === "fallback" ? current : "ready"))}
                onFieldStateChange={(next) => { if (next === "fallback") setFieldState("fallback"); }}
              />
            </Suspense>
          </span>
        )}
      </span>
    </div>
  );
};

const ServiceVisual = ({ service, isActive, reduced, avatar, onExpression }) => (
  <div
    className="fl-visual fl-reveal"
    style={{ "--i": 1, "--fl-river-mask": riverMask, "--fl-screen-mask": screenMask }}
    data-shape={service.visual}
  >
    {!service.bleed && <ServiceField service={service} isActive={isActive} avatar={avatar} />}
    {service.visual === "orb" && (
      <MetabloomChat isActive={isActive} reduced={reduced} onExpression={onExpression} />
    )}
    {service.visual === "screen" && <AppOverlay isActive={isActive} reduced={reduced} />}
    {service.visual === "river" && <FlowOverlay isActive={isActive} reduced={reduced} />}
    {service.visual === "band" && <BandOverlay />}
  </div>
);

/* Phones: no avatar and no fields. Each service gets one clear, static
   illustration: a finished chat exchange, the app wireframe, or a list of
   steps. Nothing animates or takes input. */
const SimpleSteps = ({ eyebrow, name, steps, start, end }) => (
  <figure className="fl-simple fl-simple--steps">
    <figcaption className="fl-simple__caption">
      <span className="fl-flow__eyebrow">{eyebrow}</span>
      {name && <span className="fl-flow__name">{name}</span>}
    </figcaption>
    {start && <p className="fl-simple__end">{start}</p>}
    <ol className="fl-simple__steps">
      {steps.map((step, i) => (
        <li key={step}>
          <span className="fl-simple__ring" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
    {end && <p className="fl-simple__end">{end}</p>}
  </figure>
);

const SimpleChat = () => {
  const scene = FACELIFT_DEMO.scenes.find((item) => item.id === "invoice") || FACELIFT_DEMO.scenes[0];
  return (
    <figure className="fl-simple fl-simple--chat fl-chat">
      <div className="fl-simple__thread">
        <p className="fl-chat__user">{scene.prompt}</p>
        <div className="fl-chat__reply">
          <p>{scene.reply}</p>
          <DemoCard scene={scene} phase="idle" />
        </div>
      </div>
      <figcaption className="fl-simple__caption">
        <span className="fl-flow__eyebrow">{FACELIFT_DEMO.caption}</span>
        <span className="fl-flow__name">{scene.title}</span>
      </figcaption>
    </figure>
  );
};

const SimpleApp = () => {
  const app = FACELIFT_APPS[0];
  return (
    <figure className="fl-simple fl-simple--app">
      <div className="fl-simple__window">
        <p className="fl-simple__bar">
          <span className="fl-simple__dots" aria-hidden="true"><i /><i /><i /></span>
          {app.name}
        </p>
        <div className="fl-simple__body">
          <ul className="fl-simple__nav">{app.nav.map((item) => <li key={item}>{item}</li>)}</ul>
          <ul className="fl-simple__cards">{app.cards.map((card) => <li key={card}>{card}</li>)}</ul>
        </div>
      </div>
      <figcaption className="fl-simple__caption">
        <span className="fl-flow__eyebrow">Example build</span>
        <span className="fl-flow__name">{app.name}</span>
      </figcaption>
    </figure>
  );
};

const SimpleServiceVisual = ({ service }) => {
  if (service.visual === "orb") return <SimpleChat />;
  if (service.visual === "screen") return <SimpleApp />;
  if (service.visual === "river") {
    const flow = FACELIFT_FLOWS[0];
    return <SimpleSteps eyebrow="Example flow" name={flow.name} steps={flow.steps} />;
  }
  return (
    <SimpleSteps
      eyebrow={FACELIFT_ADOPTION.caption}
      steps={FACELIFT_ADOPTION.steps}
      start={FACELIFT_ADOPTION.start}
      end={FACELIFT_ADOPTION.end}
    />
  );
};

const FaceliftService = ({ serviceIndex, isActive, simple }) => {
  const reduced = useReducedMotion();
  const [avatar, setAvatar] = useState({ action: avatarEmote("neutral"), version: 0, talking: false });
  const baseId = useId();
  const service = FACELIFT_SERVICES[serviceIndex];
  const total = FACELIFT_SERVICES.length;
  const last = serviceIndex === total - 1;

  const onExpression = useCallback(({ emote, talking }) => {
    setAvatar((current) => ({
      action: emote === undefined ? current.action : avatarEmote(emote),
      version: emote === undefined ? current.version : current.version + 1,
      talking: Boolean(talking),
    }));
  }, []);

  const pad = (n) => String(n).padStart(2, "0");

  return (
    <section
      className="fl fl-section fl-services"
      aria-labelledby={`${baseId}-title`}
      data-active={isActive ? "true" : "false"}
      data-service={service.id}
      data-bleed={service.bleed && !simple ? "true" : undefined}
    >
      {service.bleed && !simple && (
        <div className="fl-bleed">
          <ServiceField service={service} isActive={isActive} avatar={avatar} />
        </div>
      )}
      <div className="fl-wrap fl-services__grid">
        <div className="fl-services__copy fl-reveal" style={{ "--i": 0 }}>
          <p className="fl-eyebrow fl-eyebrow--count">
            Services · {pad(serviceIndex + 1)} / {pad(total)}
          </p>
          <h2 id={`${baseId}-title`} className="fl-heading">{service.title}</h2>
          <p className="fl-lede">{service.lede}</p>
          <p className="fl-body">{service.body}</p>
          <p className="fl-tags">
            {service.tags.map((tag, tagIndex) => (
              <React.Fragment key={tag}>
                {tagIndex > 0 && <span className="fl-tags__sep" aria-hidden="true"> / </span>}
                <span>{tag}</span>
              </React.Fragment>
            ))}
          </p>
          {service.link && (
            <a className="fl-proof" href={service.link.href} target="_blank" rel="noopener noreferrer">
              {service.link.label}
              <External />
              <NewTab />
            </a>
          )}
          {last && (
            <PopButton
              variant="text"
              reduced={reduced}
              className="fl-textlink"
              leaves
              onClick={() => goToFaceliftSection(FACELIFT_SECTIONS.CONTACT)}
            >
              Not sure which? Describe the problem instead
              <Arrow />
            </PopButton>
          )}
        </div>

        {simple ? (
          <SimpleServiceVisual service={service} />
        ) : (
          <ServiceVisual
            service={service}
            isActive={isActive}
            reduced={reduced}
            avatar={avatar}
            onExpression={onExpression}
          />
        )}
      </div>
    </section>
  );
};

/* ── 3 · Contact ──────────────────────────────────────────────────────────
   The commercial's end card: the extruded mark streaking in from the corner,
   "Tell us what needs to work, and we'll make it pop!", and one form with a
   single primary action. It posts to the same inbox as the current site and
   opts into the shell's typing guard (data-section-text-entry). */
// The contact slide's mark is the real 2026 logo (logo2026.png, as in the nav),
// not a redrawing: its rings, offsets and striped streak are hand-drawn and do
// not follow the thin vector mark. logo2026-streak.webp is that artwork with
// its streak carried on, pixel for pixel along the streak's own direction,
// beyond the square so it runs off the corner of the slide unbroken. In the
// 1536px image the face spans x 1114-1499 and y 40-384.
export const ContactMark = () => (
  <img className="fl-contact__logo" src={streakLogo} alt="" aria-hidden="true" draggable="false" decoding="async" />
);

const FaceliftContact = ({ isActive }) => {
  const copy = FACELIFT_CONTACT;
  const baseId = useId();
  const reduced = useReducedMotion();
  const sectionRef = useRef(null);
  const [bloom, setBloom] = useState(null);
  // The pop paints behind the slide's own content, so the heading and the form
  // stay readable: the whole slide on arrival, a disc around the word on hover.
  const onBloom = useCallback((word, { id, arrival }) => {
    const section = sectionRef.current;
    if (!section || !word) return;
    const frame = section.getBoundingClientRect();
    const box = word.getBoundingClientRect();
    const x = box.left + box.width / 2 - frame.left;
    const y = box.top + box.height / 2 - frame.top;
    const width = section.clientWidth;
    const height = section.offsetHeight;
    const radius = arrival
      ? Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
      : box.width * 0.85;
    setBloom({ id, x, y, radius, arrival });
  }, []);
  useEffect(() => {
    if (!bloom) return undefined;
    // While hovering, the next burst replaces this one in the same tick: only
    // ever clear the bloom this timer was set for.
    const timer = window.setTimeout(
      () => setBloom((current) => (current === bloom ? null : current)),
      POP_PERIOD_MS,
    );
    return () => window.clearTimeout(timer);
  }, [bloom]);
  return (
    <section
      className="fl fl-section fl-contact"
      aria-labelledby={`${baseId}-title`}
      data-active={isActive ? "true" : "false"}
      data-bloom={bloom?.arrival ? "slide" : undefined}
      ref={sectionRef}
    >
      {bloom && (
        <div className="fl-contact__bloom" aria-hidden="true">
          <PopBloom burst={bloom} radius={bloom.radius} colours={END_CARD_COLOURS} />
        </div>
      )}
      <div className="fl-contact__mark">
        <ContactMark />
      </div>
      <div className="fl-wrap fl-contact__grid">
        <div className="fl-contact__copy fl-reveal" style={{ "--i": 0 }}>
          <h2 id={`${baseId}-title`} className="fl-heading fl-heading--xl">
            {copy.titleLead} <PopWord text={copy.pop} isActive={isActive} reduced={reduced} onBloom={onBloom} />
          </h2>
          <p className="fl-body fl-halo">{copy.intro}</p>
        </div>

        <form
          className="fl-panel fl-form fl-reveal"
          style={{ "--i": 1 }}
          action={copy.formAction}
          method="POST"
          aria-label={copy.formLabel}
          data-section-text-entry=""
        >
          <input type="hidden" name="source" value="faceliftpreview" />
          <div className="fl-form__row">
            <div className="fl-field">
              <label htmlFor={`${baseId}-name`}>{copy.nameLabel}</label>
              <input id={`${baseId}-name`} className="fl-input" name="name" type="text" autoComplete="name" enterKeyHint="next" required />
            </div>
            <div className="fl-field">
              <label htmlFor={`${baseId}-email`}>{copy.emailLabel}</label>
              <input id={`${baseId}-email`} className="fl-input" name="email" type="email" autoComplete="email" enterKeyHint="next" required />
            </div>
          </div>
          <fieldset className="fl-topics">
            <legend>{copy.topicsLegend}</legend>
            <div className="fl-topics__chips">
              {copy.topics.map((topic) => (
                <label key={topic} className="fl-chip">
                  <input type="checkbox" name="topics" value={topic} />
                  <span>{topic}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="fl-field">
            <label htmlFor={`${baseId}-message`}>{copy.messageLabel}</label>
            <textarea
              id={`${baseId}-message`}
              className="fl-input fl-input--area"
              name="message"
              rows={4}
              placeholder={copy.messagePlaceholder}
              enterKeyHint="send"
              required
            />
          </div>
          <PopButton type="submit" reduced={reduced} className="fl-pill fl-pill--ink fl-pill--block">
            {copy.submitLabel}
            <Arrow />
          </PopButton>
          <p className="fl-form__foot">
            <span>
              {copy.emailLead} <a className="fl-proof" href={copy.emailHref}>{copy.email}</a>
            </span>
            <span className="fl-legal">
              {copy.legal.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
            </span>
          </p>
        </form>
      </div>
    </section>
  );
};

// Phones scroll inside each section; mark a scrolled section so the scrim
// under the floating nav appears. One capture listener serves every section.
let scrolledListeners = 0;
const markScrolled = (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.classList.contains("fl-section")) return;
  const scrolled = target.scrollTop > 4 ? "true" : "false";
  if (target.dataset.scrolled !== scrolled) target.dataset.scrolled = scrolled;
};
const useScrolledSections = () => {
  useEffect(() => {
    if (scrolledListeners === 0) document.addEventListener("scroll", markScrolled, { capture: true, passive: true });
    scrolledListeners += 1;
    return () => {
      scrolledListeners -= 1;
      if (scrolledListeners === 0) document.removeEventListener("scroll", markScrolled, { capture: true });
    };
  }, []);
};

const FaceliftSection = ({ kind, serviceIndex = 0, isActive = false, simple = false }) => {
  useScrolledSections();
  if (kind === "hero") return <FaceliftHero isActive={isActive} simple={simple} />;
  if (kind === "story") return <FaceliftStory isActive={isActive} />;
  if (kind === "service") return <FaceliftService serviceIndex={serviceIndex} isActive={isActive} simple={simple} />;
  if (kind === "contact") return <FaceliftContact isActive={isActive} />;
  return null;
};

export default FaceliftSection;
