import "../../testHelpers/a11ySetup";
import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { axe, toHaveNoViolations } from "jest-axe";
import fs from "fs";
import path from "path";
import FaceliftSection, { LOGO_PATH, canRenderServiceField } from "./FaceliftSection";
import * as faceliftContent from "./faceliftContent";
import {
  FACELIFT_DEMO,
  FACELIFT_FLOWS,
  FACELIFT_NAV_LINKS,
  FACELIFT_SECTION_LABELS,
  FACELIFT_SECTIONS,
  FACELIFT_SERVICES,
} from "./faceliftContent";
import { SITE_VIEWS, resolveSiteView } from "../../SiteRouter";
import { IMMERSIVE_MODES, resolveImmersivePresentation } from "../../immersiveMode";
import { routeMetadataFor, sharesImmersiveBackground } from "../../utils/appRoutes";
import { LOGIN_SECTION_INDEX } from "../../utils/loginScene";
import { isContactTextEntryFocused } from "../ParallaxBackground";

expect.extend(toHaveNoViolations);

const css = fs.readFileSync(path.join(__dirname, "FaceliftPreview.css"), "utf8");
const source = fs.readFileSync(path.join(__dirname, "FaceliftSection.js"), "utf8");

describe("/faceliftpreview route", () => {
  test("resolves to the immersive shell in facelift mode", () => {
    expect(resolveSiteView("/faceliftpreview")).toBe(SITE_VIEWS.FACELIFT_PREVIEW);
    expect(resolveSiteView("/faceliftpreview/")).toBe(SITE_VIEWS.FACELIFT_PREVIEW);
    const presentation = resolveImmersivePresentation(IMMERSIVE_MODES.FACELIFT);
    expect(presentation).toMatchObject({ showAnimatedLogo: true, showFacelift: true, showProfessionalHero: false });
    expect(resolveImmersivePresentation("unknown").mode).toBe(IMMERSIVE_MODES.ORIGINAL);
  });

  test("is noindex and shares the live index background", () => {
    expect(routeMetadataFor("/faceliftpreview")).toMatchObject({
      path: "/faceliftpreview",
      robots: "noindex,nofollow,noarchive",
    });
    expect(sharesImmersiveBackground("/faceliftpreview")).toBe(true);
  });

  test("keeps exactly four snap sections so none lands on the Sign in scene", () => {
    expect(FACELIFT_SECTION_LABELS).toHaveLength(4);
    expect(Math.max(...Object.values(FACELIFT_SECTIONS))).toBeLessThan(LOGIN_SECTION_INDEX);
    FACELIFT_NAV_LINKS.filter((link) => "section" in link).forEach((link) => {
      expect(link.section).toBeGreaterThan(0);
      expect(link.section).toBeLessThan(LOGIN_SECTION_INDEX);
    });
  });

  test("adds only the Services field renderer, lazily, paused off-section", () => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/<canvas|getContext\(/);
    expect(code.match(/<CreatorOSFieldCanvas/g)).toHaveLength(1);
    expect(code).toMatch(/React\.lazy\(\(\) => Promise\.all\(\[\s*import\("\.\.\/CreatorOSFieldCanvas"\)/);
    expect(code).toMatch(/paused=\{!isActive\}/);
    expect(code).toMatch(/pointerReactive=\{false\}/);
    // Scenes stay inside the one renderer that crossfades without a rebuild.
    FACELIFT_SERVICES.forEach((service) => expect([0, 1, 3]).toContain(service.scene.mode));
    // The Metabloom face only belongs to the Metabloom study.
    FACELIFT_SERVICES.filter((service) => service.scene.avatar)
      .forEach((service) => expect(service.scene.mode).toBe(0));
  });

  test("copy stays generic: no named ERP or client systems", () => {
    expect(JSON.stringify(faceliftContent)).not.toMatch(/Dynamics|\bNAV\b|Microsoft/);
  });

  test("the story's payoff and the end card use the real mark", () => {
    const asset = fs.readFileSync(path.join(__dirname, "../../assets/icons/popcon_svg.svg"), "utf8");
    const assetPath = asset.match(/ d="([\s\S]*?)"/)[1].replace(/\s+/g, " ").trim();
    expect(LOGO_PATH.replace(/\s+/g, " ").trim()).toBe(assetPath);
  });

  test("styles stay scoped to the preview", () => {
    const selectors = [...css
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "")
      .matchAll(/(?:^|[{}])\s*([^@{}\s][^{}]*)\{/g)]
      .map((match) => match[1].trim());
    expect(selectors.length).toBeGreaterThan(50);
    selectors
      .flatMap((rule) => {
        // split selector lists on top-level commas only (not inside :is()/:where())
        const parts = [];
        let depth = 0;
        let current = "";
        for (const char of rule) {
          if (char === "(") depth += 1;
          if (char === ")") depth -= 1;
          if (char === "," && depth === 0) {
            parts.push(current);
            current = "";
          } else {
            current += char;
          }
        }
        return [...parts, current];
      })
      .map((selector) => selector.trim())
      .filter(Boolean)
      .forEach((selector) => {
        expect(selector).toMatch(/\.fl\b|\.fl-|facelift-route|^(from|to|\d+%)/);
      });
  });
});

describe("facelift sections", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  test("hero states the offer and links to the story and contact sections", () => {
    render(<FaceliftSection kind="hero" isActive />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Technology built around your business.");
    expect(screen.getByRole("button", { name: /start a project/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /see how it works/i })).toBeInTheDocument();
  });

  test("hero clicks ripple the field but controls do not", () => {
    window.__addDitherRipple = jest.fn();
    render(<FaceliftSection kind="hero" isActive />);
    fireEvent.click(screen.getByRole("heading", { level: 1 }), { clientX: 10, clientY: 20 });
    expect(window.__addDitherRipple).toHaveBeenCalledWith(10, 20);
    window.__addDitherRipple.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /see how it works/i }));
    expect(window.__addDitherRipple).not.toHaveBeenCalled();
    window.__addDitherRipple = null;
  });

  test("story plays the problem, then connects the systems, and can be replayed", () => {
    jest.useFakeTimers();
    const { container } = render(<FaceliftSection kind="story" isActive />);
    const section = container.querySelector(".fl-story");
    expect(section).toHaveAttribute("data-state", "problem");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Your systems don’t talk.");
    act(() => { jest.advanceTimersByTime(4700); });
    expect(section).toHaveAttribute("data-state", "fixed");
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("One accountable person.");
    const toggle = screen.getByRole("button", { name: /replay/i });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(toggle);
    expect(section).toHaveAttribute("data-state", "problem");
    act(() => { jest.advanceTimersByTime(9000); });
    expect(section).toHaveAttribute("data-state", "problem");
  });

  test("story does not run a timer while inactive", () => {
    jest.useFakeTimers();
    const { container } = render(<FaceliftSection kind="story" isActive={false} />);
    act(() => { jest.advanceTimersByTime(9000); });
    expect(container.querySelector(".fl-story")).toHaveAttribute("data-state", "problem");
  });

  test("services are keyboard-operable tabs", () => {
    render(<FaceliftSection kind="services" isActive />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(FACELIFT_SERVICES.length);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveTextContent(FACELIFT_SERVICES[1].title);
    fireEvent.keyDown(tabs[1], { key: "End" });
    expect(screen.getByRole("tabpanel")).toHaveTextContent(FACELIFT_SERVICES[3].title);
    fireEvent.keyDown(tabs[3], { key: "ArrowRight" });
    expect(screen.getByRole("tabpanel")).toHaveTextContent(FACELIFT_SERVICES[0].title);
  });

  test("AI integration leads, with Metabloom free of any frame and its static scene without WebGL", () => {
    expect(FACELIFT_SERVICES[0].id).toBe("integration");
    expect(canRenderServiceField()).toBe(false);
    const { container } = render(<FaceliftSection kind="services" isActive />);
    expect(container.querySelector(".fl-visual")).toHaveAttribute("data-shape", "free");
    expect(container.querySelector(".fl-visual__window")).toHaveAttribute("data-field", "fallback");
    expect(container.querySelector(".fl-porthole__fallback--metabloom")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("tab")[1]);
    expect(container.querySelector(".fl-visual")).toHaveAttribute("data-shape", "ring");
    expect(container.querySelector(".fl-demo")).toBeNull();
  });

  test("the Metabloom demo replays its scenes and hands control over on a choice", () => {
    jest.useFakeTimers();
    render(<FaceliftSection kind="services" isActive />);
    const demo = screen.getByRole("group", { name: FACELIFT_DEMO.label });
    const chips = within(demo).getAllByRole("button");
    expect(chips.map((chip) => chip.textContent)).toEqual(FACELIFT_DEMO.scenes.map((scene) => scene.chip));
    expect(chips[0]).toHaveAttribute("aria-pressed", "true");
    expect(demo).toHaveTextContent(FACELIFT_DEMO.scenes[0].prompt);
    act(() => { jest.advanceTimersByTime(6100); });
    expect(chips[1]).toHaveAttribute("aria-pressed", "true");
    expect(demo).toHaveTextContent("$1,459.50");
    fireEvent.click(chips[3]);
    expect(chips[3]).toHaveAttribute("aria-pressed", "true");
    expect(demo).toHaveTextContent("Nothing sends until you click.");
    act(() => { jest.advanceTimersByTime(20000); });
    expect(chips[3]).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("tab")[0]).toHaveAttribute("aria-selected", "true");
    expect(demo).toHaveTextContent(/sample data/i);
  });

  test("the custom flow runs on the water study and offers other examples", () => {
    const { container } = render(<FaceliftSection kind="services" isActive />);
    fireEvent.click(screen.getAllByRole("tab")[2]);
    expect(FACELIFT_SERVICES[2].scene.mode).toBe(1);
    expect(container.querySelector(".fl-visual")).toHaveAttribute("data-shape", "river");
    expect(container.querySelector(".fl-visual")).toHaveTextContent(FACELIFT_FLOWS[0].name);
    FACELIFT_FLOWS[0].steps.forEach((step) => expect(container.querySelector(".fl-flow")).toHaveTextContent(step));
    fireEvent.click(screen.getByRole("button", { name: /show another/i }));
    expect(container.querySelector(".fl-flow")).toHaveTextContent(FACELIFT_FLOWS[1].name);
  });

  test("scrolling the section on a phone stops the service autoplay", () => {
    const { container } = render(<FaceliftSection kind="services" isActive />);
    const section = container.querySelector(".fl-services");
    expect(container.querySelector(".fl-seg.is-active")).toHaveClass("is-playing");
    section.scrollTop = 120;
    fireEvent.scroll(section);
    expect(container.querySelector(".fl-seg.is-active")).not.toHaveClass("is-playing");
  });

  test("the e-commerce service links to the live storefront in a new tab", () => {
    render(<FaceliftSection kind="services" isActive />);
    fireEvent.click(screen.getAllByRole("tab")[2]);
    const link = within(screen.getByRole("tabpanel")).getByRole("link", { name: /live storefront/i });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  test("contact form posts to the existing inbox and keeps the section from snapping while typing", () => {
    render(<FaceliftSection kind="contact" isActive />);
    const form = screen.getByRole("form", { name: /project inquiry/i });
    expect(form).toHaveAttribute("action", "https://formspree.io/f/mrgvbgww");
    expect(form).toHaveAttribute("method", "POST");
    expect(form.querySelector('input[name="source"]')).toHaveValue("faceliftpreview");
    expect(screen.getByLabelText("Name")).toBeRequired();
    expect(screen.getByLabelText("Email")).toBeRequired();
    expect(screen.getByLabelText("What needs to work?")).toBeRequired();
    screen.getByLabelText("Name").focus();
    expect(isContactTextEntryFocused()).toBe(true);
    expect(screen.getByRole("link", { name: "shae@popcon.dev" })).toHaveAttribute("href", "mailto:shae@popcon.dev");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    // The legacy #contact overrides in aetheris-site.css must not apply here.
    expect(document.getElementById("contact")).toBeNull();
  });

  test.each(["hero", "story", "services", "contact"])("%s section has no axe violations", async (kind) => {
    const { container } = render(<FaceliftSection kind={kind} isActive />);
    expect(await axe(container)).toHaveNoViolations();
  });

  test.each([1, 2])("services visual %i has no axe violations", async (tab) => {
    const { container } = render(<FaceliftSection kind="services" isActive />);
    fireEvent.click(screen.getAllByRole("tab")[tab]);
    expect(await axe(container)).toHaveNoViolations();
  });
});
