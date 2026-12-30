import express from 'express';

/**
 * Builds the Express app. Kept separate from index.ts so tests can
 * import the app without actually starting a server on a port.
 */
export function createApp() {
  const app = express();

  // Lets routes read JSON request bodies (e.g. { "url": "..." }).
  app.use(express.json());

  // Simple check that the server is alive. The client calls this on load.
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  return app;
}
