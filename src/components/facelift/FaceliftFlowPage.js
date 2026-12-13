import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAppNavigation } from "../../contexts/AppNavigationContext";
import { FACELIFT_SECTION_LABELS, faceliftBackgroundSection } from "./faceliftContent";

/*
 * /faceliftpreview on phones: one page that scrolls like any other page.
 *
 * The desktop preview snaps between full-screen sections and takes over
 * wheel, key and swipe input. On a phone that fought the reader: a swipe that
 * scrolled a long section to its end also counted as "next section", so the
 * page jumped mid-read. Here the sections are stacked in normal flow inside
 * one native scroller, and nothing intercepts touch.
 *
 * Compatibility with the shared chrome:
 * - NavMenu and goToFaceliftSection() navigate by clicking `.section-dot[i]`
 *   and read the active section from `.section-dot.active`, so this page
 *   keeps an off-screen set of those dots that scroll to a section.
 * - The shell's background follows the section under the reader, mapped onto
 *   its four business looks, as on desktop.
 */
const ACTIVE_LINE = 0.4; // the section crossing 40% of the viewport is current

export default function FaceliftFlowPage({ initialSection = 0, renderSection }) {
  const scrollerRef = useRef(null);
  const sectionRefs = useRef([]);
  const [active, setActive] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const setImmersiveSection = useAppNavigation()?.setImmersiveSection;
  const count = FACELIFT_SECTION_LABELS.length;

  useLayoutEffect(() => {
    setImmersiveSection?.(faceliftBackgroundSection(active));
  }, [active, setImmersiveSection]);

  const measure = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    setScrolled(scroller.scrollTop > 8);
    const line = scroller.clientHeight * ACTIVE_LINE;
    let current = 0;
    sectionRefs.current.forEach((node, index) => {
      // An empty (still loading) section has no height and cannot be current.
      if (node && node.offsetHeight > 0 && node.getBoundingClientRect().top <= line) current = index;
    });
    setActive(current);
  }, []);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    // Sections load lazily and grow after the first measure; re-measure as
    // they do, or every section would read as being above the line.
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(onScroll) : null;
    sectionRefs.current.forEach((node) => node && resize?.observe(node));
    measure();
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      resize?.disconnect();
      scroller.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [measure]);

  const goTo = useCallback((index) => {
    const node = sectionRefs.current[index];
    const scroller = scrollerRef.current;
    if (!node || !scroller) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollTo({ top: index === 0 ? 0 : node.offsetTop, behavior: reduce ? "auto" : "smooth" });
  }, []);

  // A deep link (#section-N) opens at that section.
  useEffect(() => {
    if (initialSection > 0) goTo(Math.min(initialSection, count - 1));
  }, [initialSection, count, goTo]);

  return (
    <div className="fl fl-flowpage" ref={scrollerRef} data-scrolled={scrolled ? "true" : "false"}>
      <div className="fl-flowpage__scrim" aria-hidden="true" />
      {FACELIFT_SECTION_LABELS.map((label, index) => (
        <div
          key={label}
          id={`section-${index}`}
          className="fl-flowpage__section"
          ref={(node) => { sectionRefs.current[index] = node; }}
        >
          {renderSection(index, active === index)}
        </div>
      ))}
      <nav className="fl-flowpage__dots" aria-hidden="true">
        {FACELIFT_SECTION_LABELS.map((label, index) => (
          <button
            key={label}
            type="button"
            tabIndex={-1}
            className={`section-dot${active === index ? " active" : ""}`}
            onClick={() => goTo(index)}
          />
        ))}
      </nav>
    </div>
  );
}
