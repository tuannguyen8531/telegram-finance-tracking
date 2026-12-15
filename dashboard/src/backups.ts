export interface BackupState {
  now: number;
  today: string;
  timezone: string;
  nextStart: number;
  pendingCleanup: number;
  entries: Array<{
    id: string; started: number; day: string; size: number; source: 'manual' | 'scheduled';
  }>;
  job?: {
    id: string; status: string; retryAt: number; expires: number; size?: number;
  };
}

export class BackupError extends Error {
  constructor(message: string, readonly auth?: 'expired' | 'forbidden') {
    super(message);
  }
}

async function request(path: string, signal: AbortSignal, body?: object) {
  const res = await fetch('/api/backups' + path, {
    credentials: 'same-origin', redirect: 'manual', cache: 'no-store', signal,
    ...(body ? {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Backup-Request': '1' },
      body: JSON.stringify(body),
    } : {}),
  });
  if (res.status === 401 || res.type === 'opaqueredirect' || res.headers.get('Content-Type')?.includes('text/html')) {
    throw new BackupError('Phiên đăng nhập đã hết hạn.', 'expired');
  }
  if (res.status === 403) throw new BackupError('Không có quyền truy cập.', 'forbidden');
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    if (data?.error === 'BACKUP_NOT_CONFIGURED') throw new BackupError('Chưa cấu hình sao lưu R2 cho Dashboard.');
    throw new BackupError('Không thể truy cập bản sao lưu. Hãy tải lại trạng thái.');
  }
  return res;
}

export async function loadHistory(signal: AbortSignal): Promise<BackupState> {
  return (await request('', signal)).json();
}

export async function updateBackup(path: string, body: object, signal: AbortSignal) {
  return await (await request(path, signal, body)).json() as Omit<BackupState, 'timezone' | 'today'>;
}

export async function browserChecksum(id: string, size: number, signal: AbortSignal) {
  const response = await request('/' + id + '/pending', signal);
  if (response.status !== 200 || !response.headers.get('Content-Type')?.includes('application/octet-stream')) {
    throw new BackupError('Tệp SQL chưa sẵn sàng.');
  }
  const bytes = await response.arrayBuffer();
  if (!size || size !== bytes.byteLength) throw new BackupError('Tải tệp chưa đầy đủ. Vui lòng thử lại.');
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
