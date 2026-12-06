// Reads a Markdown pipe table: its header cells and its rows, each row with the line it is on.

export type TableRow = { cells: string[]; line: number };
export type Table = { header: string[]; rows: TableRow[]; line: number };

const DELIMITER = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;

/** The cells of one table line, split on pipes that are not escaped, with `\|` read as a pipe. */
export function cellsOf(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  return inner.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

/** The first table in `lines[from, to)` outside fenced blocks, or null when there is none. */
export function firstTable(lines: readonly string[], fenced: readonly boolean[], from: number, to: number): Table | null {
  for (let i = from; i + 1 < to; i++) {
    if (fenced[i] || !(lines[i] as string).trim().startsWith('|') || !DELIMITER.test((lines[i + 1] as string).trim())) continue;
    const rows: TableRow[] = [];
    for (let j = i + 2; j < to && (lines[j] as string).trim().startsWith('|'); j++) rows.push({ cells: cellsOf(lines[j] as string), line: j + 1 });
    return { header: cellsOf(lines[i] as string), rows, line: i + 1 };
  }
  return null;
}
