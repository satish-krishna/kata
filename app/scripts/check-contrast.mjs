// The contrast gate (`npm run check:contrast`).
//
// Renders every route under every brand and theme and asks axe-core's
// `color-contrast` rule about the text it actually painted. A static lint sees
// literals; it cannot see that a token was paired with the wrong surface. That is
// how Harbor's light theme shipped a dark run name on a dark toolbar: every value
// was a token, and every token was right, for some other surface. The only place
// the pairing exists is the rendered page, so that is where this looks.
//
// Brands: the built-in one (tokens/brand.css) and every bundle under
// src-tauri/tests/brands/, whose 35 colours are injected the way brand.rs
// renders them. Each brand is checked in its light and its dark theme.
//
// Usage:
//   node scripts/check-contrast.mjs                 # serves dist/ (run `npm run build` first)
//   node scripts/check-contrast.mjs --origin http://localhost:1420
//   node scripts/check-contrast.mjs --only harbor-light --route library
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveStatic, launchChromium } from '../harness/playwright/serve-and-visit.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..');
const DIST = join(ROOT, 'dist', 'angular-jig', 'browser');
const BRANDS_DIR = join(ROOT, 'src-tauri', 'tests', 'brands');
const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

const ROUTES = [
  '',
  '?demo=run',
  'library',
  'mode',
  'changes?folder=/work/empty',
  'changes?folder=/work/shop&change=shop/greet-by-name',
];

const args = process.argv.slice(2);
const flag = (name) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
const origin = flag('origin')[0];
const only = flag('only');
const routes = flag('route').length ? flag('route') : ROUTES;

/** The stylesheet brand.rs renders from a bundle, colours only (fonts and mark do not change contrast). */
function bundleCss(file) {
  const b = JSON.parse(readFileSync(file, 'utf8'));
  const vars = (t) => Object.entries(t).map(([k, v]) => `--brand-${k}: ${v};`).join(' ');
  return `:root { ${vars(b.themes.light)} } :root.dark { ${vars(b.themes.dark)} }`;
}

const brands = [{ name: 'kata', css: '' }];
for (const dir of existsSync(BRANDS_DIR) ? readdirSync(BRANDS_DIR) : []) {
  const file = join(BRANDS_DIR, dir, 'brand.json');
  if (!existsSync(file)) continue;
  const name = JSON.parse(readFileSync(file, 'utf8')).product?.shortName?.toLowerCase() ?? dir;
  brands.push({ name, css: bundleCss(file) });
}
const variants = brands
  .flatMap((b) => ['light', 'dark'].map((theme) => ({ ...b, theme, id: `${b.name}-${theme}` })))
  .filter((v) => !only.length || only.includes(v.id));

async function check(browser, base, variant, route) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  const page = await context.newPage();
  try {
    await page.goto(`${base}/${route}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(route.includes('demo=run') ? 2500 : 500);
    if (variant.css) await page.addStyleTag({ content: variant.css });
    await page.evaluate((t) => document.documentElement.classList.toggle('dark', t === 'dark'), variant.theme);
    await page.addScriptTag({ content: AXE });
    await page.waitForTimeout(150);
    const result = await page.evaluate(async () =>
      (await axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] }, resultTypes: ['violations'] })).violations,
    );
    return result.flatMap((v) =>
      v.nodes.map((n) => ({
        route,
        target: n.target.join(' '),
        html: n.html.replace(/\s+/g, ' ').slice(0, 90),
        detail: (n.any[0]?.message ?? n.failureSummary ?? '').replace(/\s*Expected.*$/s, ''),
      })),
    );
  } finally {
    await context.close();
  }
}

const server = origin ? null : await serveStatic(DIST);
const base = origin ?? server.origin;
const browser = await launchChromium();
let total = 0;
try {
  for (const variant of variants) {
    const failures = [];
    for (const route of routes) failures.push(...(await check(browser, base, variant, route)));
    total += failures.length;
    console.log(`${failures.length ? 'FAIL' : 'ok  '} ${variant.id}: ${failures.length} element(s) under 4.5:1 (3:1 large)`);
    for (const f of failures) console.log(`       /${f.route}  ${f.target}\n         ${f.html}\n         ${f.detail}`);
  }
} finally {
  await browser.close();
  await server?.close?.();
}
if (total) {
  console.log(`\nContrast gate failed: ${total} element(s). Pair each text token with the surface it sits on;`);
  console.log('inside the window chrome that means the chrome scope in tokens/colors.css, not the page tokens.');
  process.exit(1);
}
console.log('\nContrast gate passed.');
