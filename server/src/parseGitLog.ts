/**
 * Turns the raw text from `git log --numstat` into a list of commits.
 *
 * The text we expect comes from this format:
 *   --format="@%h|%aN|%aI"
 *
 * Example:
 *   @a1b2c3d|Ada Lovelace|2024-01-02T10:00:00+00:00
 *
 *   3	1	src/app.ts
 *   0	2	README.md
 *   -	-	logo.png
 *
 * Each commit starts with a "@hash|author|date" line, followed by one
 * numstat line per changed file: "<added>\t<deleted>\t<path>".
 */

export type FileChange = {
  path: string;
  /** Lines added. Always 0 for binary files. */
  added: number;
  /** Lines deleted. Always 0 for binary files. */
  deleted: number;
  /** True when git printed "-" instead of line counts (binary file). */
  binary: boolean;
};

export type Commit = {
  hash: string;
  author: string;
  date: string;
  files: FileChange[];
};

/**
 * Bot accounts (like dependabot[bot]) end their author name with "[bot]".
 * Their commits are skipped so they don't count as people owning a file.
 */
export function isBotAuthor(author: string): boolean {
  return /\[bot\]$/i.test(author.trim());
}

/**
 * Parses raw git log text into commits.
 * Returns an empty list for empty text. Never throws on odd lines; it skips them.
 */
export function parseGitLog(text: string): Commit[] {
  const commits: Commit[] = [];
  // "current" is the commit that following numstat lines belong to.
  // It is null before the first header and while inside a bot's commit.
  let current: Commit | null = null;

  for (const rawLine of text.split('\n')) {
    // Git normally prints "\n"; stripping "\r" also makes Windows text safe.
    const line = rawLine.replace(/\r$/, '');

    // Blank lines separate the header from the file list. Nothing to do.
    if (line === '') continue;

    // A line starting with "@" is a commit header.
    if (line.startsWith('@')) {
      const header = parseCommitHeader(line);
      // Skip malformed headers and bot commits (their file lines are skipped too,
      // because "current" stays null until the next real header).
      current = header && !isBotAuthor(header.author) ? { ...header, files: [] } : null;
      if (current) commits.push(current);
      continue;
    }

    // Anything else is treated as a numstat line for the current commit.
    if (!current) continue;

    const change = parseFileChange(line);
    if (change) current.files.push(change);
  }

  return commits;
}

/**
 * Reads "@hash|author|date". Author names may contain "|", so the hash ends at
 * the FIRST "|" and the date starts after the LAST "|"; everything between
 * them is the author's name.
 */
function parseCommitHeader(line: string): Omit<Commit, 'files'> | null {
  const firstBar = line.indexOf('|', 1);
  const lastBar = line.lastIndexOf('|');

  // Need at least two bars: one after the hash and one before the date.
  if (firstBar === -1 || lastBar === firstBar) return null;

  const hash = line.slice(1, firstBar);
  const author = line.slice(firstBar + 1, lastBar);
  const date = line.slice(lastBar + 1);

  if (hash === '' || author === '' || date === '') return null;

  return { hash, author, date };
}

/**
 * Reads one numstat line: "<added>\t<deleted>\t<path>".
 * Binary files look like "-\t-\tpath" and get added = deleted = 0 with binary = true.
 * Returns null for lines that do not have this shape.
 */
function parseFileChange(line: string): FileChange | null {
  const firstTab = line.indexOf('\t');
  if (firstTab === -1) return null;

  const secondTab = line.indexOf('\t', firstTab + 1);
  if (secondTab === -1) return null;

  const addedText = line.slice(0, firstTab);
  const deletedText = line.slice(firstTab + 1, secondTab);
  const path = line.slice(secondTab + 1);

  // The path is everything after the second tab, so spaces in it are kept.
  if (path === '') return null;

  // Binary file: git prints "-" for both counts.
  if (addedText === '-' && deletedText === '-') {
    return { path, added: 0, deleted: 0, binary: true };
  }

  // Text file: both counts must be whole, non-negative numbers (digits only).
  if (!/^\d+$/.test(addedText) || !/^\d+$/.test(deletedText)) return null;

  return {
    path,
    added: Number(addedText),
    deleted: Number(deletedText),
    binary: false,
  };
}
