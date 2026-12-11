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
import { METABLOOM_ACTION_IDS } from "../metabloomActions";
import {
  FACELIFT_CONTACT,
  FACELIFT_DEMO,
  FACELIFT_FLOWS,
  FACELIFT_HERO,
  FACELIFT_SECTIONS,
  FACELIFT_SERVICES,
  FACELIFT_STORY,
  goToFaceliftSection,
} from "./faceliftContent";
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
const FaceliftHero = ({ isActive }) => {
  const touchStart = useRef(null);
  const [firstEntry, setFirstEntry] = useState(true);
  useEffect(() => {
    if (!isActive) setFirstEntry(false);
  }, [isActive]);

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
      onClick={onClick}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="fl-hero__copy">
        <h1 id="fl-hero-title" className="fl-display fl-chroma fl-reveal" style={{ "--i": 0 }}>
          {FACELIFT_HERO.title}
        </h1>
        <p className="fl-hero__lede fl-halo fl-reveal" style={{ "--i": 1 }}>
          {FACELIFT_HERO.lede}
        </p>
        <div className="fl-actions fl-reveal" style={{ "--i": 2 }}>
          <button
            type="button"
            className="fl-pill fl-pill--ink"
            onClick={() => goToFaceliftSection(FACELIFT_SECTIONS.CONTACT)}
          >
            {FACELIFT_HERO.primaryAction}
            <Arrow />
          </button>
          <button
            type="button"
            className="fl-textlink fl-halo"
            onClick={() => goToFaceliftSection(FACELIFT_SECTIONS.STORY)}
          >
            {FACELIFT_HERO.secondaryAction}
            <Arrow direction="down" />
          </button>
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
    { ...RING_CENTERS.left, scale: 1.5, label: [-22, 102] },
    { ...RING_CENTERS.top, scale: 1.5, label: [0, -100] },
    { ...RING_CENTERS.right, scale: 1.5, label: [22, 102] },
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
      <span className="fl-story__night" aria-hidden="true" />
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
          <button
            type="button"
            className="fl-textlink fl-story__toggle"
            aria-pressed={connected}
            onClick={toggle}
          >
            {connected ? FACELIFT_STORY.replayAction : FACELIFT_STORY.connectAction}
            {connected
              ? <span className="fl-replay" aria-hidden="true">↺</span>
              : <Arrow />}
          </button>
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
   01 / 04 to 04 / 04, AI first. One localized field renders every service
   and changes shape with it: Metabloom floats free beside a scripted chat
   demo, custom software and training keep the mark's porthole, and the
   custom flow runs as a river of water between the steps of a process. The
   canvas is never remounted: its box stays fixed and only CSS transform and
   masks change, so the drawing buffer is never resized while it moves. Every
   copy panel shares one grid cell, so switching never shifts the tabs. */
export const canRenderServiceField = () => hasHardwareWebGL && !isMobileTier;
export const canRenderPortholeField = canRenderServiceField;
const FIELD_ARRIVAL_DELAY_MS = 600;
const SERVICE_DWELL_MS = 7000;
const DEMO_SCENE_MS = 6000;
const FLOW_LOOP_MS = 6400;

const actionIndex = (id) => Math.max(0, METABLOOM_ACTION_IDS.indexOf(id));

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
      <p className="fl-flow__caption">
        <span className="fl-flow__eyebrow">Example flow</span>
        <span className="fl-flow__name">{flow.name}</span>
        <button type="button" className="fl-flow__next" onClick={next}>
          Show another
        </button>
      </p>
      <ol className="fl-visually-hidden">
        {flow.steps.map((step) => <li key={step}>{step}</li>)}
      </ol>
    </div>
  );
};

const Tick = () => (
  <span className="fl-demo__tick" aria-hidden="true">
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
      <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </span>
);

const DemoCard = ({ scene }) => {
  const { card } = scene;
  return (
    <div className="fl-demo__card">
      <p className="fl-demo__card-head">
        <span className="fl-demo__kind">{card.kind}</span>
        <span className="fl-demo__meta">{card.meta}</span>
      </p>
      <p className="fl-demo__card-title">{card.title}</p>
      {card.stories && (
        <ul className="fl-demo__stories">
          {card.stories.map((story, i) => (
            <li key={story.head} className="fl-demo__story">
              <span className={`fl-demo__thumb fl-demo__thumb--${i}`} aria-hidden="true" />
              <span className="fl-demo__story-text">
                <span className="fl-demo__story-head">{story.head}</span>
                <span className="fl-demo__why"><b>Why it matters</b> {story.why}</span>
                <span className="fl-demo__source">{story.source}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {card.lines && (
        <div className="fl-demo__invoice">
          {card.lines.map((line) => (
            <p key={line.item} className="fl-demo__line">
              <span>{line.item}</span><span className="fl-demo__mono">{line.qty}</span><span className="fl-demo__mono fl-demo__amount">{line.amount}</span>
            </p>
          ))}
          <p className="fl-demo__sum"><span>Subtotal</span><span>{card.subtotal}</span></p>
          <p className="fl-demo__sum"><span>{card.tax[0]}</span><span>{card.tax[1]}</span></p>
          <p className="fl-demo__total"><span>Total</span><span>{card.total}</span></p>
          <p className="fl-demo__buttons" aria-hidden="true">
            <span className="fl-demo__btn fl-demo__btn--primary">{card.actions[0]}</span>
            <span className="fl-demo__btn">{card.actions[1]}</span>
          </p>
        </div>
      )}
      {card.days && (
        <div className="fl-demo__calendar">
          <div className="fl-demo__week" aria-hidden="true">
            {card.days.map((day, d) => (
              <span key={day} className="fl-demo__day">
                <span className="fl-demo__day-label">{day}</span>
                {card.busy[d].map((busy, slot) => (
                  <span
                    key={slot}
                    className={`fl-demo__slot${busy ? " is-busy" : ""}${card.pick[0] === d && card.pick[1] === slot ? " is-picked" : ""}`}
                  />
                ))}
              </span>
            ))}
          </div>
          <dl className="fl-demo__details">
            {card.details.map(([term, value]) => (
              <React.Fragment key={term}><dt>{term}</dt><dd>{value}</dd></React.Fragment>
            ))}
          </dl>
          <p className="fl-demo__receipt fl-demo__late"><Tick />{card.receipt}<span className="fl-demo__undo" aria-hidden="true">{card.undo}</span></p>
        </div>
      )}
      {card.fields && (
        <div className="fl-demo__email">
          <dl className="fl-demo__details">
            {card.fields.map(([term, value]) => (
              <React.Fragment key={term}><dt>{term}</dt><dd>{value}</dd></React.Fragment>
            ))}
          </dl>
          <p className="fl-demo__message">{card.body}</p>
          <p className="fl-demo__send">
            <span className="fl-demo__btn fl-demo__btn--primary fl-demo__press" aria-hidden="true">{card.send}</span>
            <span className="fl-demo__guard">{card.guard}</span>
            <svg className="fl-demo__cursor" width="18" height="22" viewBox="0 0 20 24" aria-hidden="true">
              <path d="M2 2l14 9-6.5 1.6L13 20l-3 1.4-3.3-7.4L2 18z" />
            </svg>
          </p>
          <p className="fl-demo__receipt fl-demo__sent"><Tick />{card.sent}</p>
        </div>
      )}
    </div>
  );
};

const MetabloomDemo = ({ isActive, reduced, onExpression, onEngage }) => {
  const [sceneIndex, setSceneIndex] = useState(0);
  const [manual, setManual] = useState(false);
  const [run, setRun] = useState(0);
  const scenes = FACELIFT_DEMO.scenes;
  const scene = scenes[sceneIndex];
  const playing = isActive && !reduced;

  useEffect(() => {
    if (!isActive) {
      setManual(false);
      setSceneIndex(0);
    }
  }, [isActive]);

  // One scene's choreography: Metabloom listens, thinks, then answers with the
  // scene's expression while the reply and card arrive.
  useEffect(() => {
    if (!isActive) return undefined;
    if (reduced) {
      onExpression({ action: actionIndex(scene.expression), talking: false });
      return undefined;
    }
    const timers = [];
    const at = (ms, fn) => timers.push(window.setTimeout(fn, ms));
    onExpression({ action: actionIndex("listening"), talking: false });
    at(500, () => onExpression({ action: actionIndex("thinking"), talking: false }));
    at(1350, () => onExpression({ action: actionIndex(scene.expression), talking: true }));
    at(2800, () => onExpression({ talking: false }));
    if (scene.id === "email") at(4200, () => onExpression({ action: actionIndex("relieved"), talking: false }));
    if (!manual) at(DEMO_SCENE_MS, () => setSceneIndex((value) => (value + 1) % scenes.length));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [isActive, reduced, manual, scene, scenes.length, run, onExpression]);

  const choose = (index) => {
    setManual(true);
    setSceneIndex(index);
    setRun((value) => value + 1);
    onEngage();
  };

  return (
    <div className="fl-demo" role="group" aria-label={FACELIFT_DEMO.label}>
      <div className="fl-demo__chips">
        {scenes.map((item, i) => (
          <button
            key={item.id}
            type="button"
            className={`fl-demo__chip${i === sceneIndex ? " is-active" : ""}`}
            aria-pressed={i === sceneIndex}
            onClick={() => choose(i)}
          >
            {item.chip}
          </button>
        ))}
        <span className="fl-demo__clock" aria-hidden="true">{scene.clock}</span>
      </div>
      <div key={`${scene.id}-${run}`} className={`fl-demo__thread${playing ? " is-playing" : ""}`}>
        <p className="fl-demo__prompt">{scene.prompt}</p>
        <div className="fl-demo__answer">
          <p className="fl-demo__status" aria-hidden="true">
            <span className="fl-demo__dots"><span /><span /><span /></span>
            {scene.working}
          </p>
          <p className="fl-demo__reply">{scene.reply}</p>
        </div>
        <DemoCard scene={scene} />
      </div>
      <p className="fl-demo__note">{FACELIFT_DEMO.note}</p>
    </div>
  );
};

const ServiceVisual = ({ service, isActive, reduced, avatar, onExpression, onEngage }) => {
  const { isDark } = useThemeMode();
  const [enabled] = useState(canRenderServiceField);
  const [armed, setArmed] = useState(false);
  const [fieldState, setFieldState] = useState("loading");
  const [shapeRun, setShapeRun] = useState(0);
  const lastShape = useRef(service.visual);

  useEffect(() => {
    if (!enabled || !isActive || armed) return undefined;
    const timer = window.setTimeout(() => setArmed(true), FIELD_ARRIVAL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, isActive, armed]);

  useEffect(() => {
    if (lastShape.current === service.visual) return;
    lastShape.current = service.visual;
    setShapeRun((value) => value + 1);
  }, [service.visual]);

  const live = enabled && fieldState !== "fallback";
  const avatarOn = Boolean(service.scene.avatar);
  return (
    <div
      className="fl-visual fl-reveal"
      style={{ "--i": 1, "--fl-river-mask": riverMask }}
      data-shape={service.visual}
    >
      <div className="fl-visual__stage" aria-hidden="true">
        <span className="fl-porthole__ring fl-porthole__ring--blue" />
        <span className="fl-porthole__ring fl-porthole__ring--pink" />
        <span
          className="fl-visual__window"
          data-field={live ? (armed ? fieldState : "waiting") : "fallback"}
          style={{ animationName: shapeRun % 2 ? "fl-shape-a" : "fl-shape-b" }}
        >
          <span className={`fl-porthole__fallback fl-porthole__fallback--${service.fallback}`} />
          {live && armed && (
            <span className="fl-porthole__field">
              <Suspense fallback={null}>
                <CreatorOSFieldCanvas
                  isDark={isDark}
                  mode={service.scene.mode}
                  metabloomSceneTransitions
                  metabloomPalette={service.scene.metabloomPalette || "spectral"}
                  tidalPalette="spectral"
                  contourPalette="spectral"
                  metabloomAvatarEnabled={avatarOn}
                  metabloomAvatarAction={avatar.action}
                  metabloomAvatarVersion={avatar.version}
                  metabloomAvatarTalking={avatarOn && avatar.talking}
                  paused={!isActive}
                  pointerReactive={false}
                  onReady={() => setFieldState((current) => (current === "fallback" ? current : "ready"))}
                  onFieldStateChange={(next) => { if (next === "fallback") setFieldState("fallback"); }}
                />
              </Suspense>
            </span>
          )}
        </span>
        <span className="fl-porthole__ring fl-porthole__ring--lime" />
      </div>
      {service.visual === "free" && (
        <MetabloomDemo isActive={isActive} reduced={reduced} onExpression={onExpression} onEngage={onEngage} />
      )}
      {service.visual === "river" && <FlowOverlay isActive={isActive} reduced={reduced} />}
    </div>
  );
};

const FaceliftServices = ({ isActive }) => {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [manual, setManual] = useState(false);
  const [held, setHeld] = useState(false);
  const [avatar, setAvatar] = useState({ action: 0, version: 0, talking: false });
  const tabRefs = useRef([]);
  const baseId = useId();
  const service = FACELIFT_SERVICES[index];
  const total = FACELIFT_SERVICES.length;
  const playing = isActive && !reduced && !manual;

  useEffect(() => {
    if (!isActive) setManual(false);
  }, [isActive]);

  const onExpression = useCallback(({ action, talking }) => {
    setAvatar((current) => ({
      action: action ?? current.action,
      version: action === undefined ? current.version : current.version + 1,
      talking: Boolean(talking),
    }));
  }, []);

  const onEngage = useCallback(() => setManual(true), []);

  const select = useCallback((next, focus = false) => {
    const wrapped = (next + total) % total;
    setManual(true);
    setIndex(wrapped);
    if (focus) tabRefs.current[wrapped]?.focus();
  }, [total]);

  const onTabKeyDown = (event) => {
    const keys = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: total - 1 };
    if (!(event.key in keys)) return;
    event.preventDefault();
    select(keys[event.key], true);
  };

  const pad = (n) => String(n).padStart(2, "0");

  return (
    <section
      className="fl fl-section fl-services"
      aria-labelledby={`${baseId}-title`}
      data-active={isActive ? "true" : "false"}
      onScroll={(event) => {
        // On phones the section scrolls; a reader scrolling down should not
        // have the service change underneath them.
        if (event.currentTarget.scrollTop > 8) setManual(true);
      }}
    >
      <h2 id={`${baseId}-title`} className="fl-visually-hidden">Services</h2>
      <div className="fl-wrap fl-services__grid">
        <div
          className="fl-services__copy fl-reveal"
          style={{ "--i": 0 }}
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false);
          }}
        >
          <div className="fl-services__panels">
            {FACELIFT_SERVICES.map((item, itemIndex) => {
              const selected = itemIndex === index;
              return (
                <div
                  key={item.id}
                  className={`fl-services__panel${selected ? " is-active" : ""}`}
                  role={selected ? "tabpanel" : undefined}
                  id={selected ? `${baseId}-panel` : undefined}
                  aria-labelledby={selected ? `${baseId}-tab-${itemIndex}` : undefined}
                  aria-hidden={!selected}
                  inert={selected ? undefined : ""}
                >
                  <p className="fl-eyebrow fl-eyebrow--count">
                    {pad(itemIndex + 1)} / {pad(total)}
                  </p>
                  <h3 className="fl-heading">{item.title}</h3>
                  <p className="fl-lede">{item.lede}</p>
                  <p className="fl-body">{item.body}</p>
                  <p className="fl-tags">
                    {item.tags.map((tag, tagIndex) => (
                      <React.Fragment key={tag}>
                        {tagIndex > 0 && <span className="fl-tags__sep" aria-hidden="true"> / </span>}
                        <span>{tag}</span>
                      </React.Fragment>
                    ))}
                  </p>
                  {item.link && (
                    <a className="fl-proof" href={item.link.href} target="_blank" rel="noopener noreferrer">
                      {item.link.label}
                      <External />
                      <NewTab />
                    </a>
                  )}
                </div>
              );
            })}
          </div>

          <div className="fl-segs" role="tablist" aria-label="Services">
            {FACELIFT_SERVICES.map((item, itemIndex) => {
              const selected = itemIndex === index;
              return (
                <button
                  key={item.id}
                  ref={(node) => { tabRefs.current[itemIndex] = node; }}
                  type="button"
                  role="tab"
                  id={`${baseId}-tab-${itemIndex}`}
                  aria-selected={selected}
                  aria-controls={`${baseId}-panel`}
                  tabIndex={selected ? 0 : -1}
                  className={`fl-seg${selected ? " is-active" : ""}${itemIndex < index ? " is-done" : ""}${selected && playing ? " is-playing" : ""}${held ? " is-held" : ""}`}
                  onClick={() => select(itemIndex)}
                  onKeyDown={onTabKeyDown}
                >
                  <span className="fl-seg__num">{pad(itemIndex + 1)}</span>
                  <span className="fl-seg__name">{item.title}</span>
                  <span className="fl-seg__bar" aria-hidden="true">
                    <span
                      key={`${index}-${playing}`}
                      className="fl-seg__fill"
                      style={{ "--dwell": `${item.dwellMs || SERVICE_DWELL_MS}ms` }}
                      onAnimationEnd={() => {
                        if (playing && selected) setIndex((value) => (value + 1) % total);
                      }}
                    />
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="fl-textlink"
            onClick={() => goToFaceliftSection(FACELIFT_SECTIONS.CONTACT)}
          >
            Not sure which? Describe the problem instead
            <Arrow />
          </button>
        </div>

        <ServiceVisual
          service={service}
          isActive={isActive}
          reduced={reduced}
          avatar={avatar}
          onExpression={onExpression}
          onEngage={onEngage}
        />
      </div>
    </section>
  );
};

/* ── 3 · Contact ──────────────────────────────────────────────────────────
   The commercial's end card: the extruded mark streaking in from the corner,
   "Tell us what needs to work, and we'll make it pop!", and one form with a
   single primary action. It posts to the same inbox as the current site and
   opts into the shell's typing guard (data-section-text-entry). */
const EXTRUSION_STEPS = 96;
const EXTRUSION_STEP = 3;

export const ExtrudedMark = () => {
  const id = useId().replace(/:/g, "");
  const steps = Array.from({ length: EXTRUSION_STEPS }, (_, step) => step + 1);
  return (
    <svg className="fl-extruded" viewBox="-300 0 500 500" aria-hidden="true" focusable="false">
      <defs>
        <path id={`${id}-mark`} d={LOGO_PATH} fillRule="evenodd" />
        {/* The trail's two faces: blue above its axis (x + y = 200, through the
            mark's centre), pink below, as in the commercial. */}
        <clipPath id={`${id}-lower`}>
          <polygon points="200,0 700,0 700,900 -700,900" />
        </clipPath>
      </defs>
      <g className="fl-extruded__trail fl-extruded__trail--blue">
        {steps.map((step) => (
          <use key={step} href={`#${id}-mark`} transform={`translate(${-step * EXTRUSION_STEP} ${step * EXTRUSION_STEP})`} />
        ))}
      </g>
      <g className="fl-extruded__trail fl-extruded__trail--pink" clipPath={`url(#${id}-lower)`}>
        {steps.map((step) => (
          <use key={step} href={`#${id}-mark`} transform={`translate(${-step * EXTRUSION_STEP} ${step * EXTRUSION_STEP})`} />
        ))}
      </g>
      <use href={`#${id}-mark`} className="fl-extruded__face" />
    </svg>
  );
};

const FaceliftContact = ({ isActive }) => {
  const copy = FACELIFT_CONTACT;
  const baseId = useId();
  return (
    <section
      className="fl fl-section fl-contact"
      aria-labelledby={`${baseId}-title`}
      data-active={isActive ? "true" : "false"}
    >
      <div className="fl-contact__mark">
        <ExtrudedMark />
      </div>
      <div className="fl-wrap fl-contact__grid">
        <div className="fl-contact__copy fl-reveal" style={{ "--i": 0 }}>
          <h2 id={`${baseId}-title`} className="fl-heading fl-heading--xl">
            {copy.titleLead} <span className="fl-pop">{copy.pop}</span>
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
          <button type="submit" className="fl-pill fl-pill--ink fl-pill--block">
            {copy.submitLabel}
            <Arrow />
          </button>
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

const FaceliftSection = ({ kind, isActive = false }) => {
  if (kind === "hero") return <FaceliftHero isActive={isActive} />;
  if (kind === "story") return <FaceliftStory isActive={isActive} />;
  if (kind === "services") return <FaceliftServices isActive={isActive} />;
  if (kind === "contact") return <FaceliftContact isActive={isActive} />;
  return null;
};

export default FaceliftSection;
