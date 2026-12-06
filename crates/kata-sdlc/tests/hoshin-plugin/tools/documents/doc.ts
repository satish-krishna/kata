// Splits a Markdown document into lines, headings and fenced blocks, which the checks build on.
import { fromMarkdown } from '../vendor/markdown.mjs';

/** A fenced code block as the CommonMark parser found it: line indexes, the fence's character and length, its info string. */
export type Fence = {
  /** The index of the opening fence line. */
  open: number;
  /** The index of the closing fence line, or -1 when the block runs to the end of the document unclosed. */
  close: number;
  /** The fence character, a backtick or a tilde. */
  char: string;
  /** The length of the opening fence. */
  length: number;
  /** The info string, trimmed. */
  info: string;
};

/**
 * A document split into lines, with the block structure the CommonMark parser found: `fenced` marks each line inside a
 * fenced code block (its fence lines included), `heading` marks each line that starts an ATX or setext heading, and
 * `fences` lists every fenced block, nested ones inside lists and quotes included. A fenced block inside a longer
 * fence is content, so it is in none of these. Line numbers are index + 1.
 */
export type Doc = { lines: string[]; fenced: boolean[]; heading: boolean[]; fences: Fence[] };

/** The parts of an mdast node this module reads. */
type MdNode = { type: string; value?: string; lang?: string | null; meta?: string | null; position?: { start: { line: number }; end: { line: number } }; children?: MdNode[] };

/** An opening fence line: any container prefix (indent, quote marker, list marker), then the fence. */
const OPENER = /^[\s>\-*+\d.]*(`{3,}|~{3,})/;

export function splitDoc(source: string): Doc {
  // Line endings are normalized before anything parses (CRLF and a lone CR both become LF, as CommonMark counts
  // them), so the parser's positions and these lines always agree.
  const text = source.replace(/\r\n|\r/g, '\n');
  const lines = text.split('\n');
  const fenced: boolean[] = lines.map(() => false);
  const heading: boolean[] = lines.map(() => false);
  const fences: Fence[] = [];
  const visit = (node: MdNode): void => {
    const at = node.position;
    if (at !== undefined && node.type === 'heading') heading[at.start.line - 1] = true;
    if (at !== undefined && node.type === 'code') {
      const open = at.start.line - 1;
      const mark = OPENER.exec(lines[open] as string)?.[1];
      // An indented code block that quotes a fence line starts with that line; a fenced block's content never does.
      const indented = node.lang == null && ((node.value ?? '').split('\n')[0] as string).trim() === (lines[open] as string).trim();
      if (mark !== undefined && !indented) {
        const char = mark[0] as string;
        const last = at.end.line - 1;
        const closing = new RegExp('^[\\s>]*' + (char === '`' ? '`' : '~') + '{' + mark.length + ',}\\s*$');
        const closed = last > open && closing.test(lines[last] as string);
        const info = `${node.lang ?? ''} ${node.meta ?? ''}`.trim();
        fences.push({ open, close: closed ? last : -1, char, length: mark.length, info });
        for (let i = open; i <= last; i++) fenced[i] = true;
      }
    }
    node.children?.forEach(visit);
  };
  visit(fromMarkdown(text) as MdNode);
  fences.sort((x, y) => x.open - y.open);
  return { lines, fenced, heading, fences };
}

/** The index of the next heading line at or after `from` that matches `re`, else `limit`. */
export function nextHeading(doc: Doc, from: number, limit: number, re: RegExp): number {
  for (let i = from; i < limit; i++) if (doc.heading[i] && re.test(doc.lines[i] as string)) return i;
  return limit;
}
