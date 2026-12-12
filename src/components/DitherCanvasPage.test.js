import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import "@testing-library/jest-dom";
import DitherCanvasPage from "./DitherCanvasPage";
import { AppNavigationContext } from "../contexts/AppNavigationContext";
import { AuthContext } from "../contexts/AuthContext";

jest.mock("./RuptureCanvas", () => {
  const ReactModule = require("react");
  return ({
    isDark,
    onRuptureStateChange,
    paused,
    progress,
    resetVersion,
    revealUnderlay,
  }) =>
    ReactModule.createElement(
      "button",
      {
        type: "button",
        "data-testid": "rupture-renderer",
        "data-theme-mode": isDark ? "dark" : "light",
        "data-paused": paused ? "true" : "false",
        "data-progress": String(progress),
        "data-reset-version": String(resetVersion),
        "data-reveal-underlay": revealUnderlay ? "true" : "false",
        onClick: () => onRuptureStateChange?.("open"),
      },
      "rupture renderer",
    );
});

jest.mock("./CreatorOSFieldCanvas", () => {
  const ReactModule = require("react");
  return ({
    latticeFrame,
    chiralHandedness = 1,
    chiralStructure = "classic",
    navierProgress = -1,
    navierColorway = "original",
    contourPalette = "terrain",
    isDark,
    metabloomPalette = "spectral",
    mode,
    onFieldStateChange,
    paused,
    resetVersion,
    tidalPalette = "water",
  }) => ReactModule.createElement(
      "button",
      {
        type: "button",
        "data-testid": "creatoros-field-renderer",
        "data-mode": String(mode),
        "data-transfer": String(Boolean(latticeFrame)),
        "data-chiral-handedness": String(chiralHandedness),
        "data-chiral-structure": chiralStructure,
        "data-navier-progress": String(navierProgress),
        "data-navier-colorway": navierColorway,
        "data-metabloom-palette": metabloomPalette,
        "data-contour-palette": contourPalette,
        "data-tidal-palette": tidalPalette,
        "data-theme-mode": isDark ? "dark" : "light",
        "data-paused": paused ? "true" : "false",
        "data-reset-version": String(resetVersion),
        onClick: () => onFieldStateChange?.(
          mode === 4 ? "forming" : mode === 7 ? "propagating" : "resonance",
        ),
      },
      "CreatorOS field renderer",
    );
});

jest.mock("./CreatorOSLavaLampCanvas", () => {
  const ReactModule = require("react");
  return ({ isDark, onFieldStateChange, paused, resetVersion }) =>
    ReactModule.createElement(
      "button",
      {
        type: "button",
        "data-testid": "creatoros-lava-renderer",
        "data-theme-mode": isDark ? "dark" : "light",
        "data-paused": paused ? "true" : "false",
        "data-reset-version": String(resetVersion),
        onClick: () => onFieldStateChange?.("flowing"),
      },
      "CreatorOS lava renderer",
    );
});

jest.mock("./ProductionThemeCanvas", () => {
  const ReactModule = require("react");
  return ({ theme, latticeAppearance, onFieldStateChange, paused, resetVersion, onLatticeFrame }) =>
    ReactModule.createElement(
      "button",
      {
        type: "button",
        "data-testid": "production-theme-renderer",
        "data-production-theme": theme,
        "data-lattice-appearance": latticeAppearance,
        "data-paused": paused ? "true" : "false",
        "data-reset-version": String(resetVersion),
        onClick: () => onLatticeFrame ? onLatticeFrame({ width: 640, height: 320 }) :
          onFieldStateChange?.(theme === "dark" ? "warping" : "radiating"),
      },
      `${theme} production theme renderer`,
    );
});

describe("DitherCanvasPage", () => {
  let scrollPosition;

  const flushScrollFrame = () => {
    act(() => {
      jest.advanceTimersByTime(20);
    });
  };

  const finishStudyTransition = () => {
    act(() => {
      jest.advanceTimersByTime(1100);
    });
  };

  const moveScrollTo = (nextPosition) => {
    scrollPosition = nextPosition;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    flushScrollFrame();
  };

  beforeEach(() => {
    jest.useFakeTimers();
    scrollPosition = 0;

    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 1000,
      writable: true,
    });
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 1024,
      writable: true,
    });
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => scrollPosition,
    });

    window.requestAnimationFrame = (callback) =>
      window.setTimeout(() => callback(performance.now()), 0);
    window.cancelAnimationFrame = (frameId) => window.clearTimeout(frameId);
    window.matchMedia = jest.fn().mockImplementation(() => ({
      matches: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
    }));
    window.scrollTo = jest.fn(({ top = 0 }) => {
      scrollPosition = top;
      window.dispatchEvent(new Event("scroll"));
    });
  });

  afterEach(() => {
    cleanup();
    jest.clearAllTimers();
    jest.useRealTimers();
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  test("its one bar carries the site's experience menu, site pages and account control", () => {
    const navigation = { pathname: "/dither-canvas", getToolState: () => null, saveToolState: () => {}, setRouteScrollRestoration: () => () => {} };
    const page = (status) => <AuthContext.Provider value={{ status, user: null, csrfToken: null, expiresAt: 0, logoutRevision: 0, refresh: async () => {}, logout: async () => {} }}>
      <AppNavigationContext.Provider value={navigation}><DitherCanvasPage /></AppNavigationContext.Provider></AuthContext.Provider>;
    const { rerender } = render(page("anonymous"));
    const bar = screen.getByRole("navigation", { name: "Dither field controls" });
    expect(within(bar).getByRole("link", { name: "Return to Popular Consulting" })).toHaveAttribute("href", "/");
    expect(within(bar).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    const experiences = within(bar).getByRole("navigation", { name: "Experiences" });
    expect(within(experiences).getByRole("link", { name: /Work/ })).toHaveAttribute("href", "/work");
    expect(within(experiences).getByRole("link", { name: /Popular Consulting/ })).toHaveAttribute("href", "/");
    expect(within(experiences).getByRole("link", { name: /Dither Canvas/ })).toHaveAttribute("aria-current", "page");
    expect(within(experiences).queryByRole("link", { name: /Orb/ })).toBeNull();
    rerender(page("authenticated"));
    expect(within(bar).getByRole("link", { name: "Go to Home" })).toHaveAttribute("href", "/home");
    expect(within(bar).getByLabelText("Account menu")).toBeInTheDocument();
    expect(within(experiences).getByRole("link", { name: /Orb/ })).toHaveAttribute("href", "/orb");
  });

  test("restores a retained study's scroll position before measurement and shell reveal", () => {
    let restore;
    const release = jest.fn();
    const saveToolState = jest.fn();
    const navigation = {
      getToolState: () => ({ index: 2, paused: true }),
      saveToolState,
      setRouteScrollRestoration: callback => { restore = callback; return release; },
    };
    const { unmount } = render(<AppNavigationContext.Provider value={navigation}><DitherCanvasPage /></AppNavigationContext.Provider>);
    expect(screen.getByRole("heading", { name: "Tidal Weave" })).toBeInTheDocument();
    expect(scrollPosition).toBeGreaterThan(0);
    scrollPosition = 0;
    act(() => restore());
    flushScrollFrame();
    finishStudyTransition();
    expect(screen.getByRole("heading", { name: "Tidal Weave" })).toBeInTheDocument();
    unmount();
    expect(release).toHaveBeenCalledTimes(1);
    expect(saveToolState).toHaveBeenCalledWith("dither", { index: 2, paused: true });
  });

  test("opens as a fifteen-study scroll narrative with Second Surface first", () => {
    render(<DitherCanvasPage />);

    expect(
      screen.getByRole("heading", { name: "Second Surface" }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId("rupture-renderer")).toHaveLength(1);
    expect(screen.getByTestId("rupture-renderer")).toHaveAttribute(
      "data-progress",
      "0",
    );
    expect(screen.getByTestId("rupture-renderer")).toHaveAttribute(
      "data-reveal-underlay",
      "false",
    );
    expect(
      screen.queryByTestId("creatoros-field-renderer"),
    ).not.toBeInTheDocument();

    const secondSurfaceSelect = screen.getByRole("combobox", {
      name: "Choose the theme beneath Second Surface",
    });
    expect(secondSurfaceSelect).toHaveValue("original-second-surface");
    expect(within(secondSurfaceSelect).getAllByRole("option")).toHaveLength(15);
    expect(
      within(secondSurfaceSelect).getByRole("option", {
        name: "Default",
      }),
    ).toBeInTheDocument();

    fireEvent.change(secondSurfaceSelect, { target: { value: "dark-theme" } });
    expect(screen.getByTestId("rupture-renderer")).toHaveAttribute(
      "data-reveal-underlay",
      "true",
    );
    expect(screen.getByTestId("rupture-renderer")).toHaveAttribute(
      "data-progress",
      "0",
    );
    expect(screen.getByTestId("production-theme-renderer")).toHaveAttribute(
      "data-production-theme",
      "dark",
    );
    expect(screen.getByTestId("production-theme-renderer")).toHaveAttribute(
      "data-paused",
      "false",
    );

    fireEvent.change(secondSurfaceSelect, {
      target: { value: "original-second-surface" },
    });
    expect(
      screen.queryByTestId("production-theme-renderer"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("rupture-renderer")).toHaveAttribute(
      "data-reveal-underlay",
      "false",
    );
    expect(document.querySelectorAll(".dither-scroll-step")).toHaveLength(15);

    const studyNavigation = screen.getByRole("navigation", {
      name: "Dither background studies",
    });
    expect(within(studyNavigation).getAllByRole("button")).toHaveLength(15);
    expect(
      within(studyNavigation).getByRole("button", { name: /Second Surface/ }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      within(studyNavigation).getByRole("button", { name: /Forward Pass/ }),
    ).toBeInTheDocument();
    expect(
      within(studyNavigation).getByRole("button", { name: /Radiant Lattice/ }),
    ).toBeInTheDocument();
    expect(
      within(studyNavigation).getByRole("button", { name: /Event Horizon/ }),
    ).toBeInTheDocument();
  });

  test("opens the first surface from page scroll before advancing studies", () => {
    render(<DitherCanvasPage />);

    moveScrollTo(540);
    expect(
      Number(screen.getByTestId("rupture-renderer").dataset.progress),
    ).toBeCloseTo(0.5, 1);
    expect(
      screen.getByRole("heading", { name: "Second Surface" }),
    ).toBeInTheDocument();

    moveScrollTo(1500);
    expect(
      screen.getByRole("heading", { name: "Second Surface" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass(
      "dither-transition-idle",
    );

    moveScrollTo(1620);
    expect(screen.getByRole("main")).toHaveClass(
      "dither-transition-exiting",
    );

    act(() => {
      jest.advanceTimersByTime(430);
    });
    expect(
      screen.getByRole("heading", { name: "Metabloom" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute(
      "data-mode",
      "0",
    );
    expect(screen.getByRole("main")).toHaveClass(
      "dither-transition-entering",
    );

    act(() => {
      jest.advanceTimersByTime(630);
    });
    expect(screen.getByRole("main")).toHaveClass("dither-transition-idle");
  });

  test("field controls scroll to a study and preserve the lava lamp entrance", () => {
    render(<DitherCanvasPage />);

    fireEvent.click(screen.getByRole("button", { name: /Lava Lamp/ }));
    const scrollOptions = window.scrollTo.mock.calls[0][0];
    expect(scrollOptions.behavior).toBe("instant");
    expect(scrollOptions.top).toBeCloseTo(6370, 0);
    flushScrollFrame();
    finishStudyTransition();

    expect(
      screen.getByRole("heading", { name: "Lava Lamp" }),
    ).toBeInTheDocument();
    expect(screen.getAllByTestId("creatoros-lava-renderer")).toHaveLength(1);
    expect(screen.getByRole("main")).toHaveClass("dither-transition-idle");
    expect(screen.getByRole("button", { name: "Reheat" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reheat" }));
    expect(screen.getByTestId("creatoros-lava-renderer")).toHaveAttribute(
      "data-reset-version",
      "1",
    );
  });

  test("jumps directly to a distant menu choice without rendering intervening studies", () => {
    render(<DitherCanvasPage />);

    const finalStudy = screen.getByRole("button", { name: /Halftone Sun/ });
    fireEvent.click(finalStudy);

    expect(window.scrollTo).toHaveBeenCalledTimes(1);
    const destination = window.scrollTo.mock.calls[0][0];
    expect(destination.behavior).toBe("instant");
    expect(destination.top).toBeGreaterThan(10000);
    expect(finalStudy).toHaveClass("is-targeted");

    flushScrollFrame();
    expect(screen.getByRole("heading", { name: "Second Surface" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("dither-transition-exiting");

    act(() => jest.advanceTimersByTime(420));
    expect(screen.getByRole("heading", { name: "Halftone Sun" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Tidal Weave" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Event Horizon" })).not.toBeInTheDocument();

    act(() => jest.advanceTimersByTime(620));
    expect(screen.getByRole("heading", { name: "Halftone Sun" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("dither-transition-idle");
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute("data-mode", "10");
    expect(finalStudy).toHaveAttribute("aria-pressed", "true");
    expect(window.scrollTo).toHaveBeenCalledTimes(1);
  });

  test("reselecting the current study never locks subsequent scroll navigation", () => {
    render(<DitherCanvasPage />);

    fireEvent.click(screen.getByRole("button", { name: /Second Surface/ }));
    expect(window.scrollTo.mock.calls.at(-1)[0].behavior).toBe("instant");

    // This is genuine scroll input, not a menu click. It must be able to
    // activate the next scene after reselecting the already-active scene.
    moveScrollTo(1620);
    expect(screen.getByRole("main")).toHaveClass("dither-transition-exiting");
    act(() => jest.advanceTimersByTime(420));
    expect(screen.getByRole("heading", { name: "Metabloom" })).toBeInTheDocument();
  });

  test("manual wheel/scroll navigation resumes after a direct menu transition", () => {
    render(<DitherCanvasPage />);
    fireEvent.click(screen.getByRole("button", { name: /Radiant Lattice/ }));
    flushScrollFrame();
    finishStudyTransition();
    finishStudyTransition();
    expect(screen.getByRole("heading", { name: "Radiant Lattice" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("dither-transition-idle");

    moveScrollTo(1620);
    expect(screen.getByRole("main")).toHaveClass("dither-transition-exiting");
    finishStudyTransition();
    expect(screen.getByRole("heading", { name: "Metabloom" })).toBeInTheDocument();
  });

  test("retargets an exiting study before it mounts and never shows a superseded theme", () => {
    render(<DitherCanvasPage />);

    fireEvent.click(screen.getByRole("button", { name: /Metabloom/ }));
    flushScrollFrame();
    act(() => jest.advanceTimersByTime(120));
    fireEvent.click(screen.getByRole("button", { name: /Radiant Lattice/ }));
    flushScrollFrame();

    // The original exit timer should use the most recent direct selection.
    act(() => jest.advanceTimersByTime(300));
    expect(screen.getByRole("heading", { name: "Radiant Lattice" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Metabloom" })).not.toBeInTheDocument();

    act(() => jest.advanceTimersByTime(620));
    expect(screen.getByRole("main")).toHaveClass("dither-transition-idle");
    expect(screen.getByRole("heading", { name: "Radiant Lattice" })).toBeInTheDocument();
  });

  test("retargets an entering study without replaying the old scene's exit", () => {
    render(<DitherCanvasPage />);

    fireEvent.click(screen.getByRole("button", { name: /Metabloom/ }));
    flushScrollFrame();
    act(() => jest.advanceTimersByTime(420));
    expect(screen.getByRole("heading", { name: "Metabloom" })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("dither-transition-entering");

    fireEvent.click(screen.getByRole("button", { name: /Hyperbolic Garden/ }));
    flushScrollFrame();
    expect(screen.getByRole("heading", { name: "Hyperbolic Garden" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Metabloom" })).not.toBeInTheDocument();

    act(() => jest.advanceTimersByTime(620));
    expect(screen.getByRole("main")).toHaveClass("dither-transition-idle");
    expect(screen.getByRole("heading", { name: "Hyperbolic Garden" })).toBeInTheDocument();
  });

  test("slows coarse mobile scrolling and keeps toolbar resizing stable", () => {
    window.innerWidth = 390;
    window.innerHeight = 800;
    window.matchMedia = jest.fn().mockImplementation((query) => ({
      matches: query === "(pointer: coarse)",
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
    }));

    render(<DitherCanvasPage />);

    const main = screen.getByRole("main");
    expect(
      main.style.getPropertyValue("--dither-opening-scroll-height"),
    ).toBe("1560px");
    expect(
      main.style.getPropertyValue("--dither-study-scroll-height"),
    ).toBe("1240px");

    moveScrollTo(1600);
    expect(
      screen.getByRole("heading", { name: "Second Surface" }),
    ).toBeInTheDocument();

    window.innerHeight = 700;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    flushScrollFrame();
    expect(
      main.style.getPropertyValue("--dither-opening-scroll-height"),
    ).toBe("1560px");
    expect(
      main.style.getPropertyValue("--dither-study-scroll-height"),
    ).toBe("1240px");

    moveScrollTo(7000);
    expect(main).toHaveClass("dither-transition-exiting");
    finishStudyTransition();
    expect(
      screen.getByRole("heading", { name: "Metabloom" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Forward Pass" }),
    ).not.toBeInTheDocument();
  });

  test("keeps spectral Metabloom by default and offers a liquid-metal finish", () => {
    render(<DitherCanvasPage />);

    fireEvent.click(screen.getByRole("button", { name: /Metabloom/ }));
    flushScrollFrame();
    finishStudyTransition();

    expect(
      screen.getByRole("heading", { name: "Metabloom" }),
    ).toBeInTheDocument();
    const renderer = screen.getByTestId("creatoros-field-renderer");
    expect(renderer).toHaveAttribute("data-mode", "0");
    expect(renderer).toHaveAttribute("data-metabloom-palette", "spectral");

    const paletteGroup = screen.getByRole("group", {
      name: "Metabloom material finish",
    });
    const spectralOption = within(paletteGroup).getByRole("button", {
      name: "Use spectral fluid for Metabloom",
    });
    const metalbloomOption = within(paletteGroup).getByRole("button", {
      name: "Use liquid metal for Metabloom",
    });
    expect(spectralOption).toHaveAttribute("aria-pressed", "true");
    expect(metalbloomOption).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(metalbloomOption);
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute(
      "data-mode",
      "0",
    );
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute(
      "data-metabloom-palette",
      "metalbloom",
    );
    expect(spectralOption).toHaveAttribute("aria-pressed", "false");
    expect(metalbloomOption).toHaveAttribute("aria-pressed", "true");
  });

  test("transfers the live lattice directly into the particle study", () => {
    render(<DitherCanvasPage />);
    fireEvent.click(screen.getByRole("button", { name: "Radiant Lattice" }));
    flushScrollFrame();
    finishStudyTransition();
    const lattice = screen.getByTestId("production-theme-renderer");
    fireEvent.click(screen.getByRole("button", { name: "Transform into Halftone Sun" }));
    flushScrollFrame();
    expect(lattice).toHaveAttribute("data-paused", "false");
    fireEvent.click(lattice);
    expect(lattice).toHaveAttribute("data-paused", "true");
    act(() => jest.advanceTimersByTime(420));
    expect(screen.queryByTestId("production-theme-renderer")).toBeNull();
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute("data-transfer", "true");
    expect(document.querySelector(".dither-study-scene")).toHaveAttribute("data-transition", "particle-transfer");
  });

  test("Halftone Sun keeps its paused frame and renderer across palette changes", () => {
    render(<DitherCanvasPage />);
    fireEvent.click(screen.getByRole("button", { name: /Halftone Sun/ }));
    flushScrollFrame();
    finishStudyTransition();
    const field = screen.getByTestId("creatoros-field-renderer");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    const version = field.getAttribute("data-reset-version");
    for (const mode of ["dark", "light"]) {
      fireEvent.click(screen.getByRole("button", { name: `Use ${mode} mode` }));
      expect(screen.getByTestId("creatoros-field-renderer")).toBe(field);
      expect(field).toHaveAttribute("data-theme-mode", mode);
      expect(field).toHaveAttribute("data-paused", "true");
      expect(field).toHaveAttribute("data-reset-version", version);
    }
  });

  test("reveals Halftone Sun beneath Second Surface", () => {
    render(<DitherCanvasPage />);
    fireEvent.change(screen.getByRole("combobox", { name: "Choose the theme beneath Second Surface" }),
      { target: { value: "halftone-sun" } });
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute("data-mode", "10");
    expect(screen.getByTestId("rupture-renderer")).toHaveAttribute("data-reveal-underlay", "true");
  });

  test("inspects Finite Infinity on the paused renderer and permits it as an underlay", () => {
    render(<DitherCanvasPage />);
    fireEvent.click(screen.getByRole("button", { name: /Finite Infinity/ }));
    flushScrollFrame();
    finishStudyTransition();
    finishStudyTransition();
    const renderer = screen.getByTestId("creatoros-field-renderer");
    expect(renderer).toHaveAttribute("data-mode", "9");
    const reset = renderer.getAttribute("data-reset-version");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.click(screen.getByRole("button", { name: "Inspect" }));
    fireEvent.change(screen.getByRole("slider", { name: /Concentration/ }), { target: { value: "80" } });
    expect(renderer).toHaveAttribute("data-navier-progress", "0.8");
    fireEvent.click(screen.getByRole("button", { name: "Eclipse Bloom", hidden: true }));
    expect(renderer).toHaveAttribute("data-navier-colorway", "eclipse-bloom");
    expect(renderer).toHaveAttribute("data-paused", "true");
    expect(renderer).toHaveAttribute("data-reset-version", reset);
    expect(screen.getByTestId("creatoros-field-renderer")).toBe(renderer);
    fireEvent.click(screen.getByRole("button", { name: "Reseed" }));
    expect(renderer).toHaveAttribute("data-navier-progress", "-1");
    expect(renderer).toHaveAttribute("data-navier-colorway", "eclipse-bloom");
    expect(renderer).toHaveAttribute("data-paused", "true");
    fireEvent.click(screen.getByRole("button", { name: /Second Surface/ }));
    flushScrollFrame(); finishStudyTransition();
    fireEvent.change(screen.getByRole("combobox", { name: "Choose the theme beneath Second Surface" }),
      { target: { value: "finite-infinity" } });
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute("data-mode", "9");
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute("data-navier-colorway", "eclipse-bloom");
    expect(screen.getByTestId("rupture-renderer")).toHaveAttribute("data-reveal-underlay", "true");
  });

  test("reflects Chiral Weave without resetting, resuming, or replacing its renderer", () => {
    render(<DitherCanvasPage />);
    fireEvent.click(screen.getByRole("button", { name: /Chiral Weave/ }));
    flushScrollFrame();
    finishStudyTransition();
    expect(screen.getByRole("heading", { name: "Chiral Weave" })).toBeInTheDocument();
    const renderer = screen.getByTestId("creatoros-field-renderer");
    expect(renderer).toHaveAttribute("data-mode", "8");
    expect(renderer).toHaveAttribute("data-chiral-handedness", "1");
    const reset = renderer.getAttribute("data-reset-version");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    const group = screen.getByRole("group", { name: "Chiral Weave orientation" });
    fireEvent.click(within(group).getByRole("button", { name: "Mirror" }));
    expect(renderer).toHaveAttribute("data-chiral-handedness", "-1");
    expect(renderer).toHaveAttribute("data-paused", "true");
    expect(renderer).toHaveAttribute("data-reset-version", reset);
    expect(within(group).getByRole("button", { name: "Mirror" }))
      .toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(group).getByRole("button", { name: "Original" }));
    expect(renderer).toHaveAttribute("data-chiral-handedness", "1");
    expect(screen.getByTestId("creatoros-field-renderer")).toBe(renderer);
    expect(screen.getAllByTestId("creatoros-field-renderer")).toHaveLength(1);
  });

  test("DNA and reflection are independent and keep the paused renderer and seed", () => {
    render(<DitherCanvasPage />);
    fireEvent.click(screen.getByRole("button", { name: /Chiral Weave/ }));
    flushScrollFrame();
    finishStudyTransition();
    // Entrance gets its own effect/timer after the exit commit.
    finishStudyTransition();
    const renderer = screen.getByTestId("creatoros-field-renderer");
    const reset = renderer.getAttribute("data-reset-version");
    const structure = screen.getByRole("group", { name: "Chiral Weave structure" });
    const orientation = screen.getByRole("group", { name: "Chiral Weave orientation" });
    expect(within(structure).getByRole("button", { name: "Classic" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.click(within(structure).getByRole("button", { name: "DNA" }));
    expect(renderer).toHaveAttribute("data-chiral-structure", "dna");
    expect(within(structure).getByRole("button", { name: "DNA" })).toHaveAttribute("aria-pressed", "true");
    expect(within(structure).getByRole("button", { name: "Classic" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(within(orientation).getByRole("button", { name: "Mirror" }));
    expect(renderer).toHaveAttribute("data-chiral-handedness", "-1");
    expect(renderer).toHaveAttribute("data-chiral-structure", "dna");
    fireEvent.click(within(structure).getByRole("button", { name: "Classic" }));
    expect(renderer).toHaveAttribute("data-chiral-structure", "classic");
    expect(renderer).toHaveAttribute("data-chiral-handedness", "-1");
    expect(renderer).toHaveAttribute("data-paused", "true");
    expect(renderer).toHaveAttribute("data-reset-version", reset);
    expect(screen.getByTestId("creatoros-field-renderer")).toBe(renderer);
    expect(screen.getAllByTestId("creatoros-field-renderer")).toHaveLength(1);
    fireEvent.click(within(structure).getByRole("button", { name: "DNA" }));
    fireEvent.click(screen.getByRole("button", { name: /Second Surface/ }));
    flushScrollFrame();
    finishStudyTransition();
    fireEvent.change(screen.getByRole("combobox", { name: "Choose the theme beneath Second Surface" }),
      { target: { value: "chiral-weave" } });
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute("data-chiral-structure", "dna");
  });

  test("allows Chiral Weave underneath Second Surface", () => {
    render(<DitherCanvasPage />);
    fireEvent.change(screen.getByRole("combobox", {
      name: "Choose the theme beneath Second Surface",
    }), { target: { value: "chiral-weave" } });
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute("data-mode", "8");
    expect(screen.getByTestId("rupture-renderer")).toHaveAttribute("data-reveal-underlay", "true");
  });

  test("defaults Tidal Weave to water and keeps spectral as a color-only option", () => {
    render(<DitherCanvasPage />);

    fireEvent.click(screen.getByRole("button", { name: /Tidal Weave/ }));
    flushScrollFrame();
    finishStudyTransition();

    expect(
      screen.getByRole("heading", { name: "Tidal Weave" }),
    ).toBeInTheDocument();
    const renderer = screen.getByTestId("creatoros-field-renderer");
    expect(renderer).toHaveAttribute("data-mode", "1");
    expect(renderer).toHaveAttribute("data-tidal-palette", "water");

    const paletteGroup = screen.getByRole("group", {
      name: "Tidal Weave color scheme",
    });
    const waterOption = within(paletteGroup).getByRole("button", {
      name: "Use water colors for Tidal Weave",
    });
    const spectralOption = within(paletteGroup).getByRole("button", {
      name: "Use spectral colors for Tidal Weave",
    });
    expect(waterOption).toHaveAttribute("aria-pressed", "true");
    expect(spectralOption).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(spectralOption);
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute(
      "data-mode",
      "1",
    );
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute(
      "data-tidal-palette",
      "spectral",
    );
    expect(waterOption).toHaveAttribute("aria-pressed", "false");
    expect(spectralOption).toHaveAttribute("aria-pressed", "true");
  });

  test("defaults Contour Drift to terrain and keeps spectral as a color-only option", () => {
    render(<DitherCanvasPage />);

    fireEvent.click(screen.getByRole("button", { name: /Contour Drift/ }));
    flushScrollFrame();
    finishStudyTransition();

    expect(
      screen.getByRole("heading", { name: "Contour Drift" }),
    ).toBeInTheDocument();
    const renderer = screen.getByTestId("creatoros-field-renderer");
    expect(renderer).toHaveAttribute("data-mode", "3");
    expect(renderer).toHaveAttribute("data-contour-palette", "terrain");

    const paletteGroup = screen.getByRole("group", {
      name: "Contour Drift color scheme",
    });
    const terrainOption = within(paletteGroup).getByRole("button", {
      name: "Use terrain colors for Contour Drift",
    });
    const spectralOption = within(paletteGroup).getByRole("button", {
      name: "Use spectral colors for Contour Drift",
    });
    expect(terrainOption).toHaveAttribute("aria-pressed", "true");
    expect(spectralOption).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(spectralOption);
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute(
      "data-mode",
      "3",
    );
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute(
      "data-contour-palette",
      "spectral",
    );
    expect(terrainOption).toHaveAttribute("aria-pressed", "false");
    expect(spectralOption).toHaveAttribute("aria-pressed", "true");
  });

  test("keeps theme, pause, state, and Forward Pass behavior across scroll changes", () => {
    render(<DitherCanvasPage />);

    fireEvent.click(screen.getByRole("button", { name: /Forward Pass/ }));
    flushScrollFrame();
    finishStudyTransition();

    expect(
      screen.getByRole("heading", { name: "Forward Pass" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute(
      "data-mode",
      "7",
    );

    fireEvent.click(screen.getByRole("button", { name: "Use dark mode" }));
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute(
      "data-theme-mode",
      "dark",
    );

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByTestId("creatoros-field-renderer")).toHaveAttribute(
      "data-paused",
      "true",
    );

    fireEvent.click(screen.getByTestId("creatoros-field-renderer"));
    expect(screen.getByText("propagating")).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("rupture-propagating");
  });

  test.each([
    ["Radiant Lattice", "light", "radiating"],
    ["Event Horizon", "dark", "warping"],
  ])("mounts the production %s study with fixed theme behavior", (
    studyTitle,
    theme,
    fieldState,
  ) => {
    render(<DitherCanvasPage />);

    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(studyTitle) }),
    );
    flushScrollFrame();
    finishStudyTransition();

    expect(screen.getByRole("heading", { name: studyTitle })).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveAttribute("data-theme-mode", theme);
    expect(screen.getByTestId("production-theme-renderer")).toHaveAttribute(
      "data-production-theme",
      theme,
    );

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(screen.getByTestId("production-theme-renderer")).toHaveAttribute(
      "data-paused",
      "true",
    );

    fireEvent.click(screen.getByTestId("production-theme-renderer"));
    expect(screen.getByText(fieldState)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Restart" }));
    expect(screen.getByTestId("production-theme-renderer")).toHaveAttribute(
      "data-reset-version",
      "1",
    );
  });

  test('Radiant Lattice toggles between day and true night without replacing the light renderer', () => {
    render(<DitherCanvasPage />);
    fireEvent.click(screen.getByRole("button", { name: /Radiant Lattice/ }));
    flushScrollFrame();
    finishStudyTransition();
    const lattice = screen.getByTestId("production-theme-renderer");
    expect(lattice).toHaveAttribute("data-production-theme", "light");
    expect(lattice).toHaveAttribute("data-lattice-appearance", "day");

    fireEvent.click(screen.getByRole("button", { name: "Use dark mode" }));
    expect(screen.getByRole("main")).toHaveAttribute("data-theme-mode", "dark");
    expect(screen.getByRole("heading", { name: "Radiant Lattice" })).toBeInTheDocument();
    expect(screen.getByTestId("production-theme-renderer")).toBe(lattice);
    expect(lattice).toHaveAttribute("data-production-theme", "light");
    expect(lattice).toHaveAttribute("data-lattice-appearance", "night");

    fireEvent.click(screen.getByRole("button", { name: "Use light mode" }));
    expect(screen.getByTestId("production-theme-renderer")).toBe(lattice);
    expect(lattice).toHaveAttribute("data-lattice-appearance", "day");
  });

  test('Radiant Lattice respects an existing dark theme; Event Horizon stays dark-specific', () => {
    render(<DitherCanvasPage />);
    fireEvent.click(screen.getByRole("button", { name: "Use dark mode" }));
    fireEvent.click(screen.getByRole("button", { name: /Radiant Lattice/ }));
    flushScrollFrame();
    finishStudyTransition();
    expect(screen.getByRole("main")).toHaveAttribute("data-theme-mode", "dark");
    expect(screen.getByTestId("production-theme-renderer")).toHaveAttribute("data-lattice-appearance", "night");

    fireEvent.click(screen.getByRole("button", { name: /Event Horizon/ }));
    flushScrollFrame();
    finishStudyTransition();
    finishStudyTransition();
    expect(screen.getByTestId("production-theme-renderer")).toHaveAttribute("data-production-theme", "dark");
    expect(screen.getByRole("heading", { name: "Event Horizon" })).toBeInTheDocument();
  });

  test.each([
    ["Second Surface", "rupture-renderer"],
    ["Metabloom", "creatoros-field-renderer"],
    ["Tidal Weave", "creatoros-field-renderer"],
    ["Moiré Halo", "creatoros-field-renderer"],
    ["Contour Drift", "creatoros-field-renderer"],
    ["Lava Lamp", "creatoros-lava-renderer"],
    ["Morphogen Divide", "creatoros-field-renderer"],
    ["Quasicrystal Chorus", "creatoros-field-renderer"],
    ["Hyperbolic Garden", "creatoros-field-renderer"],
    ["Forward Pass", "creatoros-field-renderer"],
  ])("passes both themes through %s", (studyTitle, rendererTestId) => {
    render(<DitherCanvasPage />);

    if (studyTitle !== "Second Surface") {
      fireEvent.click(
        screen.getByRole("button", { name: new RegExp(studyTitle) }),
      );
      flushScrollFrame();
      finishStudyTransition();
    }

    expect(screen.getByRole("main")).toHaveAttribute(
      "data-theme-mode",
      "light",
    );
    expect(screen.getByTestId(rendererTestId)).toHaveAttribute(
      "data-theme-mode",
      "light",
    );

    fireEvent.click(screen.getByRole("button", { name: "Use dark mode" }));

    expect(screen.getByRole("main")).toHaveAttribute(
      "data-theme-mode",
      "dark",
    );
    expect(screen.getByTestId(rendererTestId)).toHaveAttribute(
      "data-theme-mode",
      "dark",
    );
  });

});
