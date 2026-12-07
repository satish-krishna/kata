#!/usr/bin/env node
// Builds the Kata Workbench desktop app (release profile) from the repository root:
// installs app/ dependencies if missing, stages the release `kata` sidecar, and runs
// `tauri build` (which builds the Angular frontend, compiles the Rust backend, and
// produces platform installers unless --no-bundle is passed).
//
// Usage: node build-workbench.mjs [--no-bundle] [--help]
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = `Usage: node build-workbench.mjs [--no-bundle] [--help]

Build the Kata Workbench desktop app (release profile).

Options:
  --no-bundle  Build the release binary and sidecar without creating installers.
  -h, --help   Show this help message.
`;

export function parseArgs(argv) {
  let noBundle = false;
  let help = false;
  for (const arg of argv) {
    if (arg === '--no-bundle') {
      noBundle = true;
    } else if (arg === '-h' || arg === '--help') {
      help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return { noBundle, help };
}

export function npmCommand(args, platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    return { command: env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', 'npm', ...args] };
  }
  return { command: 'npm', args };
}

export function planBuild({
  repoRoot,
  noBundle = false,
  platform = process.platform,
  hasNodeModules = true,
  isPrerelease = false,
  nodeExecPath = process.execPath,
  env = process.env,
}) {
  const appDir = join(repoRoot, 'app');
  const ext = platform === 'win32' ? '.exe' : '';
  const steps = [];

  if (!hasNodeModules) {
    steps.push({
      label: 'Install frontend dependencies',
      ...npmCommand(['ci'], platform, env),
      cwd: appDir,
    });
  }

  steps.push({
    label: 'Stage release kata sidecar',
    command: nodeExecPath,
    args: [join(appDir, 'scripts', 'stage-sidecar.mjs'), '--release'],
    cwd: repoRoot,
  });

  // On Windows, WiX (MSI) rejects non-numeric pre-release versions (e.g. 4.2.0-rc.1),
  // so limit bundle targets to NSIS just like scripts/build-release.ps1.
  const tauriArgs = ['run', 'tauri', '--', 'build'];
  if (noBundle) {
    tauriArgs.push('--no-bundle');
  } else if (platform === 'win32' && isPrerelease) {
    tauriArgs.push('--bundles', 'nsis');
  }

  steps.push({
    label: noBundle ? 'Build Kata Workbench binary' : 'Build Kata Workbench installers',
    ...npmCommand(tauriArgs, platform, env),
    cwd: appDir,
  });

  const releaseDir = join(repoRoot, 'target', 'release');
  return {
    steps,
    binaryPath: join(releaseDir, `kata-app${ext}`),
    bundleDir: noBundle ? null : join(releaseDir, 'bundle'),
  };
}

function signalExitCode(signal) {
  if (signal === 'SIGINT') return 130;
  if (signal === 'SIGTERM') return 143;
  return 1;
}

function runSteps(steps) {
  for (const step of steps) {
    console.log(`==> ${step.label}`);
    const result = spawnSync(step.command, step.args, {
      cwd: step.cwd,
      stdio: 'inherit',
      shell: false,
    });
    if (result.error) {
      console.error(`could not start ${step.command}: ${result.error.message}`);
      return 1;
    }
    if (result.signal) {
      return signalExitCode(result.signal);
    }
    if (result.status !== 0) {
      console.error(`${step.label} failed (exit ${result.status})`);
      return result.status ?? 1;
    }
  }
  return 0;
}

export function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`error: ${err.message}\n`);
    console.error(USAGE.trimEnd());
    return 1;
  }
  if (opts.help) {
    console.log(USAGE.trimEnd());
    return 0;
  }

  const repoRoot = dirname(fileURLToPath(import.meta.url));
  const appDir = join(repoRoot, 'app');
  const tauriConf = JSON.parse(readFileSync(join(appDir, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const isPrerelease = typeof tauriConf.version === 'string' && tauriConf.version.includes('-');
  const hasNodeModules = existsSync(join(appDir, 'node_modules', '@tauri-apps', 'cli'));

  const plan = planBuild({
    repoRoot,
    noBundle: opts.noBundle,
    hasNodeModules,
    isPrerelease,
  });

  const code = runSteps(plan.steps);
  if (code !== 0) return code;

  console.log('');
  console.log(`Built Kata Workbench binary: ${plan.binaryPath}`);
  if (plan.bundleDir) {
    console.log(`Installers directory:        ${plan.bundleDir}`);
  }
  return 0;
}

export function isMainModule(argv1, moduleUrl, platform = process.platform) {
  if (!argv1) return false;
  const norm = (p) => {
    try {
      return realpathSync(p);
    } catch {
      return resolve(p);
    }
  };
  const a = norm(argv1);
  const b = norm(fileURLToPath(moduleUrl));
  return platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

if (isMainModule(process.argv[1], import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
