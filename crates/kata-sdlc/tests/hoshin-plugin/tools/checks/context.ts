// Reads a context file, intent/<system>/context/<repository>.md: its front matter, its six sections in order, the
// numbered rules with one provenance tag each, the known oddities, and the numbers of rules that were retired.
import { basename } from 'node:path';
import type { Problem } from '../common/types.ts';
import { splitDoc } from '../documents/doc.ts';
import { parseFrontMatter } from '../documents/front-matter.ts';
import { headingAt, readSections, sectionAt } from '../documents/sections.ts';
import { firstTable } from '../documents/table.ts';
import { fieldText, placeholderProblems } from './intent.ts';

/** The sections a context file holds, in this order. `## Retired rules` may follow them. */
export const CONTEXT_SECTIONS = ['Purpose', 'Domain terms', 'Capabilities', 'Rules the system enforces', 'Integrations', 'Known oddities'] as const;

/** The front matter fields a context file must fill. */
export const CONTEXT_FIELDS = ['system', 'repository', 'source_commit', 'date'] as const;

/** The provenance tags; every rule and oddity carries exactly one. */
export const PROVENANCE = ['seen in code', 'confirmed by engineer', 'intent unknown'] as const;

const RULE_COLUMNS = ['#', 'Rule', 'Provenance', 'Note'];
const ODDITY_COLUMNS = ['Oddity', 'Provenance', 'Note'];
const COMMIT = /^[0-9a-f]{7,40}$/;
const RULE_ID = /^C\d+$/;
const RETIRED = /^\s*[-*]\s+([^:\s]+):/;

export function readContext(text: string, file: string): Problem[] {
  const { data, bodyLine } = parseFrontMatter(text, file);
  const problems: Problem[] = [];
  const at = (line: number, message: string): void => {
    problems.push({ file, line, message });
  };
  for (const f of CONTEXT_FIELDS) if (fieldText(data, f) === null) at(1, `front matter lacks ${f}`);
  const commit = fieldText(data, 'source_commit');
  if (commit !== null && !COMMIT.test(commit)) at(1, `source_commit is ${commit}, not a commit SHA of 7 to 40 lowercase hex digits`);
  const name = basename(file).replace(/\.md$/i, '');
  const repository = fieldText(data, 'repository');
  if (repository !== null && repository !== name) at(1, `repository is ${repository}, but the file is ${name}.md`);
  const parts = file.split(/[\\/]+/);
  const system = fieldText(data, 'system');
  if (parts.at(-2) === 'context' && parts.length >= 3 && system !== null && system !== parts.at(-3)) at(1, `system is ${system}, but the file is in the context folder of ${parts.at(-3)}`);

  const doc = splitDoc(text);
  if (!doc.lines.some((l, i) => doc.heading[i] && /^#\s+Context:\s*\S/.test(l))) at(bodyLine, 'there is no `# Context: <repository>` heading');
  const { sections, problems: sectionProblems } = readSections(doc, file, bodyLine, CONTEXT_SECTIONS);
  problems.push(...sectionProblems);

  const none = (s: { at: number; end: number }): boolean => doc.lines.slice(s.at + 1, s.end).filter((l) => l.trim() !== '').map((l) => l.trim()).join(' ') === 'None.';
  const used = new Map<string, number>();
  const provenance = (who: string, value: string | undefined, line: number): void => {
    if (!(PROVENANCE as readonly string[]).includes(value ?? '')) at(line, `${who} has the provenance "${value ?? ''}", not one of ${PROVENANCE.join(', ')}`);
  };
  const table = (title: string, columns: string[]): ReturnType<typeof firstTable> => {
    const s = sections.get(title);
    if (s === undefined || none(s)) return null;
    const t = firstTable(doc.lines, doc.fenced, s.at + 1, s.end);
    if (t === null) at(s.at + 1, `section \`## ${title}\` holds no table: give one with the columns ${columns.join(', ')}, or write None.`);
    else if (t.header.join('|') !== columns.join('|')) at(t.line, `the table of \`## ${title}\` has the columns ${t.header.join(', ')}, not ${columns.join(', ')}`);
    else return t;
    return null;
  };

  for (const row of table('Rules the system enforces', RULE_COLUMNS)?.rows ?? []) {
    const [id = '', rule = '', tag] = row.cells;
    if (row.cells.length !== RULE_COLUMNS.length) at(row.line, `a rule row has ${row.cells.length} cells, not ${RULE_COLUMNS.length}`);
    if (!RULE_ID.test(id)) at(row.line, `a rule is numbered "${id}", not C<n>`);
    else if (used.has(id)) at(row.line, `${id} is used twice: a rule number is never reused`);
    else used.set(id, row.line);
    if (rule === '') at(row.line, `${id || 'a rule'} states no rule`);
    provenance(id || 'a rule', tag, row.line);
  }
  for (const row of table('Known oddities', ODDITY_COLUMNS)?.rows ?? []) {
    const [oddity = '', tag] = row.cells;
    if (row.cells.length !== ODDITY_COLUMNS.length) at(row.line, `an oddity row has ${row.cells.length} cells, not ${ODDITY_COLUMNS.length}`);
    if (oddity === '') at(row.line, 'an oddity row states no oddity');
    provenance('an oddity', tag, row.line);
  }

  const retiredAt = headingAt(doc, 'Retired rules');
  if (retiredAt >= 0) {
    const last = sections.get('Known oddities');
    if (last !== undefined && retiredAt < last.at) at(retiredAt + 1, 'section `## Retired rules` is out of order: it comes last');
    const s = sectionAt(doc, retiredAt);
    for (let i = s.at + 1; i < s.end; i++) {
      if (doc.fenced[i] || !/^\s*[-*]\s/.test(doc.lines[i] as string)) continue;
      const id = RETIRED.exec(doc.lines[i] as string)?.[1] ?? '';
      if (!RULE_ID.test(id)) at(i + 1, 'a retired rule does not start with its number, as `- C<n>: <what it was>`');
      else if (used.has(id)) at(i + 1, `${id} is retired, and also used on line ${used.get(id)}: a rule number is never reused`);
      else used.set(id, i + 1);
    }
  }
  problems.push(...placeholderProblems(file, doc.lines, doc.fenced, 0));
  return problems;
}
