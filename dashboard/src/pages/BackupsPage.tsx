import { useEffect, useRef, useState } from 'react';
import { Archive, CheckCircle2, Download, FileText, HardDrive, LoaderCircle } from 'lucide-react';
import { BackupError, browserChecksum, loadHistory, updateBackup, type BackupState } from '../backups';

const card = 'rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)]';
const muted = 'text-[var(--text-secondary)]';
const button = 'inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] px-3 py-2.5 text-sm font-semibold cursor-pointer hover:bg-[var(--bg-elevated)] disabled:opacity-50 disabled:cursor-not-allowed';
const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-3 font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed';
const sizes = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
function formatSize(n: number) {
  return n >= 1e6 ? sizes.format(n / 1e6) + ' MB' : sizes.format(n / 1000) + ' KB';
}

const messages: Record<string, string> = {
  starting: 'Đang khởi tạo bản sao…',
  active: 'Đang xuất toàn bộ sổ từ D1…',
  uploaded: 'Đang tải SQL về trình duyệt để tính SHA-256 và kiểm tra với R2…',
  unknown: 'Chưa xác định được kết quả khởi tạo. Kiểm tra lại trước khi tạo bản khác.',
  failed: 'Không thể hoàn tất sao lưu. Các bản đã lưu vẫn được giữ nguyên.',
  expired: 'Tác vụ đã hết hạn. Hãy tạo bản mới.',
};

export function BackupsPage({ onAuthError }: {
  onAuthError: (kind: 'expired' | 'forbidden') => void;
}) {
  const [state, setState] = useState<BackupState>();
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [reload, setReload] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const pendingId = useRef<string | null>(null);
  const job = state?.job;
  const running = !!job && ['starting', 'active', 'uploaded'].includes(job.status);

  function handleError(err: unknown, signal: AbortSignal) {
    if (signal.aborted) return;
    if (err instanceof BackupError && err.auth) return onAuthError(err.auth);
    setError(err instanceof BackupError ? err.message : 'Kết nối bị gián đoạn. Hãy kiểm tra trạng thái trước khi thử lại.');
  }

  useEffect(() => {
    const ctrl = new AbortController();
    controller.current = ctrl;
    setError('');
    setBusy(true);
    void loadHistory(ctrl.signal).then(data => {
      if (ctrl.signal.aborted) return;
      setState(data);
      if (data.job?.id === pendingId.current) pendingId.current = null;
    }).catch(err => handleError(err, ctrl.signal)).finally(() => {
      if (!ctrl.signal.aborted) setBusy(false);
    });
    return () => ctrl.abort();
  }, [reload]);

  useEffect(() => {
    if (!state) return;
    const until = Math.max(state.nextStart, job?.status === 'unknown' ? job.expires : 0);
    const end = Date.now() + until - state.now;
    const tick = () => setSeconds(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    tick();
    if (end <= Date.now()) return;
    const timer = setInterval(() => {
      tick();
      if (Date.now() >= end) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [state]);

  async function perform(action: 'start' | 'advance' | 'cleanup') {
    const signal = controller.current?.signal;
    if (!signal || signal.aborted || !state || busy) return;
    setBusy(true);
    setConfirm(false);
    setError('');
    try {
      let result;
      if (action === 'start') {
        pendingId.current ??= crypto.randomUUID();
        result = await updateBackup('', { id: pendingId.current }, signal);
        pendingId.current = null;
      } else if (job) {
        const body = action === 'cleanup' ? { cleanup: true }
          : job.status === 'uploaded' ? { sha256: await browserChecksum(job.id, job.size!, signal) } : {};
        result = await updateBackup('/' + job.id + '/advance', body, signal);
      }
      if (signal.aborted || !result) return;
      setState({ ...state, ...result });
      if (result.job?.status === 'stored' && result.pendingCleanup && action !== 'cleanup') {
        const cleaned = await updateBackup('/' + result.job.id + '/advance', { cleanup: true }, signal);
        if (!signal.aborted) setState({ ...state, ...cleaned });
      }
    } catch (err) {
      handleError(err, signal);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    if (!running || !job || !state || busy || error) return;
    const delay = job.status === 'starting' ? 2000 : Math.max(250, job.retryAt - state.now);
    const timer = setTimeout(() => {
      if (job.status === 'starting') setReload(v => v + 1);
      else void perform('advance');
    }, delay);
    return () => clearTimeout(timer);
  }, [state, busy, error]);

  const entries = state?.entries ?? [];
  const replaced = entries.find(e => e.day === state?.today) ?? (entries.length === 7 ? entries[6] : undefined);
  const stamp = (ms: number) => new Intl.DateTimeFormat('vi-VN', {
    timeZone: state?.timezone, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(ms);

  return <div className="space-y-5">
    {error && <div role="alert" className={card + ' p-4 flex items-center justify-between gap-3 flex-wrap'}>
      <p className="text-[var(--expense)]">{error}</p>
      <button className={button} disabled={busy} onClick={() => setReload(v => v + 1)}>Tải lại trạng thái</button>
    </div>}
    {!state && !error && <p role="status" className={muted}>Đang tải lịch sử sao lưu…</p>}
    {state && <>
      <section className={card + ' p-5 sm:p-6 space-y-5'}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-xl bg-[var(--accent-subtle)] text-[var(--accent)]"><HardDrive size={22} /></div>
            <div>
              <p className={'text-xs ' + muted}>Lần sao lưu gần nhất</p>
              <h2 className="text-lg font-bold tabular-nums">{entries[0] ? stamp(entries[0].started) : 'Chưa có bản sao'}</h2>
            </div>
          </div>
          {!confirm && <button className={primary} disabled={busy || running || !!error || seconds > 0} onClick={() => setConfirm(true)}>
            {running ? <LoaderCircle className="animate-spin" size={17} /> : <Archive size={17} />}
            {running ? 'Đang sao lưu' : seconds ? 'Tạo lại sau ' + seconds + ' giây' : 'Tạo bản sao lưu'}
          </button>}
        </div>
        {confirm && <div className="p-4 rounded-xl bg-[var(--bg-elevated)] space-y-3">
          <p>Xuất toàn bộ sổ có thể khiến bot tạm thời chậm phản hồi. Giữ trang mở để trình duyệt kiểm tra tệp SQL.</p>
          {replaced && <p className="font-semibold">Bản {stamp(replaced.started)} sẽ được thay sau khi xác minh thành công.</p>}
          <div className="flex flex-wrap gap-2">
            <button className={primary} disabled={busy || running || !!error} onClick={() => void perform('start')}>Xác nhận sao lưu</button>
            <button className={button} onClick={() => setConfirm(false)}>Hủy</button>
          </div>
        </div>}
        {job && !error && messages[job.status] && <p role="status" className={running ? muted : 'text-[var(--warning)]'}>
          {messages[job.status]} {running && 'Nếu đóng trang, hãy mở lại để tiếp tục.'}
        </p>}
        <div className={'flex flex-wrap gap-x-6 gap-y-2 text-sm ' + muted}>
          <span>{entries.length} / 7 bản</span>
          <span>{formatSize(entries.reduce((n, e) => n + e.size, 0))}</span>
          <span>Giữ 7 ngày có bản sao gần nhất, mỗi ngày một bản.</span>
        </div>
      </section>
      {!!state.pendingCleanup && !busy && !running && <div className={card + ' p-4 flex flex-wrap justify-between gap-3 items-center'}>
        <span>Bản sao đã lưu. Còn tệp cũ chờ dọn.</span>
        <button className={button} onClick={() => void perform('cleanup')}>Thử dọn lại</button>
      </div>}
      <section className={card + ' px-5 sm:px-6'}>
        <h2 className="font-bold text-base py-5">Lịch sử sao lưu</h2>
        {!entries.length && <p className={'pb-5 ' + muted}>Bản sao đầu tiên sẽ xuất hiện ở đây sau khi xác minh.</p>}
        {entries.map(e => <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-4 border-t border-[var(--border-subtle)]">
          <div className="flex items-center gap-3">
            <CheckCircle2 size={18} className="text-[var(--accent)]" />
            <div>
              <p className="font-semibold tabular-nums">{stamp(e.started)}</p>
              <p className={'text-xs mt-1 ' + muted}>{e.source === 'manual' ? 'Thủ công' : 'Tự động'} · {formatSize(e.size)}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <a className={button} href={'/api/backups/' + e.id + '/sql'} download><Download size={15} />Tải SQL</a>
            <a className={button} href={'/api/backups/' + e.id + '/sha256'} download><FileText size={15} />SHA-256</a>
          </div>
        </div>)}
      </section>
      <p className={'text-xs leading-5 ' + muted}>SQL chứa cả giao dịch đã xóa và chưa được mã hóa. Tải cả hai tệp về cùng thư mục để kiểm tra và lưu dự phòng ngoài Cloudflare.</p>
    </>}
  </div>;
}
