export const IMMERSIVE_MODES = Object.freeze({
  ORIGINAL: "original",
  ENGINEERING: "engineering",
  FACELIFT: "facelift",
});

export const resolveImmersivePresentation = (requestedMode) => {
  const mode = [IMMERSIVE_MODES.ENGINEERING, IMMERSIVE_MODES.FACELIFT].includes(requestedMode)
    ? requestedMode
    : IMMERSIVE_MODES.ORIGINAL;

  return {
    mode,
    showAnimatedLogo: mode !== IMMERSIVE_MODES.ENGINEERING,
    showFacelift: mode === IMMERSIVE_MODES.FACELIFT,
    showProfessionalHero: mode === IMMERSIVE_MODES.ENGINEERING,
  };
};
