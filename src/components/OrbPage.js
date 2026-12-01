import React from "react";
import MetabloomPaletteContext, {
  METABLOOM_PALETTES,
} from "../contexts/MetabloomPaletteContext";
import { ThemeProvider } from "../contexts/ThemeContext";
import { AppNavigationContext, useAppNavigation } from '../contexts/AppNavigationContext';
import { useAuth } from '../contexts/AuthContext';
import { SITE_AUDIENCES } from "../content/siteCopy";
import routeMetadata from "../content/routeMetadata.json";
import ImmersiveRouteNavigationBridge from "./ImmersiveRouteNavigationBridge";
import LoadingOverlay from "./LoadingOverlay";
import NavMenu from "./NavMenu";
import OrbAppearance from "./OrbAppearance";
import { OrbSidebarBrand, OrbSidebarLinks, OrbSidebarAccount, OrbSidebarColorMode } from "./OrbSidebarNavigation";
import OrbSection from "./OrbSection";
import MetabloomVisuals from "./MetabloomVisuals";
import MetabloomWorkspaceContext from './MetabloomWorkspaceContext';
import MetabloomThreadsPanel from './MetabloomThreadsPanel';
import useOrbLiquidGlass from './liquidGlassRefraction';
import useMetabloomThreads from './useMetabloomThreads';
import { MetabloomSessionContext } from './MetabloomSessionProvider';
import { metabloomWorkspaceBridge } from './metabloomWorkspaceBridge';
import "./OrbPage.css";
import "./OrbPageExperience.css";
import "./OrbPageFinalPolish.css";
import "./OrbComposerFocus.css";
import "./OrbMetalbloomFinish.css";
import "./OrbNovaFinish.css";
import "./MetabloomVisual.css";
import "./OrbWorkspaceLayout.css";
import './MetabloomThreadsPanel.css';
import './OrbSidebarNavigation.css';
import "./OrbChatRefinement.css";
import "./LiquidGlass.css";
import "./OrbLiquidGlass.css";

const METADATA_SELECTORS = Object.freeze({
  description: 'meta[name="description"]',
  robots: 'meta[name="robots"]',
  canonical: 'link[rel="canonical"]',
  ogTitle: 'meta[property="og:title"]',
  ogDescription: 'meta[property="og:description"]',
  ogUrl: 'meta[property="og:url"]',
  twitterTitle: 'meta[name="twitter:title"]',
  twitterDescription: 'meta[name="twitter:description"]',
});

const OrbConversationSurface = ({ navigation, threadSession, threadBusy,
  onConversationStateChange, onReady, companion = null }) => {
  const [workspaceController, setWorkspaceController] = React.useState(null);
  const handleWorkspaceReady = React.useCallback(controller => {
    setWorkspaceController(controller);
    return () => setWorkspaceController(current => current === controller ? null : current);
  }, []);
  return <AppNavigationContext.Provider value={navigation}>
    <MetabloomWorkspaceContext.Provider value={workspaceController}>
      <OrbSection isActive pointerReactive={false} onConversationStateChange={onConversationStateChange} onReady={onReady}
        threadSession={threadSession} threadBusy={threadBusy} companion={companion} />
      <MetabloomVisuals navigation={navigation} onWorkspaceReady={handleWorkspaceReady} threadSession={threadSession} />
    </MetabloomWorkspaceContext.Provider>
  </AppNavigationContext.Provider>;
};

const OrbPageContent = ({ onReady, hosted = false }) => {
  const session = React.useContext(MetabloomSessionContext);
  const companion = hosted ? session : null;
  const full = !companion || companion.full;
  const navigation = useAppNavigation();
  const auth = useAuth();
  const threads = useMetabloomThreads({ navigation, enabled: auth.status === 'authenticated' });
  const conversationId = threads.enabled ? threads.session?.id : null;
  React.useLayoutEffect(() => {
    if (!hosted) return;
    metabloomWorkspaceBridge.configure({ auth, navigate: navigation?.navigate, pathname: navigation?.pathname,
      getConversationId: () => conversationId });
  }, [auth, hosted, navigation, conversationId]);
  React.useEffect(() => () => { if (hosted) metabloomWorkspaceBridge.cancel(); }, [hosted]);
  // The route's foreground is interactive as soon as React mounts. Do not
  // block its reveal on WebGL's first frame: on mobile Safari a busy/failed
  // GPU can otherwise leave the entire chat hidden behind the background.
  React.useEffect(() => { onReady?.(); }, [onReady]);
  const backgroundEnabled = navigation?.orbBackgroundEnabled !== false;
  const [conversationStarted, setConversationStarted] = React.useState(false);
  const [metabloomPalette, setMetabloomPalette] = React.useState(
    () => navigation?.getToolState('orbAppearance')?.palette || METABLOOM_PALETTES.SPECTRAL,
  );
  const appearance = React.useRef(null);
  appearance.current = { palette: metabloomPalette };
  const saveToolState = navigation?.saveToolState;
  React.useEffect(() => () => { saveToolState?.('orbAppearance', appearance.current); }, [saveToolState]);
  const [loading, setLoading] = React.useState(false);
  const [pageHidden, setPageHidden] = React.useState(false);
  const pageRef = React.useRef(null);
  useOrbLiquidGlass(pageRef);
  const metadata = routeMetadata.orb;

  React.useEffect(() => {
    if (!full) return undefined;
    const targets = Object.fromEntries(
      Object.entries(METADATA_SELECTORS).map(([key, selector]) => [
        key,
        document.querySelector(selector),
      ]),
    );
    const previous = {
      title: document.title,
      htmlOverflow: document.documentElement.style.overflow,
      htmlHeight: document.documentElement.style.height,
      htmlFontSize: document.documentElement.style.fontSize,
      bodyOverflow: document.body.style.overflow,
      bodyHeight: document.body.style.height,
      values: Object.fromEntries(
        Object.entries(targets).map(([key, target]) => [
          key,
          target?.getAttribute(key === "canonical" ? "href" : "content"),
        ]),
      ),
    };

    document.title = metadata.title;
    document.documentElement.style.overflow = "hidden";
    document.documentElement.style.height = "100%";
    document.documentElement.style.fontSize = "62.5%";
    document.body.style.overflow = "hidden";
    document.body.style.height = "100%";

    targets.description?.setAttribute("content", metadata.description);
    targets.robots?.setAttribute("content", metadata.robots);
    targets.canonical?.setAttribute("href", metadata.canonical);
    targets.ogTitle?.setAttribute("content", metadata.socialTitle);
    targets.ogDescription?.setAttribute(
      "content",
      metadata.socialDescription,
    );
    targets.ogUrl?.setAttribute("content", metadata.canonical);
    targets.twitterTitle?.setAttribute("content", metadata.socialTitle);
    targets.twitterDescription?.setAttribute(
      "content",
      metadata.socialDescription,
    );

    return () => {
      const restore = (target, attribute, value) => {
        if (!target) return;
        if (value === null || value === undefined) {
          target.removeAttribute(attribute);
        } else {
          target.setAttribute(attribute, value);
        }
      };

      document.title = previous.title;
      document.documentElement.style.overflow = previous.htmlOverflow;
      document.documentElement.style.height = previous.htmlHeight;
      document.documentElement.style.fontSize = previous.htmlFontSize;
      document.body.style.overflow = previous.bodyOverflow;
      document.body.style.height = previous.bodyHeight;

      Object.entries(targets).forEach(([key, target]) => {
        restore(
          target,
          key === "canonical" ? "href" : "content",
          previous.values[key],
        );
      });
    };
  }, [metadata, full]);

  React.useEffect(() => {
    if (!full) return undefined;
    let loadingTimer = 0;
    window.__triggerLoading = (durationMs = 4000) => {
      setPageHidden(true);
      setLoading(true);
      window.clearTimeout(loadingTimer);
      loadingTimer = window.setTimeout(() => setLoading(false), durationMs);
    };

    return () => {
      window.clearTimeout(loadingTimer);
      window.__triggerLoading = null;
    };
  }, [full]);

  const pageHideStyle = pageHidden
    ? { visibility: "hidden", pointerEvents: "none" }
    : undefined;

  const renderAppearance = ({ inline = false, initialOpen = false } = {}) => (
    <OrbAppearance inline={inline} initialOpen={initialOpen}>{({ close }) => <>
              {inline && <OrbSidebarColorMode />}
              <div
                className="orb-page__finish-selector"
                role="group"
                aria-label="Metabloom material finish"
              >
                <span className="orb-page__finish-label">Finish</span>
                <button
                  type="button"
                  className={`orb-page__finish-option${
                    metabloomPalette === METABLOOM_PALETTES.SPECTRAL
                      ? " is-active"
                      : ""
                  }`}
                  data-palette="spectral"
                  aria-pressed={
                    metabloomPalette === METABLOOM_PALETTES.SPECTRAL
                  }
                  aria-label="Use spectral fluid for Metabloom"
                  onClick={() => {
                    setMetabloomPalette(METABLOOM_PALETTES.SPECTRAL);
                    close();
                  }}
                >
                  <span
                    className="orb-page__finish-swatch"
                    aria-hidden="true"
                  />
                  <span>Spectral</span>
                </button>
                <button
                  type="button"
                  className={`orb-page__finish-option${
                    metabloomPalette === METABLOOM_PALETTES.METALBLOOM
                      ? " is-active"
                      : ""
                  }`}
                  data-palette="metalbloom"
                  aria-pressed={
                    metabloomPalette === METABLOOM_PALETTES.METALBLOOM
                  }
                  aria-label="Use liquid metal for Metabloom"
                  onClick={() => {
                    setMetabloomPalette(METABLOOM_PALETTES.METALBLOOM);
                    close();
                  }}
                >
                  <span
                    className="orb-page__finish-swatch"
                    aria-hidden="true"
                  />
                  <span>Metalbloom</span>
                </button>
                <button
                  type="button"
                  className={`orb-page__finish-option${
                    metabloomPalette === METABLOOM_PALETTES.NOVA
                      ? " is-active"
                      : ""
                  }`}
                  data-palette="nova"
                  aria-pressed={metabloomPalette === METABLOOM_PALETTES.NOVA}
                  aria-label="Use Nova fire for Metabloom"
                  onClick={() => {
                    setMetabloomPalette(METABLOOM_PALETTES.NOVA);
                    close();
                  }}
                >
                  <span
                    className="orb-page__finish-swatch"
                    aria-hidden="true"
                  />
                  <span>Nova</span>
                </button>
                <button
                  type="button"
                  className={`orb-page__finish-option${
                    metabloomPalette === METABLOOM_PALETTES.METALNOVA
                      ? " is-active"
                      : ""
                  }`}
                  data-palette="metalnova"
                  aria-pressed={metabloomPalette === METABLOOM_PALETTES.METALNOVA}
                  aria-label="Use MetalNova liquid-metal fire for Metabloom"
                  onClick={() => {
                    setMetabloomPalette(METABLOOM_PALETTES.METALNOVA);
                    close();
                  }}
                >
                  <span
                    className="orb-page__finish-swatch"
                    aria-hidden="true"
                  />
                  <span>MetalNova</span>
                </button>
              </div>
              <button
                type="button"
                className="orb-page__background-toggle"
                aria-label="Animated background"
                aria-pressed={backgroundEnabled}
                onClick={() => navigation?.setOrbBackgroundEnabled?.(!backgroundEnabled)}
              >
                <span className="orb-page__background-indicator" aria-hidden="true" />
                <span>Background {backgroundEnabled ? "On" : "Off"}</span>
              </button>
          </>}</OrbAppearance>
  );

  return (
    <MetabloomPaletteContext.Provider value={metabloomPalette}>
      <div
        ref={pageRef}
        className="orb-page standalone-experience--orb"
        data-conversation-started={conversationStarted ? "true" : "false"}
        data-background-enabled={backgroundEnabled ? "true" : "false"}
        data-metabloom-palette={metabloomPalette}
        data-site-audience={SITE_AUDIENCES.BUSINESS}
        data-thread-history-enabled={full && threads.enabled ? 'true' : undefined}
        data-theme-in-menu={full && threads.enabled ? 'true' : undefined}
        data-sidebar-navigation={full && threads.enabled ? 'true' : undefined}
        data-thread-history={full && threads.expanded ? 'open' : 'closed'}
      >
        <a className="skip-to-content orb-page__skip" href="#main-content">
          Skip to Metabloom
        </a>

        <svg
          className="orb-page__svg-definitions"
          width="0"
          height="0"
          aria-hidden="true"
          focusable="false"
        >
          <defs>

            <linearGradient
              id="orb-send-gradient"
              x1="3"
              y1="21"
              x2="21"
              y2="3"
              gradientUnits="userSpaceOnUse"
            >
              <stop
                className="orb-page__send-stop orb-page__send-stop--cyan"
                offset="0"
              />
              <stop
                className="orb-page__send-stop orb-page__send-stop--magenta"
                offset="0.42"
              />
              <stop
                className="orb-page__send-stop orb-page__send-stop--gold"
                offset="0.72"
              />
              <stop
                className="orb-page__send-stop orb-page__send-stop--violet"
                offset="1"
              />
            </linearGradient>
          </defs>
        </svg>

        <div className="orb-page__background" aria-hidden="true">
          <div className="orb-page__ambient" />
          <div className="orb-page__grid" />
          <div className="orb-page__vignette" />
        </div>

        <div className="orb-page__foreground" style={pageHideStyle}>
          {full && !threads.enabled && <><ImmersiveRouteNavigationBridge /><NavMenu audience={SITE_AUDIENCES.BUSINESS} brandHref="/home" /></>}
          {full && !threads.enabled && renderAppearance()}

          {/* History is page chrome, like Claude's sidebar: it sits outside the
              conversation surface, so it never shares the transcript's stacking
              context and survives the per-chat remount of that surface. */}
          {full && threads.enabled && <MetabloomThreadsPanel {...threads.panelProps} renderAppearance={renderAppearance}
            renderBrand={props => <OrbSidebarBrand {...props} />}
            renderNavigation={props => <OrbSidebarLinks {...props} />}
            renderAccount={props => <OrbSidebarAccount {...props} />} />}

          <main
            id={full ? "main-content" : undefined}
            className="orb-page__content"
            aria-label="Metabloom"
            tabIndex={-1}
          >
            <OrbConversationSurface key={threads.enabled ? threads.session.key : 'conversation'}
              navigation={threads.enabled ? threads.navigation : navigation}
              threadSession={threads.enabled ? threads.session : null}
              threadBusy={threads.enabled && threads.busy}
              onConversationStateChange={setConversationStarted} onReady={onReady} companion={companion} />
          </main>
        </div>

        <LoadingOverlay
          visible={loading}
          onExitComplete={() => setPageHidden(false)}
        />
      </div>
    </MetabloomPaletteContext.Provider>
  );
};

function OrbRouteReady({ onReady }) {
  React.useEffect(() => { onReady?.(); }, [onReady]);
  return <div data-metabloom-route="persistent" />;
}

const OrbPage = ({ onReady, hosted = false }) => {
  const session = React.useContext(MetabloomSessionContext);
  if (session?.persistent && !hosted) return <OrbRouteReady onReady={onReady} />;
  return <ThemeProvider enableBackground={false}>
    <OrbPageContent onReady={onReady} hosted={hosted} />
  </ThemeProvider>;
};

export default OrbPage;
