// Server-only. The caller must supply the configured D1 target and stored bookmark.
export interface BackupSource {
  accountId: string;
  databaseId: string;
  token: string;
  bucket: R2Bucket;
}

interface ExportResponse {
  success?: boolean;
  result?: {
    success?: boolean;
    status?: string;
    at_bookmark?: string;
    result?: { signed_url?: string };
  };
}

export interface UploadedBackup {
  status: 'uploaded';
  key: string;
  size: number;
  etag: string;
}

type BackupStep =
  | { status: 'active'; bookmark: string }
  | UploadedBackup;

export async function advanceExport(source: BackupSource, bookmark?: string): Promise<BackupStep> {
  const { accountId, databaseId, token, bucket } = source;
  if (!accountId || !databaseId || !token || !bucket) throw new Error('BACKUP_NOT_CONFIGURED');

  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/export`;
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'manual',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ output_format: 'polling', current_bookmark: bookmark }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!response?.ok) throw new Error('EXPORT_FAILED');
  const payload = await response.json<ExportResponse>().catch(() => null);
  const job = payload?.result;
  if (!payload?.success || !job?.success) throw new Error('EXPORT_FAILED');
  if (job.status === 'active' && job.at_bookmark) {
    return { status: 'active', bookmark: job.at_bookmark };
  }
  const url = job.result?.signed_url;
  if (job.status !== 'complete' || !url?.startsWith('https://')) {
    throw new Error('INVALID_EXPORT_RESULT');
  }

  // Never forward the API token, expose the signed URL or include upstream errors in logs.
  const file = await fetch(url, {
    redirect: 'manual',
    headers: { 'Accept-Encoding': 'identity' },
    signal: AbortSignal.timeout(60000),
  }).catch(() => null);
  const size = Number(file?.headers.get('Content-Length'));
  if (file?.status !== 200 || !file.body || !Number.isSafeInteger(size) || size <= 0 ||
      /html|json|xml/i.test(file.headers.get('Content-Type') ?? '')) {
    throw new Error('INVALID_EXPORT_FILE');
  }

  const key = `backups/${databaseId}/sql/${crypto.randomUUID()}.sql`;
  // Preserve the response's known stream length for R2.
  const written = await bucket.put(key, file.body, { onlyIf: { etagDoesNotMatch: '*' } })
    .catch(() => null);
  if (!written || written.size !== size) throw new Error('BACKUP_WRITE_FAILED');
  return { status: 'uploaded', key, size, etag: written.etag };
}

export async function readUpload(bucket: R2Bucket, upload: UploadedBackup) {
  const file = await bucket.get(upload.key);
  if (!file || file.etag !== upload.etag || file.size !== upload.size) {
    throw new Error('BACKUP_READ_FAILED');
  }
  return file;
}

// R2 verifies the browser's digest against the actual bytes before committing a
// new object. Never publish a digest solely on the authority of the client.
export async function verifyUpload(bucket: R2Bucket, upload: UploadedBackup, sha256: string) {
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('INVALID_CHECKSUM');
  const file = await readUpload(bucket, upload);
  const key = upload.key.slice(0, upload.key.lastIndexOf('/') + 1) + crypto.randomUUID() + '.sql';
  const result = await bucket.put(key, file.body, { sha256, onlyIf: { etagDoesNotMatch: '*' } });
  if (!result || result.size !== upload.size) throw new Error('BACKUP_WRITE_FAILED');
  return { status: 'stored', key, size: result.size, sha256, etag: result.etag } as const;
}
