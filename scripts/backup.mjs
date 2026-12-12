import { spawnSync } from 'node:child_process';
import { createBackup } from './backup-lib.mjs';

try {
  if (process.argv.length !== 2) throw new Error('Usage: npm run db:backup');
  console.log('Exporting remote D1. Avoid writing until the export finishes.');
  // Wrangler prints a signed download URL. Keep it out of terminal and CI logs.
  const file = createBackup('backups', output => {
    const result = spawnSync(process.execPath, [
      'node_modules/wrangler/bin/wrangler.js', 'd1', 'export', 'DB', '--remote', '--output', output,
    ], { stdio: 'ignore' });
    if (result.status !== 0) throw new Error('Wrangler export failed. Check your connection and Wrangler login.');
  });
  console.log(`Private SQL backup created. Keep the adjacent SHA-256 file.\nVerify with: npm run db:verify -- "${file}"`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
