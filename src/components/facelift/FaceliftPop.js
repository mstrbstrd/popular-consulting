// The commercial's "pop!" as a page interaction: pink, blue and lime bloom out
// from one point, a shock ring follows and confetti rings scatter. Buttons pop
// once per click, from where they were pressed. The end card's "pop!" bursts
// through its whole slide when the slide arrives, then pops again and again for
// as long as it is hovered.
//
// Everything is short-lived, decorative DOM (CSS and one small SVG): no canvas,
// no renderer and no idle animation. Nothing is mounted between bursts, and
// reduced motion never mounts anything.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

// One burst, start to start. The CSS animations all finish inside it, so a
// loop never cuts a burst short, and each colour passes well under three times
// a second.
export const POP_PERIOD_MS = 1150;
// How long a button that leaves its slide waits, so its pop is seen: the
// colours have filled the button and are about to open.
export const POP_HOLD_MS = 480;
// The end card: p, o, p land on their own beats, then "!" sets it off.
export const POP_LETTER_DELAYS_MS = Object.freeze([750, 900, 1050, 1300]);
export const POP_ARRIVAL_MS = POP_LETTER_DELAYS_MS[POP_LETTER_DELAYS_MS.length - 1] + 60;

// In paint order: the last colour is on screen longest. Buttons end on lime,
// under ink labels. The end card ends on blue, because "pop!" and the mark's
// face are lime and would disappear into it.
const BUTTON_COLOURS = ["pink", "blue", "lime"];
export const END_CARD_COLOURS = Object.freeze(["lime", "pink", "blue"]);

// Fixed scatter (unit vectors, times each variant's --reach), so the burst is
// the same shape every time and needs no random state.
const BITS = Array.from({ length: 14 }, (_, index) => {
  const angle = index * 2.39996 + 0.4; // golden angle: even, never in rows
  const distance = 0.55 + ((index * 5) % 9) / 18;
  return Object.freeze({
    "--dx": (Math.cos(angle) * distance).toFixed(3),
    "--dy": (Math.sin(angle) * distance).toFixed(3),
    "--size": `${7 + ((index * 7) % 5) * 2}px`,
    "--bit": `var(--pop-bit-${(index % 3) + 1})`,
  });
});

const centreOf = (node) => ({ x: node.offsetWidth / 2, y: node.offsetHeight / 2 });

const pointIn = (event) => {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
};

// On phones a quick swipe can carry the word past the top (or under the
// floating nav, about 64px) before it lands. A slide that floods with colour
// for no visible reason is noise, so that arrival is skipped.
const isOnScreen = (node) => {
  const box = node.getBoundingClientRect();
  return box.bottom >= (box.height ? 64 : 0) && box.top <= window.innerHeight;
};

// Runs the bursts for one element. `pop` plays one; spreading `hover` on the
// element repeats them under a mouse or pen. `onPop` hears about each burst as
// it starts.
export const usePop = ({ reduced = false, onPop } = {}) => {
  const ref = useRef(null);
  const timer = useRef(0);
  const hovering = useRef(false);
  const point = useRef(null);
  const count = useRef(0);
  const listener = useRef(onPop);
  const [burst, setBurst] = useState(null);

  useLayoutEffect(() => {
    listener.current = onPop;
  });

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = 0;
    setBurst(null);
  }, []);

  const pop = useCallback((at, detail) => {
    const node = ref.current;
    if (reduced || !node) return;
    const origin = at || centreOf(node);
    count.current += 1;
    const next = { id: count.current, ...origin, reach: Math.hypot(node.offsetWidth, node.offsetHeight) };
    setBurst(next);
    listener.current?.(next, detail);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      // A click can slide the section away without a pointerleave.
      const away = ref.current?.closest('[data-active="false"]');
      if (hovering.current && !away) pop(point.current);
      else stop();
    }, POP_PERIOD_MS);
  }, [reduced, stop]);

  useEffect(() => {
    if (reduced) stop();
  }, [reduced, stop]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const popOnce = (at) => {
    if (!timer.current) pop(at);
  };

  const hover = {
    onPointerEnter: (event) => {
      if (event.pointerType === "touch") return; // a tap pops through onClick
      hovering.current = true;
      point.current = pointIn(event);
      popOnce(point.current);
    },
    onPointerMove: (event) => {
      if (hovering.current) point.current = pointIn(event);
    },
    onPointerLeave: () => {
      hovering.current = false; // the burst in flight finishes on its own
    },
  };

  return { ref, burst, pop, popOnce, hover };
};

// Three discs that grow, then hollow out into rings and vanish. In a -100..100
// box a circle of r 50 with a 100 stroke is a full disc of radius 100, so
// thinning the stroke opens it from the middle.
export const PopBloom = ({ burst, radius, colours = BUTTON_COLOURS }) => (
  <svg
    key={burst.id}
    className="fl-bloom"
    viewBox="-100 -100 200 200"
    aria-hidden="true"
    focusable="false"
    style={{ left: burst.x, top: burst.y, width: radius * 2, height: radius * 2 }}
  >
    {colours.map((colour) => (
      <circle key={colour} className="fl-bloom__disc" style={{ "--disc": `var(--pc-${colour})` }} r="50" />
    ))}
  </svg>
);

export const PopConfetti = ({ burst }) => (
  <span key={burst.id} className="fl-burst" style={{ left: burst.x, top: burst.y }} aria-hidden="true">
    <span className="fl-burst__shock" />
    {BITS.map((bit, index) => <span key={index} className="fl-burst__bit" style={bit} />)}
  </span>
);

// data-pop alternates between a and b so that the element's own kick restarts
// on every burst without remounting it (which would drop focus and hover).
export const popPhase = (burst) => (burst ? ["a", "b"][burst.id % 2] : undefined);

// variant "pill": the bloom fills the button. "text": confetti only.
// `leaves`: the action changes slides, so it waits POP_HOLD_MS for the pop. It
// runs at once under reduced motion, and is dropped if the visitor has already
// moved to another slide.
export const PopButton = ({ variant = "pill", reduced = false, leaves = false, className = "", onClick, children, ...rest }) => {
  const { ref, burst, pop } = usePop({ reduced });
  const hold = useRef(0);
  useEffect(() => () => window.clearTimeout(hold.current), []);
  return (
    <button
      type="button"
      {...rest}
      ref={ref}
      className={`fl-popper fl-popper--${variant} ${className}`.trim()}
      data-pop={popPhase(burst)}
      onClick={(event) => {
        // Enter and Space click without a position: those pop from the centre.
        pop(event.detail ? pointIn(event) : null);
        if (!leaves || reduced) {
          onClick?.(event);
          return;
        }
        if (hold.current) return; // already on its way
        hold.current = window.setTimeout(() => {
          hold.current = 0;
          if (!ref.current?.closest('[data-active="false"]')) onClick?.();
        }, POP_HOLD_MS);
      }}
    >
      {burst && variant === "pill" && (
        <span className="fl-popper__flood" aria-hidden="true">
          <PopBloom burst={burst} radius={burst.reach} />
        </span>
      )}
      {burst && <PopConfetti burst={burst} />}
      {children}
    </button>
  );
};

// The end card's word. `onBloom` lets the slide paint the bloom behind its own
// content: across the whole slide on arrival, around the word on hover.
export const PopWord = ({ text, isActive, reduced = false, onBloom }) => {
  const { ref, burst, pop, popOnce, hover } = usePop({
    reduced,
    onPop: (next, detail) => onBloom?.(ref.current, { id: next.id, arrival: Boolean(detail?.arrival) }),
  });
  useEffect(() => {
    if (!isActive || reduced) return undefined;
    const timer = window.setTimeout(() => {
      if (ref.current && isOnScreen(ref.current)) pop(null, { arrival: true });
    }, POP_ARRIVAL_MS);
    return () => window.clearTimeout(timer);
  }, [isActive, reduced, pop, ref]);
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <span ref={ref} className="fl-pop" data-pop={popPhase(burst)} onClick={() => popOnce()} {...hover}>
      <span className="fl-visually-hidden">{text}</span>
      {burst && <PopConfetti burst={burst} />}
      <span className="fl-pop__word" aria-hidden="true">
        {[...text].map((letter, index) => (
          <span
            key={index}
            className="fl-pop__letter"
            style={{
              "--at": `${POP_LETTER_DELAYS_MS[Math.min(index, POP_LETTER_DELAYS_MS.length - 1)]}ms`,
              "--n": index,
              zIndex: text.length - index, // a letter's offsets never cover the one before
            }}
          >
            <span className="fl-pop__glyph">{letter}</span>
          </span>
        ))}
      </span>
    </span>
  );
};
