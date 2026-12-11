import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';

const stateDir = resolve(process.cwd(), '.wrangler', 'state', 'v3', 'd1');
rmSync(stateDir, { recursive: true, force: true });
console.log('Cleared local D1 database state.');

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const res = spawnSync(npmCmd, ['run', 'db:migrate:local'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

process.exit(res.status ?? 0);
