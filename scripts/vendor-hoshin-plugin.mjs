// Copies the hoshin plugin into vendor/hoshin/. That copy is the hoshin Kata ships: kata-core embeds it at build
// time (crates/kata-core/build.rs) and loads it into every run, and the tests run its checks, so neither the tests
// nor CI ever need the plugin repository. After a refresh, regenerate the CLI's golden event streams, since every
// run's run.given lists hoshin's skills: UPDATE_GOLDEN=1 cargo test -p kata-cli --test cli_it golden
//
// Source: ../hoshin, or the folder named by KATA_HOSHIN_PLUGIN. Copies what the plugin ships: its manifest
// (.claude-plugin/plugin.json), skills/, tools/ without its development files (node_modules, test/, scripts/,
// package.json, package-lock.json, tsconfig.json, coverage/), README.md and LICENSE when present. Line endings are
// normalized to LF, because this repository is checked out with LF everywhere (.gitattributes).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const plugin = resolve(process.env.KATA_HOSHIN_PLUGIN ?? join(repo, '..', 'hoshin'));
const target = join(repo, 'vendor', 'hoshin');
const leftInTools = new Set(['node_modules', 'test', 'scripts', 'package.json', 'package-lock.json', 'tsconfig.json', 'coverage']);

if (!existsSync(join(plugin, 'tools', 'check-spec.ts')) || !existsSync(join(plugin, 'skills'))) {
  console.error(`no hoshin plugin at ${plugin}; set KATA_HOSHIN_PLUGIN to the plugin folder`);
  process.exit(1);
}
const manifestText = readFileSync(join(plugin, '.claude-plugin', 'plugin.json'), 'utf8');
const manifest = JSON.parse(manifestText);
if (manifest.name !== 'hoshin' || typeof manifest.version !== 'string') {
  console.error(`${plugin}/.claude-plugin/plugin.json is not hoshin's or has no version`);
  process.exit(1);
}

const text = /\.(ts|mts|mjs|js|json|md|txt|yml|yaml|sh)$|(^|[\\/])LICENSE$/;
function copyNormalized(from, to, skip = new Set()) {
  if (statSync(from).isDirectory()) {
    mkdirSync(to, { recursive: true });
    for (const name of readdirSync(from)) {
      if (skip.has(name)) continue;
      copyNormalized(join(from, name), join(to, name));
    }
    return;
  }
  const bytes = readFileSync(from);
  writeFileSync(to, text.test(from) ? bytes.toString('utf8').replace(/\r\n/g, '\n') : bytes);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(join(target, '.claude-plugin'), { recursive: true });
copyNormalized(join(plugin, '.claude-plugin', 'plugin.json'), join(target, '.claude-plugin', 'plugin.json'));
copyNormalized(join(plugin, 'skills'), join(target, 'skills'));
copyNormalized(join(plugin, 'tools'), join(target, 'tools'), leftInTools);
for (const file of ['README.md', 'LICENSE']) {
  if (existsSync(join(plugin, file))) copyNormalized(join(plugin, file), join(target, file));
}
console.log(`vendored hoshin ${manifest.version} from ${plugin} into ${target}`);
