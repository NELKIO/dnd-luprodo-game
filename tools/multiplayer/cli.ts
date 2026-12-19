import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMultiplayerServer } from './roomServer';

export interface CliConfig {
  host: string;
  port: number;
}

function parsePortValue(raw: string): number {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid --port value: ${raw}`);
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    throw new Error(`Invalid --port value: ${raw}`);
  }
  return parsed;
}

export function parseCliArgs(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): CliConfig {
  let host = env.HOST?.trim() || '127.0.0.1';
  let port = 8787;

  if (env.PORT !== undefined && env.PORT.trim() !== '') {
    const envPort = Number(env.PORT);
    if (Number.isInteger(envPort) && envPort >= 0 && envPort <= 65535) {
      port = envPort;
    }
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--port' || arg === '-p') {
      const next = argv[++i];
      if (next === undefined) {
        throw new Error(`Missing value for ${arg}`);
      }
      port = parsePortValue(next);
    } else if (arg.startsWith('--port=')) {
      const raw = arg.slice('--port='.length);
      port = parsePortValue(raw);
    } else if (arg === '--host' || arg === '-H') {
      const next = argv[++i];
      if (next !== undefined && next.trim()) {
        host = next.trim();
      }
    } else if (arg.startsWith('--host=')) {
      const raw = arg.slice('--host='.length).trim();
      if (raw) host = raw;
    }
  }

  return { host, port };
}

async function main() {
  const { host, port } = parseCliArgs(process.argv.slice(2));
  const server = await createMultiplayerServer({ host, port });

  console.log('[luprodo-mp] WebSocket room server listening');
  console.log(`  WS:     ${server.wsUrl}`);
  console.log(`  Health: ${server.url}/health`);
  console.log(`  Rooms:  ${server.url}/rooms`);

  let stopping = false;
  const shutdown = (signal: string) => {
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

const isEntrypoint =
  typeof process.argv[1] === 'string' && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isEntrypoint) {
  main().catch((err) => {
    console.error('[luprodo-mp] Failed to start server:', err);
    process.exit(1);
  });
}
