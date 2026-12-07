// Tests for the root Workbench scripts (build-workbench.mjs and start-workbench.mjs).
// Run with: node --test scripts/workbench-scripts.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const buildScript = join(repoRoot, 'build-workbench.mjs');
const startScript = join(repoRoot, 'start-workbench.mjs');

const buildMod = await import(new URL('../build-workbench.mjs', import.meta.url));
const startMod = await import(new URL('../start-workbench.mjs', import.meta.url));

function runCli(script, args, cwd = repoRoot) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
}

// --- build-workbench.mjs ---

test('build parseArgs: defaults and flags', () => {
  assert.deepEqual(buildMod.parseArgs([]), { noBundle: false, help: false });
  assert.deepEqual(buildMod.parseArgs(['--no-bundle']), { noBundle: true, help: false });
  assert.deepEqual(buildMod.parseArgs(['--help']), { noBundle: false, help: true });
  assert.deepEqual(buildMod.parseArgs(['-h']), { noBundle: false, help: true });
});

test('build parseArgs: rejects unknown flags', () => {
  assert.throws(() => buildMod.parseArgs(['--bogus']), /unknown argument/i);
  assert.throws(() => buildMod.parseArgs(['extra']), /unknown argument/i);
});

test('planBuild: full release bundle on Unix when node_modules exists', () => {
  const plan = buildMod.planBuild({
    repoRoot: '/repo',
    noBundle: false,
    platform: 'linux',
    hasNodeModules: true,
    isPrerelease: false,
    nodeExecPath: '/usr/bin/node',
    env: {},
  });

  assert.equal(plan.steps.length, 2);
  assert.equal(plan.steps[0].command, '/usr/bin/node');
  assert.deepEqual(plan.steps[0].args, [join('/repo', 'app', 'scripts', 'stage-sidecar.mjs'), '--release']);
  assert.equal(plan.steps[0].cwd, '/repo');

  assert.equal(plan.steps[1].command, 'npm');
  assert.deepEqual(plan.steps[1].args, ['run', 'tauri', '--', 'build']);
  assert.equal(plan.steps[1].cwd, join('/repo', 'app'));

  assert.equal(plan.binaryPath, join('/repo', 'target', 'release', 'kata-app'));
  assert.equal(plan.bundleDir, join('/repo', 'target', 'release', 'bundle'));
});

test('planBuild: installs dependencies first when node_modules is missing', () => {
  const plan = buildMod.planBuild({
    repoRoot: '/repo',
    noBundle: false,
    platform: 'linux',
    hasNodeModules: false,
    isPrerelease: false,
    nodeExecPath: '/usr/bin/node',
    env: {},
  });

  assert.equal(plan.steps.length, 3);
  assert.equal(plan.steps[0].command, 'npm');
  assert.deepEqual(plan.steps[0].args, ['ci']);
  assert.equal(plan.steps[0].cwd, join('/repo', 'app'));
});

test('planBuild: --no-bundle skips installers and returns null bundleDir', () => {
  const plan = buildMod.planBuild({
    repoRoot: '/repo',
    noBundle: true,
    platform: 'win32',
    hasNodeModules: true,
    isPrerelease: true,
    nodeExecPath: 'C:\\node.exe',
    env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
  });

  assert.equal(plan.steps.length, 2);
  assert.equal(plan.steps[1].command, 'C:\\Windows\\System32\\cmd.exe');
  assert.deepEqual(plan.steps[1].args, ['/d', '/s', '/c', 'npm', 'run', 'tauri', '--', 'build', '--no-bundle']);
  assert.equal(plan.binaryPath, join('/repo', 'target', 'release', 'kata-app.exe'));
  assert.equal(plan.bundleDir, null);
});

test('planBuild: pre-release on Windows limits bundle targets to nsis', () => {
  const plan = buildMod.planBuild({
    repoRoot: '/repo',
    noBundle: false,
    platform: 'win32',
    hasNodeModules: true,
    isPrerelease: true,
    nodeExecPath: 'C:\\node.exe',
    env: { ComSpec: 'cmd.exe' },
  });

  assert.equal(plan.steps[1].command, 'cmd.exe');
  assert.deepEqual(plan.steps[1].args, ['/d', '/s', '/c', 'npm', 'run', 'tauri', '--', 'build', '--bundles', 'nsis']);
  assert.equal(plan.bundleDir, join('/repo', 'target', 'release', 'bundle'));
});

test('build CLI: --help exits 0 and documents --no-bundle', () => {
  const res = runCli(buildScript, ['--help']);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /--no-bundle/);
});

test('build CLI: unknown flag exits non-zero with usage on stderr', () => {
  const res = runCli(buildScript, ['--nope']);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /unknown argument/i);
});

// --- start-workbench.mjs ---

test('start parseArgs: modes and help', () => {
  assert.deepEqual(startMod.parseArgs([]), { mode: 'dev', help: false });
  assert.deepEqual(startMod.parseArgs(['--browser']), { mode: 'browser', help: false });
  assert.deepEqual(startMod.parseArgs(['--release']), { mode: 'release', help: false });
  assert.deepEqual(startMod.parseArgs(['--help']), { mode: 'dev', help: true });
  assert.deepEqual(startMod.parseArgs(['-h']), { mode: 'dev', help: true });
});

test('start parseArgs: rejects conflicting modes and unknown flags', () => {
  assert.throws(() => startMod.parseArgs(['--browser', '--release']), /cannot combine/i);
  assert.throws(() => startMod.parseArgs(['--release', '--browser']), /cannot combine/i);
  assert.throws(() => startMod.parseArgs(['--wat']), /unknown argument/i);
});

test('planStart: default dev mode runs npm run tauri:dev', () => {
  const plan = startMod.planStart({
    repoRoot: '/repo',
    mode: 'dev',
    platform: 'linux',
    hasNodeModules: true,
    hasReleaseBinary: false,
    hasReleaseSidecar: false,
    env: {},
  });

  assert.equal(plan.steps.length, 1);
  assert.equal(plan.steps[0].command, 'npm');
  assert.deepEqual(plan.steps[0].args, ['run', 'tauri:dev']);
  assert.equal(plan.steps[0].cwd, join('/repo', 'app'));
});

test('planStart: dev mode installs deps first when node_modules is missing', () => {
  const plan = startMod.planStart({
    repoRoot: '/repo',
    mode: 'dev',
    platform: 'win32',
    hasNodeModules: false,
    hasReleaseBinary: false,
    hasReleaseSidecar: false,
    env: { ComSpec: 'cmd.exe' },
  });

  assert.equal(plan.steps.length, 2);
  assert.deepEqual(plan.steps[0].args, ['/d', '/s', '/c', 'npm', 'ci']);
  assert.deepEqual(plan.steps[1].args, ['/d', '/s', '/c', 'npm', 'run', 'tauri:dev']);
});

test('planStart: --browser mode runs npm start', () => {
  const plan = startMod.planStart({
    repoRoot: '/repo',
    mode: 'browser',
    platform: 'linux',
    hasNodeModules: true,
    hasReleaseBinary: false,
    hasReleaseSidecar: false,
    env: {},
  });

  assert.equal(plan.steps.length, 1);
  assert.equal(plan.steps[0].command, 'npm');
  assert.deepEqual(plan.steps[0].args, ['start']);
  assert.equal(plan.steps[0].cwd, join('/repo', 'app'));
});

test('planStart: --release launches built binary directly without node_modules', () => {
  const plan = startMod.planStart({
    repoRoot: '/repo',
    mode: 'release',
    platform: 'win32',
    hasNodeModules: false,
    hasReleaseBinary: true,
    hasReleaseSidecar: true,
    env: {},
  });

  assert.equal(plan.steps.length, 1);
  assert.equal(plan.steps[0].command, join('/repo', 'target', 'release', 'kata-app.exe'));
  assert.deepEqual(plan.steps[0].args, []);
  assert.equal(plan.steps[0].cwd, '/repo');
});

test('planStart: --release fails clearly when binary or sidecar is missing', () => {
  assert.throws(
    () =>
      startMod.planStart({
        repoRoot: '/repo',
        mode: 'release',
        platform: 'linux',
        hasNodeModules: false,
        hasReleaseBinary: false,
        hasReleaseSidecar: false,
        env: {},
      }),
    /build-workbench\.mjs --no-bundle/,
  );

  assert.throws(
    () =>
      startMod.planStart({
        repoRoot: '/repo',
        mode: 'release',
        platform: 'linux',
        hasNodeModules: false,
        hasReleaseBinary: true,
        hasReleaseSidecar: false,
        env: {},
      }),
    /sidecar.*build-workbench\.mjs --no-bundle/i,
  );
});

test('start CLI: --help exits 0 and documents --browser and --release', () => {
  const res = runCli(startScript, ['--help']);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /--browser/);
  assert.match(res.stdout, /--release/);
});

test('start CLI: --help works when invoked from a subdirectory', () => {
  const res = runCli(startScript, ['--help'], join(repoRoot, 'app'));
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /start-workbench\.mjs/);
});

test('start CLI: conflicting flags exit non-zero', () => {
  const res = runCli(startScript, ['--browser', '--release']);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /cannot combine/i);
});

test('start CLI: --release fails cleanly when binary has not been built', () => {
  const res = runCli(startScript, ['--release']);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /build-workbench\.mjs --no-bundle/);
});

test('isMainModule: matches case-insensitively on win32 and returns false for other scripts', () => {
  const url = new URL('../build-workbench.mjs', import.meta.url).href;
  assert.equal(buildMod.isMainModule(buildScript, url), true);
  assert.equal(buildMod.isMainModule(buildScript.toUpperCase(), url, 'win32'), true);
  assert.equal(buildMod.isMainModule(startScript, url), false);
  assert.equal(buildMod.isMainModule(undefined, url), false);
  assert.equal(startMod.isMainModule(startScript, new URL('../start-workbench.mjs', import.meta.url).href), true);
});
