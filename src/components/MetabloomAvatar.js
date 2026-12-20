import React from "react";
import { METABLOOM_PROVIDER_COLORWAYS as PROVIDER_COLORWAYS } from "./metabloomCouncilScene";
import { useMetabloomPalette } from "../contexts/MetabloomPaletteContext";
import CreatorOSFieldCanvas from "./CreatorOSFieldCanvas";
import "./CreatorOSFieldCanvas.css";
import {
  METABLOOM_ACTION_IDS,
  getDefaultMetabloomAction,
  resolveMetabloomAction,
} from "./metabloomActions";
import "./MetabloomAvatar.css";
import { sampleMetabloomActionPose } from "./metabloomMotionRuntime";

const ACTION_CODES = Object.freeze(Object.fromEntries(
  METABLOOM_ACTION_IDS.map((id, index) => [id, index]),
));
const NOVA_FALLBACK_COLORS = Object.freeze(["#ff4b14", "#ffb52e", "#fff0b3"]);
const METALNOVA_FALLBACK_COLORS = Object.freeze(["#7a818b", "#c3cbd7", "#f3f6ff"]);

const clamp = (value, minimum, maximum) =>
  Math.max(minimum, Math.min(maximum, value));

const normalizeDuration = (value, fallback) => {
  const duration = Number(value);
  return Number.isFinite(duration)
    ? clamp(duration, 160, 8000)
    : fallback;
};

const normalizeIntensity = (value, fallback) => {
  const intensity = Number(value);
  return Number.isFinite(intensity)
    ? clamp(intensity, 0, 1)
    : fallback;
};

const MetabloomAvatar = ({
  activityTheme = "metabloom",
  underHoodPhase = null,
  action = "reform",
  actionVersion = 0,
  clearGround = false,
  frame = 1,
  duration,
  intensity,
  isActive = true,
  isDark = false,
  onFieldStateChange,
  onReady,
  onPulse,
  paused = false,
  pointerReactive = true,
  provider = null,
  council = false,
  councilSpeaker = null,
  councilEmotes = true,
  councilIntensity = 0.8,
  pulseVersion = 0,
  resetVersion = 0,
  talking = false,
}) => {
  const metabloomPalette = useMetabloomPalette();
  const fieldMode = activityTheme === "tidal-weave" ? 1 : activityTheme === "contour-drift" ? 3 : 0;
  const themeLabel = fieldMode === 1 ? "Tidal Weave research scene" : "Contour Drift analysis scene";
  const normalizedAction =
    resolveMetabloomAction(action) || getDefaultMetabloomAction();
  const active = isActive && !paused;
  const actionCode = ACTION_CODES[normalizedAction.id] ?? ACTION_CODES.reform;
  const actionDuration = normalizeDuration(duration, normalizedAction.duration);
  const actionIntensity = normalizeIntensity(
    intensity,
    normalizedAction.intensity,
  );
  const fallbackPose = sampleMetabloomActionPose({
    action: normalizedAction.id,
    intensity: actionIntensity,
    phase: normalizedAction.id === "reform" ? 1 : 0.5,
    physiology: false,
  });
  const isNova = metabloomPalette === "nova";
  const isMetalNova = metabloomPalette === "metalnova";
  const providerColorway = Object.prototype.hasOwnProperty.call(PROVIDER_COLORWAYS, provider)
    ? PROVIDER_COLORWAYS[provider] : null;
  const avatarColors = providerColorway?.colors || normalizedAction.colors;
  const fallbackColors = providerColorway?.colors || (isMetalNova ? METALNOVA_FALLBACK_COLORS :
    isNova ? NOVA_FALLBACK_COLORS : normalizedAction.colors);
  const colorwayLabel = providerColorway?.label || (isMetalNova ? "mercury, silver, and prismatic white" :
    isNova ? "ember, flame, and gold" : normalizedAction.colorway);
  const materialLabel = isMetalNova ? "MetalNova liquid-metal fire" : isNova ? "Nova fire" :
    metabloomPalette === "metalbloom" ? "liquid metal" : "spectral fluid";

  const handleKeyDown = (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onPulse?.();
  };

  const accessibleLabel = council
    ? `Council of three: DeepSeek on the left, OpenAI in the centre, Claude on the right. ${councilSpeaker ? `${PROVIDER_COLORWAYS[councilSpeaker.provider]?.label.split(' ')[0]} ${councilSpeaker.state === 'repairing' ? 'correcting its response' : 'responding'}.` : 'Council at rest.'}`
    : underHoodPhase ? "Under the hood. Metabloom opens to reveal the Forward Pass neural-network visualization." : fieldMode !== 0 ? `${themeLabel}.` :
    `Faceless Metabloom avatar expressing ${normalizedAction.label.toLowerCase()}. `
    + `${normalizedAction.motion}. ${colorwayLabel} colorway, `
    + `${materialLabel} finish.`;

  return (
    <div
      className="metabloom-avatar"
      data-council={council ? "true" : "false"}
      data-council-speaker={councilSpeaker?.provider || undefined}
      data-under-hood={underHoodPhase || undefined}
      data-avatar-theme={fieldMode === 0 ? "metabloom" : activityTheme}
      data-avatar-action={normalizedAction.id}
      data-avatar-action-version={actionVersion}
      data-avatar-active={active ? "true" : "false"}
      data-avatar-colorway={colorwayLabel}
      data-avatar-provider={providerColorway ? provider : undefined}
      data-avatar-duration={actionDuration}
      data-avatar-engine="intrinsic-shader"
      data-avatar-faceless="true"
      data-avatar-finish={metabloomPalette}
      data-avatar-intensity={actionIntensity}
      data-avatar-material="creatoros-metabloom"
      data-avatar-talking={talking ? "true" : "false"}
      data-testid="metabloom-avatar"
      role="button"
      tabIndex={0}
      aria-label={`${accessibleLabel} Activate to send a pulse through it.`}
      onClick={onPulse}
      onKeyDown={handleKeyDown}
      style={{
        ...Object.fromEntries(Object.entries(PROVIDER_COLORWAYS).flatMap(([id, colorway]) =>
          colorway.colors.map((color, index) => [`--council-${id}-${index}`, color]))),
        "--avatar-fallback-transform": `translate(${fallbackPose.offsetX * 100}%, ${-fallbackPose.offsetY * 100}%) rotate(${-fallbackPose.rotation}rad) scale(${fallbackPose.scaleX}, ${fallbackPose.scaleY})`,
        "--avatar-color-a": fallbackColors[0],
        "--avatar-color-b": fallbackColors[1],
        "--avatar-color-c": fallbackColors[2],
      }}
    >
      <CreatorOSFieldCanvas
        clearGround={clearGround}
        avatarFrame={frame}
        metabloomCouncil={council}
        metabloomCouncilSpeaker={councilSpeaker}
        metabloomCouncilEmotes={councilEmotes}
        metabloomCouncilIntensity={councilIntensity}
        externalPulseVersion={pulseVersion}
        isDark={isDark}
        metabloomAvatarAction={actionCode}
        metabloomAvatarColorA={avatarColors[0]}
        metabloomAvatarColorB={avatarColors[1]}
        metabloomAvatarColorC={avatarColors[2]}
        metabloomAvatarDuration={actionDuration}
        metabloomAvatarEnabled
        metabloomSceneTransitions
        metabloomUnderHoodPhase={underHoodPhase}
        metabloomAvatarIntensity={actionIntensity}
        metabloomAvatarTalking={talking}
        metabloomAvatarVersion={actionVersion}
        metabloomPalette={metabloomPalette}
        metabloomProviderColorway={Boolean(providerColorway)}
        mode={fieldMode}
        onFieldStateChange={onFieldStateChange}
        onReady={onReady}
        paused={!active}
        pointerReactive={pointerReactive}
        resetVersion={resetVersion}
      />
    </div>
  );
};

export default MetabloomAvatar;
