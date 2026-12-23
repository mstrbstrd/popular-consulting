import "../../testHelpers/a11ySetup";
import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { axe, toHaveNoViolations } from "jest-axe";
import fs from "fs";
import path from "path";
import FaceliftSection, { ContactMark, FACELIFT_INTRO_SETTLE_MS, LOGO_PATH, canRenderServiceField } from "./FaceliftSection";
import { POP_ARRIVAL_MS, POP_HOLD_MS, PopButton, POP_PERIOD_MS } from "./FaceliftPop";
import * as faceliftContent from "./faceliftContent";
import {
  FACELIFT_ADOPTION,
  FACELIFT_APPS,
  FACELIFT_DEMO,
  FACELIFT_FLOWS,
  FACELIFT_NAV_LINKS,
  FACELIFT_BACKGROUND_SECTIONS,
  FACELIFT_SECTION_LABELS,
  FACELIFT_SECTIONS,
  faceliftBackgroundSection,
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

  test("gives each service its own section and never shows the Sign in scene", () => {
    // Hero, story, four services, contact.
    expect(FACELIFT_SECTION_LABELS).toHaveLength(2 + FACELIFT_SERVICES.length + 1);
    expect(FACELIFT_SECTIONS.CONTACT).toBe(FACELIFT_SECTION_LABELS.length - 1);
    // The shared background maps every section onto its four business looks.
    expect(FACELIFT_BACKGROUND_SECTIONS).toHaveLength(FACELIFT_SECTION_LABELS.length);
    FACELIFT_SECTION_LABELS.forEach((_, index) => {
      expect(faceliftBackgroundSection(index)).toBeLessThan(LOGIN_SECTION_INDEX);
    });
    FACELIFT_NAV_LINKS.filter((link) => "section" in link).forEach((link) => {
      expect(link.section).toBeGreaterThan(0);
      expect(link.section).toBeLessThan(FACELIFT_SECTION_LABELS.length);
    });
    // "Services" stays current across all four service sections.
    expect(FACELIFT_NAV_LINKS.find((link) => link.label === "Services")).toMatchObject({
      section: FACELIFT_SECTIONS.SERVICES,
      through: FACELIFT_SECTIONS.SERVICES + FACELIFT_SERVICES.length - 1,
    });
  });

  test("adds only the service field renderer, lazily, mounted only while its section is active", () => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/<canvas|getContext\(/);
    expect(code.match(/<CreatorOSFieldCanvas/g)).toHaveLength(1);
    expect(code).toMatch(/React\.lazy\(\(\) => Promise\.all\(\[\s*import\("\.\.\/CreatorOSFieldCanvas"\)/);
    expect(code).toMatch(/live && armed && isActive &&/);
    expect(code).toMatch(/pointerReactive=\{false\}/);
    // Scenes stay inside the one renderer that crossfades without a rebuild.
    // Metabloom, Tidal Weave and Contour Drift crossfade in one renderer;
    // Forward Pass (7) replaces that context rather than adding another.
    FACELIFT_SERVICES.forEach((service) => expect([0, 1, 3, 7]).toContain(service.scene.mode));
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

  test("the first visit opens like the live site, then settles into the new hero", () => {
    jest.useFakeTimers();
    const html = document.documentElement;
    const { container, unmount } = render(<FaceliftSection kind="hero" isActive />);
    const hero = container.querySelector(".fl-hero");
    // The centred mark alone; the new copy waits.
    expect(html.dataset.flIntro).toBe("welcome");
    expect(hero).toHaveAttribute("data-settled", "false");
    act(() => { jest.advanceTimersByTime(FACELIFT_INTRO_SETTLE_MS - 1); });
    expect(hero).toHaveAttribute("data-settled", "false");
    act(() => { jest.advanceTimersByTime(1); });
    expect(html.dataset.flIntro).toBe("settled");
    expect(hero).toHaveAttribute("data-settled", "true");
    unmount();
    expect(html.dataset.flIntro).toBeUndefined();
    // Opening on another section, or the simple phone page, starts settled.
    const deep = render(<FaceliftSection kind="hero" isActive={false} />);
    expect(html.dataset.flIntro).toBe("settled");
    deep.unmount();
    render(<FaceliftSection kind="hero" isActive simple />);
    expect(html.dataset.flIntro).toBe("settled");
    jest.useRealTimers();
    const css = fs.readFileSync(path.join(__dirname, "FaceliftPreview.css"), "utf8");
    expect(css).toMatch(/\[data-fl-intro="welcome"\] \{\s*--facelift-logo-top: 50%;/);
    // No scroll cue at any point: the hero has its own "See how it works".
    expect(css).toMatch(/html\.facelift-route \.scroll-indicator \{\s*display: none;/);
    expect(css).toMatch(/\.fl-hero\[data-intro="first"\]\[data-settled="false"\] \.fl-reveal \{\s*animation: none;\s*opacity: 0;/);
  });

  test("the contact mark is the real 2026 logo artwork, decorative", () => {
    const { container } = render(<ContactMark />);
    const img = container.querySelector("img.fl-contact__logo");
    expect(img.getAttribute("src")).toMatch(/logo2026-streak/);
    expect(img).toHaveAttribute("alt", "");
    expect(img).toHaveAttribute("aria-hidden", "true");
  });

  test("buttons keep their own styles on hover and focus", () => {
    const css = fs.readFileSync(path.join(__dirname, "FaceliftPreview.css"), "utf8");
    const index = fs.readFileSync(path.join(__dirname, "../../index.css"), "utf8");
    // The site-wide purple hover skips the preview, and the preview's reset
    // never re-applies on hover (it outranked every button class there).
    expect(index).toMatch(/button:not\(:where\(\.fl \*\)\):hover \{\s*background: #b989dd;/);
    expect(css).not.toMatch(/:where\(\.fl\) button:hover/);
    // The focus ring follows the control's shape instead of forcing 10px corners.
    expect(css).toMatch(/\.fl :focus-visible \{\s*outline: 3px solid var\(--pc-blue\);\s*outline-offset: 3px;\s*\}/);
    // A selected chip keeps its place in the row.
    expect(css).not.toMatch(/\.fl-chip input:checked \+ span \{[^}]*transform/);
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

  test("each service is a section of its own, with no tabs or autoplay", () => {
    FACELIFT_SERVICES.forEach((service, index) => {
      const { container, unmount } = render(<FaceliftSection kind="service" serviceIndex={index} isActive />);
      expect(screen.getByRole("heading", { level: 2, name: service.title })).toBeInTheDocument();
      expect(container.querySelector(".fl-eyebrow--count")).toHaveTextContent(`${String(index + 1).padStart(2, "0")} / 04`);
      expect(screen.queryAllByRole("tab")).toHaveLength(0);
      expect(container.querySelector(".fl-visual")).toHaveAttribute("data-shape", service.visual);
      unmount();
    });
  });

  test("AI integration leads with Metabloom at the centre and its static scene without WebGL", () => {
    expect(FACELIFT_SERVICES[0].id).toBe("integration");
    expect(canRenderServiceField()).toBe(false);
    const { container } = render(<FaceliftSection kind="service" serviceIndex={0} isActive />);
    expect(container.querySelector(".fl-visual")).toHaveAttribute("data-shape", "orb");
    expect(container.querySelector(".fl-visual__window")).toHaveAttribute("data-field", "fallback");
    // No placeholder creature: nothing stands in for the real Metabloom.
    expect(container.querySelector(".fl-porthole__fallback")).toBeNull();
    // No service is framed as a porthole any more.
    expect(container.querySelector(".fl-porthole__ring")).toBeNull();
    expect(FACELIFT_SERVICES.map((service) => service.visual)).toEqual(["orb", "screen", "river", "band"]);
  });

  test("the chat replays each conversation on its own: prompts right, replies left, no input or controls", () => {
    jest.useFakeTimers();
    const { container } = render(<FaceliftSection kind="service" serviceIndex={0} isActive />);
    const demo = screen.getByRole("group", { name: FACELIFT_DEMO.label });
    expect(within(demo).queryByRole("textbox")).toBeNull();
    expect(within(demo).queryAllByRole("button")).toHaveLength(0);
    expect(container.querySelector(".fl-chat__caption")).toHaveTextContent(FACELIFT_DEMO.scenes[0].title);
    // The visit opens with Metabloom's greeting and an empty chat, so the
    // visitor can take in the section before the first message is sent.
    expect(container.querySelector(".fl-chat__caption")).toHaveClass("is-waiting");
    act(() => { jest.advanceTimersByTime(5900); });
    expect(container.querySelector(".fl-chat__user")).toBeNull();
    act(() => { jest.advanceTimersByTime(200); });
    expect(container.querySelector(".fl-chat__caption")).not.toHaveClass("is-waiting");
    expect(container.querySelector(".fl-chat__user")).toBeNull();
    // Replies take their time: Metabloom thinks for about 2 s before the
    // reply, the card follows, and a scene lasts about 9.4 s.
    act(() => { jest.advanceTimersByTime(3000); });
    expect(container.querySelector(".fl-chat__user")).toHaveTextContent(FACELIFT_DEMO.scenes[0].prompt);
    expect(container.querySelector(".fl-chat__reply")).toBeNull();
    act(() => { jest.advanceTimersByTime(600); });
    expect(container.querySelector(".fl-chat__reply")).toHaveTextContent(FACELIFT_DEMO.scenes[0].reply);
    expect(container.querySelector(".fl-chat__card")).toBeNull();
    act(() => { jest.advanceTimersByTime(900); });
    expect(container.querySelector(".fl-chat__card")).not.toBeNull();
    act(() => { jest.advanceTimersByTime(5000); });
    expect(container.querySelector(".fl-chat__caption")).toHaveTextContent(FACELIFT_DEMO.scenes[1].title);
    // Each scene schedules the next once it renders, so step scene by scene.
    act(() => { jest.advanceTimersByTime(9375); });
    act(() => { jest.advanceTimersByTime(9375); });
    act(() => { jest.advanceTimersByTime(7000); });
    expect(container.querySelector(".fl-chat__caption")).toHaveTextContent(FACELIFT_DEMO.scenes[3].title);
    expect(container.querySelector(".fl-chat__reply")).toHaveTextContent("Sent from your account");
    expect(demo).toHaveTextContent(/sample data/i);
  });

  test("each reply plays a chain of real /orb emotes", () => {
    const protocol = require("../metabloomProtocol.json");
    const ids = new Set(protocol.emotes.map((emote) => emote.id));
    FACELIFT_DEMO.scenes.forEach((scene) => {
      expect(scene.emotes.length).toBeGreaterThanOrEqual(2);
      scene.emotes.forEach((emote) => expect(ids.has(emote)).toBe(true));
    });
    ["listening", "reflective", "relieved"].forEach((emote) => expect(ids.has(emote)).toBe(true));
  });

  test("expressions reach the field with their intensity, duration and colourway", () => {
    const source = fs.readFileSync(path.join(__dirname, "FaceliftSection.js"), "utf8");
    ["metabloomAvatarIntensity", "metabloomAvatarDuration", "metabloomAvatarColorA", "metabloomAvatarVersion"]
      .forEach((prop) => expect(source).toContain(`${prop}={`));
  });

  test("custom software draws an app over the contour terrain and training crosses Forward Pass", () => {
    const { container, unmount } = render(<FaceliftSection kind="service" serviceIndex={1} isActive />);
    expect(container.querySelector(".fl-app")).toHaveTextContent(FACELIFT_APPS[0].name);
    fireEvent.click(within(container.querySelector(".fl-app")).getByRole("button", { name: /show another/i }));
    expect(container.querySelector(".fl-app")).toHaveTextContent(FACELIFT_APPS[1].name);
    unmount();
    render(<FaceliftSection kind="service" serviceIndex={3} isActive />);
    expect(FACELIFT_SERVICES[3].scene.mode).toBe(7);
    expect(document.querySelector(".fl-visual")).toHaveAttribute("data-shape", "band");
    FACELIFT_ADOPTION.steps.forEach((step) => expect(document.querySelector(".fl-band")).toHaveTextContent(step));
    // Text only over the band: no gliding dot and no animated step markers.
    expect(document.querySelector(".fl-band__pulse, .fl-band__num")).toBeNull();
    // The network is the only background: the shared scene fades out on desktop.
    const css = require("fs").readFileSync(require("path").join(__dirname, "FaceliftPreview.css"), "utf8");
    expect(css).toMatch(/body:has\(\.fl-services\[data-service="training"\]\[data-active="true"\]\) \.immersive-background > \* \{\s*opacity: 0 !important;/);
    // Only the four steps: no start/end labels and no caption over the network.
    expect(document.querySelector(".fl-band__end, .fl-band .fl-flow__caption")).toBeNull();
    expect(document.querySelector(".fl-band")).not.toHaveTextContent(FACELIFT_ADOPTION.caption);
  });

  test("the custom flow runs on the water study and offers other examples", () => {
    const { container } = render(<FaceliftSection kind="service" serviceIndex={2} isActive />);
    expect(FACELIFT_SERVICES[2].scene).toMatchObject({ mode: 1, tidalPalette: "water" });
    expect(container.querySelector(".fl-visual")).toHaveAttribute("data-shape", "river");
    expect(container.querySelector(".fl-visual")).toHaveTextContent(FACELIFT_FLOWS[0].name);
    FACELIFT_FLOWS[0].steps.forEach((step) => expect(container.querySelector(".fl-flow")).toHaveTextContent(step));
    fireEvent.click(screen.getByRole("button", { name: /show another/i }));
    expect(container.querySelector(".fl-flow")).toHaveTextContent(FACELIFT_FLOWS[1].name);
  });

  test("Metabloom is a standalone layer with a clear ground over the section's background", () => {
    const code = fs.readFileSync(path.join(__dirname, "FaceliftSection.js"), "utf8");
    const css = fs.readFileSync(path.join(__dirname, "FaceliftPreview.css"), "utf8");
    expect(code).toMatch(/clearGround=\{avatarOn \|\| Boolean\(service\.clearGround\)\}/);
    expect(FACELIFT_SERVICES[3]).toMatchObject({ id: "training", bleed: true, clearGround: true, skipIntro: true });
    expect(code).toMatch(/skipIntro=\{Boolean\(service\.skipIntro\)\}/);
    expect(css).toMatch(/\[data-service="training"\] \.fl-bleed \.creatoros-field-shell \{\s*background: transparent;/);
    expect(css).toMatch(/\[data-service="integration"\] \.fl-bleed::after \{\s*content: none;/);
    expect(css).toMatch(/\[data-service="integration"\] \.fl-bleed \.creatoros-field-shell \{\s*background: transparent;/);
  });

  test("the custom flow's water fills the whole section, behind the copy", () => {
    const { container } = render(<FaceliftSection kind="service" serviceIndex={2} isActive />);
    expect(FACELIFT_SERVICES[2]).toMatchObject({ id: "flow", bleed: true });
    expect(container.querySelector(".fl-services")).toHaveAttribute("data-bleed", "true");
    expect(container.querySelector(".fl-bleed .fl-porthole__fallback--tidal")).toBeInTheDocument();
    // The visual keeps only the flow; the field is not duplicated inside it.
    expect(container.querySelector(".fl-visual .fl-visual__stage")).toBeNull();
    expect(container.querySelectorAll(".fl-visual__stage")).toHaveLength(1);
  });

  test("a scrolled section is marked so the nav scrim can appear", () => {
    const { container } = render(<FaceliftSection kind="contact" isActive />);
    const section = container.querySelector(".fl-section");
    section.scrollTop = 40;
    fireEvent.scroll(section);
    expect(section).toHaveAttribute("data-scrolled", "true");
    section.scrollTop = 0;
    fireEvent.scroll(section);
    expect(section).toHaveAttribute("data-scrolled", "false");
  });

  test("the e-commerce service links to the live storefront in a new tab", () => {
    render(<FaceliftSection kind="service" serviceIndex={2} isActive />);
    const link = screen.getByRole("link", { name: /live storefront/i });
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

  test.each(["hero", "story", "contact"])("%s section has no axe violations", async (kind) => {
    const { container } = render(<FaceliftSection kind={kind} isActive />);
    expect(await axe(container)).toHaveNoViolations();
  });

  test.each([0, 1, 2, 3])("service section %i has no axe violations", async (index) => {
    const { container } = render(<FaceliftSection kind="service" serviceIndex={index} isActive />);
    expect(await axe(container)).toHaveNoViolations();
  });

  test("only the last service offers the way out to contact", () => {
    const { unmount } = render(<FaceliftSection kind="service" serviceIndex={0} isActive />);
    expect(screen.queryByRole("button", { name: /not sure which/i })).toBeNull();
    unmount();
    render(<FaceliftSection kind="service" serviceIndex={3} isActive />);
    expect(screen.getByRole("button", { name: /not sure which/i })).toBeInTheDocument();
  });
});

describe("the pop", () => {
  const desktopHover = (type, init = {}) => {
    const event = new MouseEvent(type, { bubbles: true, ...init });
    Object.defineProperty(event, "pointerType", { value: init.pointerType || "mouse" });
    return event;
  };
  const enter = (node, init) => act(() => { node.dispatchEvent(desktopHover("pointerover", init)); });
  const leave = (node, init) => act(() => { node.dispatchEvent(desktopHover("pointerout", init)); });
  const bursts = (container) => container.querySelectorAll(".fl-burst").length;

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    delete window.matchMedia;
    jest.useRealTimers();
  });

  test("buttons pop on click, never on hover or focus", () => {
    const { container } = render(<FaceliftSection kind="hero" isActive simple />);
    const button = screen.getByRole("button", { name: "Start a project" });
    enter(button);
    act(() => button.focus());
    expect(bursts(container)).toBe(0);
    fireEvent.click(button);
    expect(button.dataset.pop).toBe("b");
    expect(button.querySelectorAll(".fl-bloom__disc")).toHaveLength(3);
    // Clicking again mid-burst starts a fresh one; the phase restarts the kick.
    fireEvent.click(button);
    expect(button.dataset.pop).toBe("a");
    expect(bursts(container)).toBe(1);
    // Still under the pointer, it does not repeat.
    act(() => { jest.advanceTimersByTime(POP_PERIOD_MS); });
    expect(bursts(container)).toBe(0);
    expect(button).not.toHaveAttribute("data-pop");
  });

  test("a button that leaves its slide lets the pop play first, once, and never drags a visitor back", () => {
    const go = jest.fn();
    const view = (active, reduced = false) => (
      <section data-active={active}><PopButton leaves reduced={reduced} onClick={go}>Go</PopButton></section>
    );
    const { rerender } = render(view("true"));
    const button = screen.getByRole("button", { name: "Go" });
    fireEvent.click(button);
    fireEvent.click(button);
    act(() => { jest.advanceTimersByTime(POP_HOLD_MS - 1); });
    expect(go).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(1); });
    expect(go).toHaveBeenCalledTimes(1);
    fireEvent.click(button);
    rerender(view("false"));
    act(() => { jest.advanceTimersByTime(POP_HOLD_MS); });
    expect(go).toHaveBeenCalledTimes(1);
    rerender(view("true", true));
    fireEvent.click(button);
    expect(go).toHaveBeenCalledTimes(2);
  });

  test("a click still activates the button, and text buttons keep their label clear", () => {
    const { container } = render(<FaceliftSection kind="story" isActive />);
    fireEvent.click(screen.getByRole("button", { name: "Connect them" }));
    expect(container.querySelector(".fl-story")).toHaveAttribute("data-state", "fixed");
    expect(bursts(container)).toBe(1);
    expect(container.querySelector(".fl-bloom")).toBeNull();
  });

  test("the end card's pop! bursts through the slide on arrival, then repeats on hover", () => {
    const { container } = render(<FaceliftSection kind="contact" isActive />);
    const section = container.querySelector(".fl-contact");
    act(() => { jest.advanceTimersByTime(POP_ARRIVAL_MS - 1); });
    expect(container.querySelector(".fl-contact__bloom")).toBeNull();
    act(() => { jest.advanceTimersByTime(1); });
    expect(section).toHaveAttribute("data-bloom", "slide");
    act(() => { jest.advanceTimersByTime(POP_PERIOD_MS); });
    expect(container.querySelector(".fl-contact__bloom")).toBeNull();
    enter(container.querySelector(".fl-pop"));
    for (let i = 0; i < 3; i += 1) {
      expect(container.querySelector(".fl-contact__bloom")).not.toBeNull();
      expect(section).not.toHaveAttribute("data-bloom");
      act(() => { jest.advanceTimersByTime(POP_PERIOD_MS); });
    }
    // The burst in flight finishes after the pointer leaves, then it stops.
    leave(container.querySelector(".fl-pop"));
    expect(bursts(container)).toBe(1);
    act(() => { jest.advanceTimersByTime(POP_PERIOD_MS); });
    expect(container.querySelector(".fl-burst, .fl-bloom")).toBeNull();
  });

  test("arrival is skipped when a swipe has already carried the word off screen", () => {
    const { container } = render(<FaceliftSection kind="contact" isActive />);
    container.querySelector(".fl-pop").getBoundingClientRect = () => ({ top: -120, bottom: -70, height: 50, left: 0, width: 90 });
    act(() => { jest.advanceTimersByTime(POP_ARRIVAL_MS + 10); });
    expect(container.querySelector(".fl-burst, .fl-bloom")).toBeNull();
  });

  test("the word is read once, whole, not letter by letter", () => {
    const { container } = render(<FaceliftSection kind="contact" isActive={false} />);
    expect(container.querySelector(".fl-pop > .fl-visually-hidden")).toHaveTextContent("pop!");
    expect(container.querySelector(".fl-pop__word")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("heading", { level: 2, name: /make it pop!$/ })).toBeInTheDocument();
  });

  test("reduced motion never mounts a burst", () => {
    window.matchMedia = () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} });
    const { container } = render(<FaceliftSection kind="contact" isActive />);
    act(() => { jest.advanceTimersByTime(5000); });
    enter(container.querySelector(".fl-pop"));
    expect(container.querySelector(".fl-burst, .fl-bloom")).toBeNull();
    expect(css).toMatch(/\.fl-bloom,\s*\.fl-burst \{\s*display: none;/);
  });
});
