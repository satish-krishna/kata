import type { HoshinAction } from '@bindings/HoshinAction';
import type { HoshinChangeView } from '@bindings/HoshinChangeView';
import type { HoshinCheck } from '@bindings/HoshinCheck';
import type { HoshinDiff } from '@bindings/HoshinDiff';
import type { HoshinKnowledge } from '@bindings/HoshinKnowledge';
import type { HoshinOffer } from '@bindings/HoshinOffer';
import type { HoshinReadiness } from '@bindings/HoshinReadiness';
import type { HoshinRepoView } from '@bindings/HoshinRepoView';
import type { HoshinStage } from '@bindings/HoshinStage';
import type { HoshinStep } from '@bindings/HoshinStep';
import type { HoshinStepName } from '@bindings/HoshinStepName';
import type { HoshinRunRequest } from '@bindings/HoshinRunRequest';
import type { Ticket } from '@bindings/Ticket';
import type { TicketMove } from '@bindings/TicketMove';
import type { TicketStatus } from '@bindings/TicketStatus';
import type { TrackerSetup } from '@bindings/TrackerSetup';
import type { RunSpec } from '@bindings/RunSpec';
import { defaultSpec } from './spec';

/*
 * The browser stand-in for the repository mode (`kata changes`): one repository with one system and two changes, a
 * built one and one whose intent is a draft. The stages and offers are fixed here; the real ones come from
 * `kata_sdlc::repo`. Accepting or rejecting the draft intent moves it on, so the screens can be walked through.
 */

export const MOCK_ROOT = '/work/shop';
const JIRA_HOST = 'https://shop.atlassian.net';
const JIRA_MOVES: TicketMove[] = [
  { id: '11', name: 'Start work', to: 'In Progress', label: 'Start work → In Progress' },
  { id: '21', name: 'Start review', to: 'In Review', label: 'Start review → In Review' },
  { id: '31', name: 'Done', to: 'Done', label: 'Done → Done' },
];
const ticket = (key: string, summary: string, status: string, description: string, criteria: string): Ticket => ({
  tracker: 'jira',
  inProject: true,
  key,
  summary,
  description,
  issueType: 'Story',
  status,
  url: `${JIRA_HOST}/browse/${key}`,
  fields: [{ heading: 'Acceptance criteria', text: criteria }],
});
const GITHUB_HOST = 'https://github.com';
const GITHUB_STATUSES = ['Todo', 'In Progress', 'In Review', 'Done'];
const issue = (n: number, summary: string, status: string | null, description: string): Ticket => ({
  tracker: 'github',
  inProject: status !== null,
  key: `acme/shop#${n}`,
  summary,
  description,
  issueType: null,
  status,
  url: `${GITHUB_HOST}/acme/shop/issues/${n}`,
  fields: [{ heading: 'Labels', text: 'storefront' }],
});
/** The fixture's Jira tickets and the GitHub issues they become when system `shop` switches to its GitHub project. */
const AS_ISSUE: Record<string, string> = { 'SHOP-12': 'acme/shop#12', 'SHOP-7': 'acme/shop#7' };
export const EMPTY_MOCK_ROOT = '/work/empty';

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

/** The pipeline `kata_sdlc::repo::stage::HoshinStage::steps` gives, with `at` as the current step. */
function steps(at: HoshinStepName): HoshinStep[] {
  const names: HoshinStepName[] = ['intent', 'spec', 'plan', 'build', 'review'];
  const i = names.indexOf(at);
  return names.map((name, n) => ({ name, state: n < i ? 'done' : n === i ? 'current' : 'ahead' }));
}

// A document's markdown is its body: the backend drops the front matter (`kata_sdlc::frontmatter::body`).
const INTENT = `# Greet visitors by name

## Why

Returning visitors should feel recognised.
`;

const SPEC = `# Spec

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

const PLAN = `# Plan: Greet visitors by name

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
      runPrefix: 'hoshin/shop/greet-by-name/',
      completed: false,
      deletable: false,
    },
    folder: 'intent/shop/greet-by-name',
    intent: { title: 'Greet visitors by name', author: 'Alex', date: '2026-12-03', scope: 'storefront', status: 'accepted', ticket: 'SHOP-12' },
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
    steps: steps('review'),
    runPrefix: 'hoshin/shop/greet-by-name/',
  };
}

function draft(status: 'draft' | 'accepted' | 'rejected'): HoshinChangeView {
  const stage: HoshinStage = status === 'draft' ? 'intentDraft' : status === 'accepted' ? 'readyForSpec' : 'intentRejected';
  const actions: HoshinAction[] =
    status === 'draft' ? ['acceptIntent', 'reviseIntent', 'rejectIntent'] : status === 'accepted' ? ['writeSpec', 'reviseIntent'] : ['reviseIntent'];
  const markdown = INTENT.replaceAll('Greet visitors by name', 'Save the basket between visits');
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
      runPrefix: 'hoshin/shop/keep-basket/',
      completed: false,
      deletable: true,
    },
    folder: 'intent/shop/keep-basket',
    intent: { title: 'Save the basket between visits', author: 'Alex', date: '2026-12-05', scope: 'storefront', status, ticket: null },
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
    steps: steps(status === 'accepted' ? 'spec' : 'intent'),
    runPrefix: 'hoshin/shop/keep-basket/',
  };
}

/** A change reviewed with every finding fixed: the library calls it completed. */
function finished(): HoshinChangeView {
  const view = built();
  const round = view.review!.rounds[0];
  return {
    ...view,
    row: {
      ...view.row,
      change: 'show-prices',
      title: 'Show prices with tax',
      date: '2026-11-20',
      stage: 'reviewed',
      openFindings: 0,
      runPrefix: 'hoshin/shop/show-prices/',
      completed: true,
    },
    folder: 'intent/shop/show-prices',
    review: {
      rounds: [round, { number: 2, guidelines: null, fixed: ['F1'], findings: [] }],
      open: 0,
    },
    actions: ['build', 'review', 'done'],
    offers: [offer('build'), offer('review'), offer('done')],
    runPrefix: 'hoshin/shop/show-prices/',
  };
}

const OVERVIEW = `# Context: shop

The storefront where visitors browse the catalogue, fill a basket and check out.

## Who uses it

- **Visitors** browse and buy.
- **Store staff** keep the catalogue.
`;

const RULES = `# Rules the system enforces

- **C1** A basket belongs to one visitor. *(seen in code)*
- **C2** A price shown is the price charged. *(confirmed by engineer)*
- **C3** Guests are greeted with the generic text. *(intent unknown)*
`;

const POLICIES = `# Policies

| Area | Owner | Applies to |
|---|---|---|
| Pricing | Sam (commerce) | shop |
| Privacy | Dana (legal) | every app |
`;

/** A system's knowledge as `kata_sdlc::repo::knowledge` reads it. */
function knowledge(system: string): HoshinKnowledge {
  const base = `intent/${system}/context/shop`;
  const md = (name: string, title: string, markdown: string) => ({ name, path: `${base}/${name}`, title, kind: 'markdown' as const, markdown });
  return {
    system,
    policies: { path: `intent/${system}/policies.md`, markdown: POLICIES },
    repositories: [
      {
        context: { repository: 'shop', path: `${base}/overview.md`, sourceCommit: 'a1b2c3d', date: '2026-12-01', freshness: { kind: 'stale', commits: 4 } },
        files: [
          md('overview.md', 'Context: shop', OVERVIEW),
          md('rules.md', 'Rules the system enforces', RULES),
          md('capabilities.md', 'Capabilities', '# Capabilities\n\n- **cap.browse** Browse the catalogue.\n- **cap.basket** Keep a basket.\n'),
          md('data-and-concepts.md', 'Data and concepts', '# Data and concepts\n\nA **basket** holds lines of products and quantities.\n'),
          md('integrations.md', 'Integrations', '# Integrations\n\n- Payments go to the payment provider.\n'),
          md('constraints-and-gaps.md', 'Constraints and gaps', '# Constraints and gaps\n\n- **gap.guest-basket** A guest basket is lost when the tab closes.\n'),
          md('workflows.md', 'Workflows', '# Workflows\n\n```mermaid\nflowchart LR\n  Browse --> Basket --> Checkout\n```\n'),
          { name: 'screenshots/home.png', path: `${base}/screenshots/home.png`, title: 'home', kind: 'image', markdown: null },
        ],
      },
    ],
  };
}

/** What `kata_sdlc::repo::diff` reads for the built change; the draft has changed nothing yet. */
function diff(change: string): HoshinDiff {
  if (change !== 'greet-by-name') {
    return { branch: change, baseBranch: 'origin/main', base: '9f8e7d6', files: [], insertions: 0, deletions: 0, tasks: [] };
  }
  return {
    branch: 'greet-by-name',
    baseBranch: 'origin/main',
    base: '9f8e7d6',
    insertions: 9,
    deletions: 2,
    files: [
      {
        path: 'src/header.ts',
        oldPath: null,
        status: 'modified',
        insertions: 4,
        deletions: 2,
        committed: true,
        uncommitted: false,
        binary: false,
        truncated: false,
        hunks: [
          {
            header: '@@ -8,6 +8,8 @@ export class Header {',
            lines: [
              { kind: 'context', old: 8, new: 8, text: '  render() {' },
              { kind: 'removed', old: 9, new: null, text: "    const name = 'there';" },
              { kind: 'removed', old: 10, new: null, text: '    return `Hello, ${name}`;' },
              { kind: 'added', old: null, new: 9, text: '    const visitor = this.session.visitor();' },
              { kind: 'added', old: null, new: 10, text: "    const name = visitor?.name ?? 'there';" },
              { kind: 'added', old: null, new: 11, text: '    const greeting = `Hello, ${name}`;' },
              { kind: 'added', old: null, new: 12, text: '    return greeting; // F1: the greeting string is not translated yet' },
              { kind: 'context', old: 11, new: 13, text: '  }' },
            ],
          },
        ],
      },
      {
        path: 'src/header.spec.ts',
        oldPath: null,
        status: 'added',
        insertions: 5,
        deletions: 0,
        committed: true,
        uncommitted: true,
        binary: false,
        truncated: false,
        hunks: [
          {
            header: '@@ -0,0 +1,5 @@',
            lines: [
              { kind: 'added', old: null, new: 1, text: "it(\"shows the visitor's name [greet-by-name/R1.1]\", () => {" },
              { kind: 'added', old: null, new: 2, text: "  const header = new Header(session('Ana'));" },
              { kind: 'added', old: null, new: 3, text: "  expect(header.render()).toBe('Hello, Ana');" },
              { kind: 'added', old: null, new: 4, text: '});' },
              { kind: 'added', old: null, new: 5, text: '' },
            ],
          },
        ],
      },
    ],
    tasks: [
      { task: 'T1', commit: 'a1b2c3d', files: ['src/header.spec.ts', 'src/header.ts'] },
      { task: 'T2', commit: 'e4f5a6b', files: ['src/header.ts'] },
    ],
  };
}

export class ChangesMock {
  private readonly tickets = new Map<string, Ticket>([
    ['SHOP-12', ticket('SHOP-12', 'Greet visitors by name', 'In Progress', 'Visitors who signed in should see their name in the header.', '- A returning visitor sees their name.')],
    ['SHOP-7', ticket('SHOP-7', 'Export orders to CSV', 'To Do', 'Admins need the order table as a file.', '- The export holds every column of the order table.\n- Dates are in ISO 8601.')],
  ]);
  private readonly issues = new Map<string, Ticket>([
    ['acme/shop#12', issue(12, 'Greet visitors by name', 'In Progress', 'Visitors who signed in should see their name in the header.')],
    ['acme/shop#7', issue(7, 'Export orders to CSV', null, 'Admins need the order table as a file.')],
  ]);
  private readonly trackers = new Map<string, TrackerSetup>([['shop', { tracker: 'jira', host: JIRA_HOST, project: 'SHOP' }]]);
  private basket: 'draft' | 'accepted' | 'rejected' = 'draft';
  private readonly deleted = new Set<string>();

  ready(): HoshinReadiness {
    return { kind: 'ready', pluginDir: '/home/alex/.claude/plugins/hoshin', version: '2.0.0', runtime: { kind: 'node', version: '22.18.0' }, git: true, gh: true };
  }

  repo(folder?: string): HoshinRepoView {
    if (folder === EMPTY_MOCK_ROOT) {
      return { root: EMPTY_MOCK_ROOT, branch: 'main', systems: [] };
    }
    return {
      root: MOCK_ROOT,
      branch: 'main',
      systems: [
        {
          name: 'shop',
          contexts: [
            { repository: 'shop', path: 'intent/shop/context/shop/overview.md', sourceCommit: 'a1b2c3d', date: '2026-12-01', freshness: { kind: 'stale', commits: 4 } },
          ],
          changes: [draft(this.basket).row, built().row, finished().row].filter((r) => !this.deleted.has(r.change)),
        },
      ],
    };
  }

  show(change: string): HoshinChangeView {
    if (this.deleted.has(change)) throw new Error(`no change ${change} in shop`);
    if (change === 'greet-by-name') {
      const view = built();
      if (!this.onGitHub()) return view;
      return { ...view, intent: { ...view.intent, ticket: AS_ISSUE[view.intent.ticket ?? ''] ?? null } };
    }
    if (change === 'show-prices') return finished();
    if (change === 'keep-basket') return draft(this.basket);
    throw new Error(`no change ${change} in shop`);
  }

  context(folder?: string): HoshinKnowledge[] {
    if (folder === EMPTY_MOCK_ROOT) return [];
    return [knowledge('shop')];
  }

  diff(change: string): HoshinDiff {
    this.show(change);
    return diff(change);
  }

  set(change: string, action: HoshinAction): HoshinChangeView {
    const view = this.show(change);
    if (!view.actions.includes(action)) throw new Error(`the change does not offer ${action} where it stands now`);
    if (action === 'acceptIntent') this.basket = 'accepted';
    if (action === 'rejectIntent') this.basket = 'rejected';
    return this.show(change);
  }

  /** Deletes a change whose build has not started, as `kata changes delete` does. */
  delete(change: string, folder?: string): HoshinRepoView {
    const view = this.show(change);
    if (!view.row.deletable) throw new Error(`shop/${change} has started its build; only a change whose build has not started can be deleted`);
    this.deleted.add(change);
    return this.repo(folder);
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

  /**
   * Tickets for the fixture: system `shop` on a Jira Cloud site with tickets SHOP-12 and SHOP-7, or, once the
   * settings switch it to GitHub, on project acme/3 with issues acme/shop#12 and acme/shop#7 (not on the board), as
   * `kata_sdlc::tracker` answers.
   */
  ticketStatus(folder: string | undefined, enabled: boolean): TicketStatus {
    if (folder === EMPTY_MOCK_ROOT) return { enabled, systems: [], unconfigured: [], problems: [] };
    const systems = [...this.trackers].map(([system, setup]) => ({ system, setup, hasToken: enabled && (setup.host === JIRA_HOST || setup.host === GITHUB_HOST) }));
    const unconfigured = ['shop'].filter((s) => !this.trackers.has(s));
    return { enabled, systems, unconfigured, problems: [] };
  }

  /** `kata_sdlc::tracker::config::save_setup` for the fixture: https only, a Jira key in capitals, a GitHub project number. */
  saveSetup(folder: string, system: string, setup: TrackerSetup, enabled: boolean): TicketStatus {
    const tidy = (host: string) => host.trim().replace(/\/+$/, '');
    const https = (host: string) => {
      if (!/^https:\/\/[^/@\s?#]+/.test(host)) throw new Error(`"${host}" is not an https address, such as https://acme.atlassian.net`);
      return host;
    };
    if (setup.tracker === 'jira') {
      const key = setup.project?.trim().toUpperCase() || null;
      if (key !== null && !/^[A-Z][A-Z0-9_]*$/.test(key)) throw new Error(`"${key}" is not a Jira project key: use letters, digits and _, starting with a letter, such as KATA`);
      this.trackers.set(system, { tracker: 'jira', host: https(tidy(setup.host)), project: key });
    } else {
      if (!/^[A-Za-z0-9-]+$/.test(setup.owner.trim())) throw new Error(`"${setup.owner.trim()}" is not a GitHub user or organization`);
      if (setup.number < 1) throw new Error('the project number must be 1 or more');
      const host = tidy(setup.host) === '' ? 'https://github.com' : https(tidy(setup.host));
      this.trackers.set(system, { ...setup, host, owner: setup.owner.trim(), repository: setup.repository?.trim() || null });
    }
    return this.ticketStatus(folder, enabled);
  }

  /** Whether system `shop` tracks its tickets on the GitHub project. */
  private onGitHub(): boolean {
    return this.trackers.get('shop')?.tracker === 'github';
  }

  ticket(key: string, enabled: boolean): Ticket {
    if (!enabled) throw new Error('tickets are switched off; switch them on in Settings');
    if (this.onGitHub()) {
      const n = key.trim().replace(/^(acme\/shop)?#/, '');
      const id = `acme/shop#${n}`;
      const found = this.issues.get(id);
      if (!found) throw new Error(`GitHub has no ticket ${id}, or it is hidden from you`);
      return { ...found };
    }
    const id = key.trim().toUpperCase();
    const ticket = this.tickets.get(id);
    if (!ticket) throw new Error(`Jira has no ticket ${id}, or it is hidden from you`);
    return { ...ticket };
  }

  moves(key: string, enabled: boolean): TicketMove[] {
    const ticket = this.ticket(key, enabled);
    if (ticket.tracker === 'github') {
      return GITHUB_STATUSES.filter((s) => s !== ticket.status).map((s) => ({ id: `opt-${s}`, name: s, to: s, label: `→ ${s}` }));
    }
    return JIRA_MOVES.filter((m) => m.to !== ticket.status);
  }

  move(key: string, id: string, enabled: boolean): Ticket {
    const move = this.moves(key, enabled).find((m) => m.id === id);
    const ticket = this.ticket(key, enabled);
    const name = ticket.tracker === 'github' ? 'GitHub' : 'Jira';
    if (!move) throw new Error(`${name} does not offer that move for ${ticket.key} now`);
    const moved = { ...ticket, status: move.to, inProject: true };
    if (ticket.tracker === 'github') this.issues.set(ticket.key, moved);
    else this.tickets.set(ticket.key, moved);
    return this.ticket(ticket.key, enabled);
  }

  runSpec(request: HoshinRunRequest, folder?: string, tickets = false): RunSpec {
    if (request.kind === 'newChange' && request.ticket) {
      const ticket = this.ticket(request.ticket, tickets);
      const spec = defaultSpec();
      spec.workdir = MOCK_ROOT;
      spec.name = `hoshin/${request.system}/new-change`;
      spec.task = `Use the hoshin intent skill for ticket ${ticket.key}: ${ticket.summary}.`;
      return spec;
    }
    const spec = defaultSpec();
    spec.workdir = folder === EMPTY_MOCK_ROOT ? EMPTY_MOCK_ROOT : MOCK_ROOT;
    if (request.kind === 'context') spec.name = `hoshin/${request.system}/context`;
    else if (request.kind === 'newChange') spec.name = `hoshin/${request.system}/new-change`;
    else spec.name = `hoshin/${request.system}/${request.change}/${request.action}`;
    spec.task = `Use the hoshin skills for ${spec.name}.`;
    return spec;
  }
}
