// App.js
import React, { useEffect, useState, lazy, Suspense } from "react";
import { ThemeProvider } from "./contexts/ThemeContext";
import { navigateInApp } from './contexts/AppNavigationContext';
import { useAuth } from "./contexts/AuthContext";
import NavMenu from "./components/NavMenu";
import BioSection from "./components/BioSection";
import ContactSection from "./components/ContactSection";
import ServicesSection from "./components/ServicesSection";
import DitherHero from "./components/DitherHero";
import HeroLogo from "./components/HeroLogo";
import ProfessionalHero from "./components/ProfessionalHero";
import ParallaxBackground from "./components/ParallaxBackground";
import FaceliftFlowPage from "./components/facelift/FaceliftFlowPage";
import {
  IMMERSIVE_MODES,
  resolveImmersivePresentation,
} from "./immersiveMode";
import { MAIN_APP_EXPERIENCE_PLAN } from "./experiencePlacement";
import routeMetadata from "./content/routeMetadata.json";
import { LOGIN_SECTION_INDEX } from "./utils/loginScene";
import { SITE_AUDIENCES } from "./content/siteCopy";
import {
  FACELIFT_NAV_LINKS,
  FACELIFT_SECTION_LABELS,
  FACELIFT_SERVICES,
  faceliftBackgroundSection,
} from "./components/facelift/faceliftContent";

const OrbSection = lazy(() => import("./components/OrbSection"));
const LoadingOverlay = lazy(() => import("./components/LoadingOverlay"));
const LoginSection = lazy(() => import("./components/AuthPage"));
const FaceliftSection = lazy(() => import("./components/facelift/FaceliftSection"));

// Phones get the facelift preview as one normally scrolling page (see
// FaceliftFlowPage); the snap experience is for larger screens.
const FACELIFT_PHONE_QUERY = "(max-width: 900px)";
const matchesPhone = () => Boolean(window.matchMedia?.(FACELIFT_PHONE_QUERY).matches);
const useFaceliftPhoneLayout = (enabled) => {
  const [phone, setPhone] = useState(() => enabled && matchesPhone());
  useEffect(() => {
    if (!enabled || !window.matchMedia) return undefined;
    const query = window.matchMedia(FACELIFT_PHONE_QUERY);
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, [enabled]);
  return enabled && phone;
};

const faceliftSectionProps = (index) => {
  if (index === 0) return { kind: "hero" };
  if (index === 1) return { kind: "story" };
  if (index === FACELIFT_SECTION_LABELS.length - 1) return { kind: "contact" };
  return { kind: "service", serviceIndex: index - 2 };
};

// Section shells for /faceliftpreview. ParallaxBackground clones each child
// with isActive, so the slot forwards it into the lazily loaded section.
const FaceliftSlot = (props) => (
  <Suspense fallback={null}>
    <FaceliftSection {...props} />
  </Suspense>
);

const MainAppLoginSection = () => (
  <Suspense fallback={null}>
    <LoginSection embedded />
  </Suspense>
);

const MainAppOrbSection = (props) => (
  <Suspense fallback={null}>
    <OrbSection {...props} />
  </Suspense>
);

const IMMERSIVE_METADATA = {
  [IMMERSIVE_MODES.ORIGINAL]: routeMetadata.root,
  [IMMERSIVE_MODES.ENGINEERING]: routeMetadata.engineering,
  [IMMERSIVE_MODES.FACELIFT]: routeMetadata.faceliftPreview,
};

const App = ({ immersiveMode = IMMERSIVE_MODES.ORIGINAL, initialSection = 0 }) => {
  const [loading, setLoading] = useState(false);
  const [pageHidden, setPageHidden] = useState(false);
  const { status } = useAuth();
  const [pendingIntroSection, setPendingIntroSection] = useState(null);
  const introRedirecting = React.useRef(false);
  const hasInitialDeepLink = React.useRef(Boolean(window.location.hash && window.location.hash !== "#section-0"));
  const presentation = resolveImmersivePresentation(immersiveMode);
  const metadata = initialSection === LOGIN_SECTION_INDEX && !presentation.showFacelift
    ? routeMetadata.login
    : IMMERSIVE_METADATA[presentation.mode];
  const audience =
    presentation.mode === IMMERSIVE_MODES.ENGINEERING
      ? SITE_AUDIENCES.ENGINEERING
      : SITE_AUDIENCES.BUSINESS;

  const isFacelift = presentation.showFacelift;
  const faceliftPhone = useFaceliftPhoneLayout(isFacelift);
  React.useLayoutEffect(() => {
    if (!isFacelift) return undefined;
    document.documentElement.classList.add("facelift-route");
    return () => document.documentElement.classList.remove("facelift-route");
  }, [isFacelift]);

  const handleBeforeSectionChange = React.useCallback(({ from, to }) => {
    const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
    if (from !== 0 || initialSection !== 0 || hasInitialDeepLink.current || immersiveMode !== IMMERSIVE_MODES.ORIGINAL ||
      !["/", "/index.html"].includes(pathname)) return true;
    if (status === "loading") {
      setPendingIntroSection(to);
      return false;
    }
    if (status === "authenticated") {
      if (!introRedirecting.current) {
        introRedirecting.current = true;
        // Home opens straight into the workspace: its own Welcome is only for
        // the sign-in landing, so this Welcome is never replayed there.
        navigateInApp('/home', { replace: true });
      }
      return false;
    }
    return true;
  }, [status, initialSection, immersiveMode]);

  React.useEffect(() => {
    if (pendingIntroSection === null || status === "loading") return;
    setPendingIntroSection(null);
    if (handleBeforeSectionChange({ from: 0, to: pendingIntroSection })) {
      document.querySelectorAll(".section-dot")[pendingIntroSection]?.click();
    }
  }, [pendingIntroSection, status, handleBeforeSectionChange]);

  React.useEffect(() => {
    const targets = {
      description: document.querySelector('meta[name="description"]'),
      canonical: document.querySelector('link[rel="canonical"]'),
      ogTitle: document.querySelector('meta[property="og:title"]'),
      ogDescription: document.querySelector('meta[property="og:description"]'),
      ogUrl: document.querySelector('meta[property="og:url"]'),
      twitterTitle: document.querySelector('meta[name="twitter:title"]'),
      twitterDescription: document.querySelector(
        'meta[name="twitter:description"]',
      ),
    };

    const previous = {
      title: document.title,
      description: targets.description?.getAttribute("content"),
      canonical: targets.canonical?.getAttribute("href"),
      ogTitle: targets.ogTitle?.getAttribute("content"),
      ogDescription: targets.ogDescription?.getAttribute("content"),
      ogUrl: targets.ogUrl?.getAttribute("content"),
      twitterTitle: targets.twitterTitle?.getAttribute("content"),
      twitterDescription: targets.twitterDescription?.getAttribute("content"),
    };

    document.title = metadata.title;
    targets.description?.setAttribute("content", metadata.description);
    targets.canonical?.setAttribute("href", metadata.canonical);
    targets.ogTitle?.setAttribute("content", metadata.socialTitle);
    targets.ogDescription?.setAttribute("content", metadata.socialDescription);
    targets.ogUrl?.setAttribute("content", metadata.canonical);
    targets.twitterTitle?.setAttribute("content", metadata.socialTitle);
    targets.twitterDescription?.setAttribute(
      "content",
      metadata.socialDescription,
    );

    return () => {
      const restoreAttribute = (target, name, value) => {
        if (!target) return;
        if (value === null || value === undefined) target.removeAttribute(name);
        else target.setAttribute(name, value);
      };

      document.title = previous.title;
      restoreAttribute(
        targets.description,
        "content",
        previous.description,
      );
      restoreAttribute(targets.canonical, "href", previous.canonical);
      restoreAttribute(targets.ogTitle, "content", previous.ogTitle);
      restoreAttribute(
        targets.ogDescription,
        "content",
        previous.ogDescription,
      );
      restoreAttribute(targets.ogUrl, "content", previous.ogUrl);
      restoreAttribute(
        targets.twitterTitle,
        "content",
        previous.twitterTitle,
      );
      restoreAttribute(
        targets.twitterDescription,
        "content",
        previous.twitterDescription,
      );
    };
  }, [metadata]);

  React.useEffect(() => {
    let loadingTimer = 0;
    window.__triggerLoading = (durationMs = 4000) => {
      setPageHidden(true);
      setLoading(true);
      clearTimeout(loadingTimer);
      loadingTimer = setTimeout(() => setLoading(false), durationMs);
    };
    return () => {
      clearTimeout(loadingTimer);
      window.__triggerLoading = null;
    };
  }, []);

  const handleExitComplete = () => setPageHidden(false);

  const pageHideStyle = pageHidden
    ? { visibility: "hidden", pointerEvents: "none" }
    : {};

  const mainLabel = presentation.showProfessionalHero
    ? "Shaedan Hawse professional portfolio and Popular Consulting website"
    : "Popular Consulting immersive website";

  // Build the section list without boolean or null placeholders. React.Children.count
  // treats those placeholders as children, which previously created a blank final
  // navigation destination while the orb was configured as route-only.
  const faceliftSections = [
    <FaceliftSlot key="hero" kind="hero" />,
    <FaceliftSlot key="story" kind="story" />,
    ...FACELIFT_SERVICES.map((service, index) => (
      <FaceliftSlot key={service.id} kind="service" serviceIndex={index} />
    )),
    <FaceliftSlot key="contact" kind="contact" />,
  ];

  const mainAppSections = isFacelift ? faceliftSections : [
    <DitherHero key="hero" />,
    <BioSection key="about" audience={audience} />,
    <ServicesSection key="services" audience={audience} />,
    <ContactSection key="contact" audience={audience} />,
    <MainAppLoginSection key="login" />,
  ];

  if (!isFacelift && MAIN_APP_EXPERIENCE_PLAN.orbInMainApp) {
    mainAppSections.push(<MainAppOrbSection key="orb" />);
  }

  return (
    <ThemeProvider enableBackground={false}>
      <div
        data-site-audience={audience}
        style={{ position: "relative" }}
      >
        <a href="#main-content" className="skip-to-content">
          Skip to main content
        </a>

        <div style={pageHideStyle}>
          <NavMenu
            audience={audience}
            initialSection={initialSection}
            links={isFacelift ? FACELIFT_NAV_LINKS : null}
          />

          {presentation.showAnimatedLogo && !faceliftPhone && (isFacelift
            ? <HeroLogo showWelcome={false} anchorTop="var(--facelift-logo-top, 31%)" className="fl-logo" />
            : <HeroLogo />)}

          <main id="main-content" aria-label={mainLabel}>
            {presentation.showProfessionalHero && <ProfessionalHero />}
            {faceliftPhone ? (
              <FaceliftFlowPage
                initialSection={initialSection}
                renderSection={(index, isActive) => (
                  <FaceliftSlot {...faceliftSectionProps(index)} isActive={isActive} simple />
                )}
              />
            ) : (
              <ParallaxBackground
                initialSection={initialSection}
                onBeforeSectionChange={handleBeforeSectionChange}
                sectionLabels={isFacelift ? FACELIFT_SECTION_LABELS : undefined}
                backgroundSectionFor={isFacelift ? faceliftBackgroundSection : undefined}
              >
                {mainAppSections}
              </ParallaxBackground>
            )}
          </main>

          {isFacelift && (
            <p className="fl fl-badge">
              <span className="fl-badge__dot" aria-hidden="true" />
              <span>Facelift preview</span>
              <a href="/">Current site</a>
            </p>
          )}
        </div>

        <Suspense fallback={null}>
          <LoadingOverlay
            visible={loading}
            onExitComplete={handleExitComplete}
          />
        </Suspense>

        <style>{`
          .skip-to-content {
            position: fixed;
            top: -100%;
            left: 50%;
            transform: translateX(-50%);
            z-index: 9999;
            padding: 0.8rem 1.6rem;
            background: #6344F5;
            color: #ffffff;
            font-family: 'Poppins', sans-serif;
            font-size: 1rem;
            font-weight: 600;
            border-radius: 0 0 8px 8px;
            text-decoration: none;
            transition: top 0.2s ease;
            white-space: nowrap;
          }
          .skip-to-content:focus {
            top: 0;
            outline: 2px solid #ffffff;
            outline-offset: 2px;
          }

          html, body {
            margin: 0;
            padding: 0;
            overflow: hidden !important;
            overscroll-behavior: none;
            background: var(--bg-page);
            color: #333333;
            height: 100%;
            width: 100%;
          }

          .hero-section {
            min-height: 100dvh;
            position: relative;
            z-index: 5;
          }

          .hero-container {
            position: relative;
            width: 100%;
            z-index: 10;
          }

          .content-sections {
            position: relative;
            z-index: 20;
          }

          section {
            padding: 7rem 0 0;
            position: relative;
            margin: 0;
          }

          #bio {
            position: relative;
            z-index: 15;
          }

          #services {
            position: relative;
            z-index: 16;
            margin-top: 4rem;
            margin-bottom: 4rem;
          }

          #contact {
            position: relative;
            z-index: 17;
            margin-top: 2rem;
            margin-bottom: 2rem;
          }

          footer {
            position: relative;
            z-index: 18;
            padding: 3rem 0;
          }

          @keyframes fadeInUp {
            from { opacity: 0; transform: translateY(30px); }
            to   { opacity: 1; transform: translateY(0); }
          }

          .contact-form, .service-card {
            animation: fadeInUp 0.8s ease-out forwards;
          }

          .bio-head {
            animation: fadeInUp 1s ease-out forwards;
            background: transparent !important;
            border: none !important;
            box-shadow: none !important;
          }

          .glass-card {
            background: rgba(30, 30, 60, 0.2);
            backdrop-filter: blur(10px);
            -webkit-backdrop-filter: blur(10px);
            border-radius: 20px;
            border: 1px solid rgba(255, 255, 255, 0.1);
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
          }

          .hero-content {
            background: transparent;
            border: none;
            box-shadow: none;
            max-width: 95%;
            margin: 0 auto;
            backdrop-filter: none;
            -webkit-backdrop-filter: none;
          }

        `}</style>
      </div>
    </ThemeProvider>
  );
};

export default App;
