import type { HoshinAction } from '@bindings/HoshinAction';
import type { HoshinChangeView } from '@bindings/HoshinChangeView';
import type { HoshinCheck } from '@bindings/HoshinCheck';
import type { HoshinOffer } from '@bindings/HoshinOffer';
import type { HoshinReadiness } from '@bindings/HoshinReadiness';
import type { HoshinRepoView } from '@bindings/HoshinRepoView';
import type { HoshinStage } from '@bindings/HoshinStage';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { RunSpec } from '@bindings/RunSpec';
import { defaultSpec } from './spec';

/*
 * The browser stand-in for the repository mode (`kata changes`): one repository with one system and two changes, a
 * built one and one whose intent is a draft. The stages and offers are fixed here; the real ones come from
 * `kata_sdlc::repo`. Accepting or rejecting the draft intent moves it on, so the screens can be walked through.
 */

export const MOCK_ROOT = '/work/shop';

/** The offers `kata_sdlc::repo::stage` makes, copied for the fixture. */
const OFFERS: Record<HoshinAction, HoshinOffer> = {
  acceptIntent: { action: 'acceptIntent', run: false, note: 'none' },
  rejectIntent: { action: 'rejectIntent', run: false, note: 'none' },
  reviseIntent: { action: 'reviseIntent', run: true, note: 'required' },
  writeSpec: { action: 'writeSpec', run: true, note: 'optional' },
  acceptSpec: { action: 'acceptSpec', run: false, note: 'none' },
  rejectSpec: { action: 'rejectSpec', run: false, note: 'none' },
  reviseSpec: { action: 'reviseSpec', run: true, note: 'required' },
  writePlan: { action: 'writePlan', run: true, note: 'optional' },
  acceptPlan: { action: 'acceptPlan', run: false, note: 'none' },
  rejectPlan: { action: 'rejectPlan', run: false, note: 'none' },
  revisePlan: { action: 'revisePlan', run: true, note: 'required' },
  build: { action: 'build', run: true, note: 'optional' },
  review: { action: 'review', run: true, note: 'optional' },
  done: { action: 'done', run: true, note: 'optional' },
};
const offer = (action: HoshinAction): HoshinOffer => OFFERS[action];

const INTENT = `---
title: Greet visitors by name
author: Alex
date: 2026-12-03
scope: storefront
status: accepted
---

# Greet visitors by name

## Why

Returning visitors should feel recognised.
`;

const SPEC = `---
status: accepted
---

# Spec

\`\`\`gherkin
@R1
Rule: A signed-in visitor is greeted by name

  @R1.1
  Scenario: Greeting on the home page
    Given a signed-in visitor named Ana
    When she opens the home page
    Then the header says "Hello, Ana"
\`\`\`
`;

const PLAN = `---
title: Greet visitors by name
system: shop
date: 2026-12-04
status: accepted
---

# Plan: Greet visitors by name

## T1: Header reads the visitor

Scenarios: R1.1

### Tests

- \`shows the visitor's name [greet-by-name/R1.1]\`

### Steps

1. Read the signed-in visitor in the header.

## T2: Greeting text

Scenarios: R1.1

### Tests

- \`greets by name [greet-by-name/R1.1]\`

### Steps

1. Write the greeting from the visitor's name.
`;

const REVIEW = `# Review

## Round 1

### F1 · low · convention · \`src/header.ts:12\`

The greeting string is not translated.
`;

function built(): HoshinChangeView {
  return {
    row: {
      system: 'shop',
      change: 'greet-by-name',
      title: 'Greet visitors by name',
      author: 'Alex',
      date: '2026-12-03',
      scope: 'storefront',
      stage: 'built',
      tasks: { total: 2, done: 2, blocked: 0 },
      openFindings: 1,
    },
    folder: 'intent/shop/greet-by-name',
    intent: { title: 'Greet visitors by name', author: 'Alex', date: '2026-12-03', scope: 'storefront', status: 'accepted' },
    intentDocument: { path: 'intent/shop/greet-by-name/intent.md', markdown: INTENT },
    spec: {
      title: 'Spec',
      status: 'accepted',
      layout: null,
      rules: [{ id: 'R1', title: 'A signed-in visitor is greeted by name', scenarios: [{ id: 'R1.1', title: 'Greeting on the home page' }] }],
    },
    specDocument: { path: 'intent/shop/greet-by-name/spec.md', markdown: SPEC },
    plan: {
      title: 'Greet visitors by name',
      status: 'accepted',
      tasks: [
        { id: 'T1', title: 'Header reads the visitor', scenarios: ['R1.1'] },
        { id: 'T2', title: 'Greeting text', scenarios: ['R1.1'] },
      ],
    },
    planDocument: { path: 'intent/shop/greet-by-name/plan.md', markdown: PLAN },
    tasks: [
      { id: 'T1', title: 'Header reads the visitor', status: 'done', comment: null, scenarios: ['greet-by-name/R1.1'], commit: 'a1b2c3d', at: '2026-12-04T09:10:00Z', steps: [] },
      { id: 'T2', title: 'Greeting text', status: 'done', comment: 'kept the old text for guests', scenarios: ['greet-by-name/R1.1'], commit: 'e4f5a6b', at: '2026-12-04T09:40:00Z', steps: [] },
    ],
    unplanned: [],
    unreadLogLines: [],
    review: {
      rounds: [
        {
          number: 1,
          guidelines: null,
          fixed: [],
          findings: [{ id: 'F1', title: 'The greeting string is not translated', severity: 'low', concern: 'convention', where: 'src/header.ts:12', rule: null, detail: 'Wrap it in the translation helper.', open: true }],
        },
      ],
      open: 1,
    },
    reviewDocument: { path: 'intent/shop/greet-by-name/review.md', markdown: REVIEW },
    actions: ['review', 'build'],
    offers: [offer('review'), offer('build')],
    runPrefix: 'hoshin/shop/greet-by-name/',
  };
}

function draft(status: 'draft' | 'accepted' | 'rejected'): HoshinChangeView {
  const stage: HoshinStage = status === 'draft' ? 'intentDraft' : status === 'accepted' ? 'readyForSpec' : 'intentRejected';
  const actions: HoshinAction[] =
    status === 'draft' ? ['acceptIntent', 'reviseIntent', 'rejectIntent'] : status === 'accepted' ? ['writeSpec', 'reviseIntent'] : ['reviseIntent'];
  const markdown = INTENT.replace('status: accepted', `status: ${status}`).replaceAll('Greet visitors by name', 'Save the basket between visits');
  return {
    row: {
      system: 'shop',
      change: 'keep-basket',
      title: 'Save the basket between visits',
      author: 'Alex',
      date: '2026-12-05',
      scope: 'storefront',
      stage,
      tasks: { total: 0, done: 0, blocked: 0 },
      openFindings: 0,
    },
    folder: 'intent/shop/keep-basket',
    intent: { title: 'Save the basket between visits', author: 'Alex', date: '2026-12-05', scope: 'storefront', status },
    intentDocument: { path: 'intent/shop/keep-basket/intent.md', markdown },
    spec: null,
    specDocument: null,
    plan: null,
    planDocument: null,
    tasks: [],
    unplanned: [],
    unreadLogLines: [],
    review: null,
    reviewDocument: null,
    actions,
    offers: actions.map(offer),
    runPrefix: 'hoshin/shop/keep-basket/',
  };
}

export class ChangesMock {
  private basket: 'draft' | 'accepted' | 'rejected' = 'draft';

  ready(): HoshinReadiness {
    return { kind: 'ready', pluginDir: '/home/alex/.claude/plugins/hoshin', version: '2.0.0', runtime: { kind: 'node', version: '22.18.0' }, git: true, gh: true };
  }

  repo(): HoshinRepoView {
    return {
      root: MOCK_ROOT,
      branch: 'main',
      systems: [
        {
          name: 'shop',
          contexts: [
            { repository: 'shop', path: 'intent/shop/context/shop/overview.md', sourceCommit: 'a1b2c3d', date: '2026-12-01', freshness: { kind: 'stale', commits: 4 } },
          ],
          changes: [draft(this.basket).row, built().row],
        },
      ],
    };
  }

  show(change: string): HoshinChangeView {
    if (change === 'greet-by-name') return built();
    if (change === 'keep-basket') return draft(this.basket);
    throw new Error(`no change ${change} in shop`);
  }

  set(change: string, action: HoshinAction): HoshinChangeView {
    const view = this.show(change);
    if (!view.actions.includes(action)) throw new Error(`the change does not offer ${action} where it stands now`);
    if (action === 'acceptIntent') this.basket = 'accepted';
    if (action === 'rejectIntent') this.basket = 'rejected';
    return this.show(change);
  }

  check(change: string): HoshinCheck[] {
    const view = this.show(change);
    const checks: HoshinCheck[] = [{ check: 'intent', outcome: { kind: 'passed' } }];
    if (view.spec) checks.push({ check: 'spec', outcome: { kind: 'passed' } });
    if (view.tasks.length > 0) {
      checks.push({ check: 'build', outcome: { kind: 'problems', problems: [{ file: 'intent/shop/greet-by-name/build-log.jsonl', line: 0, message: 'R1.1 has no passing test result in .hoshin/results' }] } });
    }
    return checks;
  }

  runSpec(request: HoshinRunRequest): RunSpec {
    const spec = defaultSpec();
    spec.workdir = MOCK_ROOT;
    if (request.kind === 'context') spec.name = `hoshin/${request.system}/context`;
    else if (request.kind === 'newChange') spec.name = `hoshin/${request.system}/new-change`;
    else spec.name = `hoshin/${request.system}/${request.change}/${request.action}`;
    spec.task = `Use the hoshin skills for ${spec.name}.`;
    return spec;
  }
}
