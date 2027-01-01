import { describe, expect, it } from 'vitest';
import type { FileOwnership } from '../src/api';
import { formatShare, summarizeFlagged, topFlaggedAuthor } from '../src/summary';

function file(overrides: Partial<FileOwnership> & { path: string }): FileOwnership {
  return {
    mainAuthor: 'Ada Lovelace',
    share: 1,
    flagged: false,
    commitCount: 1,
    otherAuthors: [],
    successor: null,
    ...overrides,
  };
}

describe('formatShare', () => {
  it.each([
    [0, '0.0%'],
    [0.1, '10.0%'],
    [0.29, '29.0%'],
    [1 / 3, '33.3%'],
    [0.5, '50.0%'],
    [0.57, '57.0%'],
    [2 / 3, '66.6%'],
    [0.75, '75.0%'],
    [0.79, '79.0%'],
    [0.796, '79.6%'],
    [0.799, '79.9%'],
    [0.7999, '79.9%'],
    [0.8, '80.0%'],
    [1, '100.0%'],
  ])('formats %s as %s', (share, expected) => {
    expect(formatShare(share)).toBe(expected);
  });

  it('never rounds a share just below 80% up to 80%', () => {
    expect(formatShare(0.799999)).toBe('79.9%');
    expect(formatShare(0.7999999999)).toBe('79.9%');
    // The largest double below 0.8 must still show 79.9%, not 80.0%.
    expect(formatShare(0.8 - Number.EPSILON)).toBe('79.9%');
  });

  it('keeps a flagged share of exactly 80% and above at 80.0%', () => {
    expect(formatShare(4 / 5)).toBe('80.0%');
    expect(formatShare(80001 / 100000)).toBe('80.0%');
  });
});

describe('summarizeFlagged', () => {
  it('counts flagged files out of the total and groups them by main author', () => {
    const files = [
      file({ path: 'a.ts', mainAuthor: 'Ada Lovelace', flagged: true }),
      file({ path: 'b.ts', mainAuthor: 'Grace Hopper', flagged: true }),
      file({ path: 'c.ts', mainAuthor: 'Ada Lovelace', flagged: true }),
      file({ path: 'd.ts', mainAuthor: 'Alan Turing', flagged: false }),
      file({ path: 'e.ts', mainAuthor: 'Ada Lovelace', flagged: false }),
    ];

    expect(summarizeFlagged(files)).toEqual({
      total: 5,
      flagged: 3,
      byAuthor: [
        { author: 'Ada Lovelace', count: 2 },
        { author: 'Grace Hopper', count: 1 },
      ],
    });
  });

  it('sorts authors with the same count alphabetically', () => {
    const files = [
      file({ path: 'a.ts', mainAuthor: 'Grace Hopper', flagged: true }),
      file({ path: 'b.ts', mainAuthor: 'Ada Lovelace', flagged: true }),
      file({ path: 'c.ts', mainAuthor: 'Alan Turing', flagged: true }),
    ];

    expect(summarizeFlagged(files).byAuthor).toEqual([
      { author: 'Ada Lovelace', count: 1 },
      { author: 'Alan Turing', count: 1 },
      { author: 'Grace Hopper', count: 1 },
    ]);
  });

  it('returns zero flagged and no authors when nothing is flagged', () => {
    const files = [
      file({ path: 'a.ts', flagged: false }),
      file({ path: 'b.ts', flagged: false }),
    ];

    expect(summarizeFlagged(files)).toEqual({ total: 2, flagged: 0, byAuthor: [] });
  });

  it('handles an empty file list', () => {
    expect(summarizeFlagged([])).toEqual({ total: 0, flagged: 0, byAuthor: [] });
  });
});

describe('topFlaggedAuthor', () => {
  it('picks the main author with the most flagged files', () => {
    const files = [
      file({ path: 'a.ts', mainAuthor: 'Grace Hopper', flagged: true }),
      file({ path: 'b.ts', mainAuthor: 'Ada Lovelace', flagged: true }),
      file({ path: 'c.ts', mainAuthor: 'Ada Lovelace', flagged: true }),
      file({ path: 'd.ts', mainAuthor: 'Grace Hopper', flagged: false }),
    ];

    expect(topFlaggedAuthor(files)).toBe('Ada Lovelace');
  });

  it('breaks ties with the same order as the summary (A-Z)', () => {
    const files = [
      file({ path: 'a.ts', mainAuthor: 'Grace Hopper', flagged: true }),
      file({ path: 'b.ts', mainAuthor: 'Ada Lovelace', flagged: true }),
    ];

    expect(topFlaggedAuthor(files)).toBe('Ada Lovelace');
  });

  it('returns an empty name when nothing is flagged', () => {
    expect(
      topFlaggedAuthor([
        file({ path: 'a.ts', mainAuthor: 'Ada Lovelace', flagged: false }),
        file({ path: 'b.ts', mainAuthor: 'Grace Hopper', flagged: false }),
      ]),
    ).toBe('');
    expect(topFlaggedAuthor([])).toBe('');
  });
});
