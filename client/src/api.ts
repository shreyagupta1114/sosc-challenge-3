/**
 * Talks to the HandoverGit server. The browser calls /api/analyze on the Vite
 * dev server, which forwards it to Express on port 3001 (see vite.config.ts).
 */

export type AuthorShare = {
  author: string;
  /** Exact share between 0 and 1. */
  share: number;
};

export type Successor = {
  author: string;
  /** "file" = picked from this file; "folder" = same-folder fallback (not subfolders). */
  source: 'file' | 'folder';
  /** Counted lines the author changed: in this file, or across the same folder. */
  changedLines: number;
};

export type FileOwnership = {
  path: string;
  mainAuthor: string;
  /** Exact share of the main author, between 0 and 1. */
  share: number;
  /** True when the main author has 80% or more of the counted lines. */
  flagged: boolean;
  /** How many commits changed this file with counted lines (all authors). */
  commitCount: number;
  otherAuthors: AuthorShare[];
  /** Suggested person to take over, or null when there is no clear successor. */
  successor: Successor | null;
};

export class ApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Pulls the "message" text out of an error response body, if there is one. */
function messageFrom(data: unknown): string | null {
  if (data && typeof data === 'object' && 'message' in data) {
    const message = (data as { message: unknown }).message;
    if (typeof message === 'string' && message !== '') return message;
  }
  return null;
}

/**
 * Sends the pasted link to the server and returns the ownership rows.
 * Throws ApiError with a message that is safe to show to the user.
 */
export async function analyzeRepository(url: string): Promise<FileOwnership[]> {
  let response: Response;
  try {
    response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
  } catch {
    throw new ApiError('Could not reach the server. Please check that it is running and try again.');
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // The body was not JSON; handled below.
  }

  if (!response.ok) {
    // Show the server's own message (e.g. "Invalid link..." or "Repository not found...").
    throw new ApiError(messageFrom(data) ?? `The request failed (HTTP ${response.status}).`);
  }

  if (!data || typeof data !== 'object' || !Array.isArray((data as { files?: unknown }).files)) {
    throw new ApiError('The server sent an unexpected response.');
  }

  return (data as { files: FileOwnership[] }).files;
}
