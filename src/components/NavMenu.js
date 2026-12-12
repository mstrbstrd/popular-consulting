import React, { useEffect, useRef, useState } from "react";
import AuthNavControl from "./AuthNavControl";
import WorkspaceMenu, { workspaceHrefs } from './WorkspaceMenu';
import { useAuth } from '../contexts/AuthContext';
import { useAppNavigation } from '../contexts/AppNavigationContext';
import logo from "../assets/icons/logo2026_128.png";
import { useThemeMode } from "../contexts/ThemeContext";
import { SITE_AUDIENCES, getSiteCopy } from "../content/siteCopy";
import { getImmersiveRouteDestination } from "./ImmersiveRouteNavigationBridge";
import { clickedAppDestination } from '../utils/appRoutes';

// Standalone pages use real route links, not homepage-only section-dot clicks.
// `brandHref` sends the logo to a page instead of the immersive Welcome section:
// signed-in tools (the Orb) pass /home, so the logo never lands on Welcome.
const NavMenu = ({ audience = SITE_AUDIENCES.BUSINESS, standalone = false, initialSection = 0, brandHref = null, links = null }) => {
  const { isDark, toggleTheme } = useThemeMode();
  const { status } = useAuth();
  const appNavigation = useAppNavigation();
  const navigation = getSiteCopy(audience).navigation;
  // `links` lets a preview route supply its own section map without changing the shared audience copy.
  const navLinks = links || (status === 'authenticated' && navigation.signedInLinks ? navigation.signedInLinks : navigation.links);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isVisible, setIsVisible] = useState(standalone || initialSection !== 0);
  const [activeSection, setActiveSection] = useState(standalone ? -1 : initialSection);
  const overlayRef = useRef(null);
  const burgerRef = useRef(null);
  const brandDestination = standalone ? (status === 'authenticated' ? '/home' : '/') : brandHref;
  const Brand = brandDestination ? "a" : "button";

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth <= 768);
      if (window.innerWidth > 768) setIsMobileMenuOpen(false);
    };

    const checkActiveSection = () => {
      if (standalone) { setIsVisible(true); setActiveSection(-1); return; }
      const dots = document.querySelectorAll(".section-dot");
      const activeDot = document.querySelector(".section-dot.active");
      if (!activeDot) return;
      const index = Array.from(dots).indexOf(activeDot);
      setActiveSection(index);
      setIsVisible(index !== 0);
    };

    checkMobile();
    const initialSyncTimer = window.setTimeout(checkActiveSection, 500);

    const observer = new MutationObserver(checkActiveSection);
    document.querySelectorAll(".section-dot").forEach((dot) =>
      observer.observe(dot, { attributes: true }),
    );
    window.addEventListener("resize", checkMobile);

    return () => {
      window.clearTimeout(initialSyncTimer);
      window.removeEventListener("resize", checkMobile);
      observer.disconnect();
    };
  }, [standalone]);

  useEffect(() => {
    if (!isMobile || !isMobileMenuOpen) return undefined;
    const overlay = overlayRef.current;
    const burger = burgerRef.current;
    const main = document.querySelector("main");
    const html = document.documentElement;
    const body = document.body;
    const previous = { html: html.style.overflow, body: body.style.overflow,
      inert: main?.hasAttribute("inert") };
    main?.setAttribute("inert", "");
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    if (overlay) overlay.scrollTop = 0;
    const controls = () => [burger, ...Array.from(overlay?.querySelectorAll("a[href], button:not(:disabled)") || [])].filter(Boolean);
    controls()[0]?.focus({ preventScroll: true });
    const handleKey = (event) => {
      if (event.key === "Escape") {
        event.preventDefault(); setIsMobileMenuOpen(false); return;
      }
      if (event.key !== "Tab") return;
      const items = controls();
      const first = items[0];
      const last = items[items.length - 1];
      const insideMenu = document.activeElement === burger || overlay?.contains(document.activeElement);
      if (event.shiftKey && (document.activeElement === first || !insideMenu)) {
        event.preventDefault(); last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !insideMenu)) {
        event.preventDefault(); first?.focus();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      if (!previous.inert) main?.removeAttribute("inert");
      html.style.overflow = previous.html;
      body.style.overflow = previous.body;
      if (burger?.isConnected) burger.focus({ preventScroll: true });
    };
  }, [standalone, isMobile, isMobileMenuOpen]);

  const navigate = (sectionIndex) => {
    const dots = document.querySelectorAll(".section-dot");
    if (dots[sectionIndex]) dots[sectionIndex].click();
    setIsMobileMenuOpen(false);
  };

  const closeMobileMenu = (event) => {
    // Closing makes the overlay inert before document-level link delegation.
    // Hand the route to the shell while the selected link is still interactive.
    const destination = appNavigation?.navigate && event && clickedAppDestination(event);
    if (destination) {
      event.preventDefault();
      appNavigation.navigate(destination.href);
    }
    setIsMobileMenuOpen(false);
  };

  const renderLink = ({ label, section, through, href }, mobile = false) => {
    // A link can cover a run of sections (the facelift preview's services).
    const current = activeSection === section
      || (Number.isInteger(through) && activeSection > section && activeSection <= through);
    const className = mobile ? "nav-overlay-link" : "nav-link";

    const destination = href || (standalone ? getImmersiveRouteDestination(section) : null);
    if (destination) {
      const external = /^https?:\/\//.test(destination);

      return (
        <a
          href={destination}
          target={external ? "_blank" : undefined}
          rel={external ? "noopener noreferrer" : undefined}
          className={className}
          aria-label={
            external
              ? `${label.replace(" ↗", "")} - opens in new tab`
              : undefined
          }
          onClick={mobile ? closeMobileMenu : undefined}
        >
          {label}
        </a>
      );
    }

    const activeClass = current
      ? mobile
        ? " nav-overlay-link--active"
        : " nav-link--active"
      : "";

    return (
      <button
        className={`${className}${activeClass}`}
        aria-current={current ? "page" : undefined}
        onClick={() => navigate(section)}
      >
        {label}
        {!mobile && current && (
          <span className="nav-dot" aria-hidden="true" />
        )}
      </button>
    );
  };

  return (
    <>
      <header data-nav-theme={isDark ? "dark" : "light"} className={`nav-header ${isVisible ? "nav-in" : "nav-out"}`}>
        <nav className="nav-pill" aria-label="Primary navigation">
          <Brand
            className="nav-brand"
            href={brandDestination || undefined}
            onClick={brandDestination ? undefined : () => navigate(0)}
            aria-label={navigation.brandAriaLabel}
          >
            <img src={logo} alt="" aria-hidden="true" className="nav-logo" />
            <span className="nav-brand-name">{navigation.brandLabel}</span>
          </Brand>

          {!isMobile && (
            <>
              <div className="nav-rule" aria-hidden="true" />
              <ul className="nav-links">
                {navLinks.map((link) => (
                  <li key={link.label}>{renderLink(link)}</li>
                ))}
              </ul>
            </>
          )}

          <button
            className="nav-theme-toggle"
            onClick={() => {
              toggleTheme();
              setIsMobileMenuOpen(false);
            }}
            aria-label="Toggle dark mode"
            style={isMobile ? { display: "none" } : {}}
          >
            {isDark ? (
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
                <path
                  d="M12 2v2M12 20v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M2 12h2M20 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                <path
                  d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>

          {!isMobile && <WorkspaceMenu />}
          {!isMobile && <AuthNavControl />}

          {isMobile && (
            <button
              ref={burgerRef}
              className={`nav-burger${isMobileMenuOpen ? " nav-burger--open" : ""}`}
              onClick={() => setIsMobileMenuOpen((open) => !open)}
              aria-label={isMobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={isMobileMenuOpen}
              aria-controls="mobile-nav-overlay"
            >
              <b className="nav-burger-label">{isMobileMenuOpen ? "Close" : "Menu"}</b>
              <i className="nav-burger-icon" aria-hidden="true"><span /><span /><span /></i>
            </button>
          )}
        </nav>
      </header>

      {isMobile && (
        <div
          ref={overlayRef}
          id="mobile-nav-overlay"
          aria-hidden={!isMobileMenuOpen}
          inert={!isMobileMenuOpen ? "" : undefined}
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          className={`nav-overlay${isMobileMenuOpen ? " nav-overlay--open" : ""}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) setIsMobileMenuOpen(false);
          }}
        >
          <button
            className="nav-theme-toggle nav-overlay-theme"
            onClick={(event) => {
              event.stopPropagation();
              toggleTheme();
            }}
            aria-label="Toggle dark mode"
          >
            {isDark ? (
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
                <path
                  d="M12 2v2M12 20v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M2 12h2M20 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                <path
                  d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>

          <ul
            className="nav-overlay-links"
          >
            <li><WorkspaceMenu inline onNavigate={closeMobileMenu} /></li>
            <li className="nav-menu-label" aria-hidden="true">Site</li>
            {navLinks.filter(link => !appNavigation || !workspaceHrefs.has(link.href)).map((link) => (
              <li key={link.label}>{renderLink(link, true)}</li>
            ))}
            <li><AuthNavControl mobile showWorkspaceLinks={!appNavigation} onNavigate={closeMobileMenu} /></li>
          </ul>
        </div>
      )}

      <style>{`
        .nav-header {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          z-index: 1000;
          display: flex;
          justify-content: center;
          padding: 2rem 2.4rem;
          pointer-events: none;
          transition: opacity 0.55s ease,
                      transform 0.55s cubic-bezier(0.22, 1, 0.36, 1);
        }

        .nav-header.nav-out {
          opacity: 0;
          transform: translateY(-110%);
        }

        .nav-header.nav-in {
          opacity: 1;
          transform: translateY(0);
        }

        .nav-pill {
          pointer-events: all;
          display: flex;
          align-items: center;
          gap: 0;
          padding: 0.75rem 0.75rem 0.75rem 1.6rem;
          background: var(--nav-pill-bg);
          backdrop-filter: blur(32px) saturate(160%);
          -webkit-backdrop-filter: blur(32px) saturate(160%);
          border: 1px solid rgba(255, 255, 255, 0.22);
          border-radius: 100px;
          box-shadow:
            0 4px 24px rgba(0, 0, 0, 0.10),
            0 1px 4px rgba(0, 0, 0, 0.06),
            inset 0 1px 0 rgba(255, 255, 255, 0.30);
        }

        .nav-brand {
          display: flex;
          align-items: center;
          gap: 1rem;
          flex-shrink: 0;
          margin-left: -1.1rem;
          padding: 0.55rem 1.1rem;
          border: none;
          border-radius: 100px;
          outline: none;
          background: none;
          cursor: pointer;
          text-decoration: none;
          transition: background 0.22s ease;
          -webkit-tap-highlight-color: transparent;
          user-select: none;
        }

        .nav-brand:hover {
          background: rgba(255, 255, 255, 0.22);
        }

        .nav-brand:focus {
          outline: none;
        }

        .nav-brand:focus-visible {
          outline: var(--focus-ring, 2px solid #6344F5);
          outline-offset: 2px;
        }

        .nav-logo {
          width: 26px;
          height: auto;
          flex-shrink: 0;
          opacity: 0.88;
          transition: opacity 0.2s ease;
        }

        .nav-brand:hover .nav-logo {
          opacity: 1;
        }

        .nav-brand-name {
          color: var(--text-nav);
          font-family: 'Poppins', sans-serif;
          font-size: 1.35rem;
          font-style: italic;
          font-weight: 300;
          letter-spacing: 0.025em;
          white-space: nowrap;
          transition: color 0.2s ease;
        }

        .nav-brand:hover .nav-brand-name {
          color: var(--text-nav-hover);
        }

        .nav-rule {
          width: 1px;
          height: 1.8rem;
          flex-shrink: 0;
          margin: 0 1.4rem;
          background: var(--nav-separator);
        }

        .nav-links {
          display: flex;
          align-items: center;
          gap: 0.1rem;
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .nav-link {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 3px;
          padding: 0.55rem 1.1rem;
          border: none;
          border-radius: 100px;
          appearance: none;
          -webkit-appearance: none;
          background: none;
          color: var(--text-nav-dim);
          cursor: pointer;
          font-family: 'Poppins', sans-serif;
          font-size: 1.1rem;
          font-weight: 400;
          letter-spacing: 0.10em;
          text-decoration: none !important;
          text-transform: uppercase;
          transition: color 0.22s ease, background 0.22s ease;
          -webkit-tap-highlight-color: transparent;
        }

        .nav-link:hover {
          color: var(--text-nav-hover);
          background: rgba(255, 255, 255, 0.22);
        }

        .nav-link--active {
          color: var(--text-nav-active) !important;
          font-weight: 500;
        }

        .nav-link:focus {
          outline: none;
          background: none;
        }

        .nav-link:focus-visible {
          outline: var(--focus-ring, 2px solid #6344F5);
          outline-offset: 2px;
        }

        .nav-dot {
          display: block;
          width: 3px;
          height: 3px;
          border-radius: 50%;
          background: linear-gradient(135deg, #6344F5, #9C55FF);
          box-shadow: 0 0 6px rgba(99, 68, 245, 0.7);
          animation: navDotPop 0.3s cubic-bezier(0.22, 1, 0.36, 1) both;
        }

        @keyframes navDotPop {
          from { transform: scale(0); opacity: 0; }
          to { transform: scale(1); opacity: 1; }
        }

        .nav-theme-toggle {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 44px;
          height: 44px;
          flex-shrink: 0;
          margin-left: 0.5rem;
          padding: 0;
          border: 1px solid rgba(255,255,255,0.20);
          border-radius: 100px;
          background: rgba(255,255,255,0.10);
          color: var(--text-nav);
          cursor: pointer;
          transition: background 0.22s ease, color 0.22s ease, border-color 0.22s ease;
          -webkit-tap-highlight-color: transparent;
        }

        .nav-theme-toggle:hover {
          border-color: rgba(99,68,245,0.35);
          background: rgba(99,68,245,0.12);
          color: rgba(99,68,245,0.9);
        }

        .nav-theme-toggle:focus {
          outline: none;
        }

        .nav-theme-toggle:focus-visible {
          outline: var(--focus-ring, 2px solid #6344F5);
          outline-offset: 2px;
        }

        .nav-burger {
          display: flex;
          flex-direction: row;
          align-items: center;
          justify-content: center;
          gap: 8px;
          width: 88px;
          height: 44px;
          flex-shrink: 0;
          margin-left: 1.2rem;
          padding: 0 12px;
          border: 1px solid rgba(255, 255, 255, 0.22);
          border-radius: 100px;
          background: rgba(255, 255, 255, 0.14);
          cursor: pointer;
          transition: background 0.22s ease;
        }

        .nav-burger:hover {
          background: rgba(255, 255, 255, 0.28);
        }

        .nav-burger:focus {
          outline: none;
        }

        .nav-burger:focus-visible {
          outline: var(--focus-ring, 2px solid #6344F5);
          outline-offset: 2px;
        }

        .nav-burger-label { font: 500 13px/1 var(--aetheris-font-sans, sans-serif); }
        .nav-burger-icon { display: flex; flex-direction: column; gap: 5px; }

        .nav-burger-icon span {
          display: block;
          width: 16px;
          height: 1.5px;
          border-radius: 2px;
          background: var(--burger-bar);
          transform-origin: center;
          transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1),
                      opacity 0.25s ease;
        }

        .nav-burger--open .nav-burger-icon span:nth-child(1) {
          transform: translateY(6.5px) rotate(45deg);
        }

        .nav-burger--open .nav-burger-icon span:nth-child(2) {
          opacity: 0;
          transform: scaleX(0);
        }

        .nav-burger--open .nav-burger-icon span:nth-child(3) {
          transform: translateY(-6.5px) rotate(-45deg);
        }

        .nav-overlay {
          position: fixed;
          inset: 0;
          z-index: 999;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: flex-start;
          overflow-y: auto;
          overscroll-behavior: contain;
          padding: max(100px, calc(env(safe-area-inset-top) + 80px)) 16px max(24px, env(safe-area-inset-bottom));
          background: var(--mobile-overlay-bg);
          backdrop-filter: blur(36px) saturate(160%);
          -webkit-backdrop-filter: blur(36px) saturate(160%);
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.38s ease;
        }

        .nav-overlay--open {
          opacity: 1;
          pointer-events: all;
        }

        .nav-overlay > * { flex-shrink: 0; }

        .nav-overlay-links {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 0;
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .nav-overlay-link {
          display: block;
          width: 100%;
          padding: 1.6rem 4rem;
          border: none;
          background: none;
          color: var(--mobile-link);
          cursor: pointer;
          font-family: 'Poppins', sans-serif;
          font-size: 3.8rem;
          font-style: italic;
          font-weight: 200;
          letter-spacing: 0.03em;
          text-align: center;
          text-decoration: none !important;
          transition: color 0.22s ease;
        }

        .nav-overlay-link:hover {
          color: var(--mobile-link-hover);
        }

        .nav-overlay-link:focus {
          outline: none;
        }

        .nav-overlay-link:focus-visible {
          outline: var(--focus-ring, 2px solid #6344F5);
          outline-offset: 4px;
          border-radius: 4px;
        }

        .nav-overlay-link--active {
          color: var(--mobile-link-hover) !important;
          font-style: normal;
          font-weight: 400;
        }

        .nav-overlay-theme {
          width: 72px;
          height: 72px;
          align-self: center;
          margin: 0 0 1.6rem;
          border-color: rgba(255,255,255,0.20);
          background: rgba(255,255,255,0.10);
          color: var(--mobile-link);
        }

        @media (max-width: 768px) {
          .nav-header {
            padding: max(1.4rem, env(safe-area-inset-top))
                     max(1.6rem, env(safe-area-inset-right))
                     1.4rem
                     max(1.6rem, env(safe-area-inset-left));
          }

          .nav-pill {
            width: 100%;
            justify-content: space-between;
            padding: 0.7rem 0.7rem 0.7rem 1.4rem;
            border-radius: 2rem;
          }
        }
      `}</style>
    </>
  );
};

export default NavMenu;
