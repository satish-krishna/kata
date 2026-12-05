/* A markdown document's front matter, kept apart from the AI-SDLC helpers so the run screens can render markdown
 * without pulling them in. `lib/sdlc` re-exports it. */

/** A leading `---` front-matter block: its lines and the text after it, or null when the document has none. */
function frontMatterBlock(text: string): { lines: string[]; body: string } | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return m ? { lines: m[1].split(/\r?\n/), body: text.slice(m[0].length) } : null;
}

/**
 * A document's front matter as `[key, value]` fields in the order written, and the text after the block. A value is
 * the raw scalar text: a list stays as written (`[kata@7226252]`). Lines that are not `key: value` are skipped.
 */
export function parseFrontMatter(text: string): { fields: [string, string][]; body: string } {
  const block = frontMatterBlock(text);
  if (!block) return { fields: [], body: text };
  const fields: [string, string][] = [];
  for (const line of block.lines) {
    const m = /^([A-Za-z0-9_-]+):[ \t]*(.*?)\s*$/.exec(line);
    if (m) fields.push([m[1], m[2]]);
  }
  return { fields, body: block.body };
}
