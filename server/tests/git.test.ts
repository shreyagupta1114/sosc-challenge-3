import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  readRepoHistory,
  type GitResult,
  type GitRunOptions,
  type RunningGit,
  type StartGit,
} from '../src/git.js';

// These tests never touch the network or real git. A fake "startGit" stands in
// for git and answers each command immediately.

const REPO_URL = 'https://github.com/example/demo';
const SAMPLE_LOG = '@a1b2c3d|Ada Lovelace|2024-01-02T10:00:00+00:00\n\n3\t1\tsrc/app.ts\n';
const SAMPLE_FILES = ['README.md', 'src/café.ts'];

const ok = (stdout = ''): GitResult => ({
  stdout,
  stderr: '',
  exitCode: 0,
  timedOut: false,
  outputTooLarge: false,
});

const failed = (stderr = '', exitCode: number | null = 128): GitResult => ({
  stdout: '',
  stderr,
  exitCode,
  timedOut: false,
  outputTooLarge: false,
});

type RecordedCall = { args: string[]; cwd?: string };

/** Builds a fake git from a handler. Every call is recorded so tests can inspect it. */
function createFakeGit(handler: (call: RecordedCall, options: GitRunOptions) => GitResult | Promise<GitResult>) {
  const calls: RecordedCall[] = [];

  const startGit: StartGit = (args, options = {}) => {
    const call: RecordedCall = { args, cwd: options.cwd };
    calls.push(call);
    return {
      result: Promise.resolve(handler(call, options)),
      kill: () => {},
    };
  };

  return { startGit, calls };
}

/** A fake git where clone, rev-parse, ls-tree and log all succeed. */
function succeedingGit() {
  return createFakeGit(async ({ args }) => {
    if (args.includes('clone')) {
      // Pretend git wrote files into the temporary folder, including a subfolder.
      const repoDir = args[args.length - 1];
      mkdirSync(path.join(repoDir, '.git', 'objects'), { recursive: true });
      writeFileSync(path.join(repoDir, '.git', 'objects', 'pack-123.pack'), 'fake pack data');
      return ok('');
    }
    if (args.includes('rev-parse')) return ok('a1b2c3d\n');
    if (args.includes('ls-tree')) return ok(SAMPLE_FILES.map((name) => `${name}\0`).join(''));
    if (args.includes('log')) return ok(SAMPLE_LOG);
    return failed('unexpected command');
  });
}

const COMMAND_NAMES = ['clone', 'rev-parse', 'ls-tree', 'log'];

/** The git command names that were run, in order (ignores "-c key=value" options). */
function commandsOf(calls: RecordedCall[]): string[] {
  return calls.map((call) => COMMAND_NAMES.find((name) => call.args.includes(name)) ?? 'unknown');
}

describe('readRepoHistory', () => {
  it('clones with --no-checkout into a temp folder and returns the current files and raw log', async () => {
    const { startGit, calls } = succeedingGit();

    const history = await readRepoHistory(REPO_URL, { startGit });

    expect(history).toEqual({ files: SAMPLE_FILES, log: SAMPLE_LOG });
    expect(commandsOf(calls)).toEqual(['clone', 'rev-parse', 'ls-tree', 'log']);

    // Clone: full clone (no --depth), no checkout, credentials disabled, "--" before the URL.
    const cloneArgs = calls[0].args;
    expect(cloneArgs).toEqual([
      '-c', 'credential.helper=',
      '-c', 'core.quotepath=false',
      'clone', '--no-checkout', '--',
      REPO_URL, expect.any(String),
    ]);

    const repoDir = cloneArgs[cloneArgs.length - 1];
    expect(path.basename(repoDir)).toMatch(/^handovergit-/);
    expect(calls[0].cwd).toBeUndefined();

    // The other commands run inside that temporary folder.
    expect(calls[1].cwd).toBe(repoDir);
    expect(calls[2].cwd).toBe(repoDir);
    expect(calls[3].cwd).toBe(repoDir);

    // ls-tree lists HEAD with -z (NUL-separated names) and no path quoting.
    expect(calls[2].args).toEqual([
      '-c', 'core.quotepath=false',
      'ls-tree', '-r', '--name-only', '-z', 'HEAD',
    ]);

    // Log: exactly the command from the plan, plus quotepath and mailmap settings.
    expect(calls[3].args).toEqual([
      '-c', 'credential.helper=',
      '-c', 'core.quotepath=false',
      '-c', 'mailmap.blob=HEAD:.mailmap',
      'log', '--no-renames', '--numstat', '--use-mailmap', '--format=@%h|%aN|%aI',
    ]);
  });

  it('deletes the temporary folder, with everything inside it, after a successful run', async () => {
    const { startGit, calls } = succeedingGit();

    await readRepoHistory(REPO_URL, { startGit });

    const repoDir = calls[0].args[calls[0].args.length - 1];
    expect(existsSync(repoDir)).toBe(false);
  });

  it('uses a different temporary folder for every run', async () => {
    const first = succeedingGit();
    const second = succeedingGit();

    await readRepoHistory(REPO_URL, { startGit: first.startGit });
    await readRepoHistory(REPO_URL, { startGit: second.startGit });

    const firstDir = first.calls[0].args[first.calls[0].args.length - 1];
    const secondDir = second.calls[0].args[second.calls[0].args.length - 1];

    expect(firstDir).not.toBe(secondDir);
    expect(existsSync(firstDir)).toBe(false);
    expect(existsSync(secondDir)).toBe(false);
  });

  describe('empty repository', () => {
    it('reports NO_COMMITS before running ls-tree or log, and still deletes the folder', async () => {
      const { startGit, calls } = createFakeGit(({ args }) => {
        if (args.includes('clone')) {
          const repoDir = args[args.length - 1];
          writeFileSync(path.join(repoDir, 'HEAD'), 'ref: refs/heads/main\n');
          return ok('');
        }
        if (args.includes('rev-parse')) return failed('fatal: Needed a single revision');
        throw new Error(`git should not run this command: ${args.join(' ')}`);
      });

      await expect(readRepoHistory(REPO_URL, { startGit })).rejects.toMatchObject({
        name: 'GitError',
        code: 'NO_COMMITS',
        message: expect.stringMatching(/no commits/i),
      });

      // Only clone and rev-parse ran; ls-tree and log never did.
      expect(commandsOf(calls)).toEqual(['clone', 'rev-parse']);

      const repoDir = calls[0].args[calls[0].args.length - 1];
      expect(existsSync(repoDir)).toBe(false);
    });
  });

  describe('when cloning fails', () => {
    it.each([
      ['GitHub says the repository was not found', "remote: Repository not found.\nfatal: repository 'https://github.com/example/demo/' not found"],
      ['git could not ask for a username (private or missing repo)', "fatal: could not read Username for 'https://github.com': terminal prompts disabled"],
      ['authentication failed', 'remote: Invalid username or token.\nfatal: Authentication failed for https://github.com/example/demo/'],
    ])('reports REPO_NOT_FOUND when %s', async (_label, stderr) => {
      const { startGit, calls } = createFakeGit(({ args }) => {
        if (args.includes('clone')) {
          const repoDir = args[args.length - 1];
          writeFileSync(path.join(repoDir, 'partial-clone'), 'left behind');
          return failed(stderr);
        }
        throw new Error('no other command should run after a failed clone');
      });

      await expect(readRepoHistory(REPO_URL, { startGit })).rejects.toMatchObject({
        name: 'GitError',
        code: 'REPO_NOT_FOUND',
        message: expect.stringMatching(/repository not found/i),
      });

      expect(commandsOf(calls)).toEqual(['clone']);
      const repoDir = calls[0].args[calls[0].args.length - 1];
      expect(existsSync(repoDir)).toBe(false);
    });

    it('reports GIT_FAILED for any other clone error and still deletes the folder', async () => {
      const { startGit, calls } = createFakeGit(({ args }) => {
        if (args.includes('clone')) {
          return failed('fatal: unable to access the remote: Could not resolve host: github.com');
        }
        throw new Error('no other command should run after a failed clone');
      });

      await expect(readRepoHistory(REPO_URL, { startGit })).rejects.toMatchObject({
        name: 'GitError',
        code: 'GIT_FAILED',
        message: expect.stringMatching(/could not clone/i),
      });

      const repoDir = calls[0].args[calls[0].args.length - 1];
      expect(existsSync(repoDir)).toBe(false);
    });

    it('reports REPO_TIMEOUT (not REPO_TOO_LARGE) when the clone hits the 60 second timeout', async () => {
      const { startGit, calls } = createFakeGit(({ args }) => {
        if (args.includes('clone')) return { ...failed('', null), timedOut: true };
        throw new Error('no other command should run after a timed-out clone');
      });

      await expect(readRepoHistory(REPO_URL, { startGit })).rejects.toMatchObject({
        name: 'GitError',
        code: 'REPO_TIMEOUT',
        message: expect.stringMatching(/took longer than 60 seconds/i),
      });

      const repoDir = calls[0].args[calls[0].args.length - 1];
      expect(existsSync(repoDir)).toBe(false);
    });

    it('reports GIT_FAILED when git is not installed', async () => {
      const { startGit, calls } = createFakeGit(({ args }) => {
        if (args.includes('clone')) return { ...failed('', null), launchError: 'ENOENT' };
        throw new Error('no other command should run when git cannot start');
      });

      await expect(readRepoHistory(REPO_URL, { startGit })).rejects.toMatchObject({
        name: 'GitError',
        code: 'GIT_FAILED',
        message: expect.stringMatching(/git is not available/i),
      });

      const repoDir = calls[0].args[calls[0].args.length - 1];
      expect(existsSync(repoDir)).toBe(false);
    });
  });

  describe('size limit', () => {
    it('kills a running clone as soon as the temporary folder passes the limit', async () => {
      let repoDir = '';
      let killed = false;

      const startGit: StartGit = (args): RunningGit => {
        if (!args.includes('clone')) {
          throw new Error('no other git command should run after the clone was stopped');
        }
        repoDir = args[args.length - 1];

        // Pretend git has already downloaded a 4 KB pack file...
        mkdirSync(path.join(repoDir, '.git'), { recursive: true });
        writeFileSync(path.join(repoDir, '.git', 'big.pack'), Buffer.alloc(4096));

        // ...and keeps running until someone kills it.
        let finish!: (result: GitResult) => void;
        const result = new Promise<GitResult>((resolve) => {
          finish = resolve;
        });

        return {
          result,
          kill: () => {
            killed = true;
            finish(failed('', null)); // git reports "killed" with no exit code
          },
        };
      };

      await expect(
        readRepoHistory(REPO_URL, {
          startGit,
          maxRepoBytes: 1024, // 1 KB limit for the test
          sizeCheckIntervalMs: 10, // look at the folder every 10 ms
        }),
      ).rejects.toMatchObject({
        name: 'GitError',
        code: 'REPO_TOO_LARGE',
        message: expect.stringMatching(/too large/i),
      });

      expect(killed).toBe(true);
      expect(existsSync(repoDir)).toBe(false);
    });

    it('also checks the final size when the clone finishes before the timer fires', async () => {
      const { startGit, calls } = createFakeGit(({ args }) => {
        if (args.includes('clone')) {
          const repoDir = args[args.length - 1];
          writeFileSync(path.join(repoDir, 'big.pack'), Buffer.alloc(4096));
          return ok('');
        }
        throw new Error('no other git command should run after an oversized clone');
      });

      await expect(
        readRepoHistory(REPO_URL, {
          startGit,
          maxRepoBytes: 1024,
          sizeCheckIntervalMs: 60_000, // timer will not fire during this test
        }),
      ).rejects.toMatchObject({ name: 'GitError', code: 'REPO_TOO_LARGE' });

      expect(commandsOf(calls)).toEqual(['clone']);
      const repoDir = calls[0].args[calls[0].args.length - 1];
      expect(existsSync(repoDir)).toBe(false);
    });
  });

  it('reports REPO_TIMEOUT when reading the history runs out of time, and deletes the folder', async () => {
    const { startGit, calls } = createFakeGit(({ args }) => {
      if (args.includes('clone')) return ok('');
      if (args.includes('rev-parse')) return ok('a1b2c3d\n');
      if (args.includes('ls-tree')) return ok('README.md\0');
      if (args.includes('log')) return { ...failed('', null), timedOut: true };
      throw new Error(`unexpected command: ${args.join(' ')}`);
    });

    await expect(readRepoHistory(REPO_URL, { startGit })).rejects.toMatchObject({
      name: 'GitError',
      code: 'REPO_TIMEOUT',
      message: expect.stringMatching(/reading the history took longer than 60 seconds/i),
    });

    const repoDir = calls[0].args[calls[0].args.length - 1];
    expect(existsSync(repoDir)).toBe(false);
  });

  it('deletes the temporary folder when a later git command fails', async () => {
    const { startGit, calls } = createFakeGit(({ args }) => {
      if (args.includes('clone')) {
        const repoDir = args[args.length - 1];
        writeFileSync(path.join(repoDir, 'some-file'), 'data');
        return ok('');
      }
      if (args.includes('rev-parse')) return ok('a1b2c3d\n');
      if (args.includes('ls-tree')) return failed("fatal: not a tree object");
      throw new Error('log should not run when ls-tree failed');
    });

    await expect(readRepoHistory(REPO_URL, { startGit })).rejects.toMatchObject({
      name: 'GitError',
      code: 'GIT_FAILED',
      message: expect.stringMatching(/could not list the files/i),
    });

    expect(commandsOf(calls)).toEqual(['clone', 'rev-parse', 'ls-tree']);
    const repoDir = calls[0].args[calls[0].args.length - 1];
    expect(existsSync(repoDir)).toBe(false);
  });
});
