import { TestBed } from '@angular/core/testing';
import type { Layout } from '@bindings/Layout';
import type { WorkspaceScan } from '@bindings/WorkspaceScan';
import type { WorkspaceCandidate } from '../lib/sdlc-workspace';
import { render } from '../../testing/render';
import { AddWorkspaceDialog } from './add-workspace-dialog';

const SCAN: WorkspaceScan = {
  folder: 'D:/Work/acme-commerce',
  layout: 'workspace',
  repos: ['commerce-docs', 'customer-portal'],
  master: { kind: 'one', repo: 'commerce-docs', committed: true },
  marker: { version: 1, systems: { commerce: { repos: ['customer-portal', 'billing-api'] } } },
  master_folder: null,
  marker_error: null, no_repositories: false, setup_offered: true,
  add_offer: { kind: 'add' },
};
const candidate = (scan: Partial<WorkspaceScan> = {}): WorkspaceCandidate => ({
  folder: 'D:/Work/acme-commerce',
  name: 'acme-commerce',
  scan: { ...SCAN, ...scan },
  contexts: { 'customer-portal': { kind: 'stale', commits: 14 }, 'billing-api': { kind: 'notCheckedOut' } },
});
const inputs = (over: Partial<{ open: boolean; layout: Layout; folder: string | null; candidate: WorkspaceCandidate | null; scanning: boolean; scanError: string | null }> = {}) => ({
  open: true,
  layout: 'workspace' as Layout,
  folder: 'D:/Work/acme-commerce',
  candidate: candidate(),
  scanning: false,
  scanError: null,
  ...over,
});
const dialog = () => document.body.querySelector('[role="dialog"]');
const button = (label: string) =>
  Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent!.trim() === label);
const settle = async () => {
  TestBed.tick();
  await new Promise((r) => setTimeout(r, 0));
  TestBed.tick();
};
const text = () => dialog()!.textContent!.replace(/\s+/g, ' ');

describe('AddWorkspaceDialog', () => {
  it('renders nothing while closed', async () => {
    await render(AddWorkspaceDialog, inputs({ open: false, folder: null, candidate: null }));
    expect(dialog()).toBeNull();
  });

  it('opens with Layout selector and Browse button before a folder is chosen', async () => {
    const { fixture } = await render(AddWorkspaceDialog, inputs({ folder: null, candidate: null }));
    await settle();
    const got: string[] = [];
    fixture.componentInstance.layoutChange.subscribe((l) => got.push(`layout:${l}`));
    fixture.componentInstance.pickFolder.subscribe(() => got.push('pick'));
    const t = text();
    expect(t).toContain('Multiple repos');
    expect(t).toContain('Single repo');
    expect(button('Add workspace')).toBeUndefined();
    expect(button('Run setup')).toBeUndefined();
    button('Single repo')!.click();
    button('Browse…')!.click();
    expect(got).toEqual(['layout:single-repo', 'pick']);
  });

  it('shows the folder, systems, and each repo with its role and context', async () => {
    await render(AddWorkspaceDialog, inputs());
    await settle();
    const input = dialog()!.querySelector<HTMLInputElement>('input[aria-label="Workspace folder"]');
    expect(input?.value).toBe('D:/Work/acme-commerce');
    const t = text();
    expect(t).not.toContain('Base branch');
    expect(t).toContain('commerce');
    expect(t).toContain('commerce-docs');
    expect(t).toContain('master');
    expect(t).toContain('stale · 14 commits');
    expect(t).toContain('billing-api');
    expect(t).toContain('not checked out');
  });

  it('emits add from Add workspace and cancel from Cancel', async () => {
    const { fixture } = await render(AddWorkspaceDialog, inputs());
    await settle();
    const got: string[] = [];
    fixture.componentInstance.add.subscribe(() => got.push('add'));
    fixture.componentInstance.cancel.subscribe(() => got.push('cancel'));
    button('Add workspace')!.click();
    button('Cancel')!.click();
    expect(got).toEqual(['add', 'cancel']);
  });

  it('says so and offers no Add when a multi-repo folder has no git repos', async () => {
    await render(AddWorkspaceDialog, inputs({
      candidate: candidate({
        repos: [], no_repositories: true, master: { kind: 'none' }, marker: null,
        add_offer: { kind: 'blocked', reason: 'No git repositories found in this folder. Pick a workspace folder or switch to Single repo.' },
      }),
    }));
    await settle();
    expect(text()).toContain('No git repositories found');
    expect(button('Add workspace')).toBeUndefined();
    expect(button('Run setup')).toBeUndefined();
  });

  it('says the folder is not a git repository when single-repo scan finds none', async () => {
    await render(AddWorkspaceDialog, inputs({
      layout: 'single-repo',
      candidate: candidate({
        layout: 'single-repo', repos: [], no_repositories: true, setup_offered: false, master: { kind: 'none' }, marker: null,
        add_offer: { kind: 'blocked', reason: 'This folder is not a git repository. Pick a git repository or switch to Multiple repos.' },
      }),
    }));
    await settle();
    expect(text()).toContain('This folder is not a git repository');
    expect(button('Add workspace')).toBeUndefined();
  });

  it('offers Add workspace for a single-repo repository, which lists no sibling repos', async () => {
    await render(AddWorkspaceDialog, inputs({
      layout: 'single-repo',
      candidate: candidate({
        layout: 'single-repo',
        repos: [],
        no_repositories: false,
        setup_offered: false,
        master: { kind: 'one', repo: 'kata', committed: true },
        marker: { version: 1, systems: { kata: { repos: ['kata'] } } },
        add_offer: { kind: 'add' },
      }),
    }));
    await settle();
    expect(text()).toContain('kata');
    expect(text()).not.toContain('No git repositories found');
    expect(button('Add workspace')).toBeDefined();
  });

  it('offers Run setup for an un-set-up multi-repo folder and emits setup when clicked', async () => {
    const { fixture } = await render(AddWorkspaceDialog, inputs({
      candidate: candidate({ master: { kind: 'none' }, marker: null, setup_offered: true, add_offer: { kind: 'setup' } }),
    }));
    await settle();
    let setups = 0;
    fixture.componentInstance.setup.subscribe(() => setups++);
    expect(text()).toContain('not set up yet');
    expect(button('Add workspace')).toBeUndefined();
    button('Run setup')!.click();
    expect(setups).toBe(1);
  });

  it('does not offer Run setup for an un-set-up single-repo folder', async () => {
    await render(AddWorkspaceDialog, inputs({
      layout: 'single-repo',
      candidate: candidate({
        layout: 'single-repo', repos: [], no_repositories: false, setup_offered: false,
        master: { kind: 'one', repo: 'kata', committed: false }, marker: null,
        add_offer: { kind: 'blocked', reason: 'This repository is not set up yet: there is no committed .hoshin.json. Run the hoshin setup skill in this repository first.' },
      }),
    }));
    await settle();
    expect(text()).toContain('Run the hoshin setup skill');
    expect(button('Run setup')).toBeUndefined();
    expect(button('Add workspace')).toBeUndefined();
  });

  it('shows blocked marker_error inside the dialog and withholds Add and Setup', async () => {
    const reason = 'kata/.hoshin.json is configured for a single-repo layout, not a multi-repo workspace.';
    await render(AddWorkspaceDialog, inputs({
      candidate: candidate({ marker: null, marker_error: reason, add_offer: { kind: 'blocked', reason } }),
    }));
    await settle();
    expect(text()).toContain('configured for a single-repo layout');
    expect(button('Add workspace')).toBeUndefined();
    expect(button('Run setup')).toBeUndefined();
  });

  it('shows scanning status inside the dialog', async () => {
    await render(AddWorkspaceDialog, inputs({ candidate: null, scanning: true }));
    await settle();
    expect(text()).toContain('Checking folder');
    expect(button('Add workspace')).toBeUndefined();
  });

  it('lists every marker when more than one repo holds .hoshin.json and offers no Add', async () => {
    await render(AddWorkspaceDialog, inputs({
      candidate: candidate({
        master: { kind: 'many', repos: ['intent-a', 'intent-b'] },
        add_offer: { kind: 'blocked', reason: 'A workspace has exactly one .hoshin.json. Found it in: intent-a, intent-b.' },
      }),
    }));
    await settle();
    const t = text();
    expect(t).toContain('exactly one');
    expect(t).toContain('intent-a');
    expect(t).toContain('intent-b');
    expect(button('Add workspace')).toBeUndefined();
  });
});
