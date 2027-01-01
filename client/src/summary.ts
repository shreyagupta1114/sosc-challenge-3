import type { FileOwnership } from './api';

/**
 * Shows a share (0 to 1) as a percentage with one decimal place.
 *
 * It always truncates and never rounds up: 0.799 shows as "79.9%" and
 * 0.7999 also shows as "79.9%", never as "80.0%". That way a file the server
 * did not flag (because its exact share is under 0.8) can never look like 80%
 * in the table.
 */
export function formatShare(share: number): string {
  // Work in tenths of a percent: 0.799 -> 799 -> "79.9%".
  // Using only Math.floor (no "+ tiny amount") means every share below 0.8
  // stays below 800 tenths and can never be displayed as 80.0%.
  const tenths = Math.floor(share * 1000);
  const whole = Math.floor(tenths / 10);
  const decimal = tenths % 10;
  return `${whole}.${decimal}%`;
}

export type FlaggedSummary = {
  total: number;
  flagged: number;
  /** Main authors of flagged files, with how many flagged files each has. */
  byAuthor: Array<{ author: string; count: number }>;
};

/** Counts flagged files overall and per main author. */
export function summarizeFlagged(files: FileOwnership[]): FlaggedSummary {
  const counts = new Map<string, number>();
  let flagged = 0;

  for (const file of files) {
    if (!file.flagged) continue;
    flagged += 1;
    counts.set(file.mainAuthor, (counts.get(file.mainAuthor) ?? 0) + 1);
  }

  // Most flagged files first; ties sorted A-Z by author name.
  const byAuthor = [...counts.entries()]
    .map(([author, count]) => ({ author, count }))
    .sort(
      (a, b) =>
        b.count - a.count || (a.author < b.author ? -1 : a.author > b.author ? 1 : 0),
    );

  return { total: files.length, flagged, byAuthor };
}

/** The main author with the most flagged files (ties A-Z), or '' if none. */
export function topFlaggedAuthor(files: FileOwnership[]): string {
  return summarizeFlagged(files).byAuthor[0]?.author ?? '';
}
