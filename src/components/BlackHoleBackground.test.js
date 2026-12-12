import fs from "fs";
import path from "path";
import {
  BLACK_HOLE_INITIAL_ZOOM,
  BLACK_HOLE_POINTER_LERP_RATE,
  BLACK_HOLE_SECTION_ZOOMS,
  BLACK_HOLE_ZOOM_LERP_RATE,
  isImmersiveBlackHolePath,
  resolveBlackHolePointerInput,
} from "./BlackHoleBackground";

describe("persistent dark-mode black-hole invariants", () => {
  const componentSource = fs.readFileSync(
    path.join(process.cwd(), "src/components/BlackHoleBackground.js"),
    "utf8",
  );
  const themeSource = fs.readFileSync(
    path.join(process.cwd(), "src/contexts/ThemeContext.js"),
    "utf8",
  );
  const parallaxSource = fs.readFileSync(
    path.join(process.cwd(), "src/components/ImmersiveBackground.js"),
    "utf8",
  );

  test("adds Login after Contact while preserving the original camera choreography", () => {
    expect(BLACK_HOLE_SECTION_ZOOMS).toEqual([14, 28, 44, 62, 82, 22, 18]);
    expect(BLACK_HOLE_INITIAL_ZOOM).toBe(80);
    expect(BLACK_HOLE_ZOOM_LERP_RATE).toBe(0.025);
    expect(BLACK_HOLE_POINTER_LERP_RATE).toBe(0.035);
  });

  test("runs only on immersive routes", () => {
    expect(isImmersiveBlackHolePath("/")).toBe(true);
    expect(isImmersiveBlackHolePath("/engineering")).toBe(true);
    expect(isImmersiveBlackHolePath("/login")).toBe(true);
    expect(isImmersiveBlackHolePath("/unknown-route")).toBe(true);
    expect(isImmersiveBlackHolePath("/work")).toBe(false);
    expect(isImmersiveBlackHolePath("/orb")).toBe(true);
    expect(isImmersiveBlackHolePath("/game")).toBe(false);
    expect(isImmersiveBlackHolePath("/dither-canvas")).toBe(false);
  });

  test("reuses the canonical pipeline without duplicating shader mathematics", () => {
    expect(componentSource).toContain("new BlackHolePipeline");
    expect(componentSource).toContain("claimLiveBackgroundRenderer");
    expect(componentSource).toContain("if (nextTarget) stopObserving()");
    expect(componentSource).toContain('data-renderer-id="black-hole-background"');
    expect(componentSource).toContain('data-context-recovery="local"');
    expect(componentSource).toContain("window.__bhRevealStart");
    expect(componentSource).toContain('window.addEventListener("pointermove"');
    expect(componentSource).toContain('window.addEventListener("sectionChangeStart"');
    expect(componentSource).not.toContain("#define NUM_STEPS");
    expect(componentSource).not.toContain("schwarzschildAccel");
    expect(componentSource).not.toContain("setOrbBlackHoleModeActive");
    expect(componentSource).not.toContain("disableWebGLForSession");
  });

  test("pins Popcan black-hole pointer uniforms while preserving autonomous time", () => {
    expect(resolveBlackHolePointerInput({ popcan: true, x: 0.12, y: 0.91 }))
      .toEqual({ x: 0.5, y: 0.35 });
    expect(resolveBlackHolePointerInput({ popcan: true, x: 0.98, y: 0.07 }))
      .toEqual({ x: 0.5, y: 0.35 });
    expect(resolveBlackHolePointerInput({ popcan: false, x: 0.12, y: 0.91 }))
      .toEqual({ x: 0.12, y: 0.91 });
    expect(componentSource).toContain("if (popcanRouteRef.current) return;");
    expect(componentSource).toContain("popcan: popcanRouteRef.current");
    expect(componentSource).toContain("time: calibration || reduced ? 8 : (timestamp - pausedMs) * 0.001");
  });

  test("Popcan drawing prioritizes the 2D canvas without pausing WebGL or leaking listeners", () => {
    expect(componentSource).toContain('event.target?.closest?.(".pc-stage")');
    expect(componentSource).toContain('drawingPointersRef.current.add(event.pointerId)');
    expect(componentSource).toContain('drawingPointersRef.current.delete(event.pointerId)');
    expect(componentSource).toContain('pipeline.tick(timestamp, Boolean(reducedMotion?.matches), workload)');
    for (const event of ["pointerdown", "pointerup", "pointercancel", "blur"]) {
      expect(componentSource).toContain(`window.addEventListener("${event}"`);
      expect(componentSource).toContain(`window.removeEventListener("${event}"`);
    }
    expect(componentSource).toContain('const popcanDrawing = popcanActive && drawingPointersRef.current.size > 0;');
    expect(componentSource).not.toContain('if (popcanDrawing) stopAnimation()');
    expect(componentSource).toContain('popcanRouteRef.current = normalizePathname(pathname) === "/popcan"');
  });

  test("theme ownership mounts exactly one immersive renderer", () => {
    expect(themeSource).toContain("<BlackHoleBackground isDark={value.isDark} />");
    expect(themeSource).toContain('const value = inherited ||');
    expect(parallaxSource).toContain(
      "const shouldUseDither = live && !isDark;",
    );
    expect(componentSource).toContain(
      "shouldRenderImmersiveBlackHole({",
    );
    expect(componentSource).toContain("mobile: isMobileTier");
    expect(componentSource).not.toContain("!isMobileTier &&");
  });
});
