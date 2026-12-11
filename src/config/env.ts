export interface Config {
  port: number;
  databasePath: string;
  nodeEnv: string;
}

function parsePort(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid PORT: ${value}`);
  }
  return port;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: parsePort(env['PORT'], 3000),
    databasePath: env['DATABASE_PATH'] ?? 'data/snap.db',
    nodeEnv: env['NODE_ENV'] ?? 'development',
  };
}
