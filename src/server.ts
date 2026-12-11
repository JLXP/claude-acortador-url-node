import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { createApp } from './app.js';
import { config } from './config.js';
import { openDatabase } from './db/connection.js';

if (config.database.path !== ':memory:') {
  mkdirSync(dirname(config.database.path), { recursive: true });
}

const db = openDatabase(config.database.path);
const app = createApp({ db, env: config.env });

const server = app.listen(config.port, () => {
  console.log(`Snap listening on http://localhost:${config.port} (${config.env})`);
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
