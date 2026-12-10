import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { axe, toHaveNoViolations } from 'jest-axe';
import HomepagePreviewPage from './HomepagePreviewPage';
import { ThemeProvider } from '../contexts/ThemeContext';
import { AppNavigationContext } from '../contexts/AppNavigationContext';

expect.extend(toHaveNoViolations);

const setImmersiveSection = jest.fn();
const navigation = { persistentImmersiveBackground: true, setImmersiveSection };
const renderPreview = () => render(
  <ThemeProvider enableBackground={false}>
    <AppNavigationContext.Provider value={navigation}>
      <HomepagePreviewPage />
    </AppNavigationContext.Provider>
  </ThemeProvider>,
);

beforeEach(() => {
  localStorage.clear();
  setImmersiveSection.mockClear();
  window.history.replaceState({}, '', '/homepagepreview');
});

test('public essentials and contact remain usable without a renderer or authentication', async () => {
  const { container } = renderPreview();
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Built for the way your business works.');
  expect(screen.getByRole('main')).toBeInTheDocument();
  expect(container.querySelector('canvas')).toBeNull();
  expect(container.querySelector('a[href="mailto:shae@popcon.dev"]')).toBeInTheDocument();
  expect(container.querySelector('a[href="/dither-canvas"]')).toBeInTheDocument();
  expect(container.querySelector('a[href="https://shop.dyconcretepumps.com"]')).toBeInTheDocument();
  expect(setImmersiveSection).toHaveBeenCalledWith(0);
  expect(await axe(container)).toHaveNoViolations();
});

test('every local navigation link reaches a named page destination', () => {
  const { container } = renderPreview();
  const anchors = [...container.querySelectorAll('a[href^="#"]')];
  expect(anchors.length).toBeGreaterThan(3);
  anchors.forEach(anchor => {
    const id = anchor.getAttribute('href').slice(1);
    expect(document.getElementById(id)).not.toBeNull();
  });
});

test('theme control uses and persists the existing site preference', () => {
  renderPreview();
  fireEvent.click(screen.getByRole('button', { name: /dark mode/i }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(localStorage.getItem('popcon-theme')).toBe('dark');
  fireEvent.click(screen.getByRole('button', { name: /light mode/i }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
});

test('natural-scroll overrides are removed when leaving the preview', () => {
  const html = document.documentElement;
  const body = document.body;
  const previous = { html: html.style.cssText, body: body.style.cssText };
  html.style.overflow = 'hidden';
  body.style.height = '100%';
  const { unmount } = renderPreview();
  expect(html).toHaveClass('homepage-preview-route');
  expect(html.style.overflow).toBe('auto');
  unmount();
  expect(html).not.toHaveClass('homepage-preview-route');
  expect(html.style.overflow).toBe('hidden');
  expect(body.style.height).toBe('100%');
  html.style.cssText = previous.html;
  body.style.cssText = previous.body;
});

test('hero taps preserve ripples without forwarding control clicks and detach on exit', () => {
  const ripple = jest.fn();
  window.__addDitherRipple = ripple;
  const { container, unmount } = renderPreview();
  const hero = container.querySelector('.preview-hero');
  fireEvent.click(hero, { clientX: 140, clientY: 180 });
  expect(ripple).toHaveBeenCalledWith(140, 180);
  fireEvent.click(hero.querySelector('a'));
  expect(ripple).toHaveBeenCalledTimes(1);
  unmount();
  fireEvent.click(hero);
  expect(ripple).toHaveBeenCalledTimes(1);
  delete window.__addDitherRipple;
});

test('scene transitions retain a vertical trigger band on wide screens and resize cleanly', () => {
  const originalObserver = window.IntersectionObserver;
  const observers = [];
  window.IntersectionObserver = jest.fn((callback, options) => {
    const observer = { observe: jest.fn(), disconnect: jest.fn(), callback, options };
    observers.push(observer);
    return observer;
  });
  const frame = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => { callback(); return 1; });
  const cancel = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  const { container, unmount } = renderPreview();
  const [top, , bottom] = observers[0].options.rootMargin.split(' ');
  expect(top.endsWith('px')).toBe(true);
  expect(bottom.endsWith('px')).toBe(true);
  expect(Math.abs(parseInt(top, 10)) + Math.abs(parseInt(bottom, 10))).toBeLessThan(window.innerHeight);
  act(() => observers[0].callback([{ isIntersecting: true, target: container.querySelector('#preview-services') }]));
  expect(setImmersiveSection).toHaveBeenLastCalledWith(2);
  fireEvent(window, new Event('resize'));
  expect(observers).toHaveLength(2);
  expect(observers[0].disconnect).toHaveBeenCalled();
  unmount();
  expect(observers[1].disconnect).toHaveBeenCalled();
  window.IntersectionObserver = originalObserver;
  frame.mockRestore();
  cancel.mockRestore();
});
