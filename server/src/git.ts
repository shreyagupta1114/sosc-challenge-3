import { execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** Limits that protect the server from huge or slow repositories. */
export const CLONE_TIMEOUT_MS = 60_000; // 60 seconds
export const MAX_REPO_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_OUTPUT_BYTES = 50 * 1024 * 1024; // 50 MB of text from one git command
export const SIZE_CHECK_INTERVAL_MS = 250;

export type GitErrorCode =
  | 'REPO_NOT_FOUND'
  | 'REPO_TOO_LARGE'
  | 'REPO_TIMEOUT'
  | 'NO_COMMITS'
  | 'GIT_FAILED';

/**
 * An error whose message is safe to show to the user.
 * `code` tells the API which HTTP status to use later.
 */
export class GitError extends Error {
  readonly code: GitErrorCode;

  constructor(code: GitErrorCode, message: string) {
    super(message);
    this.name = 'GitError';
    this.code = code;
  }
}

export type RepoHistory = {
  /** Paths of files that exist in the latest commit (HEAD). */
  files: string[];
  /** Raw output of git log. It gets parsed into commits in the next step. */
  log: string;
};

/** The outcome of one git command. It never rejects, so callers can inspect failures. */
export type GitResult = {
  stdout: string;
  stderr: string;
  /** 0 when git succeeded, non-zero when it failed, null if killed or never started. */
  exitCode: number | null;
  timedOut: boolean;
  outputTooLarge: boolean;
  /** Set when git could not be started at all (for example, git is not installed). */
  launchError?: string;
};

export type GitRunOptions = { cwd?: string; timeoutMs?: number };
export type RunningGit = { result: Promise<GitResult>; kill: () => void };

/** Starts one git command. Tests pass a fake one so no real git or network is needed. */
export type StartGit = (args: string[], options?: GitRunOptions) => RunningGit;

/**
 * The real git runner. It uses execFile, which runs the git program directly
 * with a list of arguments. No shell is involved, so nothing in the arguments
 * can be interpreted as a shell command.
 */
const startGitWithExecFile: StartGit = (args, options = {}) => {
  let child: ChildProcess | undefined;
  let killedByUs = false;

  const result = new Promise<GitResult>((resolve) => {
    child = execFile(
      'git',
      args,
      {
        cwd: options.cwd,
        timeout: options.timeoutMs ?? CLONE_TIMEOUT_MS,
        maxBuffer: MAX_OUTPUT_BYTES,
        windowsHide: true,
        env: {
          ...process.env,
          // Never wait for a password. Private or missing repos fail immediately.
          GIT_TERMINAL_PROMPT: '0',
          GCM_INTERACTIVE: 'never',
          // Keep git's messages in English so the stderr patterns below match.
          LC_ALL: 'C',
        },
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ stdout, stderr, exitCode: 0, timedOut: false, outputTooLarge: false });
          return;
        }

        const execError = error as NodeJS.ErrnoException & { killed?: boolean };
        const exitCode = typeof execError.code === 'number' ? execError.code : null;
        const outputTooLarge = execError.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
        // execFile sets killed=true when its own timeout stopped the process.
        const timedOut = !killedByUs && !outputTooLarge && execError.killed === true;
        const neverStarted = exitCode === null && !timedOut && !outputTooLarge && !killedByUs;

        resolve({
          stdout,
          stderr,
          exitCode,
          timedOut,
          outputTooLarge,
          launchError: neverStarted ? String(execError.code ?? 'unknown error') : undefined,
        });
      },
    );
  });

  return {
    result,
    kill: () => {
      killedByUs = true;
      child?.kill();
    },
  };
};

/** Adds up the size of every file inside a folder, including subfolders. */
async function getDirectorySize(dir: string): Promise<number> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0; // The folder is not there (yet), or it was already deleted.
  }

  let total = 0;
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += await getDirectorySize(fullPath);
    } else if (entry.isFile()) {
      try {
        total += (await fs.stat(fullPath)).size;
      } catch {
        // The file disappeared while we were measuring; just skip it.
      }
    }
  }
  return total;
}

/** Git's stderr hints that the repository is missing or private. */
const NOT_FOUND_PATTERNS = [
  /repository .*not found/i, // "remote: Repository not found." / "repository '...' not found"
  /could not read username/i, // GitHub asks for a username when a repo is private or missing
  /terminal prompts disabled/i,
  /authentication failed/i,
  /returned error: 404/i,
];

function looksLikeNotFound(stderr: string): boolean {
  return NOT_FOUND_PATTERNS.some((pattern) => pattern.test(stderr));
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

function formatDuration(ms: number): string {
  return ms >= 1000 ? `${Math.round(ms / 1000)} seconds` : `${ms} milliseconds`;
}

/** User-facing message for a git command that ran out of time. */
function tooLongMessage(doing: string, timeoutMs: number): string {
  return `${doing} took longer than ${formatDuration(timeoutMs)}, so this repository is probably too large.`;
}

export type ReadRepoHistoryOptions = {
  /** Replace the real git runner (used by tests). */
  startGit?: StartGit;
  timeoutMs?: number;
  maxRepoBytes?: number;
  sizeCheckIntervalMs?: number;
};

/**
 * Clones a public repository into a temporary folder, reads its list of
 * current files and its full git log, then deletes the folder again.
 *
 * `cloneUrl` must already be validated by parseGitHubUrl and rebuilt as
 * https://github.com/<owner>/<repo>.
 */
export async function readRepoHistory(
  cloneUrl: string,
  options: ReadRepoHistoryOptions = {},
): Promise<RepoHistory> {
  const startGit = options.startGit ?? startGitWithExecFile;
  const timeoutMs = options.timeoutMs ?? CLONE_TIMEOUT_MS;
  const maxRepoBytes = options.maxRepoBytes ?? MAX_REPO_BYTES;
  const sizeCheckIntervalMs = options.sizeCheckIntervalMs ?? SIZE_CHECK_INTERVAL_MS;

  // A fresh, unique folder for this request, e.g. .../Temp/handovergit-a1B2c3
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'handovergit-'));

  try {
    await cloneRepository(startGit, cloneUrl, repoDir, { timeoutMs, maxRepoBytes, sizeCheckIntervalMs });

    // An empty repository has no HEAD commit. Check this before ls-tree,
    // because "ls-tree HEAD" would fail with a confusing error on it.
    const head = await startGit(['rev-parse', '--verify', 'HEAD'], { cwd: repoDir, timeoutMs }).result;
    if (head.timedOut) {
      throw new GitError('REPO_TIMEOUT', tooLongMessage('Checking the repository', timeoutMs));
    }
    if (head.exitCode !== 0) {
      throw new GitError('NO_COMMITS', 'This repository has no commits yet.');
    }

    // List the files that exist in the latest commit. This works without a
    // checkout because the commit itself (the tree) is in the cloned data.
    const tree = await startGit(
      ['-c', 'core.quotepath=false', 'ls-tree', '-r', '--name-only', '-z', 'HEAD'],
      { cwd: repoDir, timeoutMs },
    ).result;
    if (tree.timedOut) {
      throw new GitError('REPO_TIMEOUT', tooLongMessage('Listing the files', timeoutMs));
    }
    if (tree.exitCode !== 0) {
      throw new GitError('GIT_FAILED', 'Could not list the files in this repository.');
    }
    // -z separates names with NUL characters, so file names stay exactly as they are.
    const files = tree.stdout.split('\0').filter((name) => name !== '');

    // Read the whole history. Note the three -c settings:
    //  - credential.helper=        disable saved credentials (no password prompts)
    //  - core.quotepath=false      show non-English file names as real characters
    //  - mailmap.blob=HEAD:.mailmap use the repo's .mailmap even without a checkout
    const log = await startGit(
      [
        '-c', 'credential.helper=',
        '-c', 'core.quotepath=false',
        '-c', 'mailmap.blob=HEAD:.mailmap',
        'log', '--no-renames', '--numstat', '--use-mailmap', '--format=@%h|%aN|%aI',
      ],
      { cwd: repoDir, timeoutMs },
    ).result;
    if (log.exitCode !== 0) {
      if (log.timedOut) {
        throw new GitError('REPO_TIMEOUT', tooLongMessage('Reading the history', timeoutMs));
      }
      if (log.outputTooLarge) {
        throw new GitError('REPO_TOO_LARGE', 'This repository has too much history to process.');
      }
      throw new GitError('GIT_FAILED', "Could not read this repository's history.");
    }

    return { files, log: log.stdout };
  } finally {
    // Runs after success and after every failure: the temporary folder always goes.
    await fs.rm(repoDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch((error) => {
      // Log instead of throwing, so a cleanup problem never hides the real result.
      console.error(`HandoverGit: could not delete temporary folder ${repoDir}:`, error);
    });
  }
}

type CloneLimits = { timeoutMs: number; maxRepoBytes: number; sizeCheckIntervalMs: number };

async function cloneRepository(
  startGit: StartGit,
  cloneUrl: string,
  repoDir: string,
  limits: CloneLimits,
): Promise<void> {
  const { timeoutMs, maxRepoBytes, sizeCheckIntervalMs } = limits;
  const tooLargeMessage = `This repository is too large to analyze (limit: ${formatSize(maxRepoBytes)}).`;

  // "--" tells git that what follows is the URL and folder, never an option.
  // There is no --depth flag, so the full history is downloaded.
  const clone = startGit(
    ['-c', 'credential.helper=', '-c', 'core.quotepath=false', 'clone', '--no-checkout', '--', cloneUrl, repoDir],
    { timeoutMs },
  );

  // While git is downloading, keep measuring the folder on disk. As soon as it
  // grows past the limit, stop the clone instead of waiting for it to finish.
  let sizeExceeded = false;
  let cloneFinished = false;
  let checking = false;

  const timer = setInterval(() => {
    if (checking || cloneFinished || sizeExceeded) return;
    checking = true;
    getDirectorySize(repoDir)
      .then((size) => {
        if (!cloneFinished && size > maxRepoBytes) {
          sizeExceeded = true;
          clone.kill();
        }
      })
      .catch(() => {
        // Ignore: files can vanish while we are measuring them.
      })
      .finally(() => {
        checking = false;
      });
  }, sizeCheckIntervalMs);

  let result: GitResult;
  try {
    result = await clone.result;
  } finally {
    cloneFinished = true;
    clearInterval(timer);
  }

  if (sizeExceeded) {
    throw new GitError('REPO_TOO_LARGE', tooLargeMessage);
  }

  if (result.exitCode !== 0) {
    if (result.timedOut) {
      throw new GitError('REPO_TIMEOUT', tooLongMessage('Cloning', timeoutMs));
    }
    if (result.outputTooLarge) {
      throw new GitError('REPO_TOO_LARGE', tooLargeMessage);
    }
    if (result.launchError) {
      throw new GitError('GIT_FAILED', 'Git is not available on the server. Please try again later.');
    }
    if (looksLikeNotFound(result.stderr)) {
      throw new GitError(
        'REPO_NOT_FOUND',
        'Repository not found. Check the link, and make sure the repository is public.',
      );
    }
    throw new GitError('GIT_FAILED', 'Could not clone this repository. Please try again later.');
  }

  // The timer only looks now and then, so check once more after the clone ends.
  const finalSize = await getDirectorySize(repoDir);
  if (finalSize > maxRepoBytes) {
    throw new GitError('REPO_TOO_LARGE', tooLargeMessage);
  }
}
