import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Eye,
  EyeOff,
  LayoutDashboard,
  Moon,
  PiggyBank,
  RefreshCw,
  ShieldCheck,
  Sun,
  Wallet,
} from 'lucide-react';

type NavTab = 'overview' | 'transactions' | 'wallets' | 'budgets';

interface SessionData {
  ok: true;
  authenticated: true;
  email: string;
  mode: 'read-only';
  dbBound: boolean;
  schemaVersion: number | null;
}

type SessionState =
  | { status: 'loading' }
  | { status: 'ready'; data: SessionData; updatedAt: string }
  | { status: 'expired' }
  | { status: 'forbidden' }
  | { status: 'unconfigured' }
  | { status: 'error' };

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
  { id: 'transactions', label: 'Giao dịch', icon: ArrowLeftRight },
  { id: 'wallets', label: 'Ví & Danh mục', icon: Wallet },
  { id: 'budgets', label: 'Ngân sách', icon: PiggyBank },
];

function readInitialDark(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
}

function readInitialHideAmounts(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.hideAmounts === '1';
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [isDark, setIsDark] = useState<boolean>(readInitialDark);
  const [hideAmounts, setHideAmounts] = useState<boolean>(readInitialHideAmounts);
  const [session, setSession] = useState<SessionState>({ status: 'loading' });

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('ledger_theme', next ? 'dark' : 'light');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  const togglePrivacy = () => {
    setHideAmounts((prev) => {
      const next = !prev;
      document.documentElement.dataset.hideAmounts = next ? '1' : '0';
      try {
        localStorage.setItem('ledger_hide_amounts', next ? '1' : '0');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  const fetchSession = useCallback(async () => {
    setSession({ status: 'loading' });
    try {
      const res = await fetch('/api/session', {
        method: 'GET',
        credentials: 'same-origin',
        redirect: 'manual',
      });

      if (res.type === 'opaqueredirect' || res.status === 401) {
        setSession({ status: 'expired' });
        return;
      }

      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        setSession({ status: 'expired' });
        return;
      }

      if (res.status === 403) {
        setSession({ status: 'forbidden' });
        return;
      }

      if (res.status === 503) {
        setSession({ status: 'unconfigured' });
        return;
      }

      if (!res.ok) {
        setSession({ status: 'error' });
        return;
      }

      const data = (await res.json()) as SessionData;
      const updatedAt = new Intl.DateTimeFormat('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(new Date());

      setSession({ status: 'ready', data, updatedAt });
    } catch {
      setSession({ status: 'error' });
    }
  }, []);

  useEffect(() => {
    void fetchSession();
  }, [fetchSession]);

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Desktop sidebar */}
      <aside
        className="hidden md:flex md:flex-col md:w-56 shrink-0 border-r px-3 py-5 justify-between"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div>
          <div className="px-3 mb-6">
            <h1 className="text-base font-semibold tracking-tight">Sổ Thu Chi</h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Quản lý thu chi cá nhân
            </p>
          </div>
          <nav aria-label="Điều hướng chính" className="space-y-1">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--bg-page)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="px-3 pt-4 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{isDark ? 'Chế độ sáng' : 'Chế độ tối'}</span>
          </button>
          {session.status === 'ready' && (
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Cập nhật: {session.updatedAt}
            </p>
          )}
        </div>
      </aside>

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 md:pb-0">
        <header
          className="border-b px-4 md:px-6 py-3 flex items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div>
            <h2 className="text-lg md:text-2xl font-semibold leading-tight">
              {NAV_ITEMS.find((item) => item.id === activeTab)?.label}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePrivacy}
              aria-label={hideAmounts ? 'Hiện số tiền' : 'Ẩn số tiền'}
              title={hideAmounts ? 'Hiện số tiền' : 'Ẩn số tiền'}
              className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 px-2.5 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {hideAmounts ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              <span className="hidden sm:inline">{hideAmounts ? 'Đang ẩn tiền' : 'Ẩn số tiền'}</span>
            </button>

            <button
              type="button"
              onClick={() => void fetchSession()}
              aria-label="Làm mới dữ liệu"
              title="Làm mới dữ liệu"
              className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 px-2.5 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <RefreshCw className={`w-4 h-4 ${session.status === 'loading' ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Làm mới</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Chuyển chế độ sáng' : 'Chuyển chế độ tối'}
              className="md:hidden min-w-11 min-h-11 rounded-lg border flex items-center justify-center cursor-pointer"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 max-w-6xl w-full mx-auto space-y-4">
          <section
            className="rounded-xl border p-5"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
              <div className="space-y-2 flex-1">
                <h3 className="text-base font-semibold">Trạng thái truy cập</h3>

                {session.status === 'loading' && (
                  <p style={{ color: 'var(--text-secondary)' }}>Đang xác minh phiên đăng nhập...</p>
                )}

                {session.status === 'ready' && (
                  <div className="space-y-1.5">
                    <p style={{ color: 'var(--income)' }} className="font-medium">
                      Đã xác thực thành công: {session.data.email}
                    </p>
                    <p style={{ color: 'var(--text-secondary)' }}>
                      Chế độ API: chỉ đọc ({session.data.mode}). Kết nối D1:{' '}
                      {session.data.dbBound
                        ? `đã kết nối (schema v${session.data.schemaVersion ?? '?'})`
                        : 'chưa kết nối cơ sở dữ liệu'}
                      .
                    </p>
                    <p className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                      Ví dụ hiển thị số tiền:{' '}
                      <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                        {hideAmounts ? '•••••• đ' : '1.250.000 đ'}
                      </span>
                    </p>
                  </div>
                )}

                {session.status === 'expired' && (
                  <div className="space-y-2">
                    <p style={{ color: 'var(--warning)' }} className="font-medium">
                      Phiên đăng nhập đã hết hạn hoặc chưa xác thực qua Cloudflare Access.
                    </p>
                    <button
                      type="button"
                      onClick={() => window.location.reload()}
                      className="px-3.5 py-2 rounded-lg text-xs font-medium text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--accent)' }}
                    >
                      Tải lại để đăng nhập
                    </button>
                  </div>
                )}

                {session.status === 'forbidden' && (
                  <p style={{ color: 'var(--expense)' }} className="font-medium">
                    Tài khoản hiện tại không nằm trong danh sách được phép xem sổ.
                  </p>
                )}

                {session.status === 'unconfigured' && (
                  <p style={{ color: 'var(--warning)' }} className="font-medium">
                    Máy chủ chưa cấu hình đủ thông tin xác thực truy cập. Yêu cầu đã bị từ chối an toàn.
                  </p>
                )}

                {session.status === 'error' && (
                  <p style={{ color: 'var(--expense)' }} className="font-medium">
                    Không thể kết nối tới API. Vui lòng thử lại.
                  </p>
                )}
              </div>
            </div>
          </section>
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Điều hướng di động"
        className="md:hidden fixed bottom-0 inset-x-0 border-t grid grid-cols-4"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className="min-h-14 flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer"
              style={{ color: active ? 'var(--accent)' : 'var(--text-secondary)' }}
            >
              <Icon className="w-5 h-5" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
