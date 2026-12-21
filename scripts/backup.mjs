import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'backups');
fs.mkdirSync(dir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
const outFile = path.join(dir, `notzfarma-${stamp}.sql`);

const containers = execFileSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' })
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean);
const dbContainer = containers.find((n) => n.startsWith('supabase_db_'));
if (!dbContainer) {
  console.error('Contêiner PostgreSQL do Supabase não encontrado. Execute npm.cmd run db:start primeiro.');
  process.exit(1);
}

const sql = execFileSync(
  'docker',
  ['exec', dbContainer, 'pg_dump', '-U', 'postgres', '-n', 'farmacia', '--clean', '--if-exists'],
  { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 },
);
fs.writeFileSync(outFile, sql, 'utf8');

// Manter apenas os últimos 30 backups
const files = fs
  .readdirSync(dir)
  .filter((f) => f.startsWith('notzfarma-') && f.endsWith('.sql'))
  .sort()
  .reverse();
for (const old of files.slice(30)) {
  fs.rmSync(path.join(dir, old), { force: true });
}

console.log(`Backup salvo com sucesso: ${outFile} (${sql.length} bytes)`);
