import React from "react";

const SECTION_HASH_PATTERN = /^#section-(\d+)$/;
// The live site's last section; pages with more (the facelift preview has
// seven) pass their own maximum.
const MAX_SECTION_INDEX = 5;
const RETRY_INTERVAL_MS = 80;
const MAX_RETRIES = 50;

export const resolveSectionDeepLink = (hash = "", maxSection = MAX_SECTION_INDEX) => {
  const match = SECTION_HASH_PATTERN.exec(hash);
  if (!match) return null;

  const sectionIndex = Number(match[1]);
  return Number.isInteger(sectionIndex) &&
    sectionIndex >= 0 &&
    sectionIndex <= maxSection
    ? sectionIndex
    : null;
};

const SectionDeepLinkBridge = ({ enabled = false, maxSection = MAX_SECTION_INDEX }) => {
  React.useEffect(() => {
    if (
      !enabled ||
      document.documentElement.hasAttribute("data-visual-capture")
    ) {
      return undefined;
    }

    let retryTimer = 0;
    let cancelled = false;

    const stopRetrying = () => {
      window.clearTimeout(retryTimer);
      retryTimer = 0;
    };

    const activateHashTarget = () => {
      stopRetrying();
      const sectionIndex = resolveSectionDeepLink(window.location.hash, maxSection);
      if (sectionIndex === null) return;

      let attempts = 0;
      const tryActivate = () => {
        if (cancelled) return;

        const sectionDots = document.querySelectorAll(".section-dot");
        const target = sectionDots[sectionIndex];
        if (target?.classList.contains("active")) return;

        if (target) target.click();
        attempts += 1;

        if (attempts < MAX_RETRIES) {
          retryTimer = window.setTimeout(tryActivate, RETRY_INTERVAL_MS);
        }
      };

      tryActivate();
    };

    activateHashTarget();
    window.addEventListener("hashchange", activateHashTarget);
    window.addEventListener("popstate", activateHashTarget);

    return () => {
      cancelled = true;
      stopRetrying();
      window.removeEventListener("hashchange", activateHashTarget);
      window.removeEventListener("popstate", activateHashTarget);
    };
  }, [enabled, maxSection]);

  return null;
};

export default SectionDeepLinkBridge;
