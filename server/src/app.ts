import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { parseGitHubUrl } from './githubUrl.js';
import { GitError, readRepoHistory as readGitHistory } from './git.js';
import type { GitErrorCode, RepoHistory } from './git.js';
import { parseGitLog } from './parseGitLog.js';
import { calculateOwnership } from './ownership.js';

/** Built React app. The path works from both server/src (tests) and server/dist. */
const DEFAULT_CLIENT_DIST_PATH = fileURLToPath(new URL('../../client/dist', import.meta.url));
const IS_COMPILED_SERVER = fileURLToPath(import.meta.url).endsWith(`${path.sep}dist${path.sep}app.js`);

export type AppDependencies = {
  /** Replace the real git work in tests so route tests need no network. */
  readRepoHistory?: (cloneUrl: string) => Promise<RepoHistory>;
  /** Folder with the built client (index.html and assets). */
  clientDistPath?: string;
  /** Force serving the built client on or off. Defaults to on for production. */
  serveClient?: boolean;
};

/**
 * The client is served only by the production server. `npm run dev` uses tsx
 * on src/, while `npm start` runs the compiled server from dist/.
 */
function shouldServeClient(dependencies: AppDependencies): boolean {
  if (dependencies.serveClient !== undefined) return dependencies.serveClient;
  if (dependencies.clientDistPath !== undefined) return true;
  const nodeEnv = process.env.NODE_ENV;
  if (nodeEnv === 'production') return true;
  if (nodeEnv === 'development' || nodeEnv === 'test') return false;
  return IS_COMPILED_SERVER;
}

/** Git problems that are the user's to see, with the HTTP status to use. */
const STATUS_BY_ERROR_CODE: Partial<Record<GitErrorCode, number>> = {
  REPO_NOT_FOUND: 404,
  REPO_TOO_LARGE: 413,
  REPO_TIMEOUT: 504,
  NO_COMMITS: 422,
};

// Shown for every unexpected failure (and GIT_FAILED). Never include
// error.message here: internal details stay in the server log.
const INTERNAL_ERROR_MESSAGE = 'Something went wrong while analyzing this repository. Please try again.';

/**
 * Builds the Express app. Kept separate from index.ts so tests can
 * import the app without actually starting a server on a port.
 */
export function createApp(dependencies: AppDependencies = {}) {
  const readRepoHistory = dependencies.readRepoHistory ?? readGitHistory;
  const app = express();

  // Lets routes read JSON request bodies (e.g. { "url": "..." }).
  app.use(express.json());

  // Simple check that the server is alive. The client calls this on load.
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // POST /api/analyze  body: { "url": "https://github.com/owner/repo" }
  app.post('/api/analyze', async (req, res) => {
    // 1. Check the link. On failure, send the user-friendly message as a 400.
    const url: unknown = req.body?.url;
    const parsed = parseGitHubUrl(url);
    if (!parsed.ok) {
      res.status(400).json({ message: parsed.message });
      return;
    }

    // 2. Build the clone URL ourselves from the checked owner and repo, so the
    //    raw text typed by the user is never passed to git.
    const cloneUrl = `https://github.com/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;

    try {
      // 3. Clone + read history, then parse and calculate.
      const history = await readRepoHistory(cloneUrl);
      const commits = parseGitLog(history.log);
      const files = calculateOwnership(history.files, commits);

      res.json({ files });
    } catch (error) {
      // Known git problems get their own status and a message written for users.
      if (error instanceof GitError) {
        const status = STATUS_BY_ERROR_CODE[error.code];
        if (status) {
          res.status(status).json({ message: error.message });
          return;
        }
      }

      // Anything else (including GIT_FAILED) is logged on the server only.
      console.error('Analyze failed:', error);
      res.status(500).json({ message: INTERNAL_ERROR_MESSAGE });
    }
  });

  // In production, serve the built React app from the same server as /api.
  // All /api routes are registered above, so they always take priority.
  const clientDistPath = dependencies.clientDistPath ?? DEFAULT_CLIENT_DIST_PATH;
  const indexHtmlPath = path.join(clientDistPath, 'index.html');

  if (shouldServeClient(dependencies) && existsSync(indexHtmlPath)) {
    // Static assets such as /assets/index-abc123.js and index.html itself.
    app.use(express.static(clientDistPath));

    // SPA fallback: non-API GET routes (e.g. / or /some-page) get index.html.
    // Missing files with an extension stay 404 instead of returning HTML.
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path === '/api' || req.path.startsWith('/api/')) return next();
      if (path.extname(req.path)) return next();
      res.sendFile(indexHtmlPath);
    });
  }

  // Catches errors from earlier middleware, such as express.json() meeting
  // malformed JSON. Must come after the routes and keep all four parameters.
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const bodyError = error as { type?: string };

    if (bodyError.type === 'entity.parse.failed') {
      res.status(400).json({ message: 'Request body must be valid JSON.' });
      return;
    }
    if (bodyError.type === 'entity.too.large') {
      res.status(413).json({ message: 'Request body is too large.' });
      return;
    }

    console.error('Unexpected server error:', error);
    res.status(500).json({ message: 'Something went wrong. Please try again.' });
  });

  return app;
}
