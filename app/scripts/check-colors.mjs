// The colour-literal gate (`npm run check:colors`).
//
// Every colour in the Workbench comes from the brand: the bundle's 35 tokens
// arrive as --brand-*, tokens/colors.css derives Kata's tokens from them, and
// everything else references those tokens. A literal anywhere else is a colour
// no brand can change, so it is right for one theme and wrong for the next.
//
// Stylelint's token gate (stylelint.config.mjs) already refuses a literal in
// `color`, `*-color` and `background` in src/**/*.css. This gate closes what it
// cannot see:
//   - every other property in a stylesheet: border, outline, box-shadow, fill,
//     stroke, gradients, and custom properties declared outside the token files;
//   - Tailwind palette classes (`bg-black/10`, `text-red-500`) and arbitrary
//     colour values (`bg-[#fff]`) in templates and TypeScript, including the
//     vendored Helm primitives under libs/ui/;
//   - inline `style="..."` attributes and `[style.color]` bindings with a literal.
//
// Allowed: the token files under src/styles/kata/tokens/ (where brand values
// become tokens), the generated tokens/brand.css, and the keywords transparent,
// currentColor, inherit, initial, unset, none.
//
// Usage: node scripts/check-colors.mjs [root ...]   (default: src libs package)
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Files that may hold colour values: the token layer, generated bindings, tests and fixtures. */
const EXEMPT = [
  /^src\/styles\/kata\/tokens\//,
  /^src\/bindings\//,
  /\.spec\.ts$/,
  /^src\/app\/lib\/(mock|changes-mock|brand-mock)\.ts$/,
];

const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/;
const FN = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const NAMED =
  /\b(?:white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|maroon|navy|teal|olive|lime|aqua|fuchsia|cyan|magenta)\b/i;
const TW_PALETTE =
  /(?<![\w-])(?:[a-z0-9-]+:)*(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|outline|fill|stroke|from|via|to|divide|placeholder|accent|caret|decoration|shadow)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?:\/\d+)?(?![\w-])/;
const TW_ARBITRARY = /(?<![\w-])[a-z-]+-\[(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?|oklch|oklab)\([^\]]*\))\]/;

/** Strip comments, keeping line breaks so line numbers stay right. */
const blank = (s) => s.replace(/[^\n]/g, ' ');
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, blank);
const stripTs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(^|[^:'"`])\/\/[^\n]*/g, (m, p) => p + blank(m.slice(p.length)));
const stripHtml = (s) => s.replace(/<!--[\s\S]*?-->/g, blank);

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** A stylesheet: any declaration value carrying a literal colour. */
export function scanCss(text) {
  const out = [];
  const src = stripCss(text);
  // Declarations: `prop: value` up to `;` or `}`. Selectors never contain `:` followed by a value and `;`.
  const decl = /([-\w]+)\s*:\s*([^;{}]+)(?=[;}])/g;
  for (const m of src.matchAll(decl)) {
    const [, prop, value] = m;
    if (/^(?:font|font-family|src|content|grid-template-areas|unicode-range|font-feature-settings)$/.test(prop)) continue;
    // A url() (an inlined mark, a data URI) is not a colour, and its payload is opaque.
    const v = value.replace(/url\([^)]*\)/g, 'url()');
    const hit = v.match(HEX) ?? v.match(FN) ?? (prop.startsWith('--') || isColorish(prop) ? v.match(NAMED) : null);
    if (hit) out.push({ line: lineOf(src, m.index), found: hit[0].replace(/\($/, '()'), context: `${prop}: ${value.trim()}` });
  }
  return out;
}

/** Properties whose value is (or carries) a colour, where a bare colour name is a literal and not, say, a font. */
function isColorish(prop) {
  return /(?:^|-)(?:color|background|border|outline|shadow|fill|stroke|caret|decoration|columns?-rule|scrollbar-color)/.test(prop);
}

/** A template or TypeScript source: Tailwind palette or arbitrary colours, and literal inline styles. */
export function scanMarkup(text, { ts = false } = {}) {
  const out = [];
  const src = ts ? stripTs(text) : stripHtml(text);
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    const tw = line.match(TW_PALETTE) ?? line.match(TW_ARBITRARY);
    if (tw) out.push({ line: i + 1, found: tw[0], context: line.trim() });
  });
  // style="..." attributes, and [style.x]="'literal'" bindings.
  for (const m of src.matchAll(/\bstyle\s*=\s*"([^"]*)"/g)) {
    for (const f of scanCss(`x{${m[1]}}`)) out.push({ line: lineOf(src, m.index), found: f.found, context: m[0] });
  }
  for (const m of src.matchAll(/\[style\.([-\w]+)\]\s*=\s*"([^"]*)"/g)) {
    const quoted = m[2].match(/'([^']*)'/g)?.join(' ') ?? '';
    const hit = quoted.match(HEX) ?? quoted.match(FN) ?? (isColorish(m[1]) ? quoted.match(NAMED) : null);
    if (hit) out.push({ line: lineOf(src, m.index), found: hit[0], context: m[0] });
  }
  return out;
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

export function scan(roots) {
  const findings = [];
  for (const root of roots) {
    for (const file of walk(join(APP, root))) {
      const rel = relative(APP, file).split(sep).join('/');
      if (EXEMPT.some((re) => re.test(rel))) continue;
      let hits;
      if (rel.endsWith('.css')) hits = scanCss(readFileSync(file, 'utf8'));
      else if (rel.endsWith('.html')) hits = scanMarkup(readFileSync(file, 'utf8'));
      else if (rel.endsWith('.ts')) hits = scanMarkup(readFileSync(file, 'utf8'), { ts: true });
      else continue;
      findings.push(...hits.map((h) => ({ file: rel, ...h })));
    }
  }
  return findings;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const roots = process.argv.slice(2);
  const findings = scan(roots.length ? roots : ['src', 'libs', 'package']);
  if (!findings.length) {
    console.log('Colour gate passed: no colour literal outside src/styles/kata/tokens/.');
    process.exit(0);
  }
  console.log(`Colour gate failed: ${findings.length} colour literal(s) outside the token files.\n`);
  for (const f of findings) console.log(`  ${f.file}:${f.line}  ${f.found}\n      ${f.context.slice(0, 140)}`);
  console.log('\nUse a token instead: the semantic aliases in src/styles/kata/tokens/colors.css (--text-*, --surface-*,');
  console.log('--border-*, --accent*, --success/--warning/--error*, --scrim), or `bg-(--token)` in a Tailwind class.');
  console.log('A colour no brand defines yet belongs in colors.css, derived from a --brand-* token, never at the call site.');
  process.exit(1);
}
