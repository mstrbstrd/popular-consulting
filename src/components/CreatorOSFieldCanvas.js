import { HALFTONE_SUN_SHADER, HALFTONE_SUN_VERTEX } from "./HalftoneSunShader";
import { createCouncilMotion } from "./metabloomCouncilScene";
import React, { useEffect, useRef, useState } from "react";
import { normalizeNavierProgress } from "./navierStokesModel";
import { getNavierColorway } from "./navierStokesColorways";
import { stepSeasonPalette } from "./calendarMonthColorways";

import { createNavierStokesFluid } from "./navierStokesFluid";
import { writeNavierCores } from "./navierStokesField";
import { createMetabloomHoodTransition, METABLOOM_HOOD_SHADER } from "./metabloomUnderHood";
import { METABLOOM_ACTION_IDS } from "./metabloomActions";
import { createMetabloomSceneTransition, METABLOOM_SCENE_MODES } from "./metabloomSceneTransition";
import {
  createDitherCanvasCadence,
  createDitherCanvasContext,
  ditherCanvasRuntimeProfile,
  getDitherCanvasFrameInterval,
  getDitherCanvasSize,
} from "../utils/ditherCanvasRuntime";
import { isMobileTier } from "../utils/deviceTier";
import { shouldAttemptWebGL } from "../utils/graphicsPolicy";
import {
  CREATOROS_FIELD_FRAGMENT_SHADER,
  CREATOROS_FIELD_PAINT_FRAGMENT_SHADER,
  CREATOROS_FIELD_VERTEX_SHADER,
  CREATOROS_REACTION_FRAGMENT_SHADER,
  CREATOROS_REACTION_PAINT_FRAGMENT_SHADER,
} from "./CreatorOSFieldShader";
import {
  createMetabloomMotionRuntime,
  dampMetabloomValue,
  dampMetabloomVector,
} from "./metabloomMotionRuntime";

// Month colorways glide over about a second while the field runs; paused and
// reduced-motion frames switch at once. Null keeps the native spectrum.
const SEASON_GLIDE_SECONDS = 0.9;
const normalizeSeasonColorway = value => Array.isArray(value) && value.length === 12
  && value.every(Number.isFinite) ? value : null;

const HALFTONE_SUN_MODE = 10;
const REACTION_MODE = 4;
const FIELD_SCENE_FUNCTIONS = Object.freeze([
  "sceneMetabloom",
  "sceneTidalWeave",
  "sceneMoireHalo",
  "sceneContourDrift",
  "sceneMorphogen",
  "sceneQuasicrystal",
  "sceneHyperbolic",
  "sceneForwardPass",
  "sceneChiralWeave",
  "sceneNavierStokes",
  "sceneHalftoneSun",
]);
const FIELD_SAMPLE_SCENE_MARKER =
  "vec4 sampleScene(int mode, vec2 uv, float time) {";
const FIELD_MAIN_MARKER = "\n\nvoid main() {";
const RENDER_SCALE = 0.5;
const PREFERRED_FRAME_INTERVAL_MS = 1000 / 30;
const FRAME_INTERVAL_MS = getDitherCanvasFrameInterval(
  PREFERRED_FRAME_INTERVAL_MS,
);
const ACTIVE_FRAME_INTERVAL_MS =
  ditherCanvasRuntimeProfile.id === "desktop"
    ? 1000 / 60
    : FRAME_INTERVAL_MS;
const STATIC_TIME_SECONDS = 40;
const INTRO_DURATION_SECONDS = 3.2;
const PULSE_LIFETIME_SECONDS = 6.8;
const MODE_TRANSITION_SECONDS = 0.95;
const REACTION_SIZE = isMobileTier ? 128 : 192;
const REACTION_STEPS = isMobileTier ? 1 : 2;
const REACTION_WARMUP_STEPS = isMobileTier ? 18 : 32;
const MORPHOGEN_EXPERIENCE_PAINT = "paint";
const MORPHOGEN_TOOL_ERASE = "erase";
const MORPHOGEN_DEFAULT_COLOR_A = "#24ccff";
const MORPHOGEN_DEFAULT_COLOR_B = "#ff56d6";
const MORPHOGEN_BRUSH_RADII = Object.freeze({
  fine: 0.018,
  medium: 0.032,
  broad: 0.056,
});
const MORPHOGEN_GRADIENT_MODES = Object.freeze({
  flow: 0,
  linear: 1,
  radial: 2,
});
const METABLOOM_AVATAR_ACTION_IDS = METABLOOM_ACTION_IDS;
const METABLOOM_AVATAR_ACTION_COUNT = METABLOOM_AVATAR_ACTION_IDS.length;
const METABLOOM_AVATAR_DEFAULT_COLOR_A = "#00eeff";
const METABLOOM_AVATAR_DEFAULT_COLOR_B = "#ff00ff";
const METABLOOM_AVATAR_DEFAULT_COLOR_C = "#9d00ff";

const clamp = (value, minimum = 0, maximum = 1) =>
  Math.max(minimum, Math.min(maximum, value));

const clampMode = (mode) =>
  Math.max(0, Math.min(FIELD_SCENE_FUNCTIONS.length - 1, Number.isFinite(mode) ? mode : 0));

const normalizeMetabloomAvatarAction = (value) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue)
    ? Math.max(
        0,
        Math.min(
          METABLOOM_AVATAR_ACTION_COUNT - 1,
          Math.floor(numericValue),
        ),
      )
    : 0;
};

const normalizeMetabloomAvatarDuration = (value) => {
  const numericValue = Number(value);
  const milliseconds = Number.isFinite(numericValue) ? numericValue : 980;
  return Math.max(160, Math.min(milliseconds, 8000)) / 1000;
};

const normalizeMetabloomAvatarIntensity = (value) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? clamp(numericValue) : 0;
};

const normalizeMetabloomAvatarVersion = (value) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? Math.max(0, numericValue) : 0;
};

export const specializeCreatorOSFieldFragmentShader = (source, mode, activityScenes = false) => {
  const activeMode = clampMode(mode);
  if (activeMode === HALFTONE_SUN_MODE) return HALFTONE_SUN_SHADER;
  const sampleStart = source.indexOf(FIELD_SAMPLE_SCENE_MARKER);
  const mainStart = source.indexOf(FIELD_MAIN_MARKER, sampleStart);

  if (sampleStart < 0 || mainStart < 0) {
    throw new Error(
      "The CreatorOS field shader specialization boundary is missing.",
    );
  }

  const specializedSampleScene = activityScenes ? [
    "uniform vec3 u_activityWeights;",
    METABLOOM_HOOD_SHADER,
    FIELD_SAMPLE_SCENE_MARKER,
    "  vec4 blended = vec4(0.0);",
    ...METABLOOM_SCENE_MODES.map((id, index) => [
      `  if (u_activityWeights[${index}] > 0.0) {`,
      `    vec4 scene = ${id === 0 ? "sceneMetabloomUnderHood" : FIELD_SCENE_FUNCTIONS[id]}(uv, time);`,
      `    blended += vec4(scene.rgb * scene.a, scene.a) * u_activityWeights[${index}];`,
      "  }",
    ].join("\n")),
    "  return vec4(blended.rgb / max(blended.a, 0.00001), blended.a);",
    "}",
  ].join("\n") : [
    FIELD_SAMPLE_SCENE_MARKER,
    `  return ${FIELD_SCENE_FUNCTIONS[activeMode]}(uv, time);`,
    "}",
  ].join("\n");

  return source.slice(0, sampleStart)
    + specializedSampleScene
    + source.slice(mainStart);
};

const normalizeMetabloomPalette = (palette) =>
  palette === "metalnova" ? "metalnova" :
    palette === "nova" ? "nova" : palette === "metalbloom" ? "metalbloom" : "spectral";

const resolveMetabloomPaletteMix = (palette) =>
  ["metalbloom", "metalnova"].includes(normalizeMetabloomPalette(palette)) ? 1 : 0;

const resolveMetabloomNovaMix = (palette) =>
  palette === "nova" || palette === "metalnova" ? 1 : 0;

const normalizeTidalPalette = (palette) =>
  palette === "spectral" ? "spectral" : "water";

const resolveTidalPaletteMix = (palette) =>
  normalizeTidalPalette(palette) === "spectral" ? 1 : 0;

const normalizeContourPalette = (palette) =>
  palette === "spectral" ? "spectral" : "terrain";

const resolveContourPaletteMix = (palette) =>
  normalizeContourPalette(palette) === "spectral" ? 1 : 0;

const normalizeMorphogenExperience = (experience) =>
  experience === MORPHOGEN_EXPERIENCE_PAINT ? "paint" : "organism";

const resolveMorphogenPaintMix = (experience) =>
  normalizeMorphogenExperience(experience) === "paint" ? 1 : 0;

const normalizeMorphogenTool = (tool) =>
  tool === MORPHOGEN_TOOL_ERASE ? "erase" : "draw";

const resolveMorphogenBrushErase = (tool) =>
  normalizeMorphogenTool(tool) === "erase" ? 1 : 0;

const normalizeMorphogenBrushSize = (size) =>
  Object.prototype.hasOwnProperty.call(MORPHOGEN_BRUSH_RADII, size)
    ? size
    : "medium";

const resolveMorphogenBrushRadius = (size) =>
  MORPHOGEN_BRUSH_RADII[normalizeMorphogenBrushSize(size)];

const normalizeMorphogenGradient = (gradient) =>
  Object.prototype.hasOwnProperty.call(MORPHOGEN_GRADIENT_MODES, gradient)
    ? gradient
    : "flow";

const resolveMorphogenGradientMode = (gradient) =>
  MORPHOGEN_GRADIENT_MODES[normalizeMorphogenGradient(gradient)];

const normalizeMorphogenColor = (color, fallback) =>
  typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)
    ? color.toLowerCase()
    : fallback;

const morphogenColorToRgb = (color, fallback) => {
  const normalized = normalizeMorphogenColor(color, fallback);
  return [
    Number.parseInt(normalized.slice(1, 3), 16) / 255,
    Number.parseInt(normalized.slice(3, 5), 16) / 255,
    Number.parseInt(normalized.slice(5, 7), 16) / 255,
  ];
};

const createRandom = (seed) => {
  let state = Math.max(1, Math.floor(seed * 0xffffffff)) >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};

const compileShader = (gl, source, type) => {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("The browser could not create a field shader.");

  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) || "Unknown shader compile error.";
    gl.deleteShader(shader);
    throw new Error(message);
  }
  return shader;
};

const createProgram = (gl, fragmentSource, label, vertexSource = CREATOROS_FIELD_VERTEX_SHADER) => {
  const vertexShader = compileShader(
    gl,
    vertexSource,
    gl.VERTEX_SHADER,
  );
  const fragmentShader = compileShader(gl, fragmentSource, gl.FRAGMENT_SHADER);
  const program = gl.createProgram();

  if (!program) {
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    throw new Error(`The browser could not create the ${label} program.`);
  }

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const message = gl.getProgramInfoLog(program) || `${label} shader link failed.`;
    gl.deleteProgram(program);
    throw new Error(message);
  }

  return program;
};

const configurePosition = (gl, program, buffer) => {
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const positionLocation = gl.getAttribLocation(program, "a_pos");
  if (positionLocation < 0) {
    throw new Error("The CreatorOS field position input is missing.");
  }
  gl.enableVertexAttribArray(positionLocation);
  gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
};

const collectUniforms = (gl, program, names) => {
  const uniforms = {};
  names.forEach((name) => {
    uniforms[name] = gl.getUniformLocation(program, name);
  });
  return uniforms;
};

const buildReactionSeed = (size, seed, paintMode = false) => {
  const random = createRandom(seed);
  const circles = paintMode
    ? []
    : Array.from({ length: isMobileTier ? 9 : 13 }, () => ({
        x: 0.08 + random() * 0.84,
        y: 0.08 + random() * 0.84,
        radius: 0.020 + random() * 0.048,
        strength: 0.42 + random() * 0.42,
      }));
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const uvX = (x + 0.5) / size;
      const uvY = (y + 0.5) / size;
      let v = paintMode ? 0 : random() * 0.018;

      for (let index = 0; index < circles.length; index += 1) {
        const circle = circles[index];
        const deltaX = uvX - circle.x;
        const deltaY = uvY - circle.y;
        const distanceSquared = deltaX * deltaX + deltaY * deltaY;
        const radiusSquared = circle.radius * circle.radius;
        if (distanceSquared < radiusSquared) {
          const amount = 1 - Math.sqrt(distanceSquared) / circle.radius;
          v = Math.max(v, circle.strength * amount);
        }
      }

      const u = paintMode
        ? 1
        : clamp(0.98 - v * 0.62 + (random() - 0.5) * 0.025);
      const offset = (y * size + x) * 4;
      data[offset] = Math.round(u * 255);
      data[offset + 1] = Math.round(clamp(v) * 255);
      data[offset + 2] = 0;
      // Organism retains the original opaque reaction texture. Paint alone
      // owns alpha as its persistent pigment channel.
      data[offset + 3] = paintMode ? 0 : 255;
    }
  }

  return data;
};

const createReactionTargets = (gl, size, seed, paintMode = false) => {
  const textures = [];
  const framebuffers = [];
  const data = buildReactionSeed(size, seed, paintMode);

  for (let index = 0; index < 2; index += 1) {
    const texture = gl.createTexture();
    const framebuffer = gl.createFramebuffer();
    if (!texture || !framebuffer) {
      throw new Error("The CreatorOS morphogen buffers are unavailable.");
    }

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      size,
      size,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0,
    );
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error("The CreatorOS morphogen framebuffer is incomplete.");
    }

    textures.push(texture);
    framebuffers.push(framebuffer);
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return { framebuffers, readIndex: 0, size, textures };
};

const resetReactionTargets = (gl, targets, seed, paintMode = false) => {
  const data = buildReactionSeed(targets.size, seed, paintMode);
  targets.textures.forEach((texture) => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      targets.size,
      targets.size,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data,
    );
  });
  targets.readIndex = 0;
  gl.bindTexture(gl.TEXTURE_2D, null);
};

const destroyReactionTargets = (gl, targets) => {
  targets?.textures?.forEach((texture) => gl.deleteTexture(texture));
  targets?.framebuffers?.forEach((framebuffer) => gl.deleteFramebuffer(framebuffer));
};

const createNeutralReactionTexture = (gl) => {
  const texture = gl.createTexture();
  if (!texture) {
    throw new Error("The CreatorOS neutral reaction texture is unavailable.");
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA8,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([255, 0, 0, 255]),
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
};

const normalizeExternalPulseVersion = (value) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : 0;
};

// Only the two orientations are valid. Invalid external values fail to original.
export const normalizeChiralHandedness = (value) => value === -1 ? -1 : 1;
export const normalizeChiralStructure = (value) => value === "dna" ? "dna" : "classic";

const CreatorOSFieldCanvas = ({
  latticeFrame = null,
  chiralHandedness = 1,
  chiralStructure = "classic",
  navierProgress = -1,
  navierColorway = "original",
  contourPalette = "terrain",
  externalPulseVersion = 0,
  isDark = false,
  metabloomAvatarAction = 0,
  metabloomAvatarColorA = METABLOOM_AVATAR_DEFAULT_COLOR_A,
  metabloomAvatarColorB = METABLOOM_AVATAR_DEFAULT_COLOR_B,
  metabloomAvatarColorC = METABLOOM_AVATAR_DEFAULT_COLOR_C,
  metabloomAvatarDuration = 980,
  metabloomAvatarEnabled = false,
  metabloomAvatarIntensity = 0,
  metabloomAvatarTalking = false,
  metabloomAvatarVersion = 0,
  metabloomPalette = "spectral",
  metabloomProviderColorway = false,
  metabloomCouncil = false,
  metabloomCouncilSpeaker = null,
  metabloomCouncilEmotes = true,
  metabloomCouncilIntensity = 0.8,
  metabloomSceneTransitions = false,
  metabloomUnderHoodPhase = null,
  mode = 0,
  morphogenBrushSize = "medium",
  morphogenColorA = MORPHOGEN_DEFAULT_COLOR_A,
  morphogenColorB = MORPHOGEN_DEFAULT_COLOR_B,
  morphogenExperience = "organism",
  morphogenGradient = "flow",
  morphogenTool = "draw",
  onFieldStateChange,
  onReady,
  paused = false,
  pointerReactive = true,
  resetVersion = 0,
  seasonColorway = null,
  tidalPalette = "water",
  clearGround = false,
  avatarFrame = 1,
  skipIntro = false,
}) => {
  const activityScenes = metabloomSceneTransitions && METABLOOM_SCENE_MODES.includes(clampMode(mode));
  const rendererMode = activityScenes ? "metabloom-scenes" : mode;
  const rootRef = useRef(null);
  const canvasRef = useRef(null);
  const pausedRef = useRef(paused);
  const pointerReactiveRef = useRef(pointerReactive);
  pointerReactiveRef.current = pointerReactive;
  const resetPointerInputRef = useRef(() => {});
  const lightRef = useRef(isDark ? 0 : 1);
  // Laid over another scene: keep empty pixels fully transparent.
  const clearGroundRef = useRef(clearGround);
  clearGroundRef.current = clearGround;
  // Framing only: draws the Metabloom scene zoomed out by this factor, so a
  // canvas that is that much larger shows the creature at the same size with
  // clear room on every side. 1 leaves the scene exactly as authored.
  const avatarFrameRef = useRef(avatarFrame);
  avatarFrameRef.current = avatarFrame;
  // Start fully formed instead of blooming in over the intro (a field shown
  // as soon as its section arrives).
  const skipIntroRef = useRef(skipIntro);
  skipIntroRef.current = skipIntro;
  const modeRef = useRef(clampMode(mode));
  const underHoodPhaseRef = useRef(metabloomUnderHoodPhase);
  const metabloomPaletteRef = useRef(
    resolveMetabloomPaletteMix(metabloomPalette),
  );
  const metabloomNovaRef = useRef(resolveMetabloomNovaMix(metabloomPalette));
  const metabloomProviderMixRef = useRef(metabloomProviderColorway ? 1 : 0);
  const councilRef = useRef({ enabled: metabloomCouncil, speaker: metabloomCouncilSpeaker,
    emotes: metabloomCouncilEmotes, intensity: metabloomCouncilIntensity });
  const metabloomAvatarActionRef = useRef(
    normalizeMetabloomAvatarAction(metabloomAvatarAction),
  );
  const metabloomAvatarColorARef = useRef(
    morphogenColorToRgb(
      metabloomAvatarColorA,
      METABLOOM_AVATAR_DEFAULT_COLOR_A,
    ),
  );
  const metabloomAvatarColorBRef = useRef(
    morphogenColorToRgb(
      metabloomAvatarColorB,
      METABLOOM_AVATAR_DEFAULT_COLOR_B,
    ),
  );
  const metabloomAvatarColorCRef = useRef(
    morphogenColorToRgb(
      metabloomAvatarColorC,
      METABLOOM_AVATAR_DEFAULT_COLOR_C,
    ),
  );
  const metabloomAvatarDurationRef = useRef(
    normalizeMetabloomAvatarDuration(metabloomAvatarDuration),
  );
  const metabloomAvatarEnabledRef = useRef(Boolean(metabloomAvatarEnabled));
  const metabloomAvatarIntensityRef = useRef(
    normalizeMetabloomAvatarIntensity(metabloomAvatarIntensity),
  );
  const metabloomAvatarTalkingRef = useRef(Boolean(metabloomAvatarTalking));
  const metabloomAvatarVersionRef = useRef(
    normalizeMetabloomAvatarVersion(metabloomAvatarVersion),
  );
  const metabloomAvatarRestartRef = useRef(false);
  const contourPaletteRef = useRef(
    resolveContourPaletteMix(contourPalette),
  );
  const tidalPaletteRef = useRef(resolveTidalPaletteMix(tidalPalette));
  const initialSeason = normalizeSeasonColorway(seasonColorway);
  const seasonTargetRef = useRef(new Float32Array(initialSeason || 12));
  const seasonMixTargetRef = useRef(initialSeason ? 1 : 0);
  const chiralHandednessRef = useRef(normalizeChiralHandedness(chiralHandedness));
  const chiralStructureRef = useRef(normalizeChiralStructure(chiralStructure));
  const navierProgressRef = useRef(normalizeNavierProgress(navierProgress));
  const navierColorwayRef = useRef(getNavierColorway(navierColorway));
  const navierColorsRef = useRef(new Float32Array(navierColorwayRef.current.colors));
  const morphogenPaintRef = useRef(
    resolveMorphogenPaintMix(morphogenExperience),
  );
  const morphogenToolRef = useRef(
    resolveMorphogenBrushErase(morphogenTool),
  );
  const morphogenBrushRadiusRef = useRef(
    resolveMorphogenBrushRadius(morphogenBrushSize),
  );
  const morphogenGradientRef = useRef(
    resolveMorphogenGradientMode(morphogenGradient),
  );
  const morphogenColorARef = useRef(
    morphogenColorToRgb(morphogenColorA, MORPHOGEN_DEFAULT_COLOR_A),
  );
  const morphogenColorBRef = useRef(
    morphogenColorToRgb(morphogenColorB, MORPHOGEN_DEFAULT_COLOR_B),
  );
  const onFieldStateChangeRef = useRef(onFieldStateChange);
  const normalizedExternalPulseVersion = normalizeExternalPulseVersion(
    externalPulseVersion,
  );
  const externalPulseRequestRef = useRef(normalizedExternalPulseVersion);
  const appliedExternalPulseVersionRef = useRef(
    normalizedExternalPulseVersion,
  );
  const triggerExternalPulseRef = useRef(() => {});
  const restartRef = useRef(true);
  const redrawRef = useRef(() => {});
  const [fallback, setFallback] = useState(false);
  const [presented, setPresented] = useState(false);
  const readyNotifiedRef = useRef(false);

  useEffect(() => {
    if ((!presented && !fallback) || readyNotifiedRef.current) return undefined;
    // Wait for the committed frame or CSS fallback, not just component mount.
    // One callback per mounted field; palette changes/recovery cannot reveal a stale route.
    const frame = window.requestAnimationFrame(() => {
      readyNotifiedRef.current = true;
      onReady?.();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [presented, fallback, onReady]);
  const [contextVersion, setContextVersion] = useState(0);

  useEffect(() => {
    pausedRef.current = paused;
    redrawRef.current();
  }, [paused]);

  useEffect(() => {
    if (!pointerReactive) {
      resetPointerInputRef.current();
      redrawRef.current();
    }
  }, [pointerReactive]);

  useEffect(() => {
    lightRef.current = isDark ? 0 : 1;
    redrawRef.current();
  }, [isDark]);

  useEffect(() => {
    underHoodPhaseRef.current = metabloomUnderHoodPhase;
    redrawRef.current();
  }, [metabloomUnderHoodPhase]);

  useEffect(() => {
    modeRef.current = clampMode(mode);
    redrawRef.current();
  }, [mode]);

  useEffect(() => {
    councilRef.current = { enabled: metabloomCouncil, speaker: metabloomCouncilSpeaker,
      emotes: metabloomCouncilEmotes, intensity: metabloomCouncilIntensity };
    redrawRef.current();
  }, [metabloomCouncil, metabloomCouncilSpeaker, metabloomCouncilEmotes, metabloomCouncilIntensity]);

  useEffect(() => {
    metabloomPaletteRef.current = resolveMetabloomPaletteMix(
      metabloomPalette,
    );
    metabloomNovaRef.current = resolveMetabloomNovaMix(metabloomPalette);
    redrawRef.current();
  }, [metabloomPalette]);

  useEffect(() => {
    metabloomAvatarEnabledRef.current = Boolean(metabloomAvatarEnabled);
    redrawRef.current();
  }, [metabloomAvatarEnabled]);

  useEffect(() => {
    const nextAction = normalizeMetabloomAvatarAction(
      metabloomAvatarAction,
    );
    const nextVersion = normalizeMetabloomAvatarVersion(
      metabloomAvatarVersion,
    );
    const shouldRestart =
      nextVersion !== metabloomAvatarVersionRef.current
      || nextAction !== metabloomAvatarActionRef.current;

    metabloomAvatarActionRef.current = nextAction;
    metabloomAvatarDurationRef.current =
      normalizeMetabloomAvatarDuration(metabloomAvatarDuration);
    metabloomAvatarVersionRef.current = nextVersion;
    if (shouldRestart && nextVersion > 0) {
      metabloomAvatarRestartRef.current = true;
    }
    redrawRef.current();
  }, [
    metabloomAvatarAction,
    metabloomAvatarDuration,
    metabloomAvatarVersion,
  ]);

  useEffect(() => {
    metabloomProviderMixRef.current = metabloomProviderColorway ? 1 : 0;
    metabloomAvatarColorARef.current = morphogenColorToRgb(
      metabloomAvatarColorA,
      METABLOOM_AVATAR_DEFAULT_COLOR_A,
    );
    metabloomAvatarColorBRef.current = morphogenColorToRgb(
      metabloomAvatarColorB,
      METABLOOM_AVATAR_DEFAULT_COLOR_B,
    );
    metabloomAvatarColorCRef.current = morphogenColorToRgb(
      metabloomAvatarColorC,
      METABLOOM_AVATAR_DEFAULT_COLOR_C,
    );
    metabloomAvatarIntensityRef.current =
      normalizeMetabloomAvatarIntensity(metabloomAvatarIntensity);
    redrawRef.current();
  }, [
    metabloomProviderColorway,
    metabloomAvatarColorA,
    metabloomAvatarColorB,
    metabloomAvatarColorC,
    metabloomAvatarIntensity,
  ]);

  useEffect(() => {
    metabloomAvatarTalkingRef.current = Boolean(metabloomAvatarTalking);
    redrawRef.current();
  }, [metabloomAvatarTalking]);

  useEffect(() => {
    contourPaletteRef.current = resolveContourPaletteMix(contourPalette);
    redrawRef.current();
  }, [contourPalette]);

  useEffect(() => {
    chiralHandednessRef.current = normalizeChiralHandedness(chiralHandedness);
    redrawRef.current();
  }, [chiralHandedness]);

  useEffect(() => {
    chiralStructureRef.current = normalizeChiralStructure(chiralStructure);
    redrawRef.current();
  }, [chiralStructure]);

  useEffect(() => {
    navierProgressRef.current = normalizeNavierProgress(navierProgress);
    redrawRef.current();
  }, [navierProgress]);

  useEffect(() => {
    navierColorwayRef.current = getNavierColorway(navierColorway);
    navierColorsRef.current.set(navierColorwayRef.current.colors);
    redrawRef.current();
  }, [navierColorway]);

  useEffect(() => {
    tidalPaletteRef.current = resolveTidalPaletteMix(tidalPalette);
    redrawRef.current();
  }, [tidalPalette]);

  const seasonKey = normalizeSeasonColorway(seasonColorway)?.join(",") || "";
  useEffect(() => {
    const next = normalizeSeasonColorway(seasonColorway);
    if (next) seasonTargetRef.current.set(next);
    seasonMixTargetRef.current = next ? 1 : 0;
    redrawRef.current();
    // The key captures the palette's values; a new array with equal values is no change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seasonKey]);

  useEffect(() => {
    const nextPaintMix = resolveMorphogenPaintMix(morphogenExperience);
    if (nextPaintMix !== morphogenPaintRef.current) {
      morphogenPaintRef.current = nextPaintMix;
      restartRef.current = true;
    }
    redrawRef.current();
  }, [morphogenExperience]);

  useEffect(() => {
    morphogenToolRef.current = resolveMorphogenBrushErase(morphogenTool);
    redrawRef.current();
  }, [morphogenTool]);

  useEffect(() => {
    morphogenBrushRadiusRef.current = resolveMorphogenBrushRadius(
      morphogenBrushSize,
    );
    redrawRef.current();
  }, [morphogenBrushSize]);

  useEffect(() => {
    morphogenGradientRef.current = resolveMorphogenGradientMode(
      morphogenGradient,
    );
    redrawRef.current();
  }, [morphogenGradient]);

  useEffect(() => {
    morphogenColorARef.current = morphogenColorToRgb(
      morphogenColorA,
      MORPHOGEN_DEFAULT_COLOR_A,
    );
    redrawRef.current();
  }, [morphogenColorA]);

  useEffect(() => {
    morphogenColorBRef.current = morphogenColorToRgb(
      morphogenColorB,
      MORPHOGEN_DEFAULT_COLOR_B,
    );
    redrawRef.current();
  }, [morphogenColorB]);

  useEffect(() => {
    onFieldStateChangeRef.current = onFieldStateChange;
  }, [onFieldStateChange]);

  useEffect(() => {
    restartRef.current = true;
    redrawRef.current();
  }, [resetVersion]);

  useEffect(() => {
    externalPulseRequestRef.current = normalizeExternalPulseVersion(
      externalPulseVersion,
    );
    triggerExternalPulseRef.current();
  }, [externalPulseVersion]);

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return undefined;
    if (!shouldAttemptWebGL) {
      setFallback(true);
      onFieldStateChangeRef.current?.("fallback");
      return undefined;
    }

    let hasPresented = false;
    let gl;
    let displayProgram;
    let paintDisplayProgram;
    let reactionProgram;
    let paintReactionProgram;
    let positionBuffer;
    let reactionTargets;
    let navierFluid;
    const navierCores = modeRef.current === 9 ? new Float32Array(16) : null;
    const navierCoreCount = isMobileTier ? 3 : 4;
    let navierImpulse = [0, 0];
    let neutralReactionTexture;
    let resizeObserver;
    let frameCadence;
    let printWidth = 1;
    let printColumns = 0;
    let printRows = 0;
    let fromLattice = false;
    const printWaves = modeRef.current === HALFTONE_SUN_MODE
      ? new Float32Array(4 * 3).fill(-10) : null;
    let printLight = lightRef.current;
    let localTime = 0;
    let novaTime = 0;
    let novaWasPaused = pausedRef.current;
    let introElapsed = skipIntroRef.current ? INTRO_DURATION_SECONDS : 0;
    let seed = Math.random();
    let energy = 0;
    let pulseAge = PULSE_LIFETIME_SECONDS + 1;
    let documentVisible = document.visibilityState !== "hidden";
    let contextLost = false;
    let reducedMotion = false;
    let forceRender = true;
    let sizeDirty = true;
    let currentMode = modeRef.current;
    let incomingMode = currentMode;
    let modeMix = 1;
    const sceneTransition = createMetabloomSceneTransition(currentMode);
    const hoodTransition = createMetabloomHoodTransition();
    let hoodValues = [0, 0];
    let publishedSceneWeights = "";
    const snapScene = () => sceneTransition.target(modeRef.current, true);
    const avatarIsVisible = () => metabloomAvatarEnabledRef.current && (
      activityScenes ? sceneTransition.weights[0] > 0 : currentMode === 0 && incomingMode === 0
    );
    let activeState = currentMode === REACTION_MODE
      ? morphogenPaintRef.current >= 0.5
        ? "ready"
        : "forming"
      : "drifting";
    let reactionStepsTaken = 0;
    let reactionWarmupRemaining =
      currentMode === REACTION_MODE && morphogenPaintRef.current < 0.5
        ? REACTION_WARMUP_STEPS
        : 0;
    let metabloomAvatarElapsed =
      metabloomAvatarDurationRef.current + 1;
    let metabloomAvatarPhase = 1;
    const metabloomMotionRuntime = createMetabloomMotionRuntime();
    let metabloomMotionFrame = metabloomMotionRuntime.snapshot();
    let metabloomRenderedPaletteMix = metabloomPaletteRef.current;
    let metabloomRenderedNovaMix = metabloomNovaRef.current;
    let metabloomRenderedProviderMix = metabloomProviderMixRef.current;
    const councilMotion = createCouncilMotion();
    let councilFrame = councilMotion.sample({ ...councilRef.current, staticFrame: contextVersion > 0 });
    let metabloomRenderedIntensity = metabloomAvatarIntensityRef.current;
    let metabloomRenderedColorA = [...metabloomAvatarColorARef.current];
    let metabloomRenderedColorB = [...metabloomAvatarColorBRef.current];
    let metabloomRenderedColorC = [...metabloomAvatarColorCRef.current];

    const pointer = {
      x: 0.52,
      y: 0.52,
      sampleX: 0.52,
      sampleY: 0.52,
      lastActivityAt: performance.now(),
    };
    const pointerBounds = {
      left: 0,
      top: 0,
      width: 1,
      height: 1,
    };
    const pulseOrigin = { x: 0.52, y: 0.52 };
    const brush = {
      down: false,
      fromX: 0.52,
      fromY: 0.52,
      pending: false,
      pointerId: null,
      toX: 0.52,
      toY: 0.52,
    };
    const page = root.closest(".dither-canvas-page");
    const pointerSurface = page || root;
    const pageStyleCache = new Map();

    const setPageStyle = (name, value) => {
      if (!page || pageStyleCache.get(name) === value) return;
      pageStyleCache.set(name, value);
      page.style.setProperty(name, value);
    };

    const reportState = (nextState) => {
      if (nextState === activeState) return;
      activeState = nextState;
      onFieldStateChangeRef.current?.(nextState);
    };

    const triggerExternalPulse = () => {
      const requestedVersion = externalPulseRequestRef.current;
      if (requestedVersion === appliedExternalPulseVersionRef.current) {
        return false;
      }

      appliedExternalPulseVersionRef.current = requestedVersion;
      pulseOrigin.x = pointer.x;
      pulseOrigin.y = pointer.y;
      pulseAge = 0;
      energy = 1;
      pointer.lastActivityAt = performance.now();
      reportState("resonance");
      forceRender = true;
      redrawRef.current();
      return true;
    };

    const isMorphogenPaintActive = () =>
      modeRef.current === REACTION_MODE
      && morphogenPaintRef.current >= 0.5;

    const isInteractiveTarget = (target) =>
      target instanceof Element
      && Boolean(
        target.closest(
          "button, a, input, select, textarea, label, [role='button'], [role='slider'], [role='toolbar'], .dither-study-switcher, .rupture-header",
        ),
      );

    const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const syncReducedMotion = () => {
      reducedMotion = Boolean(motionQuery?.matches);
    };
    syncReducedMotion();

    const handleContextLost = (event) => {
      event.preventDefault();
      contextLost = true;
      frameCadence?.cancel();
      ["metabloom", "tidal", "contour"].forEach((scene) => root.style.removeProperty(`--field-${scene}-weight`));
      setFallback(true);
      onFieldStateChangeRef.current?.("fallback");
    };
    const handleContextRestored = () => {
      setContextVersion((value) => value + 1);
    };

    canvas.addEventListener("webglcontextlost", handleContextLost);
    canvas.addEventListener("webglcontextrestored", handleContextRestored);

    try {
      gl = createDitherCanvasContext({
        canvas,
        contextType: "webgl2",
        rendererId: "dither-canvas-field",
        options: {
          alpha: true,
          premultipliedAlpha: true,
          antialias: false,
          depth: false,
          stencil: false,
        },
      });
      if (!gl) throw new Error("WebGL2 is unavailable.");

      const activeMode = modeRef.current;
      const reactionProgramsRequired = activeMode === REACTION_MODE;
      const paintProgramsRequired =
        reactionProgramsRequired
        && morphogenPaintRef.current >= 0.5;
      displayProgram = createProgram(
        gl,
        specializeCreatorOSFieldFragmentShader(
          CREATOROS_FIELD_FRAGMENT_SHADER,
          activeMode,
          activityScenes,
        ),
        "CreatorOS specialized field",
        printWaves ? HALFTONE_SUN_VERTEX : CREATOROS_FIELD_VERTEX_SHADER,
      );
      paintDisplayProgram = paintProgramsRequired
        ? createProgram(
            gl,
            specializeCreatorOSFieldFragmentShader(
              CREATOROS_FIELD_PAINT_FRAGMENT_SHADER,
              activeMode,
            ),
            "CreatorOS sand paint field",
          )
        : null;
      reactionProgram = reactionProgramsRequired
        ? createProgram(
            gl,
            CREATOROS_REACTION_FRAGMENT_SHADER,
            "CreatorOS original reaction diffusion",
          )
        : null;
      paintReactionProgram = paintProgramsRequired
        ? createProgram(
            gl,
            CREATOROS_REACTION_PAINT_FRAGMENT_SHADER,
            "CreatorOS sand paint reaction diffusion",
          )
        : null;

      positionBuffer = gl.createBuffer();
      if (!positionBuffer) {
        throw new Error("The CreatorOS field buffer is unavailable.");
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 3, -1, -1, 3]),
        gl.STATIC_DRAW,
      );
      if (!printWaves) configurePosition(gl, displayProgram, positionBuffer);
      if (paintDisplayProgram) {
        configurePosition(gl, paintDisplayProgram, positionBuffer);
      }
      if (reactionProgram) {
        configurePosition(gl, reactionProgram, positionBuffer);
      }
      if (paintReactionProgram) {
        configurePosition(gl, paintReactionProgram, positionBuffer);
      }

      neutralReactionTexture = createNeutralReactionTexture(gl);
      // Reuse the otherwise idle 1px texture for this study only.
      if (printWaves && latticeFrame && !reducedMotion && !pausedRef.current) {
        gl.bindTexture(gl.TEXTURE_2D, neutralReactionTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, latticeFrame);
        fromLattice = true;
      }
      if (activeMode === 9) navierFluid = createNavierStokesFluid(gl, isMobileTier);
      if (activeMode === 9) root.dataset.navierFluid = navierFluid ? "advected" : "analytical";
      reactionTargets = reactionProgramsRequired
        ? createReactionTargets(
            gl,
            REACTION_SIZE,
            seed,
            morphogenPaintRef.current >= 0.5,
          )
        : null;
      setFallback(false);
    } catch (error) {
      console.error("CreatorOS field study failed to initialize:", error);
      setFallback(true);
      onFieldStateChangeRef.current?.("fallback");
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
      navierFluid?.dispose();
      destroyReactionTargets(gl, reactionTargets);
      if (neutralReactionTexture && gl) {
        gl.deleteTexture(neutralReactionTexture);
      }
      if (positionBuffer && gl) gl.deleteBuffer(positionBuffer);
      if (displayProgram && gl) gl.deleteProgram(displayProgram);
      if (paintDisplayProgram && gl) gl.deleteProgram(paintDisplayProgram);
      if (reactionProgram && gl) gl.deleteProgram(reactionProgram);
      if (paintReactionProgram && gl) gl.deleteProgram(paintReactionProgram);
      return undefined;
    }

    const displayUniformNames = [
      "u_res",
      "u_printWidth",
      "u_grid",
      "u_flight",
      "u_lattice",
      "u_waves[0]",
      "u_time",
      "u_light",
      "u_clearGround",
      "u_avatarFrame",
      "u_intro",
      "u_energy",
      "u_seed",
      "u_pointer",
      "u_pulseOrigin",
      "u_pulseAge",
      "u_modeA",
      "u_modeB",
      "u_modeMix",
      "u_activityWeights",
      "u_underHood",
      "u_metabloomPaletteMix",
      "u_metabloomProviderMix",
      "u_councilLayout",
      "u_councilPose[0]",
      "u_councilGesture[0]",
      "u_councilExpression[0]",
      "u_metabloomNovaMix",
      "u_novaTime",
      "u_contourPaletteMix",
      "u_tidalPaletteMix",
      "u_seasonColors[0]",
      "u_seasonMix",
      "u_chiralHandedness",
      "u_chiralStructure",
      "u_navierProgress",
      "u_navierColorway",
      "u_navierColors[0]",
      "u_navierFluidReady",
      "u_navierDye",
      "u_navierCores[0]",
      "u_navierCoreCount",
      "u_navierAspect",
      "u_avatarEnabled",
      "u_avatarAction",
      "u_avatarPhase",
      "u_avatarIntensity",
      "u_avatarColorA",
      "u_avatarColorB",
      "u_avatarColorC",
      "u_avatarTalking",
      "u_avatarOffset",
      "u_avatarScale",
      "u_avatarRotation",
      "u_avatarCenterScale",
      "u_avatarRadiusScale",
      "u_avatarBurst",
      "u_avatarOrbit",
      "u_avatarTremble",
      "u_avatarExpression",
      "u_reaction",
      "u_reactionTexel",
    ];
    const displayUniforms = collectUniforms(
      gl,
      displayProgram,
      displayUniformNames,
    );
    const paintDisplayUniforms = paintDisplayProgram
      ? collectUniforms(
          gl,
          paintDisplayProgram,
          [
            ...displayUniformNames,
            "u_morphogenPaintMix",
            "u_morphogenColorA",
            "u_morphogenColorB",
            "u_morphogenGradientMode",
            "u_morphogenBrushRadius",
            "u_morphogenBrushErase",
          ],
        )
      : null;
    const reactionUniformNames = [
      "u_state",
      "u_texel",
      "u_pointer",
      "u_pulseOrigin",
      "u_pulseAge",
      "u_energy",
      "u_time",
      "u_seed",
      "u_feed",
      "u_kill",
      "u_dt",
    ];
    const reactionUniforms = reactionProgram
      ? collectUniforms(
          gl,
          reactionProgram,
          reactionUniformNames,
        )
      : null;
    const paintReactionUniforms = paintReactionProgram
      ? collectUniforms(
          gl,
          paintReactionProgram,
          [
            ...reactionUniformNames,
            "u_paintMode",
            "u_brushActive",
            "u_brushErase",
            "u_brushRadius",
            "u_brushFrom",
            "u_brushTo",
          ],
        )
      : null;

    const updateSize = () => {
      const bounds = root.getBoundingClientRect();
      // Size the buffer from the layout box. A presentation transform (the
      // companion's FLIP between /orb and the dock) changes the visual rect but
      // fires no resize when it ends, so measuring it would keep the old size
      // and aspect: a soft field when growing, a squashed one when shrinking.
      const width = root.clientWidth || bounds.width;
      const height = root.clientHeight || bounds.height;
      const isPrint = modeRef.current === HALFTONE_SUN_MODE;
      if (isPrint) {
        const menu = page?.querySelector(".dither-study-switcher");
        printWidth = width > 1080 && menu?.offsetLeft ? menu.offsetLeft / width : 1;
      }
      const target = getDitherCanvasSize(
        width,
        height,
        isPrint ? Math.min(1, 1600 / Math.max(width, height)) : RENDER_SCALE,
      );
      if (isPrint) {
        // Ten columns per group. Cap the total even in very tall viewports.
        const pitch = Math.max(6, Math.sqrt(target.width * target.height / 24000));
        printColumns = Math.max(10, Math.round(target.width / (10 * pitch)) * 10);
        printRows = Math.max(1, Math.min(Math.floor(24000 / printColumns), Math.round(target.height / pitch)));
      }
      navierFluid?.setAspect(target.width / Math.max(target.height, 1));
      pointerBounds.left = bounds.left;
      pointerBounds.top = bounds.top;
      pointerBounds.width = Math.max(bounds.width, 1);
      pointerBounds.height = Math.max(bounds.height, 1);
      if (canvas.width !== target.width || canvas.height !== target.height) {
        canvas.width = target.width;
        canvas.height = target.height;
        root.dataset.renderWidth = String(target.width);
        root.dataset.renderHeight = String(target.height);
        forceRender = true;
      }
    };

    const readPointer = (event) => {
      // Input can arrive before the first replacement frame. Measure its bounds
      // without clearing the canvas just to normalize a pointer coordinate.
      const bounds = sizeDirty ? root.getBoundingClientRect() : pointerBounds;
      return {
        x: clamp((event.clientX - bounds.left) / Math.max(bounds.width, 1)),
        y: clamp(1 - (event.clientY - bounds.top) / Math.max(bounds.height, 1)),
      };
    };

    // Full-frame UVs are shared with the shader, including portrait layouts.
    const navierPoint = (x, y) => [clamp(x), clamp(y)];

    const handlePointerMove = (event) => {
      if (!pointerReactiveRef.current) return;
      if (printWaves && (pausedRef.current || reducedMotion || isInteractiveTarget(event.target))) return;
      const next = readPointer(event);
      if (navierFluid && !pausedRef.current && !reducedMotion && !isInteractiveTarget(event.target)) {
        const from = navierPoint(pointer.sampleX, pointer.sampleY);
        const to = navierPoint(next.x, next.y);
        navierImpulse = [clamp(navierImpulse[0] + (to[0] - from[0]) * 2, -0.4, 0.4),
          clamp(navierImpulse[1] + (to[1] - from[1]) * 2, -0.4, 0.4)];
      }
      const magnitude = Math.hypot(
        next.x - pointer.sampleX,
        next.y - pointer.sampleY,
      );
      pointer.x = next.x;
      pointer.y = next.y;
      pointer.sampleX = next.x;
      pointer.sampleY = next.y;
      pointer.lastActivityAt = performance.now();

      if (brush.down && isMorphogenPaintActive()) {
        brush.toX = next.x;
        brush.toY = next.y;
        brush.pending = true;
        energy = 1;
      } else {
        energy = clamp(energy + magnitude * 4.4);
      }

      forceRender = true;
      redrawRef.current();
    };

    const handlePointerDown = (event) => {
      if (!pointerReactiveRef.current || isMorphogenPaintActive()) return;

      if (printWaves && (pausedRef.current || reducedMotion || isInteractiveTarget(event.target))) return;
      const next = readPointer(event);
      if (printWaves) {
        // Keep taps newest first. Birth times use the pause-aware field clock.
        printWaves.copyWithin(3, 0, 9);
        printWaves.set([next.x, next.y, localTime]);
      }
      pointer.x = next.x;
      pointer.y = next.y;
      pointer.sampleX = next.x;
      pointer.sampleY = next.y;
      pointer.lastActivityAt = performance.now();
      pulseOrigin.x = next.x;
      pulseOrigin.y = next.y;
      pulseAge = 0;
      energy = 1;
      if (navierFluid && !pausedRef.current && !reducedMotion && !isInteractiveTarget(event.target)) navierImpulse = [0.12, 0.08];
      root.setPointerCapture?.(event.pointerId);
      forceRender = true;
      redrawRef.current();
    };

    const handlePaintPointerDown = (event) => {
      if (
        !pointerReactiveRef.current
        || !isMorphogenPaintActive()
        || isInteractiveTarget(event.target)
        || event.button > 0
      ) {
        return;
      }

      event.preventDefault();
      const next = readPointer(event);
      pointer.x = next.x;
      pointer.y = next.y;
      pointer.sampleX = next.x;
      pointer.sampleY = next.y;
      pointer.lastActivityAt = performance.now();
      brush.down = true;
      brush.fromX = next.x;
      brush.fromY = next.y;
      brush.toX = next.x;
      brush.toY = next.y;
      brush.pending = true;
      brush.pointerId = event.pointerId;
      energy = 1;
      pointerSurface.setPointerCapture?.(event.pointerId);
      reportState(morphogenToolRef.current >= 0.5 ? "erasing" : "painting");
      forceRender = true;
      redrawRef.current();
    };

    const finishPaintStroke = (event) => {
      if (!pointerReactiveRef.current || !brush.down || event.pointerId !== brush.pointerId) return;

      if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
        const next = readPointer(event);
        brush.toX = next.x;
        brush.toY = next.y;
        brush.pending = true;
        pointer.x = next.x;
        pointer.y = next.y;
      }
      brush.down = false;
      brush.pointerId = null;
      if (pointerSurface.hasPointerCapture?.(event.pointerId)) {
        pointerSurface.releasePointerCapture(event.pointerId);
      }
      reportState("ready");
      forceRender = true;
      redrawRef.current();
    };

    const handlePointerLeave = () => {
      if (!pointerReactiveRef.current) return;
      pointer.sampleX = pointer.x;
      pointer.sampleY = pointer.y;
    };

    pointerSurface.addEventListener("pointermove", handlePointerMove, {
      passive: true,
    });
    pointerSurface.addEventListener("pointerdown", handlePaintPointerDown, {
      passive: false,
    });
    pointerSurface.addEventListener("pointerup", finishPaintStroke, {
      passive: true,
    });
    pointerSurface.addEventListener("pointercancel", finishPaintStroke, {
      passive: true,
    });
    root.addEventListener("pointerdown", handlePointerDown, { passive: true });
    pointerSurface.addEventListener("pointerleave", handlePointerLeave, {
      passive: true,
    });

    // A chat field can become passive without replacing its simulation. Clear
    // inherited hover energy while keeping explicit pulse commands available.
    resetPointerInputRef.current = () => {
      if (brush.pointerId !== null && pointerSurface.hasPointerCapture?.(brush.pointerId)) {
        pointerSurface.releasePointerCapture(brush.pointerId);
      }
      brush.down = false;
      brush.pending = false;
      brush.pointerId = null;
      pointer.x = pointer.sampleX = pulseOrigin.x = 0.52;
      pointer.y = pointer.sampleY = pulseOrigin.y = 0.52;
      pointer.lastActivityAt = performance.now();
      navierImpulse = [0, 0];
      energy = 0;
      printWaves?.fill(-10);
      pulseAge = PULSE_LIFETIME_SECONDS + 1;
      forceRender = true;
    };

    const resetSimulation = () => {
      restartRef.current = false;
      localTime = 0;
      novaTime = 0;
      novaWasPaused = pausedRef.current;
      introElapsed = reducedMotion || skipIntroRef.current ? INTRO_DURATION_SECONDS : 0;
      seed = Math.random();
      navierFluid?.reset(seed);
      navierImpulse = [0, 0];
      energy = 0;
      printWaves?.fill(-10);
      pulseAge = PULSE_LIFETIME_SECONDS + 1;
      pulseOrigin.x = 0.52;
      pulseOrigin.y = 0.52;
      pointer.x = 0.52;
      pointer.y = 0.52;
      pointer.sampleX = 0.52;
      pointer.sampleY = 0.52;
      pointer.lastActivityAt = performance.now();
      brush.down = false;
      brush.fromX = 0.52;
      brush.fromY = 0.52;
      brush.pending = false;
      brush.pointerId = null;
      brush.toX = 0.52;
      brush.toY = 0.52;
      currentMode = modeRef.current;
      incomingMode = currentMode;
      modeMix = 1;
      snapScene();
      reactionStepsTaken = 0;
      reactionWarmupRemaining =
        currentMode === REACTION_MODE && morphogenPaintRef.current < 0.5
          ? REACTION_WARMUP_STEPS
          : 0;
      if (reactionTargets) {
        resetReactionTargets(
          gl,
          reactionTargets,
          seed,
          morphogenPaintRef.current >= 0.5,
        );
      }
      activeState = currentMode === REACTION_MODE
        ? morphogenPaintRef.current >= 0.5
          ? "ready"
          : "forming"
        : "drifting";
      metabloomMotionRuntime.reset();
      metabloomMotionFrame = metabloomMotionRuntime.snapshot();
      metabloomRenderedPaletteMix = metabloomPaletteRef.current;
      metabloomRenderedNovaMix = metabloomNovaRef.current;
      metabloomRenderedProviderMix = metabloomProviderMixRef.current;
      metabloomRenderedIntensity = metabloomAvatarIntensityRef.current;
      metabloomRenderedColorA = [...metabloomAvatarColorARef.current];
      metabloomRenderedColorB = [...metabloomAvatarColorBRef.current];
      metabloomRenderedColorC = [...metabloomAvatarColorCRef.current];
      onFieldStateChangeRef.current?.(activeState);
      forceRender = true;
    };

    const applyRestart = () => {
      if (!restartRef.current) return;
      resetSimulation();
    };

    const beginModeTransition = (desiredMode) => {
      if (desiredMode === incomingMode) return;
      const reactionWasVisible =
        currentMode === REACTION_MODE || incomingMode === REACTION_MODE;
      if (modeMix >= 0.5) currentMode = incomingMode;
      incomingMode = desiredMode;
      modeMix = reducedMotion ? 1 : 0;
      if (reducedMotion) currentMode = incomingMode;
      if (
        desiredMode === REACTION_MODE
        && morphogenPaintRef.current < 0.5
        && !reactionWasVisible
        && reactionStepsTaken === 0
      ) {
        reactionWarmupRemaining = REACTION_WARMUP_STEPS;
      }
    };

    const applyMetabloomAvatarRestart = () => {
      if (!metabloomAvatarRestartRef.current) return false;
      metabloomAvatarRestartRef.current = false;
      metabloomAvatarElapsed = 0;
      metabloomAvatarPhase = 0;
      forceRender = true;
      return true;
    };

    const simulate = (delta, now, presentationDelta) => {
      if (navierFluid) {
        navierFluid.step(delta, navierPoint(pointer.x, pointer.y), navierImpulse);
        navierImpulse = [0, 0];
      }
      beginModeTransition(modeRef.current);
      if (activityScenes) {
        sceneTransition.target(modeRef.current);
        // Presentation follows elapsed time, like the preview's phase timers.
        // Only the fluid physics use the capped step on slower devices.
        sceneTransition.advance(presentationDelta);
        hoodValues = hoodTransition.sample(underHoodPhaseRef.current, presentationDelta);
      }
      councilFrame = councilMotion.sample({ ...councilRef.current, deltaSeconds: delta,
        timeSeconds: localTime, seed });
      const avatarRestarted = applyMetabloomAvatarRestart();
      const avatarDuration = metabloomAvatarDurationRef.current;
      if (!metabloomAvatarEnabledRef.current) {
        metabloomAvatarElapsed = avatarDuration + 1;
        metabloomAvatarPhase = 1;
      } else if (!avatarRestarted && metabloomAvatarPhase < 1) {
        metabloomAvatarElapsed = Math.min(
          avatarDuration,
          metabloomAvatarElapsed + delta,
        );
        metabloomAvatarPhase = avatarDuration > 0
          ? clamp(metabloomAvatarElapsed / avatarDuration)
          : 1;
      }
      if (currentMode !== incomingMode) {
        modeMix = Math.min(1, modeMix + delta / MODE_TRANSITION_SECONDS);
        if (modeMix >= 1) currentMode = incomingMode;
      }

      const avatarEnabled = avatarIsVisible();
      metabloomRenderedPaletteMix = dampMetabloomValue(
        metabloomRenderedPaletteMix,
        metabloomPaletteRef.current,
        delta,
        6.5,
      );
      metabloomRenderedNovaMix = dampMetabloomValue(
        metabloomRenderedNovaMix,
        metabloomNovaRef.current,
        delta,
        6.5,
      );
      metabloomRenderedProviderMix = dampMetabloomValue(
        metabloomRenderedProviderMix,
        metabloomProviderMixRef.current,
        delta,
        7.0,
      );
      metabloomRenderedIntensity = dampMetabloomValue(
        metabloomRenderedIntensity,
        metabloomAvatarIntensityRef.current,
        delta,
        8.0,
      );
      metabloomRenderedColorA = dampMetabloomVector(
        metabloomRenderedColorA,
        metabloomAvatarColorARef.current,
        delta,
        7.0,
      );
      metabloomRenderedColorB = dampMetabloomVector(
        metabloomRenderedColorB,
        metabloomAvatarColorBRef.current,
        delta,
        7.0,
      );
      metabloomRenderedColorC = dampMetabloomVector(
        metabloomRenderedColorC,
        metabloomAvatarColorCRef.current,
        delta,
        7.0,
      );
      metabloomMotionFrame = metabloomMotionRuntime.step({
        action:
          METABLOOM_AVATAR_ACTION_IDS[metabloomAvatarActionRef.current]
          || "reform",
        deltaSeconds: delta,
        enabled: avatarEnabled,
        intensity: metabloomRenderedIntensity,
        phase: metabloomAvatarPhase,
        seed,
        talking: metabloomAvatarTalkingRef.current,
        timeSeconds: localTime,
      });

      pulseAge = Math.min(PULSE_LIFETIME_SECONDS + 1, pulseAge + delta);
      const idleSeconds = Math.max(0, (now - pointer.lastActivityAt) / 1000);
      energy *= Math.pow(idleSeconds > 0.8 ? 0.90 : 0.965, delta * 60);
      if (pulseAge < 1.2) energy = Math.max(energy, 1 - pulseAge / 1.2);

      let nextState = "drifting";
      const paintActive =
        currentMode === REACTION_MODE
        && morphogenPaintRef.current >= 0.5;
      if (activityScenes ? sceneTransition.active : currentMode !== incomingMode) nextState = "crossfading";
      else if (paintActive && (brush.down || brush.pending)) {
        nextState = morphogenToolRef.current >= 0.5 ? "erasing" : "painting";
      } else if (paintActive) nextState = "ready";
      else if (
        currentMode === REACTION_MODE
        && reactionStepsTaken < REACTION_WARMUP_STEPS
      ) {
        nextState = "forming";
      } else if (
        avatarEnabled
        && (
          metabloomAvatarPhase < 1
          || metabloomMotionFrame.pose.expression > 0.012
          || metabloomMotionFrame.pose.voice > 0.012
          || metabloomMotionFrame.motionEnergy > 0.018
        )
      ) {
        nextState = "expressing";
      } else if (pulseAge < 1.4 || energy >= 0.62) nextState = "resonance";
      else if (energy >= 0.18) nextState = "responding";
      else if (idleSeconds > 2.8) nextState = "settling";
      reportState(nextState);

      if (page) {
        const chroma = energy * 0.58;
        setPageStyle("--rupture-energy", energy.toFixed(3));
        setPageStyle("--rupture-x", pointer.x.toFixed(3));
        setPageStyle("--rupture-y", pointer.y.toFixed(3));
        setPageStyle(
          "--rupture-lift",
          `${(-energy * 3.7).toFixed(2)}px`,
        );
        setPageStyle(
          "--rupture-chroma-positive",
          `${chroma.toFixed(2)}rem`,
        );
        setPageStyle(
          "--rupture-chroma-negative",
          `${(-chroma * 0.72).toFixed(2)}rem`,
        );
      }
    };

    const drawReactionStep = (timeStep = 1.0, allowBrush = true) => {
      if (!reactionTargets || !reactionProgram) return;

      const writeIndex = 1 - reactionTargets.readIndex;
      const paintMode = morphogenPaintRef.current;
      const usePaintProgram = paintMode >= 0.5;
      const activeReactionProgram = usePaintProgram
        ? paintReactionProgram
        : reactionProgram;
      const activeReactionUniforms = usePaintProgram
        ? paintReactionUniforms
        : reactionUniforms;
      const brushActive =
        allowBrush
        && usePaintProgram
        && (brush.down || brush.pending)
          ? 1
          : 0;

      gl.bindFramebuffer(
        gl.FRAMEBUFFER,
        reactionTargets.framebuffers[writeIndex],
      );
      gl.viewport(0, 0, reactionTargets.size, reactionTargets.size);
      gl.useProgram(activeReactionProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(
        gl.TEXTURE_2D,
        reactionTargets.textures[reactionTargets.readIndex],
      );
      gl.uniform1i(activeReactionUniforms.u_state, 0);
      gl.uniform2f(
        activeReactionUniforms.u_texel,
        1 / reactionTargets.size,
        1 / reactionTargets.size,
      );
      gl.uniform2f(activeReactionUniforms.u_pointer, pointer.x, pointer.y);
      gl.uniform2f(
        activeReactionUniforms.u_pulseOrigin,
        pulseOrigin.x,
        pulseOrigin.y,
      );
      gl.uniform1f(activeReactionUniforms.u_pulseAge, pulseAge);
      gl.uniform1f(activeReactionUniforms.u_energy, energy);
      gl.uniform1f(activeReactionUniforms.u_time, localTime);
      gl.uniform1f(activeReactionUniforms.u_seed, seed);

      if (usePaintProgram) {
        gl.uniform1f(paintReactionUniforms.u_paintMode, 1);
        gl.uniform1f(paintReactionUniforms.u_brushActive, brushActive);
        gl.uniform1f(
          paintReactionUniforms.u_brushErase,
          morphogenToolRef.current,
        );
        gl.uniform1f(
          paintReactionUniforms.u_brushRadius,
          morphogenBrushRadiusRef.current,
        );
        gl.uniform2f(
          paintReactionUniforms.u_brushFrom,
          brush.fromX,
          brush.fromY,
        );
        gl.uniform2f(
          paintReactionUniforms.u_brushTo,
          brush.toX,
          brush.toY,
        );
      }

      gl.uniform1f(activeReactionUniforms.u_feed, 0.0367);
      gl.uniform1f(activeReactionUniforms.u_kill, 0.0649);
      gl.uniform1f(activeReactionUniforms.u_dt, timeStep);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      reactionTargets.readIndex = writeIndex;
      reactionStepsTaken += 1;

      if (brushActive >= 0.5) {
        brush.fromX = brush.toX;
        brush.fromY = brush.toY;
        brush.pending = brush.down;
      }
    };

    const advanceReaction = () => {
      const reactionVisible =
        currentMode === REACTION_MODE || incomingMode === REACTION_MODE;
      if (
        !reactionTargets
        || (!reactionVisible && reactionWarmupRemaining <= 0)
      ) {
        return;
      }

      let steps = reducedMotion ? 1 : REACTION_STEPS;
      if (reactionWarmupRemaining > 0) {
        const warmupBatch = Math.min(
          reactionWarmupRemaining,
          isMobileTier ? 2 : 4,
        );
        steps += warmupBatch;
        reactionWarmupRemaining -= warmupBatch;
      }

      for (let index = 0; index < steps; index += 1) {
        drawReactionStep(reducedMotion ? 0.62 : 1.0, index === 0);
      }
    };

    // The field starts on the current month's palette, never fading in from
    // the native spectrum.
    const seasonRendered = new Float32Array(seasonTargetRef.current);
    let seasonRenderedMix = seasonMixTargetRef.current;
    const snapSeason = () => {
      seasonRendered.set(seasonTargetRef.current);
      seasonRenderedMix = seasonMixTargetRef.current;
    };
    const glideSeason = seconds => {
      const k = 1 - Math.exp(-Math.max(0, seconds) / SEASON_GLIDE_SECONDS);
      if (seasonRenderedMix > 0 && seasonMixTargetRef.current > 0) stepSeasonPalette(seasonRendered, seasonTargetRef.current, k);
      else seasonRendered.set(seasonTargetRef.current);
      seasonRenderedMix += (seasonMixTargetRef.current - seasonRenderedMix) * k;
    };

    const draw = () => {
      // Changing either buffer dimension clears the presented image. Coalesce
      // resize records and replace that image in this same draw, never between
      // cadence ticks while the council entrance changes the field's bounds.
      if (sizeDirty) {
        updateSize();
        sizeDirty = false;
      }
      const morphogenVisible =
        currentMode === REACTION_MODE || incomingMode === REACTION_MODE;
      const usePaintDisplayProgram =
        morphogenPaintRef.current >= 0.5 && morphogenVisible;
      const activeDisplayProgram = usePaintDisplayProgram
        ? paintDisplayProgram
        : displayProgram;
      const activeDisplayUniforms = usePaintDisplayProgram
        ? paintDisplayUniforms
        : displayUniforms;

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(activeDisplayProgram);
      gl.uniform2f(activeDisplayUniforms.u_res, canvas.width, canvas.height);
      if (printWaves) {
        if (reducedMotion || localTime >= 2.8) fromLattice = false;
        gl.uniform2f(activeDisplayUniforms.u_grid, printColumns, printRows);
        gl.uniform1f(activeDisplayUniforms.u_flight, fromLattice ? localTime / 2.8 : 1);
        gl.uniform1i(activeDisplayUniforms.u_lattice, 0);
        gl.uniform3fv(activeDisplayUniforms["u_waves[0]"], printWaves);
        gl.uniform1f(activeDisplayUniforms.u_printWidth, printWidth);
        if (pausedRef.current || reducedMotion) printLight = lightRef.current;
      }
      gl.uniform1f(activeDisplayUniforms.u_time, localTime);
      gl.uniform1f(activeDisplayUniforms.u_light, printWaves ? printLight : lightRef.current);
      gl.uniform1f(activeDisplayUniforms.u_clearGround, clearGroundRef.current ? 1 : 0);
      gl.uniform1f(activeDisplayUniforms.u_avatarFrame, Math.max(1, Number(avatarFrameRef.current) || 1));
      gl.uniform1f(
        activeDisplayUniforms.u_intro,
        Math.min(1, introElapsed / INTRO_DURATION_SECONDS),
      );
      gl.uniform1f(activeDisplayUniforms.u_energy, energy);
      gl.uniform1f(activeDisplayUniforms.u_seed, seed);
      gl.uniform2f(activeDisplayUniforms.u_pointer, pointer.x, pointer.y);
      gl.uniform2f(
        activeDisplayUniforms.u_pulseOrigin,
        pulseOrigin.x,
        pulseOrigin.y,
      );
      gl.uniform1f(activeDisplayUniforms.u_pulseAge, pulseAge);
      // The activity sampler already blends once. Keep the generic sampler's
      // second-scene branch inactive for this activity program.
      gl.uniform1i(activeDisplayUniforms.u_modeA, activityScenes ? 0 : currentMode);
      gl.uniform1i(activeDisplayUniforms.u_modeB, activityScenes ? 0 : incomingMode);
      gl.uniform1f(activeDisplayUniforms.u_modeMix, modeMix);
      if (activityScenes) {
        const weights = sceneTransition.weights;
        gl.uniform3f(activeDisplayUniforms.u_activityWeights, ...weights);
        gl.uniform2f(activeDisplayUniforms.u_underHood, ...hoodValues);
        const key = weights.join(",");
        if (key !== publishedSceneWeights) {
          ["metabloom", "tidal", "contour"].forEach((scene, index) => {
            root.style.setProperty(`--field-${scene}-weight`, weights[index]);
          });
          publishedSceneWeights = key;
        }
      }
      gl.uniform1f(
        activeDisplayUniforms.u_metabloomPaletteMix,
        metabloomRenderedPaletteMix,
      );
      gl.uniform1f(activeDisplayUniforms.u_metabloomNovaMix, metabloomRenderedNovaMix);
      gl.uniform1f(activeDisplayUniforms.u_metabloomProviderMix, metabloomRenderedProviderMix);
      gl.uniform1f(activeDisplayUniforms.u_councilLayout, councilFrame.layout);
      gl.uniform4fv(activeDisplayUniforms["u_councilPose[0]"], councilFrame.pose);
      gl.uniform4fv(activeDisplayUniforms["u_councilGesture[0]"], councilFrame.gesture);
      gl.uniform4fv(activeDisplayUniforms["u_councilExpression[0]"], councilFrame.expression);
      gl.uniform1f(activeDisplayUniforms.u_novaTime, novaTime);
      gl.uniform1f(
        activeDisplayUniforms.u_contourPaletteMix,
        contourPaletteRef.current,
      );
      gl.uniform1f(
        activeDisplayUniforms.u_tidalPaletteMix,
        tidalPaletteRef.current,
      );
      gl.uniform3fv(activeDisplayUniforms["u_seasonColors[0]"], seasonRendered);
      gl.uniform1f(activeDisplayUniforms.u_seasonMix, seasonRenderedMix);

      gl.uniform1f(activeDisplayUniforms.u_navierProgress, navierProgressRef.current);
      if (modeRef.current === 9) {
        gl.uniform4fv(activeDisplayUniforms["u_navierCores[0]"], navierFluid?.cores
          || writeNavierCores(navierCores, localTime, seed, navierCoreCount));
        gl.uniform1i(activeDisplayUniforms.u_navierCoreCount, navierCoreCount);
        gl.uniform1i(activeDisplayUniforms.u_navierColorway, navierColorwayRef.current.index);
        gl.uniform3fv(activeDisplayUniforms["u_navierColors[0]"], navierColorsRef.current);
        gl.uniform1f(activeDisplayUniforms.u_navierAspect, canvas.width / Math.max(canvas.height, 1));
        gl.uniform1f(activeDisplayUniforms.u_navierFluidReady, navierFluid ? 1 : 0);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, navierFluid?.texture || neutralReactionTexture);
        gl.uniform1i(activeDisplayUniforms.u_navierDye, 3);
      }
      gl.uniform1f(activeDisplayUniforms.u_chiralHandedness, chiralHandednessRef.current);
      gl.uniform1f(activeDisplayUniforms.u_chiralStructure, chiralStructureRef.current === "dna" ? 1 : 0);

      const avatarColorA = metabloomRenderedColorA;
      const avatarColorB = metabloomRenderedColorB;
      const avatarColorC = metabloomRenderedColorC;
      const avatarPose = metabloomMotionFrame.pose;
      const avatarEnabled = avatarIsVisible();
      gl.uniform1f(
        activeDisplayUniforms.u_avatarEnabled,
        avatarEnabled ? 1 : 0,
      );
      gl.uniform1i(
        activeDisplayUniforms.u_avatarAction,
        metabloomAvatarActionRef.current,
      );
      gl.uniform1f(
        activeDisplayUniforms.u_avatarPhase,
        metabloomAvatarPhase,
      );
      gl.uniform1f(
        activeDisplayUniforms.u_avatarIntensity,
        metabloomRenderedIntensity,
      );
      gl.uniform3f(
        activeDisplayUniforms.u_avatarColorA,
        avatarColorA[0],
        avatarColorA[1],
        avatarColorA[2],
      );
      gl.uniform3f(
        activeDisplayUniforms.u_avatarColorB,
        avatarColorB[0],
        avatarColorB[1],
        avatarColorB[2],
      );
      gl.uniform3f(
        activeDisplayUniforms.u_avatarColorC,
        avatarColorC[0],
        avatarColorC[1],
        avatarColorC[2],
      );
      gl.uniform1f(
        activeDisplayUniforms.u_avatarTalking,
        avatarPose.voice,
      );
      gl.uniform2f(
        activeDisplayUniforms.u_avatarOffset,
        avatarPose.offsetX,
        avatarPose.offsetY,
      );
      gl.uniform2f(
        activeDisplayUniforms.u_avatarScale,
        avatarPose.scaleX,
        avatarPose.scaleY,
      );
      gl.uniform1f(
        activeDisplayUniforms.u_avatarRotation,
        avatarPose.rotation,
      );
      gl.uniform1f(
        activeDisplayUniforms.u_avatarCenterScale,
        avatarPose.centerScale,
      );
      gl.uniform1f(
        activeDisplayUniforms.u_avatarRadiusScale,
        avatarPose.radiusScale,
      );
      gl.uniform1f(
        activeDisplayUniforms.u_avatarBurst,
        avatarPose.burst,
      );
      gl.uniform1f(
        activeDisplayUniforms.u_avatarOrbit,
        avatarPose.orbit,
      );
      gl.uniform1f(
        activeDisplayUniforms.u_avatarTremble,
        avatarPose.tremble,
      );
      gl.uniform1f(
        activeDisplayUniforms.u_avatarExpression,
        avatarPose.expression,
      );

      if (usePaintDisplayProgram) {
        const morphogenColorAValue = morphogenColorARef.current;
        const morphogenColorBValue = morphogenColorBRef.current;
        gl.uniform1f(
          paintDisplayUniforms.u_morphogenPaintMix,
          morphogenPaintRef.current,
        );
        gl.uniform3f(
          paintDisplayUniforms.u_morphogenColorA,
          morphogenColorAValue[0],
          morphogenColorAValue[1],
          morphogenColorAValue[2],
        );
        gl.uniform3f(
          paintDisplayUniforms.u_morphogenColorB,
          morphogenColorBValue[0],
          morphogenColorBValue[1],
          morphogenColorBValue[2],
        );
        gl.uniform1f(
          paintDisplayUniforms.u_morphogenGradientMode,
          morphogenGradientRef.current,
        );
        gl.uniform1f(
          paintDisplayUniforms.u_morphogenBrushRadius,
          morphogenBrushRadiusRef.current,
        );
        gl.uniform1f(
          paintDisplayUniforms.u_morphogenBrushErase,
          morphogenToolRef.current,
        );
      }

      const reactionTexture = reactionTargets
        ? reactionTargets.textures[reactionTargets.readIndex]
        : neutralReactionTexture;
      const reactionSize = reactionTargets?.size || 1;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, reactionTexture);
      gl.uniform1i(activeDisplayUniforms.u_reaction, 0);
      gl.uniform2f(
        activeDisplayUniforms.u_reactionTexel,
        1 / reactionSize,
        1 / reactionSize,
      );
      if (printWaves) {
        gl.clearColor(0.024 + printLight * 0.932, 0.026 + printLight * 0.916, 0.084 + printLight * 0.82, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArrays(gl.POINTS, 0, printColumns * printRows);
        gl.disable(gl.BLEND);
      } else {
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      if (!hasPresented && !gl.isContextLost()) {
        hasPresented = true;
        setPresented(true);
      }
    };

    const drawStatic = () => {
      if (!documentVisible || contextLost) return;
      snapSeason();
      councilFrame = councilMotion.sample({ ...councilRef.current, staticFrame: true });
      navierImpulse = [0, 0];
      applyRestart();
      snapScene();
      hoodValues = hoodTransition.sample(underHoodPhaseRef.current, 0, true);
      const avatarRestarted = applyMetabloomAvatarRestart();
      if (
        metabloomAvatarEnabledRef.current
        && (
          avatarRestarted
          || metabloomAvatarVersionRef.current > 0
        )
      ) {
        metabloomAvatarPhase = 0.5;
        metabloomAvatarElapsed =
          metabloomAvatarDurationRef.current * metabloomAvatarPhase;
      } else {
        metabloomAvatarPhase = 1;
        metabloomAvatarElapsed =
          metabloomAvatarDurationRef.current + 1;
      }
      currentMode = modeRef.current;
      incomingMode = currentMode;
      modeMix = 1;
      localTime = STATIC_TIME_SECONDS;
      novaTime = STATIC_TIME_SECONDS;
      novaWasPaused = pausedRef.current;
      introElapsed = INTRO_DURATION_SECONDS;
      metabloomRenderedPaletteMix = metabloomPaletteRef.current;
      metabloomRenderedNovaMix = metabloomNovaRef.current;
      metabloomRenderedProviderMix = metabloomProviderMixRef.current;
      metabloomRenderedIntensity = metabloomAvatarIntensityRef.current;
      metabloomRenderedColorA = [...metabloomAvatarColorARef.current];
      metabloomRenderedColorB = [...metabloomAvatarColorBRef.current];
      metabloomRenderedColorC = [...metabloomAvatarColorCRef.current];
      metabloomMotionFrame = metabloomMotionRuntime.snap({
        action:
          METABLOOM_AVATAR_ACTION_IDS[metabloomAvatarActionRef.current]
          || "reform",
        enabled:
          metabloomAvatarEnabledRef.current
          && currentMode === 0
          && incomingMode === 0,
        intensity: metabloomRenderedIntensity,
        phase: metabloomAvatarPhase,
        seed,
        talking: false,
        timeSeconds: localTime,
      });

      if (
        currentMode === REACTION_MODE
        && morphogenPaintRef.current >= 0.5
        && (brush.down || brush.pending)
      ) {
        drawReactionStep(0.62, true);
      } else if (
        currentMode === REACTION_MODE
        && morphogenPaintRef.current < 0.5
        && reactionStepsTaken === 0
      ) {
        for (let index = 0; index < REACTION_WARMUP_STEPS; index += 1) {
          drawReactionStep(0.62, false);
        }
      }

      draw();
      reportState(
        currentMode === REACTION_MODE
          && morphogenPaintRef.current >= 0.5
          ? brush.down || brush.pending
            ? morphogenToolRef.current >= 0.5
              ? "erasing"
              : "painting"
            : "ready"
          : "settled",
      );
      forceRender = false;
    };

    const renderFrame = ({ deltaMs }) => {
      if (!documentVisible || contextLost) return false;
      if (reducedMotion) {
        drawStatic();
        return false;
      }

      const restarted = applyRestart();
      const presentationDelta = restarted
        ? 0
        : Math.max(0, deltaMs / 1000);
      const delta = Math.min(presentationDelta, 0.1);
      const paintBrushPending =
        isMorphogenPaintActive()
        && (brush.down || brush.pending);
      if (pausedRef.current && !forceRender && !paintBrushPending) {
        return false;
      }
      if (!pausedRef.current) {
        // Holds slow the organism's internal drift without rewinding its clock.
        const attention = metabloomAvatarEnabledRef.current && modeRef.current === 0
          ? metabloomMotionFrame.pose.stillness : 0;
        localTime += delta * (1 - attention * 0.86);
        // Analytical fire uses elapsed time, not the gesture-slowed fluid clock.
        // The shared cadence resets on visibility changes; pause never advances it.
        if (!novaWasPaused) novaTime += presentationDelta;
        novaWasPaused = false;
        introElapsed = Math.min(
          INTRO_DURATION_SECONDS,
          introElapsed + delta,
        );
        if (printWaves) printLight += (lightRef.current - printLight) * (1 - Math.exp(-delta * 7));
        simulate(delta, performance.now(), presentationDelta);
        advanceReaction();
        glideSeason(presentationDelta);
      } else {
        novaWasPaused = true;
        snapSeason();
        navierImpulse = [0, 0];
        currentMode = modeRef.current;
        incomingMode = currentMode;
        modeMix = 1;
        snapScene();
        hoodValues = hoodTransition.sample(underHoodPhaseRef.current, 0, true);
        councilFrame = councilMotion.sample({ ...councilRef.current, staticFrame: true });
        // A finish can change on a paused frame without starting the simulation.
        metabloomRenderedPaletteMix = metabloomPaletteRef.current;
        metabloomRenderedNovaMix = metabloomNovaRef.current;
        metabloomRenderedProviderMix = metabloomProviderMixRef.current;
        metabloomRenderedColorA = [...metabloomAvatarColorARef.current];
        metabloomRenderedColorB = [...metabloomAvatarColorBRef.current];
        metabloomRenderedColorC = [...metabloomAvatarColorCRef.current];
        if (paintBrushPending) {
          drawReactionStep(0.62, true);
        }
      }

      draw();
      forceRender = false;
      return !pausedRef.current || brush.down || brush.pending;
    };

    const resolveFrameIntervalMs = () => {
      const avatarPose = metabloomMotionFrame.pose;
      const activeExpression =
        metabloomAvatarEnabledRef.current
        && (
          metabloomAvatarPhase < 1
          || avatarPose.expression > 0.012
          || avatarPose.voice > 0.012
          || metabloomMotionFrame.motionEnergy > 0.024
        );
      const activeInteraction =
        pulseAge < 1.4
        || energy >= 0.18
        || brush.down
        || brush.pending;
      return activeExpression || activeInteraction
        ? ACTIVE_FRAME_INTERVAL_MS
        : FRAME_INTERVAL_MS;
    };

    frameCadence = createDitherCanvasCadence({
      frameIntervalMs: resolveFrameIntervalMs,
      onFrame: renderFrame,
    });

    const scheduleFrame = () => {
      if (!documentVisible || reducedMotion || contextLost) return false;
      return frameCadence.schedule();
    };

    const start = () => {
      if (contextLost) return;
      frameCadence.reset();
      applyRestart();
      sizeDirty = true;
      // Restoring a paused conversation still needs a visible first pose.
      if (pausedRef.current) introElapsed = INTRO_DURATION_SECONDS;
      if (reducedMotion) {
        drawStatic();
        return;
      }
      forceRender = true;
      scheduleFrame();
    };

    const handleVisibility = () => {
      documentVisible = document.visibilityState !== "hidden";
      snapScene();
      if (!documentVisible) {
        navierImpulse = [0, 0];
        frameCadence.cancel();
      } else {
        start();
      }
    };

    const handleMotionChange = () => {
      syncReducedMotion();
      start();
    };

    redrawRef.current = () => {
      if (contextLost) return;
      forceRender = true;
      if (reducedMotion) drawStatic();
      else scheduleFrame();
    };

    const handleResize = () => {
      sizeDirty = true;
      redrawRef.current();
    };

    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(root);
    }
    window.addEventListener("resize", handleResize);
    document.addEventListener("visibilitychange", handleVisibility);
    if (motionQuery?.addEventListener) {
      motionQuery.addEventListener("change", handleMotionChange);
    } else {
      motionQuery?.addListener?.(handleMotionChange);
    }

    resetSimulation();
    start();
    // Publish the pulse handler only after initialization has completed. Any
    // request received while WebGL was starting remains queued in the version
    // refs and is applied here instead of being erased by resetSimulation().
    triggerExternalPulseRef.current = triggerExternalPulse;
    triggerExternalPulse();

    return () => {
      frameCadence.dispose();
      navierFluid?.dispose();
      triggerExternalPulseRef.current = () => {};
      resetPointerInputRef.current = () => {};
      redrawRef.current = () => {};
      ["metabloom", "tidal", "contour"].forEach((scene) => root.style.removeProperty(`--field-${scene}-weight`));
      pointerSurface.removeEventListener("pointermove", handlePointerMove);
      pointerSurface.removeEventListener(
        "pointerdown",
        handlePaintPointerDown,
      );
      pointerSurface.removeEventListener("pointerup", finishPaintStroke);
      pointerSurface.removeEventListener("pointercancel", finishPaintStroke);
      root.removeEventListener("pointerdown", handlePointerDown);
      pointerSurface.removeEventListener("pointerleave", handlePointerLeave);
      window.removeEventListener("resize", handleResize);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (motionQuery?.removeEventListener) {
        motionQuery.removeEventListener("change", handleMotionChange);
      } else {
        motionQuery?.removeListener?.(handleMotionChange);
      }
      resizeObserver?.disconnect();
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
      if (page) {
        page.style.removeProperty("--rupture-energy");
        page.style.removeProperty("--rupture-x");
        page.style.removeProperty("--rupture-y");
        page.style.removeProperty("--rupture-lift");
        page.style.removeProperty("--rupture-chroma-positive");
        page.style.removeProperty("--rupture-chroma-negative");
      }
      destroyReactionTargets(gl, reactionTargets);
      if (neutralReactionTexture) {
        gl.deleteTexture(neutralReactionTexture);
      }
      if (positionBuffer) gl.deleteBuffer(positionBuffer);
      if (displayProgram) gl.deleteProgram(displayProgram);
      if (paintDisplayProgram) gl.deleteProgram(paintDisplayProgram);
      if (reactionProgram) gl.deleteProgram(reactionProgram);
      if (paintReactionProgram) gl.deleteProgram(paintReactionProgram);
    };
  }, [contextVersion, rendererMode, activityScenes, morphogenExperience, latticeFrame]);

  return (
    <div
      ref={rootRef}
      className={`creatoros-field-shell creatoros-field-mode-${clampMode(mode)} creatoros-field-metabloom-palette-${normalizeMetabloomPalette(metabloomPalette)} creatoros-field-palette-${normalizeTidalPalette(tidalPalette)} creatoros-field-contour-palette-${normalizeContourPalette(contourPalette)} creatoros-field-morphogen-${normalizeMorphogenExperience(morphogenExperience)} creatoros-field-morphogen-tool-${normalizeMorphogenTool(morphogenTool)}${
        fallback ? " is-fallback" : ""
      }`}
      data-chiral-handedness={normalizeChiralHandedness(chiralHandedness)}
      data-chiral-structure={normalizeChiralStructure(chiralStructure)}
      data-navier-progress={normalizeNavierProgress(navierProgress)}
      data-navier-colorway={clampMode(mode) === 9 ? getNavierColorway(navierColorway).id : undefined}
      style={clampMode(mode) === 9 && getNavierColorway(navierColorway).index > 0
        ? getNavierColorway(navierColorway).cssVariables : undefined}
      data-context-recovery="local"
      data-field-ready={presented || fallback ? "true" : "false"}
      data-renderer-id="dither-canvas-field"
      data-runtime-profile={ditherCanvasRuntimeProfile.id}
      data-field-specialization={FIELD_SCENE_FUNCTIONS[clampMode(mode)]}
      data-activity-scenes={activityScenes ? "true" : "false"}
      data-council={metabloomCouncil ? "true" : "false"}
      data-pointer-reactive={pointerReactive ? "true" : "false"}
      data-metabloom-avatar={metabloomAvatarEnabled ? "true" : "false"}
      data-metabloom-avatar-action={normalizeMetabloomAvatarAction(
        metabloomAvatarAction,
      )}
      data-frame-cadence="timer-raf"
      data-active-frame-rate={
        ditherCanvasRuntimeProfile.id === "desktop" ? "60" : "profile"
      }
      data-metabloom-motion-runtime="pose-velocity-inertial"
      data-reaction-runtime={
        clampMode(mode) === REACTION_MODE ? "active" : "inactive"
      }
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        className="creatoros-field-canvas"
        data-renderer-id="dither-canvas-field"
        aria-hidden="true"
        tabIndex={-1}
      />
      {fallback && <div className="creatoros-field-fallback" />}
    </div>
  );
};

export default CreatorOSFieldCanvas;
