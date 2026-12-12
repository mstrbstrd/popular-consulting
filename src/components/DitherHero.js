// DitherHero.js
// Transparent tap and click surface covering the hero section.
// Forwards pointer events to DitherBackground via window.__addDitherRipple
// so ripple interactions work.
//
// The logo + welcome typewriter live in HeroLogo.js (position:fixed) so they
// are never moved by the parallax section-container transforms.

import React from 'react';

const DitherHero = () => {
  // A touch tap already generates a click. Swipes belong to section navigation.
  const handleClick = (event) => {
    window.__addDitherRipple?.(event.clientX, event.clientY);
  };

  return (
    <div
      className="hero-section"
      style={{
        position:   'relative',
        width:      '100%',
        height:     '100dvh',
        background: 'transparent',
        cursor:     'default',
      }}
      onClick={handleClick}
    />
  );
};

export default DitherHero;
