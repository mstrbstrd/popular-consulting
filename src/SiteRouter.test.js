import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import SiteRouter, { resolveSiteView, SITE_VIEWS } from "./SiteRouter";
import { IMMERSIVE_MODES } from "./immersiveMode";
import metadata from "./content/routeMetadata.json";
import deployment from "../vercel.json";
import { AuthContext } from "./contexts/AuthContext";

let mockHasHardwareWebGL = true;
let mockGraphicsMode = "auto";

jest.mock("./utils/deviceTier", () => ({
  get hasHardwareWebGL() {
    return mockHasHardwareWebGL;
  },
}));

jest.mock("./utils/graphicsPolicy", () => ({
  GRAPHICS_MODES: Object.freeze({
    AUTO: "auto",
    CSS: "css",
    WEBGL: "webgl",
  }),
  get graphicsMode() {
    return mockGraphicsMode;
  },
}));

jest.mock("./App", () => {
  const ReactModule = require("react");
  return ({ immersiveMode }) =>
    ReactModule.createElement(
      "div",
      { "data-testid": "immersive-site", "data-mode": immersiveMode },
      "Immersive site",
    );
});

jest.mock("./components/WorkPage", () => {
  const ReactModule = require("react");
  return () =>
    ReactModule.createElement(
      "div",
      { "data-testid": "work-page" },
      "Work page",
    );
});

jest.mock("./components/HomePage", () => () => <div data-testid="home-page">Home</div>);
jest.mock("./components/HomepagePreviewPage", () => () => <div data-testid="homepage-preview-page">Homepage preview</div>);

jest.mock("./components/OrbPage", () => {
  const ReactModule = require("react");
  return () =>
    ReactModule.createElement(
      "div",
      { "data-testid": "orb-page" },
      "Orb page",
    );
});

jest.mock("./components/DitherCanvasPage", () => {
  const ReactModule = require("react");
  return () =>
    ReactModule.createElement(
      "div",
      { "data-testid": "dither-canvas-page" },
      "Dither canvas page",
    );
});

jest.mock("./components/GraphicsFallbackPage", () => {
  const ReactModule = require("react");
  return () =>
    ReactModule.createElement(
      "div",
      { "data-testid": "graphics-fallback-page" },
      "Graphics fallback page",
    );
});

jest.mock("./components/StandaloneExperiencePage", () => {
  const ReactModule = require("react");
  const component = ({ experience }) =>
    ReactModule.createElement(
      "div",
      {
        "data-testid": "standalone-experience",
        "data-experience": experience,
      },
      experience,
    );

  return {
    __esModule: true,
    default: component,
  };
});

jest.mock("./components/SectionDeepLinkBridge", () => {
  const ReactModule = require("react");
  return ({ enabled }) =>
    ReactModule.createElement("div", {
      "data-testid": "section-deep-link-bridge",
      "data-enabled": String(enabled),
    });
});

describe("SiteRouter", () => {
  beforeEach(() => {
    mockHasHardwareWebGL = true;
    mockGraphicsMode = "auto";
  });

  afterEach(cleanup);

  test.each([
    ["/", SITE_VIEWS.ORIGINAL],
    ["/engineering", SITE_VIEWS.ENGINEERING],
    ["/engineering/", SITE_VIEWS.ENGINEERING],
    ["/work", SITE_VIEWS.WORK],
    ["/work/", SITE_VIEWS.WORK],
    ["/orb", SITE_VIEWS.ORB],
    ["/orb/", SITE_VIEWS.ORB],
    ["/game", SITE_VIEWS.GAME],
    ["/game/", SITE_VIEWS.GAME],
    ["/dither-canvas", SITE_VIEWS.DITHER_CANVAS],
    ["/dither-canvas/", SITE_VIEWS.DITHER_CANVAS],
    ["/home", SITE_VIEWS.HOME],
    ["/home/", SITE_VIEWS.HOME],
    ["/home/index.html", SITE_VIEWS.HOME],
    ["/homepagepreview", SITE_VIEWS.HOMEPAGE_PREVIEW],
    ["/homepagepreview/", SITE_VIEWS.HOMEPAGE_PREVIEW],
    ["/homepagepreview/index.html", SITE_VIEWS.HOMEPAGE_PREVIEW],
  ])("resolves %s to %s", (pathname, expected) => {
    expect(resolveSiteView(pathname)).toBe(expected);
  });

  test("keeps the original immersive experience as the safe unknown-route fallback", async () => {
    expect(resolveSiteView("/unknown")).toBe(SITE_VIEWS.ORIGINAL);
    render(<SiteRouter pathname="/unknown" />);

    expect(await screen.findByTestId("immersive-site")).toHaveAttribute(
      "data-mode",
      IMMERSIVE_MODES.ORIGINAL,
    );
    expect(screen.getByTestId("section-deep-link-bridge")).toHaveAttribute(
      "data-enabled",
      "true",
    );
  });

  test("renders the original and engineering modes with deep-link support", async () => {
    const { rerender } = render(<SiteRouter pathname="/" />);

    expect(await screen.findByTestId("immersive-site")).toHaveAttribute(
      "data-mode",
      IMMERSIVE_MODES.ORIGINAL,
    );
    expect(screen.queryByTestId("standalone-experience")).not.toBeInTheDocument();
    expect(screen.getByTestId("section-deep-link-bridge")).toHaveAttribute(
      "data-enabled",
      "true",
    );

    rerender(<SiteRouter pathname="/engineering" />);

    expect(await screen.findByTestId("immersive-site")).toHaveAttribute(
      "data-mode",
      IMMERSIVE_MODES.ENGINEERING,
    );
    expect(screen.queryByTestId("standalone-experience")).not.toBeInTheDocument();
    expect(screen.getByTestId("section-deep-link-bridge")).toHaveAttribute(
      "data-enabled",
      "true",
    );
  });

  test("renders the selected work page only at /work", async () => {
    render(<SiteRouter pathname="/work" />);

    expect(await screen.findByTestId("work-page")).toBeInTheDocument();
    expect(screen.queryByTestId("immersive-site")).not.toBeInTheDocument();
    expect(screen.queryByTestId("standalone-experience")).not.toBeInTheDocument();
    expect(screen.getByTestId("section-deep-link-bridge")).toHaveAttribute(
      "data-enabled",
      "false",
    );
  });

  test("renders home without immersive section navigation and with private route metadata", async () => {
    render(<SiteRouter pathname="/home" />);
    expect(await screen.findByTestId("home-page")).toBeInTheDocument();
    expect(screen.queryByTestId("immersive-site")).not.toBeInTheDocument();
    expect(screen.getByTestId("section-deep-link-bridge")).toHaveAttribute("data-enabled", "false");
    expect(metadata.home.canonical).toBe("https://popular-consulting.com/home");
    expect(metadata.home.robots).toBe("noindex,nofollow,noarchive");
    const catchAll = deployment.rewrites.findIndex(rule => rule.source.includes("?!static"));
    for (const source of ["/home", "/home/:path*"]) {
      const index = deployment.rewrites.findIndex(rule => rule.source === source);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(catchAll);
      expect(deployment.rewrites[index].destination).toBe("/home/index.html");
      expect(deployment.headers.find(rule => rule.source === source).headers).toEqual(expect.arrayContaining([
        { key: "Cache-Control", value: "private, no-store, max-age=0" },
        { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
      ]));
    }
  });

  test("renders the shader canvas when the automatic hardware probe passes", async () => {
    render(<SiteRouter pathname="/dither-canvas" />);

    expect(await screen.findByTestId("dither-canvas-page")).toBeInTheDocument();
    expect(screen.queryByTestId("graphics-fallback-page")).not.toBeInTheDocument();
  });

  test("renders the public homepage preview independently of the original home and immersive deep links", async () => {
    const { rerender } = render(<SiteRouter pathname="/homepagepreview" />);
    expect(await screen.findByTestId("homepage-preview-page")).toBeInTheDocument();
    expect(screen.queryByTestId("immersive-site")).not.toBeInTheDocument();
    expect(screen.queryByTestId("home-page")).not.toBeInTheDocument();
    expect(screen.getByTestId("section-deep-link-bridge")).toHaveAttribute("data-enabled", "false");

    rerender(<SiteRouter pathname="/" />);
    expect(await screen.findByTestId("immersive-site")).toHaveAttribute("data-mode", IMMERSIVE_MODES.ORIGINAL);
    expect(screen.queryByTestId("homepage-preview-page")).not.toBeInTheDocument();
  });

  test("serves preview metadata before the catch-all without indexing or caching the design draft", () => {
    expect(metadata.homepagePreview.canonical).toBe("https://popular-consulting.com/homepagepreview");
    expect(metadata.homepagePreview.robots).toBe("noindex,nofollow,noarchive");
    const catchAll = deployment.rewrites.findIndex(rule => rule.source.includes("?!static"));
    for (const source of ["/homepagepreview", "/homepagepreview/:path*"]) {
      const index = deployment.rewrites.findIndex(rule => rule.source === source);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(catchAll);
      expect(deployment.rewrites[index].destination).toBe("/homepagepreview/index.html");
      expect(deployment.headers.find(rule => rule.source === source).headers).toEqual(expect.arrayContaining([
        { key: "Cache-Control", value: "no-store, max-age=0" },
        { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
      ]));
    }
  });

  test("fails closed to the field-lab fallback when automatic WebGL probing is unavailable", async () => {
    mockHasHardwareWebGL = false;
    render(<SiteRouter pathname="/dither-canvas" />);

    expect(await screen.findByTestId("graphics-fallback-page")).toBeInTheDocument();
    expect(screen.queryByTestId("dither-canvas-page")).not.toBeInTheDocument();
  });

  test("honors the explicit enhanced-graphics bypass when the startup probe rejected WebGL", async () => {
    mockHasHardwareWebGL = false;
    mockGraphicsMode = "webgl";
    render(<SiteRouter pathname="/dither-canvas" />);

    expect(await screen.findByTestId("dither-canvas-page")).toBeInTheDocument();
    expect(screen.queryByTestId("graphics-fallback-page")).not.toBeInTheDocument();
  });

  test("keeps an explicit CSS request in safe mode even when hardware WebGL is available", async () => {
    mockHasHardwareWebGL = true;
    mockGraphicsMode = "css";
    render(<SiteRouter pathname="/dither-canvas" />);

    expect(await screen.findByTestId("graphics-fallback-page")).toBeInTheDocument();
    expect(screen.queryByTestId("dither-canvas-page")).not.toBeInTheDocument();
  });

  test("renders /orb through the authenticated Orb page", async () => {
    render(<AuthContext.Provider value={{ status: "authenticated", user: { id: "fixture-owner" } }}>
      <SiteRouter pathname="/orb" />
    </AuthContext.Provider>);

    expect(await screen.findByTestId("orb-page")).toBeInTheDocument();
    expect(screen.queryByTestId("standalone-experience")).not.toBeInTheDocument();
    expect(screen.queryByTestId("immersive-site")).not.toBeInTheDocument();
    expect(screen.getByTestId("section-deep-link-bridge")).toHaveAttribute(
      "data-enabled",
      "false",
    );
  });

  test("keeps /game as an isolated standalone experience", async () => {
    render(<SiteRouter pathname="/game" />);

    expect(await screen.findByTestId("standalone-experience")).toHaveAttribute(
      "data-experience",
      "game",
    );
    expect(screen.queryByTestId("orb-page")).not.toBeInTheDocument();
    expect(screen.queryByTestId("immersive-site")).not.toBeInTheDocument();
    expect(screen.queryByTestId("work-page")).not.toBeInTheDocument();
  });
});
