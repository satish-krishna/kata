// Copies the hoshin 2.x plugin's checks into crates/kata-sdlc/tests/hoshin-plugin/, laid out as a plugin folder
// (.claude-plugin/plugin.json and tools/), so Kata's tests run a pinned copy and never the plugin repository. The
// running Workbench never uses this copy; it runs the installed plugin's checks.
//
// Source: ../hoshin, or the folder named by KATA_HOSHIN_PLUGIN. Copies tools/ without its development files
// (node_modules, test/, scripts/, package.json, package-lock.json, tsconfig.json, coverage/). Line endings are
// normalized to LF, because this repository is checked out with LF everywhere (.gitattributes).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const plugin = resolve(process.env.KATA_HOSHIN_PLUGIN ?? join(repo, '..', 'hoshin'));
const source = join(plugin, 'tools');
const target = join(repo, 'crates', 'kata-sdlc', 'tests', 'hoshin-plugin');
const left = new Set(['node_modules', 'test', 'scripts', 'package.json', 'package-lock.json', 'tsconfig.json', 'coverage']);

if (!existsSync(join(source, 'check-spec.ts'))) {
  console.error(`no hoshin 2.x checks at ${source}; set KATA_HOSHIN_PLUGIN to the plugin folder`);
  process.exit(1);
}
const manifestText = readFileSync(join(plugin, '.claude-plugin', 'plugin.json'), 'utf8');
const manifest = JSON.parse(manifestText);
if (typeof manifest.version !== 'string') {
  console.error(`${plugin}/.claude-plugin/plugin.json has no version`);
  process.exit(1);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(join(target, '.claude-plugin'), { recursive: true });
writeFileSync(join(target, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: manifest.name, version: manifest.version }, null, 2) + '\n');

const text = /\.(ts|mts|mjs|js|json|md|txt|yml|yaml|sh)$/;
function copyNormalized(from, to) {
  if (statSync(from).isDirectory()) {
    mkdirSync(to, { recursive: true });
    for (const name of readdirSync(from)) {
      if (from === source && left.has(name)) continue;
      copyNormalized(join(from, name), join(to, name));
    }
    return;
  }
  const bytes = readFileSync(from);
  writeFileSync(to, text.test(from) ? bytes.toString('utf8').replace(/\r\n/g, '\n') : bytes);
}
copyNormalized(source, join(target, 'tools'));
console.log(`vendored hoshin ${manifest.version} checks from ${source}`);
