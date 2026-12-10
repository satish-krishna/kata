// Reads a document's YAML front matter and its layout number, and refuses a layout newer than this program reads.
import { parse } from '../vendor/yaml.mjs';
import { CouldNotRun, READS_LAYOUTS } from '../common/types.ts';

export type FrontMatter = {
  /** The parsed fields; empty when the document has no front matter. */
  data: Record<string, unknown>;
  /** The 1-based line the body starts on (the line after the closing fence). */
  bodyLine: number;
};

/**
 * Scans only up to the closing `---` fence of a document's front matter without splitting the body.
 * Returns null when the document does not open with `---`; `close < 0` when the fence is never closed.
 * `lfCount` is the number of `\n` characters before the closing fence line (so `lfCount + 1` is its 1-based `\n` line).
 */
function scanFrontMatter(text: string): { yaml: string; close: number; lfCount: number } | null {
  const len = text.length;
  let pos = 0;
  let lineIndex = 0;
  let lfCount = 0;
  let yamlStart = 0;
  while (pos <= len) {
    let end = pos;
    while (end < len) {
      const c = text.charCodeAt(end);
      if (c === 10 || c === 13) break;
      end++;
    }
    const line = text.slice(pos, end);
    const nextPos = end < len ? (text.charCodeAt(end) === 13 && text.charCodeAt(end + 1) === 10 ? end + 2 : end + 1) : len + 1;
    const hasLf = end < len && (text.charCodeAt(end) === 10 || (text.charCodeAt(end) === 13 && text.charCodeAt(end + 1) === 10));
    if (lineIndex === 0) {
      if (line.trim() !== '---') return null;
      yamlStart = nextPos;
    } else if (line.trim() === '---') {
      return { yaml: text.slice(yamlStart, pos), close: lineIndex, lfCount };
    }
    if (hasLf) lfCount++;
    pos = nextPos;
    lineIndex++;
  }
  return { yaml: '', close: -1, lfCount };
}

/**
 * The 1-based number of the line closing the front matter, counted in lines ended by `\n` as git counts them;
 * 0 when the text has no front matter or never closes it. It finds the fences exactly as `parseFrontMatter` does.
 */
export function frontMatterCloseLine(text: string): number {
  const found = scanFrontMatter(text);
  if (found === null || found.close < 0) return 0;
  return found.lfCount + 1;
}

/** Reads the `---` fenced YAML block at the top of a document. */
export function parseFrontMatter(text: string, file: string): FrontMatter {
  const found = scanFrontMatter(text);
  if (found === null) return { data: {}, bodyLine: 1 };
  const { yaml, close } = found;
  if (close < 0) throw new CouldNotRun(`${file}: front matter is never closed`);
  let data: unknown;
  try {
    data = parse(yaml.replace(/\r\n|\r/g, '\n'));
  } catch (e) {
    throw new CouldNotRun(`${file}: front matter is not valid YAML: ${(e as Error).message}`);
  }
  if (data === null || data === undefined) data = {};
  if (typeof data !== 'object' || Array.isArray(data)) {
    throw new CouldNotRun(`${file}: front matter is not a set of fields`);
  }
  return { data: data as Record<string, unknown>, bodyLine: close + 2 };
}

/** A document's layout version: the `layout` field as an integer, 1 when absent. */
export function layoutOf(frontMatter: Record<string, unknown>): number {
  const value = frontMatter['layout'];
  if (value === undefined || value === null) return 1;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new CouldNotRun(`layout must be a whole number of 1 or more, found ${JSON.stringify(value)}`);
  }
  return value;
}

/** Refuses a layout this program does not read (exit 2). */
export function refuseNewerLayout(layout: number, file: string): void {
  if (!READS_LAYOUTS.includes(layout)) {
    throw new CouldNotRun(
      `${file}: layout ${layout} is newer than this program reads (it reads ${READS_LAYOUTS.join(', ')}); update the hoshin plugin`,
    );
  }
}

/** A front matter field of a document's text; undefined when it has none or its front matter cannot be read. */
export function fieldOf(text: string, file: string, field: string): unknown {
  try {
    return parseFrontMatter(text, file).data[field];
  } catch {
    return undefined;
  }
}

/** The `status` field of a document's text; null when it has none or its front matter cannot be read. */
export function statusOf(text: string, file: string): string | null {
  const value = fieldOf(text, file, 'status');
  return value === undefined || value === null ? null : String(value);
}
