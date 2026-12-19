import fs from 'node:fs/promises';
import path from 'node:path';
import { pool } from './index.js';

const migrationsDir = path.resolve('migrations');
const files = (await fs.readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
for (const file of files) {
  const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
  await pool.query(sql);
  console.log(`Applied ${file}`);
}
await pool.end();
