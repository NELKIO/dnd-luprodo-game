import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(here, '../..');
const webRequire = createRequire(resolve(rootDir, 'apps/web/package.json'));

async function loadVite() {
  const viteEntry = webRequire.resolve('vite');
  return import(pathToFileURL(viteEntry).href);
}

async function main() {
  const { createServer } = await loadVite();
  const vite = await createServer({
    root: rootDir,
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
    server: {
      middlewareMode: true,
      hmr: false,
      watch: null,
    },
  });

  let createMultiplayerServer;
  let parseCliArgs;
  try {
    const [roomMod, cliMod] = await Promise.all([
      vite.ssrLoadModule('/tools/multiplayer/roomServer.ts'),
      vite.ssrLoadModule('/tools/multiplayer/cli.ts'),
    ]);
    createMultiplayerServer = roomMod.createMultiplayerServer;
    parseCliArgs = cliMod.parseCliArgs;
  } finally {
    await vite.close();
  }

  const { host, port } = parseCliArgs(process.argv.slice(2));
  const server = await createMultiplayerServer({ host, port });

  console.log('[luprodo-mp] WebSocket room server listening');
  console.log(`  WS:     ${server.wsUrl}`);
  console.log(`  Health: ${server.url}/health`);
  console.log(`  Rooms:  ${server.url}/rooms`);

  let stopping = false;
  const shutdown = (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`[luprodo-mp] Received ${signal}, shutting down...`);
    server
      .close()
      .then(() => {
        process.exit(0);
      })
      .catch((err) => {
        console.error('[luprodo-mp] Shutdown error:', err);
        process.exit(1);
      });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[luprodo-mp] Failed to start server:', err);
  process.exit(1);
});
