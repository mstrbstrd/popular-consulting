import fs from 'fs';
import path from 'path';

const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
const strip = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
const shared = strip(read('LiquidGlass.css'));
const login = strip(read('LoginLiquidGlass.css'));
const layout = strip(read('LoginSection.css'));
const authPage = read('AuthPage.js');
const rule = selector => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = login.match(new RegExp(`(?:^|\\})\\s*${escaped} \\{([^}]*)\\}`));
  if (!match) throw new Error(`Missing rule: ${selector}`);
  return match[1];
};

describe('Login liquid glass', () => {
  test('the embedded login shares the workspace glass tokens and loads its glass last', () => {
    expect(shared).toMatch(/\.metabloom-companion, \.auth-page--embedded\) \{\s*--lg-clear-fill:/);
    expect(shared).toMatch(/:where\(\[data-theme='dark'\]\) :is\([^)]*\.auth-page--embedded\) \{/);
    const order = ["import './AuthPage.css';", "import './LoginSection.css';", "import './LiquidGlass.css';", "import './LoginLiquidGlass.css';"]
      .map(line => authPage.indexOf(line));
    order.forEach(index => expect(index).toBeGreaterThan(-1));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  test('every rule is scoped to the embedded login', () => {
    const selectors = login.replace(/@[^{]+\{/g, '').match(/[^{}]+(?=\{)/g)
      .flatMap(group => group.split(/,(?![^()]*\))/)).map(selector => selector.trim()).filter(Boolean);
    selectors.forEach(selector => expect(selector).toMatch(/^\.auth-page\.auth-page--embedded /));
  });

  test('glass is unfrosted: the shell section is a backdrop root, so no backdrop filter or lens', () => {
    expect(login).not.toMatch(/backdrop-filter: (?!none)/);
    expect(login).not.toMatch(/--lg-refraction/);
    expect(authPage).not.toMatch(/LiquidGlass\(|liquidGlassRefraction/);
    expect(layout).not.toMatch(/backdrop-filter|box-shadow|background: linear-gradient/);
  });

  test('the card is a menu-strength reading pane with the glass rim and no painted ring', () => {
    const card = rule('.auth-page.auth-page--embedded .auth-card');
    expect(card).toContain('background: var(--lg-menu-fill);');
    expect(card).toContain('box-shadow: var(--lg-specular), var(--lg-shadow);');
    expect(card).not.toMatch(/spectral/);
  });

  test('actions are clear-glass capsules with a spectral ring and no hover lift', () => {
    const control = rule('.auth-page.auth-page--embedded :is(.auth-primary, .auth-notice button)');
    expect(control).toContain('background: var(--lg-clear-fill);');
    expect(control).toContain('text-shadow: var(--lg-text-halo);');
    expect(control).toContain('border-radius: 999px;');
    expect(control).toContain('transform: none;');
    expect(login).not.toMatch(/translate/);
    expect(rule('.auth-page.auth-page--embedded .auth-primary::before')).toContain('var(--aetheris-spectral)');
  });

  test('content inside the card is a lens', () => {
    expect(rule('.auth-page.auth-page--embedded .auth-notice')).toContain('background: var(--lg-lens-hover);');
    expect(rule('.auth-page.auth-page--embedded .auth-back')).toContain('box-shadow: var(--lg-lens-edge);');
  });

  test('forced colours fall back to system colours', () => {
    expect(login).toMatch(/@media \(forced-colors: active\)[\s\S]*Canvas/);
  });
});
