import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { GitError } from '../src/git.js';
import type { RepoHistory } from '../src/git.js';

// These tests start the real Express app on a random local port and call it
// with fetch. Only the git work (readRepoHistory) is replaced by a fake, so
// there is no network access to GitHub and no real cloning.

type FakeReadRepoHistory = (cloneUrl: string) => Promise<RepoHistory>;

type TestServer = { url: string; close: () => Promise<void> };

let servers: TestServer[] = [];

async function startServer(readRepoHistory: FakeReadRepoHistory): Promise<TestServer> {
  const app = createApp({ readRepoHistory });

  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const { port } = server.address() as AddressInfo;

  const testServer: TestServer = {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
  servers.push(testServer);
  return testServer;
}

afterEach(async () => {
  await Promise.all(servers.map((server) => server.close()));
  servers = [];
  vi.restoreAllMocks();
});

function postJson(server: TestServer, body: unknown) {
  return fetch(`${server.url}/api/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function postRaw(server: TestServer, body: string, contentType?: string) {
  return fetch(`${server.url}/api/analyze`, {
    method: 'POST',
    headers: contentType ? { 'Content-Type': contentType } : undefined,
    body,
  });
}

const VALID_URL = 'https://github.com/octocat/Hello-World';
const INVALID_LINK_MESSAGE = 'Invalid link. Use the format https://github.com/owner/repo.';
const EMPTY_LINK_MESSAGE = 'Please paste a GitHub repository link.';
const INTERNAL_MESSAGE = 'Something went wrong while analyzing this repository. Please try again.';

// A small fake history:
//  - Ada:   src/app.ts +3/-1, package-lock.json +50
//  - Grace: src/app.ts +1,    old.ts (deleted, so not in "files")
//  - bot:   src/app.ts +30    (must be ignored)
const SAMPLE_LOG = [
  '@c1c1c1c|Ada Lovelace|2024-01-02T10:00:00+00:00',
  '',
  '3\t1\tsrc/app.ts',
  '50\t0\tpackage-lock.json',
  '@b2b2b2b|Grace Hopper|2024-01-01T10:00:00+00:00',
  '',
  '1\t0\tsrc/app.ts',
  '9\t9\told.ts',
  '@b07b07b|dependabot[bot]|2023-12-31T10:00:00+00:00',
  '',
  '30\t0\tsrc/app.ts',
  '',
].join('\n');

describe('POST /api/analyze', () => {
  it('returns the ownership rows and clones the URL built from the checked owner and repo', async () => {
    const cloneUrls: string[] = [];
    const server = await startServer(async (cloneUrl) => {
      cloneUrls.push(cloneUrl);
      return { files: ['src/app.ts', 'package-lock.json'], log: SAMPLE_LOG };
    });

    // The pasted link has spaces, a .git suffix and a trailing slash.
    const response = await postJson(server, {
      url: '  https://github.com/octocat/Hello-World.git/  ',
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/application\/json/);
    expect(await response.json()).toEqual({
      files: [
        {
          path: 'src/app.ts',
          mainAuthor: 'Ada Lovelace',
          share: 0.8, // (3+1) out of (3+1) + 1
          flagged: true,
          commitCount: 2, // Ada's commit and Grace's commit; the bot commit is skipped
          otherAuthors: [{ author: 'Grace Hopper', share: 0.2 }],
          successor: { author: 'Grace Hopper', source: 'file', changedLines: 1 },
        },
      ],
    });

    // git is called with our own clean URL, never with the raw input text.
    expect(cloneUrls).toEqual(['https://github.com/octocat/Hello-World']);
  });

  it('returns an empty files list when there are no counted changes', async () => {
    const server = await startServer(async () => ({
      files: ['README.md'],
      log: '@c1c1c1c|Ada Lovelace|2024-01-02T10:00:00+00:00\n\n',
    }));

    const response = await postJson(server, { url: VALID_URL });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ files: [] });
  });

  it.each([
    ['an http link', { url: 'http://github.com/octocat/Hello-World' }, INVALID_LINK_MESSAGE],
    ['another host', { url: 'https://gitlab.com/octocat/Hello-World' }, INVALID_LINK_MESSAGE],
    ['an extra path', { url: 'https://github.com/octocat/Hello-World/tree/main' }, INVALID_LINK_MESSAGE],
    ['a query string', { url: 'https://github.com/octocat/Hello-World?tab=readme' }, INVALID_LINK_MESSAGE],
    ['a missing url', {}, EMPTY_LINK_MESSAGE],
    ['an empty url', { url: '   ' }, EMPTY_LINK_MESSAGE],
    ['a non-string url', { url: 123 }, EMPTY_LINK_MESSAGE],
  ])('returns 400 for %s without calling git', async (_label, body, message) => {
    const fake = vi.fn(async () => ({ files: [], log: '' }));
    const server = await startServer(fake);

    const response = await postJson(server, body);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ message });
    expect(fake).not.toHaveBeenCalled();
  });

  it('returns 400 when the request body is not valid JSON', async () => {
    const fake = vi.fn(async () => ({ files: [], log: '' }));
    const server = await startServer(fake);

    const response = await postRaw(server, '{"url": "https://github.com/octocat/Hello-World"', 'application/json');

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ message: 'Request body must be valid JSON.' });
    expect(fake).not.toHaveBeenCalled();
  });

  it('returns 400 when the body is not sent as JSON', async () => {
    const fake = vi.fn(async () => ({ files: [], log: '' }));
    const server = await startServer(fake);

    const response = await postRaw(server, `url=${VALID_URL}`, 'text/plain');

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ message: EMPTY_LINK_MESSAGE });
    expect(fake).not.toHaveBeenCalled();
  });

  describe('errors from the git work', () => {
    it.each([
      [
        'REPO_NOT_FOUND',
        404,
        'Repository not found. Check the link, and make sure the repository is public.',
      ],
      ['REPO_TOO_LARGE', 413, 'This repository is too large to analyze (limit: 100 MB).'],
      [
        'REPO_TIMEOUT',
        504,
        'Cloning took longer than 60 seconds, so this repository is probably too large.',
      ],
      ['NO_COMMITS', 422, 'This repository has no commits yet.'],
    ] as const)('turns %s into HTTP %i with the message written for users', async (code, status, message) => {
      const server = await startServer(async () => {
        throw new GitError(code, message);
      });

      const response = await postJson(server, { url: VALID_URL });

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ message });
    });

    it('turns GIT_FAILED into a generic 500 and hides the internal message', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const server = await startServer(async () => {
        throw new GitError('GIT_FAILED', 'internal: spawn git ENOENT at C:\\Users\\secret-path');
      });

      const response = await postJson(server, { url: VALID_URL });

      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body).toEqual({ message: INTERNAL_MESSAGE });
      expect(JSON.stringify(body)).not.toMatch(/ENOENT|secret-path|internal/);
      // The real reason is logged on the server for the developer.
      expect(consoleError).toHaveBeenCalled();
    });

    it('turns any unexpected error into a generic 500 and hides the details', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const server = await startServer(async () => {
        throw new Error('boom: database password is hunter2');
      });

      const response = await postJson(server, { url: VALID_URL });

      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body).toEqual({ message: INTERNAL_MESSAGE });
      expect(JSON.stringify(body)).not.toMatch(/boom|hunter2|password/);
      expect(consoleError).toHaveBeenCalled();
    });
  });

  it('keeps the health check working', async () => {
    const server = await startServer(async () => ({ files: [], log: '' }));

    const response = await fetch(`${server.url}/api/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});
