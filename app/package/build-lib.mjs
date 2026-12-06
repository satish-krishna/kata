#!/usr/bin/env node
/**
 * Builds `@satish-krishna/kata-runner`, the run screens as an Angular Package Format library, into
 * `dist/kata-runner-pkg`, the same way Shokunin builds `@satish-krishna/shokunin-studio`:
 *
 * 1. Stage `src/`, `libs/ui/` and the entry in `.tmp-runner-pkg/`, and rewrite the app's path aliases
 *    (`@spartan-ng/helm/*`, `@bindings/*`) to relative imports, so ng-packagr bundles the vendored Helm
 *    primitives and the generated bindings rather than leaving imports the host cannot resolve.
 * 2. Rename Kata's accent tokens to `--kr-accent*`: spartan's `--accent` is a hover surface, and the host owns it.
 * 3. Run ng-packagr (partial compilation, FESM2022).
 * 4. Write `styles.css`: Kata's sizes and type roles, the colours mapped to the host's tokens (`package/theme.css`),
 *    then the component classes the run screens use (`components.css`, `workbench.css`).
 * 5. Check the output: no alias left, and none of the Workbench's own screens bundled in.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(HERE, '..');
const STAGE_DIR = join(APP_ROOT, '.tmp-runner-pkg');
const OUT_DIR = join(APP_ROOT, 'dist', 'kata-runner-pkg');
const KATA_STYLES = join(APP_ROOT, 'src', 'styles', 'kata');

/** Kata's accent family, and nothing else that starts with `--accent` (spartan's `--accent-foreground` stays). */
const ACCENT = /--accent(?=(?:-(?:hover|press|text|subtle|border))?(?![a-z0-9-]))/g;

function walkFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

function toRelativeImport(fromDir, targetAbs) {
  let rel = relative(fromDir, targetAbs).replaceAll('\\', '/');
  if (!rel.startsWith('.')) rel = `./${rel}`;
  return rel.replace(/\.ts$/, '');
}

function rewriteStagedSources(stageRoot) {
  const helm = new Map();
  for (const entry of readdirSync(join(stageRoot, 'libs', 'ui'))) {
    const index = join(stageRoot, 'libs', 'ui', entry, 'src', 'index.ts');
    if (existsSync(index)) helm.set(`@spartan-ng/helm/${entry}`, index);
  }
  const bindings = join(stageRoot, 'src', 'bindings');
  const importRe = /((?:from|import)\s*\(?\s*['"])(@spartan-ng\/helm\/[a-z0-9-]+|@bindings\/[A-Za-z0-9_-]+)(['"])/g;
  const files = [...walkFiles(join(stageRoot, 'src')), ...walkFiles(join(stageRoot, 'libs'))].filter(
    (f) => (f.endsWith('.ts') && !f.endsWith('.spec.ts')) || f.endsWith('.html'),
  );
  for (const file of files) {
    const original = readFileSync(file, 'utf8');
    let text = original.replace(ACCENT, '--kr-accent');
    if (file.endsWith('.ts')) {
      text = text.replace(importRe, (match, pre, spec, post) => {
        const target = spec.startsWith('@bindings/') ? join(bindings, `${spec.slice('@bindings/'.length)}.ts`) : helm.get(spec);
        return target ? `${pre}${toRelativeImport(dirname(file), target)}${post}` : match;
      });
    }
    if (text !== original) writeFileSync(file, text, 'utf8');
  }
}

/** The custom properties a CSS file declares, in order, with their values. */
function declarations(css) {
  const out = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out.push([m[1], m[2].trim()]);
  return out;
}

/** Tailwind's own theme names: a Kata token of the same name stays inside the run screens, never on the host's :root. */
function tailwindThemeNames() {
  const css = readFileSync(join(APP_ROOT, 'node_modules', 'tailwindcss', 'theme.css'), 'utf8');
  return new Set(declarations(css).map(([name]) => name));
}

function buildStyles() {
  const tailwind = tailwindThemeNames();
  const tokens = [...declarations(readFileSync(join(KATA_STYLES, 'tokens', 'typography.css'), 'utf8')), ...declarations(readFileSync(join(KATA_STYLES, 'tokens', 'spacing.css'), 'utf8'))]
    // The host's fonts are its brand; Kata's families never leave the Workbench.
    .filter(([name]) => !['--font-sans', '--font-mono', '--font-seal'].includes(name))
    .map(([name, value]) => [name, value.replace(ACCENT, '--kr-accent')])
    // The corner radii are part of the theme: a host overrides one through --kr-radius-<step>.
    .map(([name, value]) => (name.startsWith('--radius-') ? [name, `var(--kr-${name.slice(2)}, ${value})`] : [name, value]));
  const shared = tokens.filter(([name]) => !tailwind.has(name));
  const scoped = tokens.filter(([name]) => tailwind.has(name));
  const block = (selector, list) => `${selector} {\n${list.map(([n, v]) => `  ${n}: ${v};`).join('\n')}\n}\n`;
  const classes = ['components.css', 'workbench.css']
    .map((f) => readFileSync(join(KATA_STYLES, f), 'utf8').replace(ACCENT, '--kr-accent'))
    .join('\n');
  return [
    '/* @satish-krishna/kata-runner. Generated by package/build-lib.mjs from app/src/styles/kata and package/theme.css. */',
    '/* Kata sizes, type roles and motion. A name Tailwind also defines stays inside the run screens. */',
    block(':root', shared),
    block('kata-runner-screen', scoped),
    readFileSync(join(HERE, 'theme.css'), 'utf8'),
    '/* Kata component classes (.k-*) and pane layout (.wb-*). */',
    classes,
  ].join('\n');
}

function verify() {
  for (const rel of ['package.json', 'styles.css', 'README.md', 'fesm2022/satish-krishna-kata-runner.mjs']) {
    if (!existsSync(join(OUT_DIR, rel))) throw new Error(`Expected package output missing: ${rel}`);
  }
  const problems = [];
  for (const file of walkFiles(OUT_DIR).filter((f) => f.endsWith('.mjs') || f.endsWith('.d.ts'))) {
    const text = readFileSync(file, 'utf8');
    if (text.includes('@spartan-ng/helm/') || text.includes('@bindings/')) problems.push(`${relative(OUT_DIR, file)}: an alias was left unresolved`);
    // The run screens never need the Workbench's transport, stores or AI-SDLC screens.
    const leak = /\bclass (KataTransport|SdlcRunner|RunStore|BuildPageViewModel|WorkbenchViewModel)\b/.exec(text);
    if (leak) problems.push(`${relative(OUT_DIR, file)}: bundles ${leak[1]}`);
  }
  if (problems.length > 0) throw new Error(`The package output is wrong:\n  ${problems.join('\n  ')}`);
}

function main() {
  rmSync(STAGE_DIR, { recursive: true, force: true });
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(STAGE_DIR, { recursive: true });
  try {
    cpSync(join(APP_ROOT, 'src'), join(STAGE_DIR, 'src'), { recursive: true });
    cpSync(join(APP_ROOT, 'libs'), join(STAGE_DIR, 'libs'), { recursive: true });
    cpSync(HERE, join(STAGE_DIR, 'package'), { recursive: true });
    cpSync(join(APP_ROOT, 'runner-package-entry.ts'), join(STAGE_DIR, 'runner-package-entry.ts'));
    cpSync(join(APP_ROOT, 'tsconfig.json'), join(STAGE_DIR, 'tsconfig.json'));
    cpSync(join(APP_ROOT, 'tsconfig.lib.json'), join(STAGE_DIR, 'tsconfig.lib.json'));

    const tsconfigPath = join(STAGE_DIR, 'tsconfig.json');
    const tsconfig = JSON.parse(readFileSync(tsconfigPath, 'utf8'));
    delete tsconfig.compilerOptions.paths;
    writeFileSync(tsconfigPath, JSON.stringify(tsconfig, null, 2), 'utf8');

    const ngPackagePath = join(STAGE_DIR, 'package', 'ng-package.json');
    const ngPackage = JSON.parse(readFileSync(ngPackagePath, 'utf8'));
    ngPackage.$schema = '../../node_modules/ng-packagr/ng-package.schema.json';
    ngPackage.dest = '../../dist/kata-runner-pkg';
    writeFileSync(ngPackagePath, JSON.stringify(ngPackage, null, 2), 'utf8');

    rewriteStagedSources(STAGE_DIR);

    const bin = join(APP_ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'ng-packagr.cmd' : 'ng-packagr');
    execFileSync(bin, ['-p', ngPackagePath, '-c', join(STAGE_DIR, 'tsconfig.lib.json')], {
      cwd: APP_ROOT,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    writeFileSync(join(OUT_DIR, 'styles.css'), buildStyles(), 'utf8');
    verify();
    console.log('\n@satish-krishna/kata-runner built and verified in dist/kata-runner-pkg');
  } finally {
    rmSync(STAGE_DIR, { recursive: true, force: true });
  }
}

main();
