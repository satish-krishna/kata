// Reads an intent: its front matter, its six sections in order, and the IDs its Decisions table records.
import type { Problem } from '../common/types.ts';
import { splitDoc } from '../documents/doc.ts';
import { parseFrontMatter } from '../documents/front-matter.ts';
import { readSections } from '../documents/sections.ts';

/** The sections an intent holds, in this order. */
export const INTENT_SECTIONS = ['Problem', 'Proposed outcome', 'Affected users and systems', 'Constraints', 'Decisions', 'Open questions'] as const;

/** The front matter fields an intent must fill. */
export const INTENT_FIELDS = ['title', 'system', 'author', 'date', 'status', 'scope'] as const;

/** The statuses a document can have. */
export const STATUSES = ['draft', 'accepted', 'rejected'] as const;

export type Intent = { status: string | null; decisions: Set<string>; problems: Problem[] };

const DECISION = /(?<![\w-])D\d+(?!\w)/g;
/** A template placeholder left in: `<...>` with a letter first, outside inline code. */
const PLACEHOLDER = /<[a-z][^<>\n]*>/i;

/** The text of a field, or null when it is missing or blank. */
export function fieldText(data: Record<string, unknown>, key: string): string | null {
  const v = data[key];
  if (v === undefined || v === null) return null;
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
  return s === '' ? null : s;
}

/** Reports a status that is not draft, accepted or rejected. */
export function statusProblem(file: string, status: string | null): Problem[] {
  if (status === null || (STATUSES as readonly string[]).includes(status)) return [];
  return [{ file, line: 1, message: `status is ${status}, not ${STATUSES.join(', ')}` }];
}

/** Reports `<placeholder>` text left from a template, front matter included, outside fenced blocks and inline code. */
export function placeholderProblems(file: string, lines: readonly string[], fenced: readonly boolean[], from: number): Problem[] {
  const out: Problem[] = [];
  for (let i = from; i < lines.length; i++) {
    if (fenced[i]) continue;
    const bare = (lines[i] as string).replace(/`[^`]*`/g, '');
    if (PLACEHOLDER.test(bare)) out.push({ file, line: i + 1, message: `a template placeholder is still there: ${(lines[i] as string).trim()}` });
  }
  return out;
}

export function readIntent(text: string, file: string): Intent {
  const { data, bodyLine } = parseFrontMatter(text, file);
  const problems: Problem[] = [];
  for (const f of INTENT_FIELDS) if (fieldText(data, f) === null) problems.push({ file, line: 1, message: `front matter lacks ${f}` });
  const status = fieldText(data, 'status');
  problems.push(...statusProblem(file, status));

  const doc = splitDoc(text);
  if (!doc.lines.some((l, i) => doc.heading[i] && /^#\s+Intent:\s*\S/.test(l))) problems.push({ file, line: bodyLine, message: 'there is no `# Intent: <title>` heading' });

  const { sections, problems: sectionProblems } = readSections(doc, file, bodyLine, INTENT_SECTIONS);
  problems.push(...sectionProblems);
  const decisions = new Set<string>();
  const table = sections.get('Decisions');
  if (table !== undefined) for (const l of doc.lines.slice(table.at + 1, table.end)) for (const m of l.matchAll(DECISION)) decisions.add(m[0]);
  problems.push(...placeholderProblems(file, doc.lines, doc.fenced, 0));
  return { status, decisions, problems };
}
