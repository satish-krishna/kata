// Desktop-only responsive gate. Kata is a desktop app (laptop to ultrawide, no mobile breakpoints), so jig's 375/768/1280 check is
// narrowed to 1280/1600, the window's 1280 minimum being the narrowest. Builds, serves dist/angular-jig/browser statically, and
// asserts that no route scrolls the page horizontally or clips content at either width.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertResponsive } from '../harness/gate/check-responsive.mjs';
import { serveStatic } from '../harness/playwright/serve-and-visit.mjs';
import { formatCorrectiveMessage } from '../harness/gate/responsive-guidance.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist', 'angular-jig', 'browser');
const BREAKPOINTS = [1280, 1600];
const ROUTES = [
  { route: '', anchorSelector: 'app-workbench' },
  { route: 'library', anchorSelector: 'app-library' },
  { route: 'changes?folder=/work/empty', anchorSelector: 'kata-changes-screen' },
  { route: 'changes?folder=/work/shop&change=shop/greet-by-name', anchorSelector: 'kata-changes-screen' },
];

let failed = false;
// The desktop window opens wide enough for the toolbar and cannot be dragged narrower than the width the toolbar was measured at.
{
  const win = JSON.parse(readFileSync(join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8')).app.windows[0];
  const problems = [];
  if (!(win.width >= 1280)) problems.push(`width is ${win.width}, not at least 1280`);
  if (!(win.height >= 800)) problems.push(`height is ${win.height}, not at least 800`);
  if (win.minWidth !== 1280) problems.push(`minWidth is ${win.minWidth}, not 1280`);
  if (win.minHeight !== 800) problems.push(`minHeight is ${win.minHeight}, not 800`);
  if (problems.length) {
    process.stderr.write(`tauri.conf.json window: ${problems.join('; ')}\n`);
    failed = true;
  }
}
execFileSync('npm run build', { cwd: ROOT, stdio: 'inherit', shell: true });
const srv = await serveStatic(DIST, { spaFallback: true });
try {
  for (const { route, anchorSelector } of ROUTES) {
    const { failures } = await assertResponsive({ origin: srv.origin, route, breakpoints: BREAKPOINTS, anchorSelector });
    if (failures.length) {
      process.stderr.write(`route "/${route}":\n${formatCorrectiveMessage(failures)}\n`);
      failed = true;
    }
  }
} finally {
  await srv.close();
}
if (failed) process.exit(1);
process.stdout.write(`responsive check passed at ${BREAKPOINTS.join(', ')}\n`);
