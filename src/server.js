import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRepository } from './db/repository.js';
import { createApp } from './app.js';

export function startServer({
  dbFile = resolve(process.env.DB_FILE || 'data/servicehub.sqlite'),
  port = Number(process.env.PORT || 3000),
  host = process.env.HOST || '127.0.0.1'
} = {}) {
  const repo = createRepository(dbFile);
  const app = createApp({ repo });

  const server = app.listen(port, host, () => {
    const addr = server.address();
    console.log(`Campus IT Support ServiceHub listening at http://${addr.address}:${addr.port}`);
    console.log(`SQLite database: ${dbFile}`);
  });

  const shutdown = () => {
    server.closeAllConnections();
    server.close(() => {
      repo.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return { server, repo, app };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
