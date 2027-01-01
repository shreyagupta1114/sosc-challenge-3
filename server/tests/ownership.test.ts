import { describe, expect, it } from 'vitest';
import { calculateOwnership, isLockFile } from '../src/ownership.js';
import type { Commit, FileChange } from '../src/parseGitLog.js';

// Small helpers so each test reads like a short story:
// who changed which file, and by how many lines.

function change(path: string, added: number, deleted = 0, binary = false): FileChange {
  return { path, added, deleted, binary };
}

function commit(author: string, ...files: FileChange[]): Commit {
  return { hash: 'abc1234', author, date: '2024-01-01T10:00:00+00:00', files };
}

const ADA = 'Ada Lovelace';
const GRACE = 'Grace Hopper';
const ALAN = 'Alan Turing';

describe('calculateOwnership', () => {
  it('gives a file changed by one person a 100% share and flags it', () => {
    const result = calculateOwnership(
      ['src/app.ts'],
      [commit(ADA, change('src/app.ts', 3, 1))],
    );

    expect(result).toEqual([
      {
        path: 'src/app.ts',
        mainAuthor: ADA,
        share: 1,
        flagged: true,
        commitCount: 1,
        otherAuthors: [],
        successor: null,
      },
    ]);
  });

  it('splits the file by added + deleted lines and lists the other authors', () => {
    // Ada: 6+1 and 4+1 = 12 lines. Grace: 5+1 = 6 lines. Alan: 2+0 = 2 lines. Total 20.
    const result = calculateOwnership(
      ['src/app.ts'],
      [
        commit(ADA, change('src/app.ts', 6, 1)),
        commit(GRACE, change('src/app.ts', 5, 1)),
        commit(ADA, change('src/app.ts', 4, 1)),
        commit(ALAN, change('src/app.ts', 2, 0)),
      ],
    );

    expect(result).toEqual([
      {
        path: 'src/app.ts',
        mainAuthor: ADA,
        share: 0.6,
        flagged: false,
        commitCount: 4,
        otherAuthors: [
          { author: GRACE, share: 0.3 },
          { author: ALAN, share: 0.1 },
        ],
        // Grace has the most lines among the other authors (6 vs Alan's 2).
        successor: { author: GRACE, source: 'file', changedLines: 6 },
      },
    ]);
  });

  describe('the 80% flag', () => {
    it('flags a file at exactly 80%', () => {
      // Ada: 3 added + 5 deleted = 8; Grace: 1 added; Alan: 1 deleted. Total 10.
      const result = calculateOwnership(
        ['app.ts'],
        [
          commit(ADA, change('app.ts', 3, 5)),
          commit(GRACE, change('app.ts', 1, 0)),
          commit(ALAN, change('app.ts', 0, 1)),
        ],
      );

      expect(result[0]).toEqual({
        path: 'app.ts',
        mainAuthor: ADA,
        share: 0.8,
        flagged: true,
        commitCount: 3,
        otherAuthors: [
          // Both have 10%, so alphabetical order decides.
          { author: ALAN, share: 0.1 },
          { author: GRACE, share: 0.1 },
        ],
        // Tie between the other authors (1 line each) also goes A-Z.
        successor: { author: ALAN, source: 'file', changedLines: 1 },
      });
    });

    it('flags 40 out of 50 lines (exactly 80%)', () => {
      const result = calculateOwnership(
        ['app.ts'],
        [commit(ADA, change('app.ts', 40)), commit(GRACE, change('app.ts', 10))],
      );

      expect(result[0].share).toBe(0.8);
      expect(result[0].flagged).toBe(true);
    });

    it('does not flag a file just below 80% (79%)', () => {
      const result = calculateOwnership(
        ['app.ts'],
        [commit(ADA, change('app.ts', 79)), commit(GRACE, change('app.ts', 21))],
      );

      expect(result[0].mainAuthor).toBe(ADA);
      expect(result[0].share).toBe(0.79);
      expect(result[0].flagged).toBe(false);
    });

    it('does not flag 79.9%, even though it would round up to 80%', () => {
      const result = calculateOwnership(
        ['app.ts'],
        [commit(ADA, change('app.ts', 799)), commit(GRACE, change('app.ts', 201))],
      );

      expect(result[0].share).toBe(0.799);
      expect(result[0].flagged).toBe(false);
    });
  });

  describe('ties between authors', () => {
    it('picks the alphabetically first author as main when shares are equal', () => {
      // Grace is listed first in the history, but Ada wins the tie.
      const result = calculateOwnership(
        ['shared.ts'],
        [commit(GRACE, change('shared.ts', 5)), commit(ADA, change('shared.ts', 5))],
      );

      expect(result[0]).toEqual({
        path: 'shared.ts',
        mainAuthor: ADA,
        share: 0.5,
        flagged: false,
        commitCount: 2,
        otherAuthors: [{ author: GRACE, share: 0.5 }],
        successor: { author: GRACE, source: 'file', changedLines: 5 },
      });
    });

    it('sorts other authors by share, then alphabetically on a tie', () => {
      // Ada 6, Grace 2, Alan 2 -> 60%, 20%, 20%.
      const result = calculateOwnership(
        ['app.ts'],
        [
          commit(ADA, change('app.ts', 6)),
          commit(GRACE, change('app.ts', 2)),
          commit(ALAN, change('app.ts', 2)),
        ],
      );

      expect(result[0].mainAuthor).toBe(ADA);
      expect(result[0].otherAuthors).toEqual([
        { author: ALAN, share: 0.2 },
        { author: GRACE, share: 0.2 },
      ]);
    });
  });

  describe('commit counts', () => {
    it('counts every counted commit that changed a file, for all authors', () => {
      const result = calculateOwnership(
        ['src/app.ts', 'docs/guide.md'],
        [
          // One commit can count for more than one file.
          commit(ADA, change('src/app.ts', 4), change('docs/guide.md', 1)),
          // Several commits by the same author each count.
          commit(ADA, change('src/app.ts', 2)),
          commit(GRACE, change('src/app.ts', 1)),
          commit(ALAN, change('src/app.ts', 1)),
        ],
      );

      const app = result.find((file) => file.path === 'src/app.ts');
      const guide = result.find((file) => file.path === 'docs/guide.md');
      expect(app?.commitCount).toBe(4);
      expect(app?.mainAuthor).toBe(ADA);
      expect(guide?.commitCount).toBe(1);
    });

    it('counts only changes that are counted for ownership', () => {
      const result = calculateOwnership(
        ['data.bin', 'src/app.ts', 'empty.ts'],
        [
          // Binary and 0/0 changes do not count toward app.ts or data.bin.
          commit(ADA, change('data.bin', 0, 0, true), change('src/app.ts', 2), change('empty.ts', 0, 0)),
          // Grace's text change to data.bin counts; her empty app.ts change does not.
          commit(GRACE, change('data.bin', 4), change('src/app.ts', 0, 0)),
          commit(ADA, change('src/app.ts', 1)),
        ],
      );

      expect(result.map((file) => [file.path, file.commitCount])).toEqual([
        ['data.bin', 1],
        ['src/app.ts', 2],
      ]);
    });

    it('counts a file only once in a single commit, even if git lists it twice', () => {
      const result = calculateOwnership(
        ['app.ts'],
        [commit(ADA, change('app.ts', 2), change('app.ts', 3))],
      );

      expect(result[0].commitCount).toBe(1);
      expect(result[0].share).toBe(1);
    });

    it('does not count commits that only touch deleted or lock files', () => {
      const result = calculateOwnership(
        ['app.ts'],
        [
          commit(ADA, change('app.ts', 1)),
          commit(GRACE, change('old.ts', 50)),
          commit(GRACE, change('package-lock.json', 500)),
        ],
      );

      expect(result).toHaveLength(1);
      expect(result[0].commitCount).toBe(1);
      expect(result[0].mainAuthor).toBe(ADA);
    });
  });

  describe('suggested successors', () => {
    it('picks the other author with the most changed lines in the file', () => {
      const result = calculateOwnership(
        ['app.ts'],
        [
          // Grace commits first, but Alan ends up with more changed lines.
          commit(GRACE, change('app.ts', 4)),
          commit(ALAN, change('app.ts', 6)),
          commit(ADA, change('app.ts', 10)),
        ],
      );

      expect(result[0].mainAuthor).toBe(ADA);
      expect(result[0].otherAuthors.map((author) => author.author)).toEqual([ALAN, GRACE]);
      expect(result[0].successor).toEqual({ author: ALAN, source: 'file', changedLines: 6 });
    });

    it('falls back to the same folder and adds up lines across its files only', () => {
      const files = [
        'src/app.ts',
        'src/a.ts',
        'src/b.ts',
        'src/deep/nested.ts',
        'other/side.ts',
      ];
      const result = calculateOwnership(files, [
        commit(ADA, change('src/app.ts', 10)),
        // Grace: 3 + 5 = 8 lines directly in src; 1000 lines are in another folder.
        commit(GRACE, change('src/a.ts', 3), change('src/b.ts', 5), change('other/side.ts', 1000)),
        // Alan: 4 + 1 = 5 lines directly in src; 1000 lines are in a subfolder.
        commit(ALAN, change('src/a.ts', 4), change('src/b.ts', 1), change('src/deep/nested.ts', 1000)),
      ]);

      // Nobody else changed src/app.ts, so look at the src folder.
      // Ada (10 lines) is the leaving main author and is never suggested.
      const app = result.find((file) => file.path === 'src/app.ts');
      expect(app?.successor).toEqual({ author: GRACE, source: 'folder', changedLines: 8 });

      // Files that do have another author use that author directly.
      // src/a.ts: Alan is main (4), so Grace (3) is suggested.
      expect(result.find((file) => file.path === 'src/a.ts')?.successor).toEqual({
        author: GRACE,
        source: 'file',
        changedLines: 3,
      });
      // src/b.ts: Grace is main (5), so Alan (1) is suggested.
      expect(result.find((file) => file.path === 'src/b.ts')?.successor).toEqual({
        author: ALAN,
        source: 'file',
        changedLines: 1,
      });
    });

    it('returns no successor when nobody else changed the file or its folder', () => {
      const result = calculateOwnership(
        ['src/app.ts', 'src/helper.ts', 'README.md'],
        [
          // Ada is the only author anywhere, so she must never be suggested
          // as her own successor.
          commit(ADA, change('src/app.ts', 10)),
          commit(ADA, change('src/helper.ts', 5)),
          commit(ADA, change('README.md', 2)),
        ],
      );

      expect(result.map((file) => [file.path, file.successor])).toEqual([
        ['README.md', null],
        ['src/app.ts', null],
        ['src/helper.ts', null],
      ]);
    });

    it('uses only files in the root folder for the root-folder fallback', () => {
      const result = calculateOwnership(
        ['README.md', 'CONTRIBUTING.md', 'src/app.ts'],
        [
          commit(ADA, change('README.md', 4)),
          commit(GRACE, change('CONTRIBUTING.md', 3)),
          // Alan's 100 lines are in src/, not in the root folder.
          commit(ALAN, change('src/app.ts', 100)),
        ],
      );

      expect(result.find((file) => file.path === 'README.md')?.successor).toEqual({
        author: GRACE,
        source: 'folder',
        changedLines: 3,
      });
    });
  });

  describe('files that are ignored', () => {
    it('ignores files that no longer exist in the repo', () => {
      const result = calculateOwnership(
        ['kept.ts'],
        [
          commit(ADA, change('deleted.ts', 100)),
          commit(GRACE, change('kept.ts', 2)),
        ],
      );

      expect(result.map((file) => file.path)).toEqual(['kept.ts']);
      expect(result[0].mainAuthor).toBe(GRACE);
    });

    it('ignores binary changes, but still counts text changes to the same path', () => {
      const result = calculateOwnership(
        ['data.bin', 'app.ts'],
        [
          commit(ADA, change('data.bin', 0, 0, true), change('app.ts', 2)),
          commit(GRACE, change('data.bin', 4)),
        ],
      );

      const binaryFile = result.find((file) => file.path === 'data.bin');
      // Ada's binary commit did not count, so Grace owns 100% of data.bin.
      expect(binaryFile).toEqual({
        path: 'data.bin',
        mainAuthor: GRACE,
        share: 1,
        flagged: true,
        commitCount: 1, // only Grace's text change counted; Ada's binary one did not
        otherAuthors: [],
        // Same-folder fallback: Ada changed 2 lines in root-level app.ts.
        successor: { author: ADA, source: 'folder', changedLines: 2 },
      });
      expect(result.find((file) => file.path === 'app.ts')?.mainAuthor).toBe(ADA);
    });

    it('ignores files with no counted lines (0 added and 0 deleted, or never changed)', () => {
      const result = calculateOwnership(
        ['kept.ts', 'empty.ts', 'never-touched.ts'],
        [
          commit(ADA, change('kept.ts', 1)),
          commit(ADA, change('empty.ts', 0, 0)),
          commit(GRACE, change('never-touched.ts', 0, 0)),
        ],
      );

      expect(result.map((file) => file.path)).toEqual(['kept.ts']);
    });

    it('does not count commits that changed no files', () => {
      const result = calculateOwnership(
        ['kept.ts'],
        [commit(ADA), commit(GRACE, change('kept.ts', 2))],
      );

      expect(result).toHaveLength(1);
      expect(result[0].mainAuthor).toBe(GRACE);
    });

    const lockNames = [
      'package-lock.json',
      'npm-shrinkwrap.json',
      'yarn.lock',
      'pnpm-lock.yaml',
      'Gemfile.lock',
      'Cargo.lock',
      'composer.lock',
      'poetry.lock',
      'Pipfile.lock',
      'go.sum',
    ];

    it('ignores every lock file, also inside subfolders', () => {
      const files = [
        'src/keep.ts',
        ...lockNames,
        ...lockNames.map((name) => `nested/folder/${name}`),
      ];

      const result = calculateOwnership(files, [
        commit(ADA, change('src/keep.ts', 1), ...lockNames.map((name) => change(name, 500))),
        commit(GRACE, ...lockNames.map((name) => change(`nested/folder/${name}`, 500))),
      ]);

      expect(result.map((file) => file.path)).toEqual(['src/keep.ts']);
    });
  });

  it('sorts flagged files first, then by main share (highest first), then by path', () => {
    const files = [
      'full.ts',
      'a-80.ts',
      'm-80.ts',
      'z-80.ts',
      'unflagged-75.ts',
      'a-half.ts',
      'b-half.ts',
    ];

    const result = calculateOwnership(files, [
      // full.ts: Ada 5/5 = 100% -> flagged
      commit(ADA, change('full.ts', 5)),
      // a-80.ts: Ada 8/10 = 80% -> flagged
      commit(ADA, change('a-80.ts', 8)),
      commit(GRACE, change('a-80.ts', 2)),
      // m-80.ts: Grace 4/5 = 80% -> flagged
      // z-80.ts: Grace 4/5 = 80% -> flagged
      commit(GRACE, change('m-80.ts', 4), change('z-80.ts', 4)),
      commit(ALAN, change('m-80.ts', 1)),
      commit(ADA, change('z-80.ts', 1)),
      // unflagged-75.ts: Ada 3/4 = 75% -> not flagged
      commit(ADA, change('unflagged-75.ts', 3)),
      commit(GRACE, change('unflagged-75.ts', 1)),
      // a-half.ts and b-half.ts: Ada 1/2 = 50% each -> not flagged
      commit(GRACE, change('a-half.ts', 1), change('b-half.ts', 1)),
      commit(ADA, change('a-half.ts', 1), change('b-half.ts', 1)),
    ]);

    expect(result.map((file) => [file.path, file.mainAuthor, file.flagged])).toEqual([
      ['full.ts', ADA, true],
      ['a-80.ts', ADA, true],
      ['m-80.ts', GRACE, true],
      ['z-80.ts', GRACE, true],
      ['unflagged-75.ts', ADA, false],
      ['a-half.ts', ADA, false],
      ['b-half.ts', ADA, false],
    ]);
  });
});

describe('isLockFile', () => {
  it.each([
    'package-lock.json',
    'yarn.lock',
    'Gemfile.lock',
    'Cargo.lock',
    'go.sum',
    'web/package-lock.json',
    'packages/app/pnpm-lock.yaml',
    'YARN.LOCK',
  ])('treats %s as a lock file', (filePath) => {
    expect(isLockFile(filePath)).toBe(true);
  });

  it.each(['package.json', 'src/lock.ts', 'docs/go.sum.md', 'my-yarn.lock.txt', 'README.md'])(
    'does not treat %s as a lock file',
    (filePath) => {
      expect(isLockFile(filePath)).toBe(false);
    },
  );
});
