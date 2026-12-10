// The /faceliftpreview homepage sections. They are foreground only: the live
// field (or the dark black hole), the logo's flip and zoom-through, the section
// snapping and the section dots all come from the existing immersive shell.
//
// Composition follows the commercials: type set directly on the field, one
// idea per section, the chromatic offset reserved for the hero line and
// "pop!". The only renderer this page adds is the Services porthole: one
// localized, half-resolution CreatorOSFieldCanvas (the Home Orb card's
// pattern), paused whenever Services is not the active section.
import React, { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { useThemeMode } from "../../contexts/ThemeContext";
import { hasHardwareWebGL, isMobileTier } from "../../utils/deviceTier";
import {
  FACELIFT_CONTACT,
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
   01 / 04 to 04 / 04. The porthole is the logo's ring as a window onto a real
   dither study; one renderer crossfades between its scenes. Every panel is
   laid out in the same grid cell, so switching never shifts the tabs. */
export const canRenderPortholeField = () => hasHardwareWebGL && !isMobileTier;
const PORTHOLE_ARRIVAL_DELAY_MS = 600;

const ServicePorthole = ({ service, isActive }) => {
  const { isDark } = useThemeMode();
  const [enabled] = useState(canRenderPortholeField);
  const [armed, setArmed] = useState(false);
  const [fieldState, setFieldState] = useState("loading");

  useEffect(() => {
    if (!enabled || !isActive || armed) return undefined;
    const timer = window.setTimeout(() => setArmed(true), PORTHOLE_ARRIVAL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, isActive, armed]);

  const live = enabled && fieldState !== "fallback";
  return (
    <div className="fl-porthole fl-reveal" style={{ "--i": 1 }} aria-hidden="true">
      <span className="fl-porthole__ring fl-porthole__ring--blue" />
      <span className="fl-porthole__ring fl-porthole__ring--pink" />
      <span
        className="fl-porthole__window"
        data-field={live ? (armed ? fieldState : "waiting") : "fallback"}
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
  );
};

const SERVICE_DWELL_MS = 7000;

const FaceliftServices = ({ isActive }) => {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [manual, setManual] = useState(false);
  const [held, setHeld] = useState(false);
  const tabRefs = useRef([]);
  const baseId = useId();
  const service = FACELIFT_SERVICES[index];
  const total = FACELIFT_SERVICES.length;
  const playing = isActive && !reduced && !manual;

  useEffect(() => {
    if (!isActive) setManual(false);
  }, [isActive]);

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
                      style={{ "--dwell": `${SERVICE_DWELL_MS}ms` }}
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

        <ServicePorthole service={service} isActive={isActive} />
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
