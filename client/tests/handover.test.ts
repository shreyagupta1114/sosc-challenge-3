import { describe, expect, it } from 'vitest';
import type { FileOwnership } from '../src/api';
import {
  backupStatus,
  commitCountLabel,
  handoverFiles,
  handoverPlanText,
  handoverReason,
  mainAuthors,
  startHeading,
  successorReason,
} from '../src/handover';

function file(overrides: Partial<FileOwnership> & { path: string }): FileOwnership {
  return {
    mainAuthor: 'Ada Lovelace',
    share: 1,
    flagged: true,
    commitCount: 1,
    otherAuthors: [],
    successor: null,
    ...overrides,
  };
}

describe('mainAuthors', () => {
  it('lists each main author once, in plain A-Z order', () => {
    const files = [
      file({ path: 'a.ts', mainAuthor: 'Grace Hopper' }),
      file({ path: 'b.ts', mainAuthor: 'Ada Lovelace' }),
      file({ path: 'c.ts', mainAuthor: 'Alan Turing' }),
      file({ path: 'd.ts', mainAuthor: 'Grace Hopper' }),
    ];

    expect(mainAuthors(files)).toEqual(['Ada Lovelace', 'Alan Turing', 'Grace Hopper']);
  });

  it('does not add authors who only appear as other authors', () => {
    const files = [
      file({
        path: 'a.ts',
        mainAuthor: 'Ada Lovelace',
        otherAuthors: [
          { author: 'Grace Hopper', share: 0.1 },
          { author: 'Alan Turing', share: 0.1 },
        ],
      }),
    ];

    expect(mainAuthors(files)).toEqual(['Ada Lovelace']);
  });

  it('returns an empty list for no files', () => {
    expect(mainAuthors([])).toEqual([]);
  });
});

describe('handoverFiles', () => {
  const files = [
    // Server order: flagged first, then main share high to low, then path.
    file({ path: 'src/app.ts', mainAuthor: 'Ada Lovelace', share: 0.9, commitCount: 2 }),
    file({ path: 'src/server.ts', mainAuthor: 'Ada Lovelace', share: 0.85, commitCount: 5 }),
    file({ path: 'src/old.ts', mainAuthor: 'Ada Lovelace', share: 0.75, flagged: false, commitCount: 99 }),
    file({ path: 'src/util.ts', mainAuthor: 'Ada Lovelace', share: 0.8, commitCount: 5 }),
    file({ path: 'docs/readme.md', mainAuthor: 'Grace Hopper', share: 1, commitCount: 8 }),
    file({ path: 'docs/guide.md', mainAuthor: 'Ada Lovelace', share: 0.82, commitCount: 1 }),
  ];

  it('keeps only flagged files where the chosen person is the main author', () => {
    const result = handoverFiles(files, 'Ada Lovelace');

    expect(result.map((entry) => entry.path)).toEqual([
      'src/server.ts',
      'src/util.ts',
      'src/app.ts',
      'docs/guide.md',
    ]);
  });

  it('ranks files by commit count, most first', () => {
    const result = handoverFiles(files, 'Ada Lovelace');

    expect(result.map((entry) => entry.commitCount)).toEqual([5, 5, 2, 1]);
  });

  it('keeps the server order when two files have the same commit count', () => {
    // src/server.ts (share 0.85) comes before src/util.ts (share 0.8) on the server.
    const result = handoverFiles(files, 'Ada Lovelace');

    expect(result.slice(0, 2).map((entry) => entry.path)).toEqual([
      'src/server.ts',
      'src/util.ts',
    ]);
  });

  it('never includes unflagged files, even when they have many commits', () => {
    const result = handoverFiles(files, 'Ada Lovelace');

    expect(result.map((entry) => entry.path)).not.toContain('src/old.ts');
    expect(result.every((entry) => entry.flagged)).toBe(true);
  });

  it('never includes flagged files owned mainly by someone else', () => {
    const result = handoverFiles(files, 'Ada Lovelace');

    expect(result.map((entry) => entry.path)).not.toContain('docs/readme.md');
  });

  it('returns an empty list when the person has no flagged files', () => {
    const withUnflaggedOnly = [
      file({ path: 'shared.ts', mainAuthor: 'Grace Hopper', flagged: false, share: 0.5 }),
    ];

    expect(handoverFiles(withUnflaggedOnly, 'Grace Hopper')).toEqual([]);
    expect(handoverFiles(files, 'Alan Turing')).toEqual([]);
    expect(handoverFiles(files, '')).toEqual([]);
  });

  it('does not change the order of the original list', () => {
    const original = files.map((entry) => entry.path);
    handoverFiles(files, 'Ada Lovelace');

    expect(files.map((entry) => entry.path)).toEqual(original);
  });
});

describe('handoverPlanText', () => {
  const files = [
    file({ path: 'src/app.ts', commitCount: 2, successor: { author: 'Grace Hopper', source: 'file', changedLines: 12 } }),
    file({ path: 'src/server.ts', commitCount: 5, successor: { author: 'Alan Turing', source: 'folder', changedLines: 20 } }),
    file({ path: 'src/legacy.ts', commitCount: 1, successor: null }),
    file({ path: 'src/old.ts', flagged: false, share: 0.75, commitCount: 99 }),
    file({ path: 'docs/readme.md', mainAuthor: 'Grace Hopper', commitCount: 8, successor: null }),
  ];

  it('lists the ranked files with their status and suggested person', () => {
    expect(handoverPlanText('Ada Lovelace', files)).toBe(
      [
        'Handover plan for Ada Lovelace',
        '',
        '1. src/server.ts',
        '   Status: Weak backup',
        '   Suggested person: Alan Turing',
        '',
        '2. src/app.ts',
        '   Status: Possible backup',
        '   Suggested person: Grace Hopper',
        '',
        '3. src/legacy.ts',
        '   Status: No backup yet',
        '   Suggested person: none',
      ].join('\n'),
    );
  });

  it('returns an empty string when there are no flagged files to copy', () => {
    expect(handoverPlanText('', files)).toBe('');
    expect(handoverPlanText('Nobody', files)).toBe('');
    expect(handoverPlanText('Ada Lovelace', [])).toBe('');
  });
});

describe('handoverReason', () => {
  it('states the main author share using the same truncated percentage', () => {
    expect(handoverReason(file({ path: 'a.ts', share: 0.8 }))).toBe(
      'Main author of 80.0% of counted lines.',
    );
    expect(handoverReason(file({ path: 'b.ts', share: 1 }))).toBe(
      'Main author of 100.0% of counted lines.',
    );
    expect(handoverReason(file({ path: 'c.ts', share: 6 / 7 }))).toBe(
      'Main author of 85.7% of counted lines.',
    );
  });

  it('never rounds 79.9% up to 80% in the reason', () => {
    expect(handoverReason(file({ path: 'd.ts', share: 0.799, flagged: false }))).toBe(
      'Main author of 79.9% of counted lines.',
    );
  });
});

describe('startHeading', () => {
  it.each([
    [1, 'Start with this file'],
    [2, 'Start with these 2 files'],
    [5, 'Start with these 5 files'],
  ])('shows %i as "%s"', (count, expected) => {
    expect(startHeading(count)).toBe(expected);
  });
});

describe('commitCountLabel', () => {
  it.each([
    [0, '0 commits'],
    [1, '1 commit'],
    [2, '2 commits'],
    [17, '17 commits'],
  ])('shows %i as "%s"', (count, expected) => {
    expect(commitCountLabel(count)).toBe(expected);
  });
});

describe('backupStatus', () => {
  it('marks a file with no successor as "No backup yet"', () => {
    expect(backupStatus(file({ path: 'src/app.ts', successor: null }))).toEqual({
      level: 'none',
      label: 'No backup yet',
    });
  });

  it('marks a same-file successor with fewer than 10 lines as a weak backup', () => {
    expect(
      backupStatus(
        file({
          path: 'src/app.ts',
          successor: { author: 'Grace Hopper', source: 'file', changedLines: 9 },
        }),
      ),
    ).toEqual({ level: 'weak', label: 'Weak backup' });
  });

  it('marks a folder fallback as a weak backup even when it has many lines', () => {
    expect(
      backupStatus(
        file({
          path: 'src/app.ts',
          successor: { author: 'Grace Hopper', source: 'folder', changedLines: 40 },
        }),
      ),
    ).toEqual({ level: 'weak', label: 'Weak backup' });
  });

  it('marks a same-file successor with 10 or more lines as a possible backup', () => {
    expect(
      backupStatus(
        file({
          path: 'src/app.ts',
          successor: { author: 'Grace Hopper', source: 'file', changedLines: 10 },
        }),
      ),
    ).toEqual({ level: 'possible', label: 'Possible backup' });
    expect(
      backupStatus(
        file({
          path: 'src/other.ts',
          successor: { author: 'Alan Turing', source: 'file', changedLines: 25 },
        }),
      ),
    ).toEqual({ level: 'possible', label: 'Possible backup' });
  });
});

describe('successorReason', () => {
  it('explains a suggestion from the same file', () => {
    const entry = file({
      path: 'src/app.ts',
      successor: { author: 'Grace Hopper', source: 'file', changedLines: 12 },
    });

    expect(successorReason(entry)).toBe(
      'Grace Hopper changed the most lines in this file after Ada Lovelace (12 counted lines).',
    );
  });

  it('uses the singular "line" when the suggestion changed one line', () => {
    const entry = file({
      path: 'src/app.ts',
      successor: { author: 'Grace Hopper', source: 'file', changedLines: 1 },
    });

    expect(successorReason(entry)).toBe(
      'Grace Hopper changed the most lines in this file after Ada Lovelace (1 counted line).',
    );
  });

  it('explains a same-folder fallback with the folder name', () => {
    const entry = file({
      path: 'src/ui/Button.tsx',
      successor: { author: 'Grace Hopper', source: 'folder', changedLines: 8 },
    });

    expect(successorReason(entry)).toBe(
      'No one else changed this file, so the suggestion comes from its folder, src/ui: Grace Hopper changed the most lines there (8 counted lines).',
    );
  });

  it('says "the root folder" for root-level files', () => {
    const entry = file({
      path: 'README.md',
      successor: { author: 'Grace Hopper', source: 'folder', changedLines: 3 },
    });

    expect(successorReason(entry)).toBe(
      'No one else changed this file, so the suggestion comes from the root folder: Grace Hopper changed the most lines there (3 counted lines).',
    );
  });

  it('explains why there is no backup yet using the leaving author name', () => {
    const entry = file({ path: 'src/app.ts', mainAuthor: 'Ada Lovelace', successor: null });

    expect(successorReason(entry)).toBe(
      'No one else has changes counted in this file or its folder. Ask Ada Lovelace to walk a teammate through it.',
    );
  });
});
