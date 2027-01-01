import type { FileOwnership } from './api';
import { formatShare } from './summary';

/** Plain A-Z comparison, independent of the computer's language settings. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Every main author in the results, once each, in A-Z order.
 * Other authors are not included unless they are a main author somewhere too.
 */
export function mainAuthors(files: FileOwnership[]): string[] {
  const names = new Set(files.map((file) => file.mainAuthor));
  return [...names].sort(compareText);
}

/**
 * Flagged files where `author` is the main author, ranked by how many commits
 * changed each file (most first).
 *
 * Files with the same number of commits keep the server's order (higher main
 * share first, then path A-Z), because JavaScript's sort is stable and this
 * list comes in server order.
 */
export function handoverFiles(files: FileOwnership[], author: string): FileOwnership[] {
  if (author === '') return [];
  return files
    .filter((file) => file.flagged && file.mainAuthor === author)
    .sort((a, b) => b.commitCount - a.commitCount);
}

/** Short reason shown next to each file in the handover list. */
export function handoverReason(file: FileOwnership): string {
  return `Main author of ${formatShare(file.share)} of counted lines.`;
}

/** Shows a commit count with the right singular or plural word. */
export function commitCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'commit' : 'commits'}`;
}

/** Folder described in the fallback reason; root files say "the root folder". */
function folderSource(filePath: string): string {
  const slash = filePath.lastIndexOf('/');
  return slash === -1 ? 'the root folder' : `its folder, ${filePath.slice(0, slash)}`;
}

/** One-line reason for the suggested successor, or for having none. */
export function successorReason(file: FileOwnership): string {
  const successor = file.successor;
  if (successor === null) {
    return `No one else has changes counted in this file or its folder. Ask ${file.mainAuthor} to walk a teammate through it.`;
  }

  const lines = `${successor.changedLines} counted ${successor.changedLines === 1 ? 'line' : 'lines'}`;
  if (successor.source === 'file') {
    return `${successor.author} changed the most lines in this file after ${file.mainAuthor} (${lines}).`;
  }

  return `No one else changed this file, so the suggestion comes from ${folderSource(file.path)}: ${successor.author} changed the most lines there (${lines}).`;
}
