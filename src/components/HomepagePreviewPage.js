import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { useThemeMode } from '../contexts/ThemeContext';
import { useAppNavigation } from '../contexts/AppNavigationContext';
import { PUBLIC_LINKS } from '../content/siteCopy';
import logo from '../assets/icons/popcon_svg.svg';
import brandLogo from '../assets/icons/logo2026_128.png';
import { useLiquidGlassRefraction } from './liquidGlassRefraction';
import './LiquidGlass.css';
import './HomepagePreviewPage.css';

const GLASS_TARGETS = Object.freeze({ controls: ['.preview-nav', '.preview-button'], panels: [] });
const SERVICES = [
  { number: '01', title: 'Websites & ecommerce', text: 'A considered digital presence, from the first impression to the checkout. Built around your customers and the way you operate.', detail: 'Business websites / Storefronts / Customer portals' },
  { number: '02', title: 'Integrations & automation', text: 'Connect the tools you already depend on. Put practical AI and automation to work with clear review points and visible outcomes.', detail: 'Connected systems / Practical AI / Workflow automation' },
  { number: '03', title: 'Custom applications', text: 'When the right tool does not exist, build it. Purposeful software for the processes, people and ideas that make your business yours.', detail: 'Internal tools / Web applications / Product development' },
];
const Arrow = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;

export default function HomepagePreviewPage() {
  const pageRef = useRef(null);
  const { isDark, toggleTheme } = useThemeMode();
  const navigation = useAppNavigation();
  const setImmersiveSection = navigation?.setImmersiveSection;
  useLiquidGlassRefraction(pageRef, GLASS_TARGETS);

  // This route borrows the application shell's existing scene. It never creates
  // another canvas or changes a shader, and it releases every layout override.
  useLayoutEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const previous = {
      htmlOverflow: html.style.overflow, htmlHeight: html.style.height,
      htmlFontSize: html.style.fontSize, bodyOverflow: body.style.overflow,
      bodyHeight: body.style.height,
    };
    html.classList.add('homepage-preview-route');
    html.style.overflow = 'auto'; html.style.height = 'auto'; html.style.fontSize = '62.5%';
    body.style.overflow = 'visible'; body.style.height = 'auto';
    setImmersiveSection?.(0);
    return () => {
      html.classList.remove('homepage-preview-route');
      html.style.overflow = previous.htmlOverflow; html.style.height = previous.htmlHeight;
      html.style.fontSize = previous.htmlFontSize;
      body.style.overflow = previous.bodyOverflow; body.style.height = previous.bodyHeight;
    };
  }, [setImmersiveSection]);

  useEffect(() => {
    const hero = pageRef.current?.querySelector('.preview-hero');
    if (!hero) return undefined;
    // Native click includes touch taps without treating a scroll as a ripple.
    // Decorative field interaction never takes focus or intercepts navigation.
    const ripple = event => {
      if (event.target.closest?.('a, button, input, textarea, select, summary')) return;
      window.__addDitherRipple?.(event.clientX, event.clientY);
    };
    hero.addEventListener('click', ripple);
    return () => hero.removeEventListener('click', ripple);
  }, []);

  useEffect(() => {
    if (!setImmersiveSection || typeof IntersectionObserver === 'undefined') return undefined;
    const sections = [...(pageRef.current?.querySelectorAll('[data-preview-scene]') || [])];
    let observer;
    let resizeFrame = 0;
    const observeSections = () => {
      resizeFrame = 0;
      observer?.disconnect();
      // IntersectionObserver resolves percentage margins against width. Use
      // viewport-height pixels so wide screens keep a real vertical trigger band.
      const height = window.innerHeight || document.documentElement.clientHeight || 1;
      observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) setImmersiveSection(Number(entry.target.dataset.previewScene));
        });
      }, { rootMargin: `-${Math.round(height * .25)}px 0px -${Math.round(height * .45)}px 0px`, threshold: 0 });
      sections.forEach(section => observer.observe(section));
    };
    const resize = () => {
      if (!resizeFrame) resizeFrame = window.requestAnimationFrame(observeSections);
    };
    observeSections();
    window.addEventListener('resize', resize, { passive: true });
    return () => {
      window.removeEventListener('resize', resize);
      window.cancelAnimationFrame(resizeFrame);
      observer?.disconnect();
    };
  }, [setImmersiveSection]);

  return <div className="homepage-preview-page" ref={pageRef}>
    <a href="#preview-main" className="preview-skip">Skip to main content</a>
    <header className="preview-header">
      <nav className="preview-nav" aria-label="Preview navigation">
        <a className="preview-brand" href="/" aria-label="Popular Consulting, current homepage">
          <img src={brandLogo} alt="" width="34" height="34" /><span>Popular Consulting</span>
        </a>
        <div className="preview-nav-links">
          <a href="#preview-work">Work</a><a href="#preview-services">Services</a><a href="#preview-about">About</a>
        </div>
        <div className="preview-nav-actions">
          <button className="preview-theme" type="button" onClick={toggleTheme} aria-label={`Switch to ${isDark ? 'light' : 'dark'} mode`}>
            {isDark ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.5" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg> : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 14.2A8.5 8.5 0 0 1 9.8 4 8.5 8.5 0 1 0 20 14.2Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>}
          </button>
          <a className="preview-button preview-button--compact" href="#preview-contact">Start a project <Arrow /></a>
        </div>
      </nav>
    </header>

    <main id="preview-main" tabIndex={-1}>
      <section className="preview-hero preview-width" aria-labelledby="preview-title" data-preview-scene="0">
        <div className="preview-hero-copy">
          <div className="preview-status"><span className="preview-status-dot" /><span>Homepage preview</span><a href="/">Current site <span aria-hidden="true">↗</span></a></div>
          <p className="preview-eyebrow">Independent software consulting</p>
          <h1 id="preview-title">Built for the way your business works.</h1>
          <p className="preview-hero-description">Custom websites, practical AI and connected systems. One development partner from the first conversation through launch.</p>
          <div className="preview-hero-actions">
            <a className="preview-button preview-button--primary" href="#preview-contact">Start a project <Arrow /></a>
            <a className="preview-text-link" href="#preview-work">Explore the work <span aria-hidden="true">↓</span></a>
          </div>
          <p className="preview-location">Based in Kelowna, BC <span aria-hidden="true">/</span> Built around your business</p>
        </div>
        <div className="preview-hero-art" aria-hidden="true">
          <img className="preview-hero-logo" src={logo} alt="" width="340" height="340" />
          <div className="preview-art-caption"><span className="preview-spectral-dot" /><span>Thoughtful by design.<br />Practical by nature.</span></div>
        </div>
      </section>

      <div className="preview-principles preview-width" aria-label="Our approach">
        <span>Independent expertise</span><span>Connected systems</span><span>Thoughtful interfaces</span>
      </div>

      <section className="preview-work preview-width preview-section" id="preview-work" aria-labelledby="preview-work-title" data-preview-scene="1">
        <div className="preview-section-heading">
          <div><p className="preview-eyebrow">01 / Selected work</p><h2 id="preview-work-title">Useful in the real world.<br /><span>Distinctive on the web.</span></h2></div>
          <a className="preview-text-link" href="/work">More of the work <Arrow /></a>
        </div>
        <article className="preview-commerce preview-glass">
          <div className="preview-project-copy">
            <p className="preview-eyebrow">Commerce / Systems integration</p>
            <h3>From storefront<br />to operations.</h3>
            <p>A live industrial ecommerce platform connecting the catalog, customer orders and business workflows with Microsoft Dynamics NAV.</p>
            <a className="preview-text-link" href={PUBLIC_LINKS.liveStorefront.href} target="_blank" rel="noopener noreferrer">Explore the live storefront <span aria-hidden="true">↗</span></a>
          </div>
          <figure className="preview-system">
            <div className="preview-system-top"><span className="preview-spectral-dot" /><span>Industrial ecommerce</span><span>Connected by design</span></div>
            <ol className="preview-system-flow">
              <li><span className="preview-flow-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><rect x="5" y="5" width="8" height="8" rx="2"/><rect x="19" y="5" width="8" height="8" rx="2"/><rect x="5" y="19" width="8" height="8" rx="2"/><rect x="19" y="19" width="8" height="8" rx="2"/></svg></span><strong>Catalog</strong><span>Find the right part</span></li>
              <li><span className="preview-flow-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><rect x="4" y="8" width="24" height="17" rx="3"/><path d="M4 14h24M9 20h5"/></svg></span><strong>Checkout</strong><span>Place the order</span></li>
              <li><span className="preview-flow-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><path d="m16 3 12 6-12 6L4 9l12-6ZM4 9v14l12 6 12-6V9M16 15v14"/></svg></span><strong>Operations</strong><span>Keep work moving</span></li>
            </ol>
            <figcaption>An overview of the workflow</figcaption>
          </figure>
        </article>
        <a className="preview-lab preview-glass" href="/dither-canvas">
          <div className="preview-lab-art" aria-hidden="true"><span /><span /><span /><span /></div>
          <div className="preview-lab-copy"><p className="preview-eyebrow">Creative engineering / Interactive web</p><h3>Room to experiment.</h3><p>Explore the Dither Field Lab: interactive studies in colour, motion and the possibilities of the browser.</p></div>
          <span className="preview-lab-link">Enter the field lab <Arrow /></span>
        </a>
      </section>

      <section className="preview-services preview-width preview-section" id="preview-services" aria-labelledby="preview-services-title" data-preview-scene="2">
        <div className="preview-section-heading"><div><p className="preview-eyebrow">02 / Ways to work together</p><h2 id="preview-services-title">Start with the problem.<br /><span>Build what makes a difference.</span></h2></div><p className="preview-section-intro">A clear technical path, thoughtful design and hands-on development.</p></div>
        <div className="preview-service-list">
          {SERVICES.map(service => <article className="preview-service preview-glass" key={service.number}>
            <span className="preview-service-number">{service.number}</span>
            <div><h3>{service.title}</h3><p className="preview-service-detail">{service.detail}</p></div>
            <p>{service.text}</p>
          </article>)}
        </div>
      </section>

      <section className="preview-about preview-width preview-section" id="preview-about" aria-labelledby="preview-about-title" data-preview-scene="3">
        <div className="preview-about-heading"><p className="preview-eyebrow">03 / A direct partnership</p><h2 id="preview-about-title">Good work starts<br />with understanding.</h2><div className="preview-founder"><span className="preview-founder-monogram" aria-hidden="true">SH</span><div><strong>Shaedan Hawse</strong><span>Developer & founder / Kelowna, BC</span></div></div></div>
        <div className="preview-about-copy preview-glass"><p>You work directly with the person designing and building your software.</p><p>I take the time to understand how your business operates, where the friction is and what a useful result looks like. Then we shape a clear plan and build towards it together.</p><ol><li><span>01</span><div><strong>Understand the work</strong><span>Goals, constraints and the people using the system.</span></div></li><li><span>02</span><div><strong>Make the path clear</strong><span>Scope, priorities and decisions you can follow.</span></div></li><li><span>03</span><div><strong>Build, refine and support</strong><span>Working software and a considered handoff.</span></div></li></ol></div>
      </section>

      <section className="preview-contact preview-width preview-section" id="preview-contact" aria-labelledby="preview-contact-title" data-preview-scene="3">
        <div className="preview-contact-card preview-glass"><div><p className="preview-eyebrow">Have something in mind?</p><h2 id="preview-contact-title">Tell me what<br />needs to work.</h2><p>A new idea, an awkward workflow or a website ready for its next chapter. Let’s start there.</p></div><div className="preview-contact-actions"><a className="preview-button preview-button--primary" href="mailto:shae@popcon.dev">Let’s talk <Arrow /></a><a className="preview-email" href="mailto:shae@popcon.dev">shae@popcon.dev</a><a className="preview-text-link" href="/#section-3">Prefer a contact form? <Arrow /></a></div></div>
      </section>
    </main>
    <footer className="preview-footer preview-width"><a className="preview-brand" href="/"><img src={brandLogo} alt="" width="28" height="28" /><span>Popular Consulting</span></a><p>Independent thinking. Purposeful software.</p><a href="/">Return to the current site <span aria-hidden="true">↗</span></a></footer>
  </div>;
}
