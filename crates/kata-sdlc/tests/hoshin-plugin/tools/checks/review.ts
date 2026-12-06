// Reads a change's review.md: one `## Review <n>` section per review round, each listing the guidelines read, which
// earlier findings are fixed or still open, and its own findings `### F<n>: <title>`, numbered on from the highest
// number before them, most severe first, each with its severity, concern and place.
import type { Problem } from '../common/types.ts';
import { splitDoc } from '../documents/doc.ts';
import { placeholderProblems } from './intent.ts';

export const SEVERITIES = ['high', 'medium', 'low'] as const;
export const CONCERNS = ['spec', 'bug', 'convention'] as const;

const REVIEW = /^##\s+Review\s+(\d+)\s*$/;
const FINDING = /^###\s+F(\d+):\s*(.*?)\s*$/;
const FIELD = /^\s*(?:[-*]\s+)?(Guidelines read|Fixed|Still open|Severity|Concern|Where|Rule):\s*(.*?)\s*$/;
const FINDING_ID = /\bF\d+\b/g;

type Finding = { id: string; line: number; fields: Map<string, string> };

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function readReview(text: string, file: string, change: string): Problem[] {
  const doc = splitDoc(text);
  const problems: Problem[] = [];
  const at = (line: number, message: string): void => {
    problems.push({ file, line, message });
  };
  const headings = doc.lines.map((_l, i) => (doc.heading[i] ? i : -1)).filter((i) => i >= 0);
  const title = headings.find((i) => /^#\s/.test(doc.lines[i] as string));
  if (title === undefined || !new RegExp(`^#\\s+Review:\\s*${escape(change)}\\s*$`).test(doc.lines[title] as string)) {
    at(title === undefined ? 1 : title + 1, `there is no \`# Review: ${change}\` heading`);
  }

  const rounds = headings.filter((i) => /^##\s/.test(doc.lines[i] as string));
  if (rounds.length === 0) at(1, 'there is no `## Review 1` section');
  const earlier = new Set<string>();
  // The findings no round has listed as fixed yet: each later round says, for every one, whether it is fixed.
  const open = new Set<string>();
  let highest = 0;
  let count = 0;
  rounds.forEach((start, k) => {
    const end = rounds[k + 1] ?? doc.lines.length;
    const n = REVIEW.exec(doc.lines[start] as string)?.[1];
    if (n === undefined) {
      at(start + 1, `\`${(doc.lines[start] as string).trim()}\` is not a review round: review.md holds only \`## Review <n>\` sections`);
      return;
    }
    count++;
    if (Number(n) !== count) at(start + 1, `Review ${n} should be Review ${count}: rounds are numbered 1, 2, … in order`);
    const name = `Review ${n}`;
    const own = new Set<string>();
    const findings: Finding[] = [];
    const round = new Map<string, number>();
    let current: Finding | null = null;
    let noFindings = false;
    const accounted = new Set<string>();
    const fixed = new Set<string>();
    for (let i = start + 1; i < end; i++) {
      const line = doc.lines[i] as string;
      if (doc.fenced[i]) continue;
      if (doc.heading[i] && /^###\s/.test(line)) {
        const m = FINDING.exec(line);
        if (m === null) {
          at(i + 1, `\`${line.trim()}\` is not a finding: findings are \`### F<n>: <title>\``);
          current = null;
          continue;
        }
        const num = Number(m[1]);
        if (num !== highest + 1) at(i + 1, `F${num} should be F${highest + 1}: findings are numbered on from the highest number before them`);
        highest = Math.max(highest, num);
        if (m[2] === '') at(i + 1, `F${num} has no title`);
        current = { id: `F${num}`, line: i + 1, fields: new Map() };
        findings.push(current);
        own.add(current.id);
        continue;
      }
      if (line.trim() === 'No findings.') noFindings = true;
      const f = FIELD.exec(line);
      if (f === null) continue;
      const [, key = '', value = ''] = f;
      if (current === null) round.set(key, i + 1);
      else current.fields.set(key, value);
      if (current === null && (key === 'Fixed' || key === 'Still open')) {
        for (const id of value.match(FINDING_ID) ?? []) {
          if (!earlier.has(id)) at(i + 1, `${key} names ${id}, which no earlier review found`);
          accounted.add(id);
          if (key === 'Fixed') fixed.add(id);
        }
      }
      if (current === null && key === 'Guidelines read' && value === '') at(i + 1, `${name} lists no guideline files it read`);
    }
    if (!round.has('Guidelines read')) at(start + 1, `${name} has no \`Guidelines read:\` line before its findings`);
    if (findings.length === 0 && !noFindings) at(start + 1, `${name} has no findings and does not say \`No findings.\``);
    let rank = 0;
    for (const x of findings) {
      const severity = x.fields.get('Severity');
      const concern = x.fields.get('Concern');
      if (severity === undefined) at(x.line, `${x.id} has no \`Severity:\` line`);
      else if (!(SEVERITIES as readonly string[]).includes(severity)) at(x.line, `${x.id} has the severity "${severity}", not ${SEVERITIES.join(', ')}`);
      else {
        const r = SEVERITIES.indexOf(severity as (typeof SEVERITIES)[number]);
        if (r < rank) at(x.line, `${x.id} is ${severity} but follows a less severe finding: list the most severe first`);
        rank = Math.max(rank, r);
      }
      if (concern === undefined) at(x.line, `${x.id} has no \`Concern:\` line`);
      else if (!(CONCERNS as readonly string[]).includes(concern)) at(x.line, `${x.id} has the concern "${concern}", not ${CONCERNS.join(', ')}`);
      if ((x.fields.get('Where') ?? '') === '') at(x.line, `${x.id} has no \`Where:\` line naming the file and line`);
      if (concern === 'convention' && (x.fields.get('Rule') ?? '') === '') at(x.line, `${x.id} is a convention finding with no \`Rule:\` line citing the rule`);
    }
    for (const id of open) if (!accounted.has(id)) at(start + 1, `${name} does not say whether ${id} is fixed: list it under \`Fixed:\` or \`Still open:\``);
    for (const id of fixed) open.delete(id);
    for (const id of own) {
      earlier.add(id);
      open.add(id);
    }
  });
  problems.push(...placeholderProblems(file, doc.lines, doc.fenced, 0));
  return problems;
}
