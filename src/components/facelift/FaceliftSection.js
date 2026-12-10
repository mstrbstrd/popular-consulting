// The /faceliftpreview homepage sections. They are foreground only: the live
// field (or the dark black hole), the logo's flip and zoom-through, the section
// snapping and the section dots all come from the existing immersive shell.
//
// Nothing here creates a canvas or a WebGL context. The service "portholes" are
// CSS gradients posterized by one SVG filter, so the page adds no GPU renderer.
import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  FACELIFT_CONTACT,
  FACELIFT_HERO,
  FACELIFT_SECTIONS,
  FACELIFT_SERVICES,
  FACELIFT_STORY,
  goToFaceliftSection,
} from "./faceliftContent";
import "./FaceliftPreview.css";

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

const INTERACTIVE = "a, button, input, textarea, select, summary, label";

/* ── 0 · Hero ─────────────────────────────────────────────────────────────
   The section surface keeps the current hero's ripple interaction: clicks and
   taps anywhere except a control disturb the live field. */
const FaceliftHero = ({ isActive }) => {
  const touchStart = useRef(null);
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
      onClick={onClick}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="fl-hero__copy">
        <p className="fl-eyebrow fl-capsule fl-reveal" style={{ "--i": 0 }}>
          {FACELIFT_HERO.eyebrow}
        </p>
        <h1 id="fl-hero-title" className="fl-display fl-chroma fl-reveal" style={{ "--i": 1 }}>
          {FACELIFT_HERO.title}
        </h1>
        <p className="fl-hero__lede fl-capsule fl-reveal" style={{ "--i": 2 }}>
          {FACELIFT_HERO.lede}
        </p>
        <div className="fl-actions fl-reveal" style={{ "--i": 3 }}>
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
            className="fl-pill fl-pill--glass"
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
   The commercial's opening: three systems that don't talk, and a cursor doing
   the copying. Then they connect around one accountable person and become the
   Popular Consulting mark (three systems around the centre ring). */
const SYSTEM_LAYOUT = Object.freeze({
  // Problem: apart, small, monochrome. Fixed: the logo's ring geometry.
  problem: [
    { x: 78, y: 156, scale: 0.86, label: [0, 4] },
    { x: 200, y: 98, scale: 0.86, label: [0, 4] },
    { x: 322, y: 156, scale: 0.86, label: [0, 4] },
  ],
  fixed: [
    { x: 154, y: 222, scale: 1.1, label: [-14, 86] },
    { x: 200, y: 149, scale: 1.1, label: [0, -74] },
    { x: 246, y: 222, scale: 1.1, label: [14, 86] },
  ],
});
const CORE = { x: 200, y: 190 };

const SystemRing = ({ className = "" }) => (
  <g className={`fl-ring ${className}`}>
    <circle className="fl-ring__blue" r="50" />
    <circle className="fl-ring__pink" r="50" />
    <circle className="fl-ring__main" r="50" />
  </g>
);

const FaceliftStory = ({ isActive }) => {
  const reduced = useReducedMotion();
  const [connected, setConnected] = useState(reduced);
  const [userChose, setUserChose] = useState(false);
  const titleId = useId();
  const { problem, fix } = FACELIFT_STORY;

  // Each visit replays the commercial's beat once: problem, then the fix.
  // Leaving resets it. Reduced motion opens on the fix with no timer.
  useEffect(() => {
    if (!isActive) {
      setUserChose(false);
      setConnected(reduced);
      return undefined;
    }
    if (reduced || userChose) return undefined;
    const timer = window.setTimeout(() => setConnected(true), 4400);
    return () => window.clearTimeout(timer);
  }, [isActive, reduced, userChose]);

  const toggle = () => {
    setUserChose(true);
    setConnected((value) => !value);
  };

  const layout = connected ? SYSTEM_LAYOUT.fixed : SYSTEM_LAYOUT.problem;
  const state = connected ? "fixed" : "problem";
  const diagramLabel = connected
    ? "Invoices, orders and inventory connected around one accountable person, forming the Popular Consulting mark."
    : "Invoices, orders and inventory sitting apart, with a cursor copying between them.";

  return (
    <section
      className="fl fl-section fl-story"
      aria-labelledby={titleId}
      data-state={state}
      data-active={isActive ? "true" : "false"}
    >
      <div className="fl-wrap fl-story__grid">
        <div className="fl-panel fl-story__copy fl-reveal" style={{ "--i": 0 }}>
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
              <p className="fl-body">{problem.body}</p>
            </div>
            <div
              className="fl-story__state fl-story__state--fix"
              aria-hidden={!connected}
              inert={!connected ? "" : undefined}
            >
              <p className="fl-eyebrow">{fix.eyebrow}</p>
              <h2 className="fl-heading fl-chroma" id={connected ? titleId : undefined}>
                {fix.title}
              </h2>
              <p className="fl-lede">{fix.follow}</p>
              <p className="fl-body">{fix.body}</p>
              <a
                className="fl-proof"
                href={fix.proofHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                {fix.proofLabel}
                <External />
                <span className="fl-visually-hidden"> (opens in a new tab)</span>
              </a>
            </div>
          </div>
          <button
            type="button"
            className="fl-pill fl-pill--glass fl-story__toggle"
            aria-pressed={connected}
            onClick={toggle}
          >
            {connected ? FACELIFT_STORY.replayAction : FACELIFT_STORY.connectAction}
          </button>
        </div>

        <figure className="fl-stage fl-reveal" style={{ "--i": 1 }}>
          <svg
            className="fl-stage__svg"
            viewBox="0 0 400 360"
            role="img"
            aria-label={diagramLabel}
          >
            <g className="fl-links" aria-hidden="true">
              <path d="M112 140 C 136 120, 150 108, 162 104" />
              <path d="M238 104 C 252 108, 266 120, 288 140" />
              <path d="M110 186 C 170 214, 230 214, 290 186" />
            </g>
            <g
              className="fl-node fl-node--core"
              style={{ transform: `translate(${CORE.x}px, ${CORE.y}px)` }}
              aria-hidden="true"
            >
              <g className="fl-node__scale">
                <SystemRing className="fl-ring--core" />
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
                    <SystemRing />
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
            <g className="fl-cursor" aria-hidden="true">
              <path d="M0 0 L0 17 L4.5 12.8 L7.6 19.6 L10.4 18.4 L7.4 11.8 L13 11.6 Z" />
            </g>
          </svg>
          <div className="fl-beats" aria-hidden="true">
            {FACELIFT_STORY.beats.map((beat, index) => (
              <span key={beat} style={{ "--beat": index }}>{beat}</span>
            ))}
          </div>
          <figcaption className="fl-stage__caption">
            {connected ? fix.promise.join(" · ") : FACELIFT_STORY.beats.join(" ")}
          </figcaption>
        </figure>
      </div>
    </section>
  );
};

/* ── 2 · Services ─────────────────────────────────────────────────────────
   01 / 04 to 04 / 04 from the commercial. Each service owns a porthole scene;
   the progress bars are real tabs and autoplay only while the section is
   visible, nobody is hovering or focused inside, and motion is allowed. */
const PosterizeFilter = () => (
  <svg className="fl-filter-defs" width="0" height="0" aria-hidden="true" focusable="false">
    <filter id="fl-posterize" colorInterpolationFilters="sRGB">
      <feComponentTransfer>
        <feFuncR type="discrete" tableValues="0 0.25 0.5 0.75 1" />
        <feFuncG type="discrete" tableValues="0 0.25 0.5 0.75 1" />
        <feFuncB type="discrete" tableValues="0 0.25 0.5 0.75 1" />
      </feComponentTransfer>
    </filter>
  </svg>
);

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
      data-scene={service.scene}
    >
      <PosterizeFilter />
      <h2 id={`${baseId}-title`} className="fl-visually-hidden">Services</h2>
      <div className="fl-wrap fl-services__grid">
        <div
          className="fl-panel fl-services__copy fl-reveal"
          style={{ "--i": 0 }}
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false);
          }}
        >
          <div
            key={service.id}
            className="fl-services__panel"
            role="tabpanel"
            id={`${baseId}-panel`}
            aria-labelledby={`${baseId}-tab-${index}`}
          >
            <p className="fl-eyebrow fl-eyebrow--count">
              {pad(index + 1)} / {pad(total)}
            </p>
            <h3 className="fl-heading fl-chroma">{service.title}</h3>
            <p className="fl-lede">{service.lede}</p>
            <p className="fl-body">{service.body}</p>
            <ul className="fl-tags" aria-label={`${service.title} includes`}>
              {service.tags.map((tag) => <li key={tag} className="fl-tag">{tag}</li>)}
            </ul>
            {service.link && (
              <a className="fl-proof" href={service.link.href} target="_blank" rel="noopener noreferrer">
                {service.link.label}
                <External />
                <span className="fl-visually-hidden"> (opens in a new tab)</span>
              </a>
            )}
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
            Not sure which? Tell us the problem
            <Arrow />
          </button>
        </div>

        <div className="fl-porthole fl-reveal" style={{ "--i": 1 }} aria-hidden="true">
          <span className="fl-porthole__ring fl-porthole__ring--blue" />
          <span className="fl-porthole__ring fl-porthole__ring--pink" />
          <span className="fl-porthole__window">
            <span className="fl-porthole__scenes">
              {FACELIFT_SERVICES.map((item) => (
                <span
                  key={item.id}
                  className={`fl-scene fl-scene--${item.scene}${item.scene === service.scene ? " is-active" : ""}`}
                />
              ))}
            </span>
            <span className="fl-porthole__lines" />
          </span>
          <span className="fl-porthole__ring fl-porthole__ring--lime" />
        </div>
      </div>
    </section>
  );
};

/* ── 3 · Contact ──────────────────────────────────────────────────────────
   "Tell us what needs to work, and we'll make it pop!" The form posts to the
   same inbox as the current site and marks inquiries from this preview. The
   form opts into the shell's typing guard (data-section-text-entry) so wheel
   and swipe never snap away mid-sentence, without inheriting the legacy
   #contact overrides in aetheris-site.css. */
const CONFETTI = [
  [6, 18, 14, "pink", 9], [14, 74, 10, "blue", 11], [24, 40, 8, "lime", 13],
  [38, 88, 12, "pink", 10], [52, 10, 9, "blue", 12], [61, 62, 7, "pink", 14],
  [72, 24, 13, "lime", 9], [82, 80, 9, "blue", 12], [90, 44, 11, "pink", 10],
  [96, 14, 8, "blue", 13],
];

const FaceliftContact = ({ isActive }) => {
  const copy = FACELIFT_CONTACT;
  const baseId = useId();
  return (
    <section
      className="fl fl-section fl-contact"
      aria-labelledby={`${baseId}-title`}
      data-active={isActive ? "true" : "false"}
    >
      <div className="fl-confetti" aria-hidden="true">
        {CONFETTI.map(([x, y, size, color, duration], index) => (
          <span
            key={index}
            className={`fl-confetti__ring fl-confetti__ring--${color}`}
            style={{
              left: `${x}%`,
              top: `${y}%`,
              "--size": `${size}px`,
              "--dur": `${duration}s`,
              "--delay": `${index * -1.3}s`,
            }}
          />
        ))}
      </div>
      <div className="fl-wrap fl-contact__grid">
        <div className="fl-contact__copy fl-reveal" style={{ "--i": 0 }}>
          <h2 id={`${baseId}-title`} className="fl-heading fl-heading--xl fl-chroma">
            {copy.titleLead} <span className="fl-pop">{copy.pop}</span>
          </h2>
          <p className="fl-body fl-capsule-block">{copy.intro}</p>
          <ol className="fl-steps">
            {copy.steps.map((step, index) => (
              <li key={step}>
                <span className="fl-steps__n" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <div className="fl-contact__direct">
            <a className="fl-pill fl-pill--ink" href={copy.emailHref}>{copy.email}</a>
            <p className="fl-signature">
              <span className="fl-eyebrow">Popular Consulting</span>
              <span>{copy.signature}</span>
            </p>
          </div>
        </div>

        <form
          className="fl-panel fl-form fl-reveal"
          style={{ "--i": 1 }}
          action={copy.formAction}
          method="POST"
          data-section-text-entry=""
          aria-label={copy.formLabel}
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
          <p className="fl-legal">
            {copy.legal.map(([href, label]) => <a key={href} href={href}>{label}</a>)}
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
