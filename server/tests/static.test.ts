import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

// Production serving tests use a temporary folder in place of client/dist,
// so they do not depend on the real client build.

const INDEX_HTML = '<!doctype html><html><body><div id="root"></div></body></html>';
const ASSET_JS = 'console.log("handovergit");';

let servers: Server[] = [];
let folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    servers.map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    ),
  );
  servers = [];
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
  folders = [];
});

function makeClientDist(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'handovergit-dist-'));
  folders.push(folder);
  mkdirSync(path.join(folder, 'assets'));
  writeFileSync(path.join(folder, 'index.html'), INDEX_HTML);
  writeFileSync(path.join(folder, 'assets', 'app.js'), ASSET_JS);
  return folder;
}

async function startServer(options: Parameters<typeof createApp>[0]): Promise<string> {
  const app = createApp(options);
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

describe('production client serving', () => {
  it('serves index.html, assets and SPA routes from the same server as /api', async () => {
    const url = await startServer({ clientDistPath: makeClientDist() });

    const home = await fetch(`${url}/`);
    expect(home.status).toBe(200);
    expect(await home.text()).toBe(INDEX_HTML);

    const asset = await fetch(`${url}/assets/app.js`);
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe(ASSET_JS);

    const spaRoute = await fetch(`${url}/some-page`);
    expect(spaRoute.status).toBe(200);
    expect(await spaRoute.text()).toBe(INDEX_HTML);

    // API routes still win over the SPA fallback.
    const health = await fetch(`${url}/api/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok' });
  });

  it('keeps unknown /api routes and missing assets as 404s', async () => {
    const url = await startServer({ clientDistPath: makeClientDist() });

    const api = await fetch(`${url}/api/unknown`);
    expect(api.status).toBe(404);
    expect(await api.text()).not.toContain('id="root"');

    const missingAsset = await fetch(`${url}/assets/missing.js`);
    expect(missingAsset.status).toBe(404);
  });

  it('does not serve the client when disabled or outside production', async () => {
    const disabledUrl = await startServer({
      clientDistPath: makeClientDist(),
      serveClient: false,
    });
    expect((await fetch(`${disabledUrl}/`)).status).toBe(404);

    // Tests run with NODE_ENV=test, so no static serving by default.
    const defaultUrl = await startServer({});
    expect((await fetch(`${defaultUrl}/`)).status).toBe(404);
  });
});
