import fs from 'fs';
import path from 'path';

const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
const page = read('HomePage.js');
const css = read('HomePage.css');

describe('Home layout and feature art', () => {
  test('Orb is the first tool, followed by the creative tools, then business', () => {
    const order = [...page.matchAll(/\{ id: '(\w+)', title:/g)].map(match => match[1]);
    expect(order).toEqual(['orb', 'popcan', 'dither', 'invoice']);
  });

  test('the tools sit in an even 2x2 grid', () => {
    expect(css).toMatch(/\.home-tool \{ grid-column: span 6; min-height: 300px; \}/);
    expect(css).not.toMatch(/grid-row: span 2|grid-column: span (5|7|12)/);
  });

  test('each card has one action: no duplicate arrow button', () => {
    expect(page).not.toContain('home-tool-arrow');
    expect(page).toContain('className="home-tool-action"');
  });

  test('every illustration is decorative SVG in the shared spectral palette', () => {
    ['home-art--orb', 'home-art--popcan', 'home-art--dither', 'home-art--invoice']
      .forEach(name => expect(page).toContain(`className="home-art ${name}"`));
    expect(page).toContain("const SPECTRUM = [['#00d9ef', 0], ['#8b6cff', 0.38], ['#ff65c9', 0.7], ['#ffc94a', 1]];");
    expect(page).toContain('<div className="home-tool-art" aria-hidden="true">');
    // The Orb mark is faceless, like the live Metabloom: no eyes or mouth painted on.
    const orb = page.slice(page.indexOf("if (kind === 'orb')"), page.indexOf("if (kind === 'popcan')"));
    expect(orb).not.toMatch(/eye|mouth|face/i);
  });

  test('the Canvas card has no icon: hovering or focusing it draws a stroke of the studio brush', () => {
    const preview = page.slice(page.indexOf('function CanvasStrokePreview'), page.indexOf('function ToolArtwork'));
    expect(page).toContain("if (kind === 'popcan') return <CanvasStrokePreview />;");
    // The stroke is a self-drawing mask over the engine's own sand pigment.
    expect(preview).toContain('pathLength="1"');
    expect(preview).toContain("import('./popcan/popcanEngine')");
    expect(preview).toMatch(/paintPigment\(520, 400, DEFAULT_INK/);
    expect(read('popcan/popcanEngine.js')).toContain('export function pigment(');
    // Hidden at rest, drawn on hover and keyboard focus, already drawn on touch,
    // and shown without the motion under reduced motion.
    expect(css).toMatch(/\.home-art--popcan \.home-art-stroke \{\s*stroke-dasharray: 1 2; stroke-dashoffset: 1\.05;/);
    expect(css).toMatch(/\.home-tool--popcan:is\(:hover, :focus-visible\) \.home-art--popcan \.home-art-stroke \{\s*stroke-dashoffset: 0;/);
    expect(css).toMatch(/@media \(hover: none\) \{\s*\.home-art--popcan \.home-art-stroke \{ stroke-dashoffset: 0; transition: none; \}/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*\.home-art--popcan \.home-art-stroke,[^}]*\{ transition: none; \}/);
  });

  test('Popcan is labelled Canvas everywhere outside its own page', () => {
    expect(page).toContain("{ id: 'popcan', title: 'Canvas',");
    expect(read('WorkspaceMenu.js')).toContain("{ label: 'Canvas', href: '/popcan' }");
    const copy = fs.readFileSync(path.join(__dirname, '../content/siteCopy.js'), 'utf8');
    expect(copy).not.toMatch(/label: "Popcan"/);
    // Canvas is a workspace tool: only the engineering menu links it from site copy.
    expect(copy.match(/label: "Canvas", href: "\/popcan"/g)).toHaveLength(1);
  });

  test('the Orb card hosts the real Metabloom field, with the drawing as fallback', () => {
    expect(page).toContain('<HomeOrbField active={entry === \'open\'} isDark={isDark} fallback={<ToolArtwork kind="orb" />} />');
    const field = read('HomeOrbField.js');
    // Same renderer and avatar mode as /orb, lazily loaded, one localized context.
    expect(field).toContain("import('./CreatorOSFieldCanvas')");
    expect(field).toMatch(/metabloomAvatarEnabled\s+mode=\{0\}/);
    expect(field).toContain('paused={!active || !visible}');
    expect(field).toContain('hasHardwareWebGL && !isMobileTier');
    // Ambient only: it floats in its card and never takes pointer input.
    expect(field).toContain('pointerReactive={false}');
    expect(read('HomeOrbField.css')).not.toMatch(/pointer-events: auto/);
    expect(field).not.toMatch(/ManagedDitherBackground|BlackHoleCanvas|getContext/);
  });
});
