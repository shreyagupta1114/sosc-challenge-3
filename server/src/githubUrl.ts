/**
 * Link validation for HandoverGit.
 *
 * Accepts only links shaped like:
 *   https://github.com/owner/repo
 * with an optional trailing slash and/or a trailing ".git".
 *
 * Everything else (http, other hosts, extra paths, query strings, ...)
 * is rejected with a message that can be shown directly to the user.
 */

export type ParseGitHubUrlResult =
  | { ok: true; owner: string; repo: string }
  | { ok: false; message: string };

const EMPTY_MESSAGE = 'Please paste a GitHub repository link.';
const INVALID_MESSAGE = 'Invalid link. Use the format https://github.com/owner/repo.';

// owner: 1-39 characters, letters/digits/hyphens, cannot start or end with "-"
// repo:  one or more letters/digits/".", "_", "-", then optional ".git", then optional "/"
// The repo part is "lazy" (+?) so that ".git" is treated as a suffix
// rather than as part of the repo name.
const LINK_PATTERN =
  /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/;

const MAX_REPO_LENGTH = 100;

export function parseGitHubUrl(input: unknown): ParseGitHubUrlResult {
  if (typeof input !== 'string' || input.trim() === '') {
    return { ok: false, message: EMPTY_MESSAGE };
  }

  const match = LINK_PATTERN.exec(input.trim());
  if (!match) {
    return { ok: false, message: INVALID_MESSAGE };
  }

  const owner = match[1];
  const repo = match[2];

  // "." and ".." are not real repo names (and are risky as folder names).
  // ".git" on its own is a suffix with no repo name in front of it.
  if (repo === '.' || repo === '..' || repo === '.git' || repo.length > MAX_REPO_LENGTH) {
    return { ok: false, message: INVALID_MESSAGE };
  }

  return { ok: true, owner, repo };
}
