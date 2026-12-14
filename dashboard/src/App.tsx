import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  LayoutDashboard,
  Moon,
  PiggyBank,
  RefreshCw,
  Sun,
  Wallet,
} from 'lucide-react';
import { apiGet } from './api';
import { TransactionDrawer } from './components/TransactionDrawer';
import {
  defaultCurrentMonth,
  defaultTodayIso,
  formatMonthLabel,
  formatTimestampVi,
  shiftMonth,
} from './format';
import { BudgetsPage } from './pages/BudgetsPage';
import { OverviewPage } from './pages/OverviewPage';
import { type DateRangePreset, TransactionsPage } from './pages/TransactionsPage';
import { WalletsCategoriesPage } from './pages/WalletsCategoriesPage';
import type {
  CategoriesData,
  OverviewData,
  TransactionItem,
  WalletsData,
} from './types';

type NavTab = 'overview' | 'transactions' | 'wallets' | 'budgets';
type AuthErrorKind = 'expired' | 'forbidden' | 'unconfigured' | null;

const NAV_ITEMS: Array<{ id: NavTab; path: string; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', path: '/', label: 'Tổng quan', icon: LayoutDashboard },
  { id: 'transactions', path: '/transactions', label: 'Giao dịch', icon: ArrowLeftRight },
  { id: 'wallets', path: '/wallets', label: 'Ví & Danh mục', icon: Wallet },
  { id: 'budgets', path: '/budgets', label: 'Ngân sách', icon: PiggyBank },
];

function tabFromPathname(pathname: string): NavTab {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const match = NAV_ITEMS.find((item) => item.path === clean);
  return match ? match.id : 'overview';
}

function pathFromTab(tab: NavTab): string {
  return NAV_ITEMS.find((item) => item.id === tab)?.path ?? '/';
}

function readInitialDark(): boolean {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
}

function readInitialHideAmounts(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.hideAmounts === '1';
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>(() =>
    typeof window !== 'undefined' ? tabFromPathname(window.location.pathname) : 'overview',
  );
  const [month, setMonth] = useState<string>(defaultCurrentMonth);
  const [isDark, setIsDark] = useState<boolean>(readInitialDark);
  const [hideAmounts, setHideAmounts] = useState<boolean>(readInitialHideAmounts);
  const [refreshKey, setRefreshKey] = useState(0);

  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<AuthErrorKind>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [wallets, setWallets] = useState<WalletsData | null>(null);
  const [categories, setCategories] = useState<CategoriesData | null>(null);
  const [selectedTx, setSelectedTx] = useState<TransactionItem | null>(null);
  const [txDatePreset, setTxDatePreset] = useState<DateRangePreset | null>(null);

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

  const loadOverview = useCallback(
    async (targetMonth: string, signal?: AbortSignal) => {
      setLoading(true);
      setNetworkError(null);
      try {
        const ovRes = await apiGet<OverviewData>(
          `/api/overview?month=${encodeURIComponent(targetMonth)}`,
          signal,
        );

        if (!ovRes.ok) {
          if (
            ovRes.kind === 'expired' ||
            ovRes.kind === 'forbidden' ||
            ovRes.kind === 'unconfigured'
          ) {
            setAuthError(ovRes.kind);
            return;
          }
          setNetworkError(ovRes.message || 'Không thể tải dữ liệu sổ thu chi.');
          return;
        }

        setAuthError(null);
        setOverview(ovRes.data);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setNetworkError('Mất kết nối tới máy chủ. Vui lòng thử làm mới.');
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [],
  );

  const loadReferenceData = useCallback(async (signal?: AbortSignal) => {
    try {
      const [wRes, cRes] = await Promise.all([
        apiGet<WalletsData>('/api/wallets', signal),
        apiGet<CategoriesData>('/api/categories', signal),
      ]);

      const firstFailure = [wRes, cRes].find((r) => !r.ok);
      if (firstFailure && !firstFailure.ok) {
        if (
          firstFailure.kind === 'expired' ||
          firstFailure.kind === 'forbidden' ||
          firstFailure.kind === 'unconfigured'
        ) {
          setAuthError(firstFailure.kind);
          return;
        }
        setNetworkError(firstFailure.message || 'Không thể tải danh sách ví và danh mục.');
        return;
      }

      if (wRes.ok) setWallets(wRes.data);
      if (cRes.ok) setCategories(cRes.data);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setNetworkError('Mất kết nối tới máy chủ. Vui lòng thử làm mới.');
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadOverview(month, controller.signal);
    return () => controller.abort();
  }, [loadOverview, month, refreshKey]);

  useEffect(() => {
    const controller = new AbortController();
    void loadReferenceData(controller.signal);
    return () => controller.abort();
  }, [loadReferenceData, refreshKey]);

  const navigateTab = useCallback((nextTab: NavTab) => {
    setActiveTab(nextTab);
    if (typeof window !== 'undefined') {
      const nextPath = pathFromTab(nextTab);
      if (window.location.pathname !== nextPath) {
        window.history.pushState(null, '', nextPath);
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setActiveTab(tabFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleRefresh = () => {
    setRefreshKey((k) => k + 1);
  };

  const handleSelectDayFromOverview = (date: string) => {
    setTxDatePreset({ fromDate: date, toDate: date, nonce: Date.now() });
    navigateTab('transactions');
  };

  const currentLedgerMonth = overview?.currentMonth ?? defaultCurrentMonth();
  const currentLedgerToday = overview?.today ?? defaultTodayIso();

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
                  onClick={() => navigateTab(id)}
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
          {overview && (
            <p className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              Cập nhật: {formatTimestampVi(overview.updatedAt)}
            </p>
          )}
        </div>
      </aside>

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 md:pb-0">
        <header
          className="border-b px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex items-center gap-3">
            <h2 className="text-lg md:text-2xl font-semibold leading-tight">
              {NAV_ITEMS.find((item) => item.id === activeTab)?.label}
            </h2>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Month picker */}
            <div
              className="inline-flex items-center rounded-lg border"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
                aria-label="Tháng trước"
                className="min-w-9 min-h-9 flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setMonth(currentLedgerMonth)}
                title="Về tháng hiện tại"
                className="px-2 text-xs font-medium tabular-nums cursor-pointer"
              >
                Tháng {formatMonthLabel(month)}
              </button>
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, 1))}
                aria-label="Tháng sau"
                className="min-w-9 min-h-9 flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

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
              onClick={handleRefresh}
              aria-label="Làm mới dữ liệu"
              title="Làm mới dữ liệu"
              className="min-w-11 min-h-11 md:min-w-9 md:min-h-9 px-2.5 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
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

        <main className="flex-1 p-4 md:p-6 max-w-7xl w-full mx-auto space-y-4">
          {authError === 'expired' && (
            <section
              className="rounded-xl border p-5 space-y-3"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <p className="font-medium" style={{ color: 'var(--warning)' }}>
                Phiên đăng nhập đã hết hạn hoặc chưa xác thực qua Cloudflare Access.
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-lg text-xs font-medium text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Tải lại để đăng nhập
              </button>
            </section>
          )}

          {authError === 'forbidden' && (
            <section
              className="rounded-xl border p-5"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--expense)',
              }}
            >
              Tài khoản hiện tại không nằm trong danh sách được phép xem sổ.
            </section>
          )}

          {authError === 'unconfigured' && (
            <section
              className="rounded-xl border p-5"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--warning)',
              }}
            >
              Máy chủ chưa cấu hình đủ thông tin xác thực truy cập. Yêu cầu đã bị từ chối an toàn.
            </section>
          )}

          {!authError && networkError && (
            <section
              className="rounded-xl border p-4 flex items-center justify-between gap-3 text-sm"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--expense)',
              }}
            >
              <span>{networkError}</span>
              <button
                type="button"
                onClick={handleRefresh}
                className="px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                Thử lại
              </button>
            </section>
          )}

          {!authError && (
            <>
              {activeTab === 'overview' && (
                <OverviewPage
                  data={overview}
                  loading={loading}
                  hideAmounts={hideAmounts}
                  onSelectTransaction={setSelectedTx}
                  onSelectDay={handleSelectDayFromOverview}
                  onViewAllTransactions={() => navigateTab('transactions')}
                />
              )}

              {activeTab === 'transactions' && (
                <TransactionsPage
                  wallets={wallets?.items ?? []}
                  categories={categories?.items ?? []}
                  today={currentLedgerToday}
                  currentMonth={currentLedgerMonth}
                  hideAmounts={hideAmounts}
                  refreshKey={refreshKey}
                  initialDateRange={txDatePreset}
                  onSelectTransaction={setSelectedTx}
                  onAuthError={(kind) => setAuthError(kind)}
                />
              )}

              {activeTab === 'wallets' && (
                <WalletsCategoriesPage
                  wallets={wallets}
                  categories={categories}
                  hideAmounts={hideAmounts}
                />
              )}

              {activeTab === 'budgets' && (
                <BudgetsPage
                  data={
                    overview
                      ? {
                          ok: true,
                          month: overview.month,
                          currentMonth: overview.currentMonth,
                          items: overview.budgets,
                        }
                      : null
                  }
                  month={month}
                  hideAmounts={hideAmounts}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Transaction Detail Drawer */}
      <TransactionDrawer
        transaction={selectedTx}
        hideAmounts={hideAmounts}
        onClose={() => setSelectedTx(null)}
      />

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Điều hướng di động"
        className="md:hidden fixed bottom-0 inset-x-0 border-t grid grid-cols-4 z-30"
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
              onClick={() => navigateTab(id)}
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
