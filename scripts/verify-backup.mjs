import { verifyBackup } from './backup-lib.mjs';

if (process.argv.length !== 3) {
  console.error('Usage: npm run db:verify -- <file.sql>');
  process.exitCode = 1;
} else {
  try {
    const report = await verifyBackup(process.argv[2]);
    console.log('SHA-256 and isolated D1 restore passed.');
    console.table(report.counts);
    console.table(report.balances);
    console.log('Total assets (VND):', report.total);
    console.table(report.budgets);
  } catch (error) {
    // Wrangler errors can include SQL literals. Do not print them.
    const reason = error.code === 'ENOENT' ? 'Missing SQL or SHA-256 file.' :
      ['Empty backup.', 'SHA-256 mismatch.', 'Invalid settlement.', 'Unsupported schema.', 'Integrity check failed.']
        .includes(error.message) ? error.message : 'Local D1 restore or schema check failed.';
    console.error('Verification failed:', reason);
    process.exitCode = 1;
  }
}
