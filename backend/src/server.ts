import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { buildApp } from './app.js';
import { logError, logInfo } from './utils/logger.js';

async function start(): Promise<void> {
  try {
    await runMigrations();
    const app = await buildApp();
    await app.listen({ port: env.PORT, host: '0.0.0.0' });
    logInfo('Frontdesk AI backend listening', { port: env.PORT, env: env.NODE_ENV });
  } catch (err) {
    logError('Failed to start server', err);
    process.exit(1);
  }
}

start();
