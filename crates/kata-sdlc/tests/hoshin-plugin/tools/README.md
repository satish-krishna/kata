# The hoshin checks

The skills run these checks for the decisions that must not depend on how a model reads prose: whether a repository's context folder and a change's intent, spec, plan, build log and review have the right shape, and whether every scenario of the spec is proved by a test that ran and passed. Each skill has its own entry:

```
node <plugin>/tools/check-context.ts <context folder> [--json]
node <plugin>/tools/check-intent.ts <change folder> [--json]
node <plugin>/tools/check-spec.ts <change folder> [--json]
node <plugin>/tools/check-plan.ts <change folder> [--json]
node <plugin>/tools/check-build.ts <change folder> --results <file or folder>... [--json]
node <plugin>/tools/check-review.ts <change folder> [--json]
node <plugin>/tools/check-<kind>.ts --hook        # as a Claude Code Stop hook
sh <plugin>/tools/check.sh <context|intent|spec|plan|build|review> <arguments>    # with Node, else Bun
```

It is TypeScript, and the files here are what runs: Node.js 22.18 or later, or Bun, runs TypeScript as it is, so there is no build step and no compiled copy. `GRAMMAR.md` states every rule.

## Where to start reading

| Path | What it holds |
|---|---|
| `check-context.ts`, `check-intent.ts`, `check-spec.ts`, `check-plan.ts`, `check-build.ts`, `check-review.ts`, `check.sh` | The entries the skills, their Stop hooks and CI run. `libtest-to-ctrf.ts` turns Rust's test output into CTRF. |
| `checks/` | `cli.ts` is the command line and the Stop hook; `check.ts` checks one change folder, a review or a context folder; `intent.ts` reads an intent; `review.ts` reads `review.md`; `plan.ts` reads `plan.md`; `context.ts` reads a context folder; `build-log.ts` reads `build-log.jsonl`; `results.ts` reads CTRF test results; `libtest.ts` turns Rust's libtest JSON into CTRF for `libtest-to-ctrf.ts`; `trace.ts` links scenarios to the tests that ran. |
| `documents/` | The spec reader, `spec.ts`, and what it shares with the intent reader: `doc.ts` splits Markdown, `sections.ts` finds `##` sections, `table.ts` reads pipe tables, `front-matter.ts` reads YAML front matter. |
| `common/` | Types, exit codes and problems that everything uses. |
| `vendor/` | The third-party libraries the checks use, generated (see below). |
| `scripts/` | `vendor.mjs` writes `vendor/`; `diff-coverage.mjs` is CI's coverage gate on changed lines; `spec-program.ts` runs the spec reader alone for its tests. |
| `test/` | The tests, which run the checks the way the skills do. |

Every check exits 0 when it passed, 1 when it found problems (printed on standard output), and 2 when it could not run (the reason on standard error). As a Stop hook it always exits 0, and blocks by printing JSON.

## Third-party code

An installed plugin has no `node_modules`, so the libraries the checks use (`yaml`, `@cucumber/gherkin`, `mdast-util-from-markdown`) are bundled into `vendor/`, one file per library, each starting with the packages and versions it holds. Their licenses are in `vendor/THIRD_PARTY_LICENSES.txt`. Nothing else is generated: the plugin's own code never imports a package except through `vendor/`, and a test checks that.

## Working on it

```
npm install          # the type checker, esbuild and the libraries, for development only
npm run typecheck    # tsc: strict, and refuses syntax Node cannot run as it is
npm test             # node --test
npm run vendor       # after changing a library's version in package.json; commit vendor/
```

Write only TypeScript that Node can run by removing the types: no `enum`, `namespace`, or constructor parameter properties, `import type` for types, and a `.ts` extension on every relative import. `npm run typecheck` refuses anything else.
