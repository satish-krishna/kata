// Reads a repository's context folder, intent/<system>/context/<repository>/: a short overview.md that links down to
// the files that hold the detail (rules, capabilities, domain terms, integrations, gaps and oddities, and optionally
// workflows and screenshots). Each file is held to its sections and tables, every file is reachable from the overview,
// and nothing in the folder looks like a secret.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';
import type { Problem } from '../common/types.ts';
import { type Doc, splitDoc } from '../documents/doc.ts';
import { parseFrontMatter } from '../documents/front-matter.ts';
import { headingAt, readSections, type Section, sectionAt } from '../documents/sections.ts';
import { firstTable, type Table } from '../documents/table.ts';
import { fieldText, placeholderProblems } from './intent.ts';

/** The front matter fields overview.md must fill. */
export const CONTEXT_FIELDS = ['system', 'repository', 'source_commit', 'date'] as const;

/** The provenance tags; every rule and oddity carries exactly one. */
export const PROVENANCE = ['seen in code', 'confirmed by engineer', 'intent unknown'] as const;

/** The statuses a capability can have. */
export const CAPABILITY_STATUSES = ['supported', 'beta', 'partial', 'deprecated'] as const;

/** The directions an integration can have. */
export const DIRECTIONS = ['inbound', 'outbound', 'both'] as const;

/** The files a context folder holds, each with the sections it holds in order; workflows.md is optional. */
export const CONTEXT_FILES = {
  'overview.md': ['Purpose', 'Contents'],
  'rules.md': ['Rules the system enforces'],
  'capabilities.md': ['Capabilities'],
  'data-and-concepts.md': ['Domain terms'],
  'integrations.md': ['Integrations'],
  'constraints-and-gaps.md': ['Known gaps', 'Known oddities'],
  'workflows.md': [],
} as const satisfies Record<string, readonly string[]>;

const OPTIONAL = new Set(['workflows.md']);
const RULE_COLUMNS = ['#', 'Rule', 'Provenance', 'Note'];
const ODDITY_COLUMNS = ['Oddity', 'Provenance', 'Note'];
const CAPABILITY_COLUMNS = ['ID', 'Capability', 'Status', 'Actors', 'Limits', 'Related systems', 'Screenshots'];
const TERM_COLUMNS = ['Term', 'Identifier', 'Meaning'];
const INTEGRATION_COLUMNS = ['System', 'Direction', 'Mechanism', 'Shared identifiers', 'Purpose'];
const GAP_COLUMNS = ['ID', 'Gap', 'Workaround'];
const COMMIT = /^[0-9a-f]{7,40}$/;
const RULE_ID = /^C\d+$/;
const CAPABILITY_ID = /^cap\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const GAP_ID = /^gap\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RETIRED = /^\s*[-*]\s+([^:\s]+):/;
const LINK = /\[[^\]]*\]\(([^)\s#]+)(?:#[^)]*)?\)/g;
/** An empty cell: blank, or a dash standing for nothing. */
const EMPTY = /^(?:|-|—|–)$/;

/** Text that looks like a credential: a context folder is shared beyond the repository, so none may be in it. */
export const SECRET_PATTERNS: readonly { name: string; re: RegExp }[] = [
  { name: 'a private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'an AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'a GitHub token', re: /\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}\b/ },
  { name: 'a bearer credential', re: /Authorization:\s*Bearer\s+[A-Za-z0-9._-]{20,}/i },
  { name: 'a password in a connection string', re: /(?:Password|Pwd)\s*=\s*[^;\s"'`]{6,}/i },
  { name: 'an API secret', re: /\b(?:api_key|api_secret|client_secret|secret_key)\s*[:=]\s*["'][A-Za-z0-9_-]{12,}["']/i },
];

type Read = { file: string; doc: Doc; sections: Map<string, Section>; at: (line: number, message: string) => void };

/** Reports every line that looks like a credential. */
export function secretProblems(file: string, lines: readonly string[]): Problem[] {
  const out: Problem[] = [];
  lines.forEach((line, i) => {
    for (const p of SECRET_PATTERNS) if (p.re.test(line)) out.push({ file, line: i + 1, message: `this line looks like ${p.name}: a context folder is shared, so keep credentials out of it` });
  });
  return out;
}

/** Checks one repository's context folder. `read` lists the files it read, relative to the folder. */
export function readContextFolder(dir: string): { problems: Problem[]; read: string[] } {
  const problems: Problem[] = [];
  const present = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  for (const [name] of Object.entries(CONTEXT_FILES)) {
    if (!OPTIONAL.has(name) && !present.includes(name)) problems.push({ file: join(dir, name), line: 0, message: `the context folder has no ${name}` });
  }
  const ids = new Map<string, string>();
  const screenshots = existsSync(join(dir, 'screenshots')) ? new Set(readdirSync(join(dir, 'screenshots'))) : new Set<string>();
  let linked: Set<string> | null = null;
  for (const name of present) {
    const file = join(dir, name);
    const text = readFileSync(file, 'utf8');
    const r = readFile(text, file, name, ids, screenshots);
    problems.push(...r.problems);
    if (name === 'overview.md') linked = r.links;
  }
  if (linked !== null) {
    for (const name of present.filter((f) => f !== 'overview.md' && !linked?.has(f))) {
      problems.push({ file: join(dir, 'overview.md'), line: 0, message: `## Contents does not link ${name}: every file of the folder is reached from the overview` });
    }
  }
  return { problems, read: present };
}

function readFile(text: string, file: string, name: string, ids: Map<string, string>, screenshots: Set<string>): { problems: Problem[]; links: Set<string> } {
  const problems: Problem[] = [];
  const at = (line: number, message: string): void => {
    problems.push({ file, line, message });
  };
  const known = name in CONTEXT_FILES;
  const { data, bodyLine } = name === 'overview.md' ? parseFrontMatter(text, file) : { data: {}, bodyLine: 1 };
  const doc = splitDoc(text);
  const titles = known ? CONTEXT_FILES[name as keyof typeof CONTEXT_FILES] : [];
  const { sections, problems: sectionProblems } = readSections(doc, file, bodyLine, titles);
  problems.push(...sectionProblems);
  const r: Read = { file, doc, sections, at };
  const links = new Set<string>();

  if (name === 'overview.md') {
    overview(r, data, file);
    const contents = sections.get('Contents');
    if (contents !== undefined) {
      for (let i = contents.at + 1; i < contents.end; i++) {
        if (doc.fenced[i]) continue;
        for (const m of (doc.lines[i] as string).matchAll(LINK)) {
          const target = m[1] as string;
          if (/^[a-z]+:/i.test(target)) continue;
          if (!existsSync(join(dirname(file), target))) at(i + 1, `the link to ${target} leads to no file`);
          else links.add(normalize(target).replace(/\\/g, '/'));
        }
      }
    }
  }
  if (name === 'rules.md') rules(r);
  if (name === 'capabilities.md') {
    for (const row of table(r, 'Capabilities', CAPABILITY_COLUMNS)?.rows ?? []) {
      const [id = '', what = '', status = '', , , , shots = ''] = row.cells;
      cells(r, row, CAPABILITY_COLUMNS.length, 'a capability');
      unique(r, ids, id, CAPABILITY_ID, 'cap.<slug>', row.line, 'capability');
      if (what === '') at(row.line, `${id || 'a capability'} names no capability`);
      if (!(CAPABILITY_STATUSES as readonly string[]).includes(status)) at(row.line, `${id || 'a capability'} has the status "${status}", not one of ${CAPABILITY_STATUSES.join(', ')}`);
      for (const shot of EMPTY.test(shots) ? [] : shots.split(',').map((s) => s.trim().replace(/^`|`$/g, ''))) {
        if (!screenshots.has(shot.replace(/^screenshots\//, ''))) at(row.line, `${id || 'a capability'} names the screenshot ${shot}, which is not in screenshots/`);
      }
    }
  }
  if (name === 'data-and-concepts.md') {
    for (const row of table(r, 'Domain terms', TERM_COLUMNS)?.rows ?? []) {
      cells(r, row, TERM_COLUMNS.length, 'a term');
      if ((row.cells[0] ?? '') === '') at(row.line, 'a term row names no term');
      if ((row.cells[2] ?? '') === '') at(row.line, `${row.cells[0] || 'a term'} has no meaning`);
    }
  }
  if (name === 'integrations.md') {
    for (const row of table(r, 'Integrations', INTEGRATION_COLUMNS)?.rows ?? []) {
      cells(r, row, INTEGRATION_COLUMNS.length, 'an integration');
      const [system = '', direction = ''] = row.cells;
      if (system === '') at(row.line, 'an integration row names no system');
      if (!(DIRECTIONS as readonly string[]).includes(direction)) at(row.line, `the integration with ${system || 'a system'} has the direction "${direction}", not one of ${DIRECTIONS.join(', ')}`);
    }
  }
  if (name === 'constraints-and-gaps.md') {
    for (const row of table(r, 'Known gaps', GAP_COLUMNS)?.rows ?? []) {
      cells(r, row, GAP_COLUMNS.length, 'a gap');
      unique(r, ids, row.cells[0] ?? '', GAP_ID, 'gap.<slug>', row.line, 'gap');
      if ((row.cells[1] ?? '') === '') at(row.line, `${row.cells[0] || 'a gap'} states no gap`);
    }
    for (const row of table(r, 'Known oddities', ODDITY_COLUMNS)?.rows ?? []) {
      cells(r, row, ODDITY_COLUMNS.length, 'an oddity');
      if ((row.cells[0] ?? '') === '') at(row.line, 'an oddity row states no oddity');
      provenance(r, 'an oddity', row.cells[1], row.line);
    }
  }
  if (name === 'workflows.md' && !doc.fences.some((f) => f.info.split(/\s/)[0] === 'mermaid')) {
    at(1, 'workflows.md holds no ```mermaid diagram: draw each workflow as one, or leave the file out');
  }
  problems.push(...placeholderProblems(file, doc.lines, doc.fenced, 0));
  problems.push(...secretProblems(file, doc.lines));
  return { problems, links };
}

function overview(r: Read, data: Record<string, unknown>, file: string): void {
  for (const f of CONTEXT_FIELDS) if (fieldText(data, f) === null) r.at(1, `front matter lacks ${f}`);
  const commit = fieldText(data, 'source_commit');
  if (commit !== null && !COMMIT.test(commit)) r.at(1, `source_commit is ${commit}, not a commit SHA of 7 to 40 lowercase hex digits`);
  const parts = dirname(file).split(/[\\/]+/);
  const repository = fieldText(data, 'repository');
  if (repository !== null && repository !== parts.at(-1)) r.at(1, `repository is ${repository}, but the folder is ${parts.at(-1)}`);
  const system = fieldText(data, 'system');
  if (parts.at(-2) === 'context' && parts.length >= 3 && system !== null && system !== parts.at(-3)) r.at(1, `system is ${system}, but the folder is in the context folder of ${parts.at(-3)}`);
  if (!r.doc.lines.some((l, i) => r.doc.heading[i] && /^#\s+Context:\s*\S/.test(l))) r.at(1, 'there is no `# Context: <repository>` heading');
}

function rules(r: Read): void {
  const used = new Map<string, number>();
  for (const row of table(r, 'Rules the system enforces', RULE_COLUMNS)?.rows ?? []) {
    const [id = '', rule = '', tag] = row.cells;
    cells(r, row, RULE_COLUMNS.length, 'a rule');
    if (!RULE_ID.test(id)) r.at(row.line, `a rule is numbered "${id}", not C<n>`);
    else if (used.has(id)) r.at(row.line, `${id} is used twice: a rule number is never reused`);
    else used.set(id, row.line);
    if (rule === '') r.at(row.line, `${id || 'a rule'} states no rule`);
    provenance(r, id || 'a rule', tag, row.line);
  }
  const retiredAt = headingAt(r.doc, 'Retired rules');
  if (retiredAt < 0) return;
  const last = r.sections.get('Rules the system enforces');
  if (last !== undefined && retiredAt < last.at) r.at(retiredAt + 1, 'section `## Retired rules` is out of order: it comes last');
  const s = sectionAt(r.doc, retiredAt);
  for (let i = s.at + 1; i < s.end; i++) {
    if (r.doc.fenced[i] || !/^\s*[-*]\s/.test(r.doc.lines[i] as string)) continue;
    const id = RETIRED.exec(r.doc.lines[i] as string)?.[1] ?? '';
    if (!RULE_ID.test(id)) r.at(i + 1, 'a retired rule does not start with its number, as `- C<n>: <what it was>`');
    else if (used.has(id)) r.at(i + 1, `${id} is retired, and also used on line ${used.get(id)}: a rule number is never reused`);
    else used.set(id, i + 1);
  }
}

/** The table of a section, or null when the section says `None.`, is missing, or its table is wrong (reported). */
function table(r: Read, title: string, columns: readonly string[]): Table | null {
  const s = r.sections.get(title);
  if (s === undefined) return null;
  const body = r.doc.lines.slice(s.at + 1, s.end).filter((l) => l.trim() !== '').map((l) => l.trim()).join(' ');
  if (body === 'None.') return null;
  const t = firstTable(r.doc.lines, r.doc.fenced, s.at + 1, s.end);
  if (t === null) r.at(s.at + 1, `section \`## ${title}\` holds no table: give one with the columns ${columns.join(', ')}, or write None.`);
  else if (t.header.join('|') !== columns.join('|')) r.at(t.line, `the table of \`## ${title}\` has the columns ${t.header.join(', ')}, not ${columns.join(', ')}`);
  else return t;
  return null;
}

function cells(r: Read, row: { cells: string[]; line: number }, n: number, what: string): void {
  if (row.cells.length !== n) r.at(row.line, `${what} row has ${row.cells.length} cells, not ${n}`);
}

function provenance(r: Read, who: string, value: string | undefined, line: number): void {
  if (!(PROVENANCE as readonly string[]).includes(value ?? '')) r.at(line, `${who} has the provenance "${value ?? ''}", not one of ${PROVENANCE.join(', ')}`);
}

function unique(r: Read, ids: Map<string, string>, id: string, re: RegExp, shape: string, line: number, what: string): void {
  if (!re.test(id)) r.at(line, `a ${what} has the ID "${id}", not ${shape} in lowercase kebab case`);
  else if (ids.has(id)) r.at(line, `${id} is used twice: it is also on ${ids.get(id)}`);
  else ids.set(id, `${basename(r.file)}:${line}`);
}
