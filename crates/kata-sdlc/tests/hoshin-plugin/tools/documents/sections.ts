// Finds a document's `## <title>` sections and their bodies, and reports a section that is missing, out of order or
// empty. The intent and context checks share it.
import type { Problem } from '../common/types.ts';
import { type Doc, nextHeading } from './doc.ts';

/** A section's heading line and the line its body ends before, as indexes. */
export type Section = { at: number; end: number };

const TOP = /^#{1,2}\s/;

/** The index of the `## <title>` heading, or -1. */
export function headingAt(doc: Doc, title: string): number {
  const re = new RegExp(`^##\\s+${title}\\s*$`);
  return doc.lines.findIndex((l, i) => doc.heading[i] && re.test(l));
}

/** The body of a section: its lines up to the next `#` or `##` heading. */
export function sectionAt(doc: Doc, at: number): Section {
  return { at, end: nextHeading(doc, at + 1, doc.lines.length, TOP) };
}

/** The sections a document must hold, in order and not empty; found ones are in the map. */
export function readSections(doc: Doc, file: string, bodyLine: number, titles: readonly string[]): { sections: Map<string, Section>; problems: Problem[] } {
  const problems: Problem[] = [];
  const sections = new Map<string, Section>();
  const found = titles.map((t) => headingAt(doc, t));
  titles.forEach((title, k) => {
    const at = found[k] as number;
    if (at < 0) {
      const before = Math.max(bodyLine - 1, ...found.slice(0, k));
      problems.push({ file, line: before + 1, message: `section \`## ${title}\` is missing` });
      return;
    }
    // Out of order: it comes after a section that should follow it.
    if (found.slice(k + 1).some((later) => later >= 0 && later < at)) problems.push({ file, line: at + 1, message: `section \`## ${title}\` is out of order` });
    const section = sectionAt(doc, at);
    if (doc.lines.slice(at + 1, section.end).every((l) => l.trim() === '')) problems.push({ file, line: at + 1, message: `section \`## ${title}\` is empty` });
    sections.set(title, section);
  });
  return { sections, problems };
}
