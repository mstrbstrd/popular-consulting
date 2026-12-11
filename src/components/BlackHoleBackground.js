// Persistent dark-mode black hole for immersive routes.
// Reuses the canonical pipeline and shader without duplicating their mathematics.
import React from "react";
import { LOGIN_SECTION_INDEX, LOGIN_BLACK_HOLE_ZOOM, isLoginPath } from "../utils/loginScene";
import { createPortal } from "react-dom";
import { hasHardwareWebGL, isMobileTier, TARGET_SHADER_FRAME_MS } from "../utils/deviceTier";
import { recordGraphicsEvent } from "../utils/graphicsPolicy";
import { visualCaptureState } from "../utils/visualCapturePolicy";
import { visualRuntimeEvidencePolicy } from "../utils/visualRuntimeGpuEvidence";
import { visualRuntimePolicy, VISUAL_RUNTIME_MODES } from "../utils/visualRuntimePolicy";
import { canAttemptHighFidelityMobileGraphics } from "../utils/mobileGraphicsCapability";
import { claimLiveBackgroundRenderer } from "../utils/rendererOwnership";
import {
  BLACK_HOLE_RENDER_SCHEDULES,
  BLACK_HOLE_SCHEDULE_SESSION_KEY,
  BLACK_HOLE_TILE_COUNT,
} from "./blackHoleSchedule";
import { BlackHolePipeline } from "./blackHolePipeline";
import { safeSessionSet } from "./blackHoleWebGL";

export const BLACK_HOLE_SECTION_ZOOMS = Object.freeze([14, 28, 44, 62, LOGIN_BLACK_HOLE_ZOOM, 22, 18]);
export const BLACK_HOLE_INITIAL_ZOOM = 80;
export const BLACK_HOLE_ZOOM_LERP_RATE = 0.025;
export const BLACK_HOLE_POINTER_LERP_RATE = 0.035;
export const resolveBlackHolePointerInput = ({ popcan = false, pointerReactive = true, x = 0.5, y = 0.35 } = {}) =>
  popcan || !pointerReactive ? { x: 0.5, y: 0.35 } : { x, y };

const NON_IMMERSIVE_PATHS = new Set([
  "/work",
  "/game",
  "/dither-canvas",
]);

const normalizePathname = (pathname = "/") =>
  String(pathname || "/").replace(/\/index\.html$/, "").replace(/\/+$/, "") || "/";

export const isImmersiveBlackHolePath = (pathname = "/") =>
  !NON_IMMERSIVE_PATHS.has(normalizePathname(pathname));

export const isMobileBlackHolePath = (pathname = "/") =>
  (["/", "/faceliftpreview", "/home", "/orb", "/popcan"].includes(normalizePathname(pathname)) || isLoginPath(pathname));

export const canAttemptMobileBlackHole = (signals = {}) =>
  canAttemptHighFidelityMobileGraphics(signals);

export const shouldRenderImmersiveBlackHole = ({
  isDark = false,
  hardwareWebGL = false,
  mobile = false,
  pathname = "/",
  navigatorObject = null,
} = {}) => {
  if (
    !isDark ||
    !hardwareWebGL ||
    !isImmersiveBlackHolePath(pathname)
  ) {
    return false;
  }
  if (!mobile) return true;

  return (
    isMobileBlackHolePath(pathname) &&
    canAttemptMobileBlackHole({
      hardwareConcurrency: navigatorObject?.hardwareConcurrency,
      deviceMemory: navigatorObject?.deviceMemory,
      saveData: navigatorObject?.connection?.saveData === true,
    })
  );
};

const readInitialSection = () => {
  if (typeof window === "undefined") return 0;
  const match = window.location.hash.match(/^#section-(\d+)$/);
  const index = Number(match?.[1]);
  return Number.isInteger(index) && index >= 0
    ? index
    : isLoginPath(window.location.pathname) ? LOGIN_SECTION_INDEX : 0;
};

const useFixedBackgroundTarget = (enabled) => {
  const [target, setTarget] = React.useState(null);

  React.useEffect(() => {
    if (!enabled) {
      setTarget(null);
      return undefined;
    }

    let disposed = false;
    let frame = 0;
    let observer = null;

    const stopObserving = () => {
      observer?.disconnect();
      observer = null;
    };

    const updateTarget = () => {
      frame = 0;
      if (disposed) return null;

      const nextTarget = document.querySelector(".fixed-background");
      setTarget((currentTarget) =>
        currentTarget === nextTarget ? currentTarget : nextTarget,
      );
      if (nextTarget) stopObserving();
      return nextTarget;
    };

    const scheduleTargetCheck = () => {
      if (disposed || frame) return;
      frame = window.requestAnimationFrame(updateTarget);
    };

    const initialTarget = updateTarget();
    if (!initialTarget) {
      if (typeof MutationObserver !== "undefined") {
        observer = new MutationObserver(scheduleTargetCheck);
        observer.observe(document.body, {
          childList: true,
          subtree: true,
        });
      }
      scheduleTargetCheck();
    }

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      stopObserving();
    };
  }, [enabled]);

  return target;
};

const BlackHoleBackgroundCanvas = ({ mobile = false, activeSection, exiting = false, pathname = "/" }) => {
  const canvasRef = React.useRef(null);
  const popcanRouteRef = React.useRef(normalizePathname(pathname) === "/popcan");
  const pointerReactiveRef = React.useRef(normalizePathname(pathname) !== "/orb");
  const drawingPointersRef = React.useRef(new Set());
  popcanRouteRef.current = normalizePathname(pathname) === "/popcan";
  pointerReactiveRef.current = normalizePathname(pathname) !== "/orb";
  const sectionRef = React.useRef(readInitialSection());
  const currentZoomRef = React.useRef(BLACK_HOLE_INITIAL_ZOOM);
  const exitRef = React.useRef(null);
  const pointerRef = React.useRef([0.5, 0.35]);
  const smoothPointerRef = React.useRef([0.5, 0.35]);
  const ensureAnimatingRef = React.useRef(null);
  const hasRetriedRef = React.useRef(false);
  const [rendererGeneration, setRendererGeneration] = React.useState(0);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    if (!popcanRouteRef.current) drawingPointersRef.current.clear();
    if (popcanRouteRef.current || !pointerReactiveRef.current) {
      pointerRef.current[0] = smoothPointerRef.current[0] = 0.5;
      pointerRef.current[1] = smoothPointerRef.current[1] = 0.35;
      ensureAnimatingRef.current?.();
    }
  }, [pathname]);

  React.useEffect(() => {
    // Navigation owns the exit clock. A busy tiled GPU must not spend its
    // first exit frame at progress zero after the foreground is already fading.
    exitRef.current = exiting ? { start: performance.now(), from: currentZoomRef.current } : null;
    ensureAnimatingRef.current?.();
  }, [exiting]);

  React.useEffect(() => {
    if (!Number.isInteger(activeSection) || activeSection < 0 || sectionRef.current === activeSection) return;
    sectionRef.current = activeSection;
    ensureAnimatingRef.current?.();
  }, [activeSection]);

  React.useEffect(() => {
    const handleSectionChange = (event) => {
      const candidate = Number(event.detail?.to ?? event.detail?.index);
      if (!Number.isInteger(candidate) || candidate < 0 || sectionRef.current === candidate) return;
      sectionRef.current = candidate;
      ensureAnimatingRef.current?.();
    };

    window.addEventListener("sectionChangeStart", handleSectionChange);
    window.addEventListener("sectionChangeEnd", handleSectionChange);
    return () => {
      window.removeEventListener("sectionChangeStart", handleSectionChange);
      window.removeEventListener("sectionChangeEnd", handleSectionChange);
    };
  }, []);

  React.useEffect(() => {
    const resetReveal = () => {
      currentZoomRef.current = BLACK_HOLE_INITIAL_ZOOM;
      ensureAnimatingRef.current?.();
    };

    window.__bhRevealStart = resetReveal;
    return () => {
      if (window.__bhRevealStart === resetReveal) {
        window.__bhRevealStart = null;
      }
    };
  }, []);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || failed) return undefined;

    let disposed = false;
    let animationFrame = 0;
    let resizeObserver = null;
    let pipeline = null;
    let lastSample = null;
    let hiddenAt = document.visibilityState === "hidden" ? performance.now() : null;
    let pausedMs = 0;
    let releaseBackgroundOwnership = null;
    const reducedMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    );

    const stopAnimation = () => {
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    };

    const failRenderer = (reason, retryLocally = false) => {
      // A failed fence and the context-lost event can report the same loss
      // before React mounts the replacement canvas. Consume the retry once.
      if (disposed || !pipeline) return;
      stopAnimation();
      releaseBackgroundOwnership?.();
      releaseBackgroundOwnership = null;
      const schedule = pipeline?.schedule?.id || "uninitialized";
      recordGraphicsEvent("black-hole-background-failed", {
        reason,
        schedule,
      });
      pipeline?.destroy();
      pipeline = null;

      if (retryLocally && !hasRetriedRef.current) {
        hasRetriedRef.current = true;
        safeSessionSet(
          BLACK_HOLE_SCHEDULE_SESSION_KEY,
          JSON.stringify({ id: BLACK_HOLE_RENDER_SCHEDULES.recovery.id }),
        );
        recordGraphicsEvent("black-hole-background-local-retry", {
          from: schedule,
          to: BLACK_HOLE_RENDER_SCHEDULES.recovery.id,
          reason,
        });
        setRendererGeneration((value) => value + 1);
        return;
      }

      setFailed(true);
    };

    const getFrameInput = (timestamp, calibration) => {
      const targetZoom =
        BLACK_HOLE_SECTION_ZOOMS[sectionRef.current] ??
        BLACK_HOLE_SECTION_ZOOMS[0];
      const reduced = Boolean(reducedMotion?.matches);
      // Preserve the 60 Hz response on high-refresh and multi-batch frames.
      // A suspended tab, calibration or slow first draw must not jump the camera.
      const frames = !pipeline.paired || lastSample === null
        ? 1
        : Math.min(15, Math.max(0, timestamp - lastSample) * 0.06);
      if (!calibration) lastSample = reduced ? null : timestamp;

      if (reduced) {
        currentZoomRef.current = targetZoom;
      } else if (!calibration && exitRef.current) {
        const exit = exitRef.current;
        const progress = Math.min(Math.max((timestamp - exit.start) / 650, 0), 1);
        const farZoom = Math.max(BLACK_HOLE_INITIAL_ZOOM, exit.from * 2.4);
        currentZoomRef.current = exit.from + (farZoom - exit.from) * (1 - (1 - progress) ** 3);
      } else if (!calibration) {
        currentZoomRef.current +=
          (targetZoom - currentZoomRef.current) * (1 - (1 - BLACK_HOLE_ZOOM_LERP_RATE) ** frames);
      }

      const pointer = pointerRef.current;
      const smoothPointer = smoothPointerRef.current;
      if (popcanRouteRef.current || !pointerReactiveRef.current || reduced) {
        // Tool scenes run autonomously, including the frame of a route handoff.
        pointer[0] = smoothPointer[0] = 0.5;
        pointer[1] = smoothPointer[1] = 0.35;
      } else if (calibration) {
        smoothPointer[0] = pointer[0];
        smoothPointer[1] = pointer[1];
      } else {
        const rate = 1 - (1 - BLACK_HOLE_POINTER_LERP_RATE) ** frames;
        smoothPointer[0] += (pointer[0] - smoothPointer[0]) * rate;
        smoothPointer[1] += (pointer[1] - smoothPointer[1]) * rate;
      }

      const inputPointer = resolveBlackHolePointerInput({
        popcan: popcanRouteRef.current,
        pointerReactive: pointerReactiveRef.current,
        x: calibration ? 0.5 : smoothPointer[0],
        y: calibration ? 0.35 : smoothPointer[1],
      });
      return {
        time: calibration || reduced ? 8 : (timestamp - pausedMs) * 0.001,
        mouseX: inputPointer.x,
        mouseY: inputPointer.y,
        zoom: currentZoomRef.current,
        lightMode: 0,
      };
    };

    pipeline = new BlackHolePipeline({
      canvas,
      getFrameInput,
      immersive: visualRuntimePolicy.requested === VISUAL_RUNTIME_MODES.AUTO &&
        !visualCaptureState.active && !visualRuntimeEvidencePolicy.active,
      recovering: hasRetriedRef.current,
      frameIntervalMs: TARGET_SHADER_FRAME_MS,
    });
    if (!pipeline.initialize()) {
      failRenderer(pipeline.lastError || "initialization-failed", pipeline.paired);
      return undefined;
    }
    releaseBackgroundOwnership = claimLiveBackgroundRenderer(
      "black-hole-background",
    );

    const render = (timestamp) => {
      animationFrame = 0;
      if (
        disposed ||
        document.visibilityState === "hidden" ||
        !pipeline
      ) {
        return;
      }

      let shouldContinue = false;
      try {
        const popcanActive = popcanRouteRef.current;
        const popcanDrawing = popcanActive && drawingPointersRef.current.size > 0;
        const workload = {
          popcanActive,
          popcanDrawing,
          mobile,
        };
        const budgetLabel = !popcanActive ? "normal" : popcanDrawing ? "drawing" : "editor-idle";
        if (canvas.dataset.backgroundBudget !== budgetLabel) {
          canvas.dataset.backgroundBudget = budgetLabel;
        }
        shouldContinue = pipeline.tick(timestamp, Boolean(reducedMotion?.matches), workload);
      } catch (_) {
        failRenderer("render-exception", true);
        return;
      }

      if (pipeline?.lastError) {
        failRenderer(pipeline.lastError, true);
        return;
      }
      if (shouldContinue && pipeline) {
        animationFrame = window.requestAnimationFrame(render);
      }
    };

    const ensureAnimating = () => {
      if (
        disposed ||
        animationFrame ||
        !pipeline ||
        document.visibilityState === "hidden"
      ) {
        return;
      }
      animationFrame = window.requestAnimationFrame(render);
    };

    const handlePointerMove = (event) => {
      if (popcanRouteRef.current) return;
      if (!pointerReactiveRef.current || reducedMotion?.matches) return;
      pointerRef.current[0] = event.clientX / Math.max(window.innerWidth, 1);
      pointerRef.current[1] =
        1 - event.clientY / Math.max(window.innerHeight, 1);
    };

    // A Popcan gesture is a priority signal, not a pause. Keep completing
    // black-hole frames using small GPU tile batches while the 2D editor paints.
    const handlePopcanPointerDown = (event) => {
      if (!popcanRouteRef.current || !event.target?.closest?.(".pc-stage")) return;
      drawingPointersRef.current.add(event.pointerId);
    };
    const handlePopcanPointerEnd = (event) => {
      drawingPointersRef.current.delete(event.pointerId);
    };
    const clearPopcanPointers = () => drawingPointersRef.current.clear();

    const handleContextLost = (event) => {
      event.preventDefault();
      failRenderer("context-lost", true);
    };

    const requestResize = () => {
      pipeline?.requestResize();
      ensureAnimating();
    };

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (hiddenAt === null) hiddenAt = performance.now();
        lastSample = null;
        clearPopcanPointers();
        stopAnimation();
      } else {
        if (hiddenAt !== null && pipeline?.paired) pausedMs += performance.now() - hiddenAt;
        hiddenAt = null;
        ensureAnimating();
      }
    };

    const requestFrame = () => {
      // An invalidation during an outstanding tile batch belongs to the next frame.
      if (pipeline) pipeline.frameDirty = true;
      ensureAnimating();
    };

    const handleMotionChange = () => {
      stopAnimation();
      lastSample = null;
      requestFrame();
    };

    canvas.addEventListener("webglcontextlost", handleContextLost, false);
    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerdown", handlePopcanPointerDown, true);
    window.addEventListener("pointerup", handlePopcanPointerEnd, true);
    window.addEventListener("pointercancel", handlePopcanPointerEnd, true);
    window.addEventListener("blur", clearPopcanPointers);
    window.addEventListener("resize", requestResize);
    document.addEventListener("visibilitychange", handleVisibility);
    if (reducedMotion?.addEventListener) {
      reducedMotion.addEventListener("change", handleMotionChange);
    } else {
      reducedMotion?.addListener?.(handleMotionChange);
    }

    const parent = canvas.parentElement;
    if (typeof ResizeObserver !== "undefined" && parent) {
      resizeObserver = new ResizeObserver(requestResize);
      resizeObserver.observe(parent);
    }

    recordGraphicsEvent("black-hole-background-mounted", {
      schedule: pipeline.schedule.id,
      shaderSteps: 200,
      stepSize: 0.08,
      tileCount: BLACK_HOLE_TILE_COUNT,
      maxPixels: pipeline.schedule.maxPixels,
      mobile,
    });
    ensureAnimatingRef.current = requestFrame;
    ensureAnimating();

    return () => {
      disposed = true;
      stopAnimation();
      ensureAnimatingRef.current = null;
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerdown", handlePopcanPointerDown, true);
      window.removeEventListener("pointerup", handlePopcanPointerEnd, true);
      window.removeEventListener("pointercancel", handlePopcanPointerEnd, true);
      window.removeEventListener("blur", clearPopcanPointers);
      clearPopcanPointers();
      window.removeEventListener("resize", requestResize);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (reducedMotion?.removeEventListener) {
        reducedMotion.removeEventListener("change", handleMotionChange);
      } else {
        reducedMotion?.removeListener?.(handleMotionChange);
      }
      resizeObserver?.disconnect();
      releaseBackgroundOwnership?.();
      releaseBackgroundOwnership = null;
      const schedule = pipeline?.schedule?.id || "uninitialized";
      pipeline?.destroy();
      pipeline = null;
      recordGraphicsEvent("black-hole-background-unmounted", { schedule });
    };
  }, [failed, mobile, rendererGeneration]);

  if (failed) return null;

  return (
    <canvas
      key={rendererGeneration}
      ref={canvasRef}
      data-renderer-id="black-hole-background"
      data-context-recovery="local"
      data-device-tier={mobile ? "mobile" : "desktop"}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        display: "block",
        pointerEvents: "none",
      }}
    />
  );
};

const BlackHoleBackground = ({ isDark = false, activeSection, pathname = typeof window !== "undefined" ? window.location.pathname : "/", exiting = false }) => {
  const browserNavigator =
    typeof navigator === "undefined" ? null : navigator;
  const shouldRender = shouldRenderImmersiveBlackHole({
    isDark,
    hardwareWebGL: hasHardwareWebGL,
    mobile: isMobileTier,
    pathname,
    navigatorObject: browserNavigator,
  });
  const portalTarget = useFixedBackgroundTarget(shouldRender);

  if (!shouldRender || !portalTarget) return null;

  return createPortal(
    <div
      className="background-black-hole-live"
      data-theme-renderer="black-hole"
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 2,
        pointerEvents: "none",
      }}
      aria-hidden="true"
    >
      <BlackHoleBackgroundCanvas mobile={isMobileTier} activeSection={activeSection} exiting={exiting} pathname={pathname} />
    </div>,
    portalTarget,
  );
};

export default BlackHoleBackground;
