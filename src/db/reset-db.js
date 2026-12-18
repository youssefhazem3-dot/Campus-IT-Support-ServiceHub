import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRepository } from './repository.js';

const dbPath = resolve(process.env.DB_FILE || 'data/servicehub.sqlite');

for (const suffix of ['', '-wal', '-shm', '-journal']) {
  rmSync(dbPath + suffix, { force: true });
}

const repo = createRepository(dbPath);
const summary = repo.getSummary();
console.log(`Database recreated and seeded at: ${dbPath}`);
console.log(`Seeded summary:`, summary);
repo.close();
