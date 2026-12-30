import { describe, expect, it } from 'vitest';
import { isBotAuthor, parseGitLog } from '../src/parseGitLog.js';

// All tests use sample text shaped exactly like the output of:
//   git log --no-renames --numstat --use-mailmap --format="@%h|%aN|%aI"
// No real git or network is needed.

describe('parseGitLog', () => {
  it('parses one commit with its added and deleted line counts', () => {
    const log = [
      '@a1b2c3d|Ada Lovelace|2024-01-02T10:00:00+00:00',
      '',
      '3\t1\tsrc/app.ts',
      '0\t2\tREADME.md',
      '',
    ].join('\n');

    expect(parseGitLog(log)).toEqual([
      {
        hash: 'a1b2c3d',
        author: 'Ada Lovelace',
        date: '2024-01-02T10:00:00+00:00',
        files: [
          { path: 'src/app.ts', added: 3, deleted: 1, binary: false },
          { path: 'README.md', added: 0, deleted: 2, binary: false },
        ],
      },
    ]);
  });

  it('parses several commits in a row (newest first, as git prints them)', () => {
    const log = [
      '@c3c3c3c|Grace Hopper|2024-02-01T09:30:00+00:00',
      '',
      '10\t0\tsrc/new.ts',
      '@b2b2b2b|Ada Lovelace|2024-01-15T08:00:00+00:00',
      '',
      '2\t5\tsrc/app.ts',
      '@a1a1a1a|Alan Turing|2024-01-02T10:00:00+00:00',
      '',
      '1\t0\tsrc/app.ts',
      '4\t0\tREADME.md',
      '',
    ].join('\n');

    const commits = parseGitLog(log);

    expect(commits.map((commit) => commit.hash)).toEqual(['c3c3c3c', 'b2b2b2b', 'a1a1a1a']);
    expect(commits.map((commit) => commit.author)).toEqual(['Grace Hopper', 'Ada Lovelace', 'Alan Turing']);
    expect(commits[0].files).toEqual([{ path: 'src/new.ts', added: 10, deleted: 0, binary: false }]);
    expect(commits[1].files).toEqual([{ path: 'src/app.ts', added: 2, deleted: 5, binary: false }]);
    expect(commits[2].files).toHaveLength(2);
  });

  it('keeps non-English names and spaces in file paths exactly as they are', () => {
    const log = [
      '@abc1234|Sofia Müller|2024-03-01T12:00:00+01:00',
      '',
      '1\t1\tsrc/café.ts',
      '2\t0\tdocs/My File.md',
      '5\t0\tsrc/日本語.txt',
      '',
    ].join('\n');

    const [commit] = parseGitLog(log);

    expect(commit.files.map((file) => file.path)).toEqual([
      'src/café.ts',
      'docs/My File.md',
      'src/日本語.txt',
    ]);
  });

  it('marks binary files (shown as "-") and gives them zero line counts', () => {
    const log = [
      '@abc1234|Ada Lovelace|2024-01-02T10:00:00+00:00',
      '',
      '-\t-\tassets/logo.png',
      '5\t2\tindex.html',
      '-\t-\tfonts/inter.woff2',
      '',
    ].join('\n');

    const [commit] = parseGitLog(log);

    expect(commit.files).toEqual([
      { path: 'assets/logo.png', added: 0, deleted: 0, binary: true },
      { path: 'index.html', added: 5, deleted: 2, binary: false },
      { path: 'fonts/inter.woff2', added: 0, deleted: 0, binary: true },
    ]);
  });

  it('returns an empty list for empty or blank output', () => {
    expect(parseGitLog('')).toEqual([]);
    expect(parseGitLog('\n\n   \n')).toEqual([]);
  });

  it('keeps commits that changed no files (for example empty or merge commits)', () => {
    const log = [
      '@ddd4444|Grace Hopper|2024-03-01T10:00:00+00:00',
      '',
      '@ccc3333|Ada Lovelace|2024-02-01T10:00:00+00:00',
      '',
      '1\t0\tsrc/app.ts',
      '@bbb2222|Alan Turing|2024-01-15T10:00:00+00:00',
      '',
      '@aaa1111|Ada Lovelace|2024-01-01T10:00:00+00:00',
      '',
      '2\t0\tsrc/app.ts',
      '',
    ].join('\n');

    const commits = parseGitLog(log);

    expect(commits.map((commit) => [commit.author, commit.files.length])).toEqual([
      ['Grace Hopper', 0],
      ['Ada Lovelace', 1],
      ['Alan Turing', 0],
      ['Ada Lovelace', 1],
    ]);
  });

  it('keeps the whole author name when it contains "|"', () => {
    const log = [
      '@abc1234|Ana | Maria Silva|2024-06-01T12:00:00-03:00',
      '',
      '4\t1\tsrc/app.ts',
      '@def5678|Team A | Team B|2024-05-01T09:00:00+00:00',
      '',
      '1\t0\tREADME.md',
      '',
    ].join('\n');

    const commits = parseGitLog(log);

    expect(commits).toEqual([
      {
        hash: 'abc1234',
        author: 'Ana | Maria Silva',
        date: '2024-06-01T12:00:00-03:00',
        files: [{ path: 'src/app.ts', added: 4, deleted: 1, binary: false }],
      },
      {
        hash: 'def5678',
        author: 'Team A | Team B',
        date: '2024-05-01T09:00:00+00:00',
        files: [{ path: 'README.md', added: 1, deleted: 0, binary: false }],
      },
    ]);
  });

  it('skips bot commits completely, including their file changes', () => {
    const log = [
      '@human11|Ada Lovelace|2024-03-01T10:00:00+00:00',
      '',
      '2\t0\tsrc/app.ts',
      '@bot2222|dependabot[bot]|2024-02-15T10:00:00+00:00',
      '',
      '50\t40\tpackage-lock.json',
      '1\t1\tpackage.json',
      '@bot3333|renovate[bot]|2024-02-10T10:00:00+00:00',
      '',
      '9\t9\tyarn.lock',
      '@human44|Grace Hopper|2024-02-01T10:00:00+00:00',
      '',
      '7\t3\tsrc/app.ts',
      '',
    ].join('\n');

    const commits = parseGitLog(log);

    expect(commits.map((commit) => commit.author)).toEqual(['Ada Lovelace', 'Grace Hopper']);
    // The bot's file lines did not leak into the human commit above them.
    expect(commits[0].files).toEqual([{ path: 'src/app.ts', added: 2, deleted: 0, binary: false }]);
    expect(commits[1].files).toEqual([{ path: 'src/app.ts', added: 7, deleted: 3, binary: false }]);
  });

  it('skips a bot commit even when it is the first or last one', () => {
    const log = [
      '@bot0001|github-actions[bot]|2024-03-02T10:00:00+00:00',
      '',
      '1\t0\tgenerated.txt',
      '@human11|Ada Lovelace|2024-03-01T10:00:00+00:00',
      '',
      '3\t0\tmain.py',
      '@bot0002|some-tool[bot]|2024-02-28T10:00:00+00:00',
      '',
      '1\t0\tother.txt',
      '',
    ].join('\n');

    const commits = parseGitLog(log);

    expect(commits.map((commit) => commit.author)).toEqual(['Ada Lovelace']);
    expect(commits[0].files).toEqual([{ path: 'main.py', added: 3, deleted: 0, binary: false }]);
  });

  it('keeps people whose names merely contain "bot"', () => {
    const log = [
      '@abc1234|Botanist Ana|2024-03-01T10:00:00+00:00',
      '',
      '1\t0\ta.txt',
      '@def5678|Robot Lover|2024-02-01T10:00:00+00:00',
      '',
      '1\t0\tb.txt',
      '',
    ].join('\n');

    expect(parseGitLog(log).map((commit) => commit.author)).toEqual(['Botanist Ana', 'Robot Lover']);
  });

  it('handles Windows line endings (CRLF)', () => {
    const log = '@a1b2c3d|Ada Lovelace|2024-01-02T10:00:00+00:00\r\n\r\n3\t1\tsrc/app.ts\r\n';

    expect(parseGitLog(log)).toEqual([
      {
        hash: 'a1b2c3d',
        author: 'Ada Lovelace',
        date: '2024-01-02T10:00:00+00:00',
        files: [{ path: 'src/app.ts', added: 3, deleted: 1, binary: false }],
      },
    ]);
  });

  it('ignores stray or malformed lines instead of crashing', () => {
    const log = [
      'this line is not a commit',
      '@broken-header-without-bars',
      '@a1b2c3d|Ada Lovelace|2024-01-02T10:00:00+00:00',
      '',
      'not a numstat line',
      'abc\tdef\tsrc/app.ts',
      '2\t-\tsrc/weird.ts',
      '1\t0',
      '3\t1\tsrc/app.ts',
      '',
    ].join('\n');

    expect(parseGitLog(log)).toEqual([
      {
        hash: 'a1b2c3d',
        author: 'Ada Lovelace',
        date: '2024-01-02T10:00:00+00:00',
        files: [{ path: 'src/app.ts', added: 3, deleted: 1, binary: false }],
      },
    ]);
  });
});

describe('isBotAuthor', () => {
  it.each([
    'dependabot[bot]',
    'renovate[bot]',
    'github-actions[bot]',
    'some-tool[bot]',
    'Dependabot[BOT]',
    '  dependabot[bot]  ',
  ])('treats %s as a bot', (name) => {
    expect(isBotAuthor(name)).toBe(true);
  });

  it.each(['Ada Lovelace', 'Botanist Ana', 'Robot Lover', 'dependabot', 'Ana [bot] fan', ''])(
    'does not treat %s as a bot',
    (name) => {
      expect(isBotAuthor(name)).toBe(false);
    },
  );
});
