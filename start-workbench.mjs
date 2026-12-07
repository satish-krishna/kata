#!/usr/bin/env node
// Starts the Kata Workbench from the repository root.
//
// Modes:
//   (default)   Stage the debug `kata` sidecar and launch the Tauri desktop app in dev mode.
//   --browser   Serve the Angular frontend on http://localhost:1420 with the mock transport.
//   --release   Launch the previously built release binary (target/release/kata-app[.exe]).
//
// Usage: node start-workbench.mjs [--browser | --release] [--help]
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = `Usage: node start-workbench.mjs [--browser | --release] [--help]

Start the Kata Workbench.

Modes:
  (default)   Stage the debug kata sidecar and launch the Tauri desktop app (dev mode).
  --browser   Serve the frontend at http://localhost:1420 using the mock transport.
  --release   Launch the built release binary (run build-workbench.mjs first).

Options:
  -h, --help  Show this help message.
`;

export function parseArgs(argv) {
  let mode = null;
  let help = false;
  for (const arg of argv) {
    if (arg === '--browser') {
      if (mode && mode !== 'browser') {
        throw new Error('cannot combine --browser and --release');
      }
      mode = 'browser';
    } else if (arg === '--release') {
      if (mode && mode !== 'release') {
        throw new Error('cannot combine --browser and --release');
      }
      mode = 'release';
    } else if (arg === '-h' || arg === '--help') {
      help = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return { mode: mode ?? 'dev', help };
}

export function npmCommand(args, platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    return { command: env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', 'npm', ...args] };
  }
  return { command: 'npm', args };
}

export function planStart({
  repoRoot,
  mode = 'dev',
  platform = process.platform,
  hasNodeModules = true,
  hasReleaseBinary = false,
  hasReleaseSidecar = false,
  env = process.env,
}) {
  const ext = platform === 'win32' ? '.exe' : '';

  if (mode === 'release') {
    const releaseDir = join(repoRoot, 'target', 'release');
    const binaryPath = join(releaseDir, `kata-app${ext}`);
    const sidecarPath = join(releaseDir, `kata${ext}`);
    if (!hasReleaseBinary) {
      throw new Error(
        `release binary not found at ${binaryPath}; build it first with: node build-workbench.mjs --no-bundle`,
      );
    }
    if (!hasReleaseSidecar) {
      throw new Error(
        `release kata sidecar not found at ${sidecarPath}; build it first with: node build-workbench.mjs --no-bundle`,
      );
    }
    return {
      steps: [
        {
          label: 'Start Kata Workbench (release)',
          command: binaryPath,
          args: [],
          cwd: repoRoot,
        },
      ],
    };
  }

  const appDir = join(repoRoot, 'app');
  const steps = [];

  if (!hasNodeModules) {
    steps.push({
      label: 'Install frontend dependencies',
      ...npmCommand(['ci'], platform, env),
      cwd: appDir,
    });
  }

  if (mode === 'browser') {
    steps.push({
      label: 'Start Kata Workbench (browser mock)',
      ...npmCommand(['start'], platform, env),
      cwd: appDir,
    });
  } else {
    steps.push({
      label: 'Start Kata Workbench (Tauri dev)',
      ...npmCommand(['run', 'tauri:dev'], platform, env),
      cwd: appDir,
    });
  }

  return { steps };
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
  const ext = process.platform === 'win32' ? '.exe' : '';
  const releaseDir = join(repoRoot, 'target', 'release');

  const requiredCli =
    opts.mode === 'browser'
      ? join(appDir, 'node_modules', '@angular', 'cli')
      : join(appDir, 'node_modules', '@tauri-apps', 'cli');

  let plan;
  try {
    plan = planStart({
      repoRoot,
      mode: opts.mode,
      hasNodeModules: existsSync(requiredCli),
      hasReleaseBinary: existsSync(join(releaseDir, `kata-app${ext}`)),
      hasReleaseSidecar: existsSync(join(releaseDir, `kata${ext}`)),
    });
  } catch (err) {
    console.error(`error: ${err.message}`);
    return 1;
  }

  return runSteps(plan.steps);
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
