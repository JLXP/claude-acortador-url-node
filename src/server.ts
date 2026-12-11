import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createApp } from './app.js';
import { loadConfig } from './config/env.js';
import { openDatabase } from './db/connection.js';

const config = loadConfig();

if (config.databasePath !== ':memory:') {
  mkdirSync(dirname(config.databasePath), { recursive: true });
}

const db = openDatabase(config.databasePath);
const app = createApp({ db, nodeEnv: config.nodeEnv });

const server = app.listen(config.port, () => {
  console.log(`Snap listening on http://localhost:${config.port}`);
});

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
