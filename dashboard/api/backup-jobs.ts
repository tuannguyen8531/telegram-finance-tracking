import { LIMITS_CONFIG } from '../../src/config';
import { todayInTimezone } from '../../src/utils/datetime';
import { advanceExport, readUpload, verifyUpload, type BackupSource, type UploadedBackup } from './backup';

const LEASE = 120_000;
const COOLDOWN = 60_000;
const DAY = 86_400_000;

interface RequestInfo {
  id: string;
  source: 'manual' | 'scheduled';
  day: string;
  started: number;
}

interface Entry extends RequestInfo {
  key: string;
  size: number;
  sha256: string;
  etag?: string;
}

type Phase =
  | { status: 'starting' | 'unknown' | 'failed' | 'stored' }
  | { status: 'active'; bookmark: string }
  | UploadedBackup;

interface Job extends RequestInfo {
  phase: Phase;
  busyUntil: number;
  expires: number;
  polls: number;
  failures: number;
  nextPoll: number;
}

interface Index {
  version: 1;
  entries: Entry[];
  job?: Job;
  recent: { id: string; started: number }[];
  retired: string[];
  cursor?: string;
}

interface Snapshot {
  index: Index;
  etag?: string;
}

function prefix(source: BackupSource) {
  return `backups/${source.databaseId}/`;
}

async function read(source: BackupSource): Promise<Snapshot> {
  const folder = prefix(source) + 'sql/';
  const object = await source.bucket.get(prefix(source) + 'index.json');
  if (!object) {
    // Never rebuild an empty index over a lost history and later sweep its files.
    const existing = await source.bucket.list({ prefix: folder, limit: 1 });
    if (existing.objects.length) throw new Error('MISSING_BACKUP_INDEX');
    return { index: { version: 1, entries: [], recent: [], retired: [] } };
  }
  const index = await object.json<Index>();
  const validKey = (key: string) => typeof key === 'string' && key.startsWith(folder) &&
    /^[0-9a-f-]{36}\.sql$/.test(key.slice(folder.length));
  if (index.version !== 1 || !Array.isArray(index.entries) || index.entries.length > LIMITS_CONFIG.backupRetentionDays ||
      !index.entries.every(e => validKey(e.key) && /^\d{4}-\d{2}-\d{2}$/.test(e.day) &&
        /^[a-f0-9]{64}$/.test(e.sha256) && e.size > 0) ||
      !Array.isArray(index.recent) || !Array.isArray(index.retired) || !index.retired.every(validKey) ||
      (index.job && 'key' in index.job.phase && !validKey(index.job.phase.key))) {
    throw new Error('INVALID_BACKUP_INDEX');
  }
  return { index, etag: object.etag };
}

async function save(source: BackupSource, snapshot: Snapshot) {
  const result = await source.bucket.put(prefix(source) + 'index.json', JSON.stringify(snapshot.index), {
    onlyIf: snapshot.etag ? { etagMatches: snapshot.etag } : { etagDoesNotMatch: '*' },
  });
  if (!result) return false;
  snapshot.etag = result.etag;
  return true;
}

function view(index: Index, now: number) {
  const job = index.job;
  const phase = job?.phase.status;
  let status: string | undefined = phase;
  if (job && phase === 'starting' && now >= job.busyUntil) status = 'unknown';
  if (job && (phase === 'active' || phase === 'uploaded') && now >= job.expires) status = 'expired';
  return {
    nextStart: job ? job.started + COOLDOWN : 0,
    entries: index.entries.map(({ key, etag, ...entry }) => entry),
    pendingCleanup: index.retired.length,
    job: job && {
      id: job.id, status, day: job.day, source: job.source, started: job.started,
      size: job.phase.status === 'uploaded' ? job.phase.size : undefined,
      expires: job.expires, retryAt: Math.max(job.nextPoll, job.busyUntil),
    },
  };
}

export async function listBackups(source: BackupSource) {
  return view((await read(source)).index, Date.now());
}

// A lost write response is ambiguous. Read back the winner; never reissue the export here.
async function publish(source: BackupSource, snapshot: Snapshot) {
  if (await save(source, snapshot).catch(() => false)) return view(snapshot.index, Date.now());
  return listBackups(source);
}

function running(job: Job, now: number) {
  return now < job.expires && ['starting', 'active', 'uploaded'].includes(job.phase.status);
}

export async function startBackup(
  source: BackupSource, id: string, timezone: string, origin: RequestInfo['source'] = 'manual',
) {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id)) throw new Error('INVALID_REQUEST_ID');
  const snapshot = await read(source);
  const { index } = snapshot;
  const now = Date.now();
  const day = todayInTimezone(timezone, new Date(now));
  if (index.entries.some(e => e.id === id || (origin === 'scheduled' && e.day.slice(0, 7) === day.slice(0, 7))) ||
      index.recent.some(r => r.id === id && now - r.started < DAY) ||
      (index.job && (running(index.job, now) || now - index.job.started < COOLDOWN ||
        (index.job.phase.status === 'unknown' && now < index.job.expires)))) {
    return view(index, now);
  }

  index.recent = [...index.recent.filter(r => now - r.started < DAY), { id, started: now }];
  index.job = {
    id, started: now, day, source: origin, busyUntil: now + LEASE, expires: now + LEASE,
    phase: { status: 'starting' }, polls: 0, failures: 0, nextPoll: 0,
  };
  if (!await save(source, snapshot)) return listBackups(source);
  return runStep(source, snapshot, index.job);
}

export async function advanceBackup(source: BackupSource, id: string, sha256?: string) {
  const snapshot = await read(source);
  const { index } = snapshot;
  const job = index.job;
  const now = Date.now();
  if (!job || job.id !== id || !running(job, now) || job.phase.status === 'starting' ||
      now < Math.max(job.busyUntil, job.nextPoll)) return view(index, now);

  if (job.phase.status === 'uploaded' && !sha256) return view(index, now);
  if (job.phase.status !== 'uploaded' && sha256) throw new Error('INVALID_CHECKSUM');

  job.busyUntil = now + LEASE;
  job.expires = Math.max(job.expires, job.busyUntil);
  if (!await save(source, snapshot)) return listBackups(source);
  return runStep(source, snapshot, job, sha256);
}

async function runStep(source: BackupSource, snapshot: Snapshot, job: Job, sha256?: string) {
  const { index } = snapshot;
  const phase = job.phase;
  try {
    if (phase.status === 'uploaded') {
      const { key, size, sha256: digest, etag } = await verifyUpload(source.bucket, phase, sha256!);
      const { id, started, day, source: origin } = job;
      const entry = { id, started, day, source: origin, key, size, sha256: digest, etag };
      const next = [entry, ...index.entries.filter(e => e.day !== day)]
        .sort((a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : 0).slice(0, LIMITS_CONFIG.backupRetentionDays);
      index.retired.push(phase.key, ...index.entries.filter(e => !next.includes(e)).map(e => e.key));
      index.entries = next;
      job.phase = { status: 'stored' };
    } else {
      job.phase = await advanceExport(source, phase.status === 'active' ? phase.bookmark : undefined);
      job.failures = 0;
      job.expires = Date.now() + 30 * 60_000;
      job.nextPoll = job.phase.status === 'active'
        ? Date.now() + Math.min(15_000, 2000 * 2 ** job.polls++) : 0;
    }
  } catch {
    // No bookmark means the server may have started an export despite the lost response.
    if (phase.status === 'starting') job.phase = { status: 'unknown' };
    else {
      job.failures = (job.failures ?? 0) + 1;
      if (job.failures >= 3) job.phase = { status: 'failed' };
      else job.nextPoll = Date.now() + 15_000;
    }
  }
  job.busyUntil = 0;
  return publish(source, snapshot);
}

// Separate maintenance request. Keys are immutable and unique, never reused by later jobs.
export async function cleanupBackups(source: BackupSource) {
  const snapshot = await read(source);
  const { index } = snapshot;
  if (!snapshot.etag || (index.job && running(index.job, Date.now()))) return listBackups(source);
  const folder = prefix(source) + 'sql/';
  const page = await source.bucket.list({ prefix: folder, limit: 100, cursor: index.cursor });
  const keep = new Set(index.entries.map(e => e.key));
  if (index.job && 'key' in index.job.phase) keep.add(index.job.phase.key);
  const obsolete = new Set(index.retired.slice(0, 100));
  for (const obj of page.objects) {
    if (Date.now() - obj.uploaded.getTime() > DAY && /^[0-9a-f-]{36}\.sql$/.test(obj.key.slice(folder.length))) {
      obsolete.add(obj.key);
    }
  }
  for (const key of keep) obsolete.delete(key);
  if (obsolete.size) {
    if ((await read(source)).etag !== snapshot.etag) return listBackups(source);
    try {
      await source.bucket.delete([...obsolete]);
    } catch {
      return view(index, Date.now());
    }
    index.retired = index.retired.filter(key => !obsolete.has(key));
  }
  index.cursor = page.truncated ? page.cursor : undefined;
  return publish(source, snapshot);
}

// A GET never changes the task or the retention policy.
export async function backupFile(source: BackupSource, id: string, kind: 'pending' | 'sql' | 'sha256') {
  const { index } = await read(source);
  if (kind === 'pending') {
    const job = index.job;
    if (!job || job.id !== id || job.phase.status !== 'uploaded' || !running(job, Date.now())) return null;
    const file = await readUpload(source.bucket, job.phase);
    return { body: file.body, filename: 'pending.sql', size: file.size };
  }
  const entry = index.entries.find(e => e.id === id);
  if (!entry) return null;
  const filename = `finance-${entry.day}-${id}.sql`;
  if (kind === 'sha256') {
    return { body: entry.sha256 + '\n', filename: filename + '.sha256', size: 65 };
  }
  const file = await source.bucket.get(entry.key);
  if (!file || file.size !== entry.size || (entry.etag && entry.etag !== file.etag)) {
    throw new Error('BACKUP_READ_FAILED');
  }
  return { body: file.body, filename, size: file.size };
}
