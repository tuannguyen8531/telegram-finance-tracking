import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  Eye,
  EyeOff,
  Landmark,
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
  formatDateVi,
  formatLunarDateVi,
  formatTimestampVi,
  monthDateBounds,
} from './format';
import { BackupsPage } from './pages/BackupsPage';
import { type BudgetSection, BudgetsPage } from './pages/BudgetsPage';
import { OverviewPage } from './pages/OverviewPage';
import { type TransactionFilterPreset, TransactionsPage } from './pages/TransactionsPage';
import { WalletsPage } from './pages/WalletsPage';
import type {
  CategoriesData,
  OverviewData,
  TransactionItem,
} from './types';

type NavTab = 'overview' | 'transactions' | 'wallets' | 'budgets' | 'backups';
type AuthErrorKind = 'expired' | 'forbidden' | 'unconfigured' | null;

const NAV_ITEMS: Array<{
  id: NavTab;
  path: string;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'overview',
    path: '/',
    label: 'Tổng quan',
    description: 'Một góc nhìn rõ ràng về tài chính của bạn.',
    icon: LayoutDashboard,
  },
  {
    id: 'transactions',
    path: '/transactions',
    label: 'Giao dịch',
    description: 'Tra cứu nhanh theo ngày, lọc chi tiết và xem lịch sử thu chi.',
    icon: ArrowLeftRight,
  },
  {
    id: 'wallets',
    path: '/wallets',
    label: 'Ví tiền',
    description: 'Số dư các ví hiện tại theo số dư ban đầu và lịch sử giao dịch.',
    icon: Wallet,
  },
  {
    id: 'budgets',
    path: '/budgets',
    label: 'Ngân sách',
    description: 'Theo dõi hạn mức chi tiêu theo tháng và danh mục thu chi.',
    icon: PiggyBank,
  },
  {
    id: 'backups',
    path: '/backups',
    label: 'Sao lưu',
    description: 'Lưu toàn bộ sổ vào R2 và tải về khi cần.',
    icon: Archive,
  },
];

function tabFromPathname(pathname: string): NavTab {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/categories') return 'budgets';
  const match = NAV_ITEMS.find((item) => item.path === clean);
  return match ? match.id : 'overview';
}

function budgetSectionFromPathname(pathname: string): BudgetSection {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return clean === '/categories' ? 'categories' : 'limits';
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
  const [budgetSection, setBudgetSection] = useState<BudgetSection>(() =>
    typeof window !== 'undefined' ? budgetSectionFromPathname(window.location.pathname) : 'limits',
  );
  const [month, setMonth] = useState<string>(defaultCurrentMonth);
  const [isDark, setIsDark] = useState<boolean>(readInitialDark);
  const [hideAmounts, setHideAmounts] = useState<boolean>(readInitialHideAmounts);
  const [refreshKey, setRefreshKey] = useState(0);

  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<AuthErrorKind>(null);
  const [networkError, setNetworkError] = useState<string | null>(null);

  const [snapshot, setOverview] = useState<OverviewData | null>(null);
  const overview = snapshot?.month === month ? snapshot : null;
  const wallets = snapshot?.wallets ?? null;
  const [categories, setCategories] = useState<CategoriesData | null>(null);
  const [selectedTx, setSelectedTx] = useState<TransactionItem | null>(null);
  const [txFilterPreset, setTxFilterPreset] = useState<TransactionFilterPreset | null>(null);
  const [drilledFromOverview, setDrilledFromOverview] = useState(false);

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

        if (signal?.aborted) return;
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

        if (ovRes.data.month !== targetMonth) {
          setNetworkError('Dữ liệu trả về không đúng tháng đã chọn.');
          return;
        }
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

  const showingBackups = activeTab === 'backups';
  useEffect(() => {
    setAuthError(null);
    if (showingBackups) {
      setLoading(false);
      setNetworkError(null);
      return;
    }
    const controller = new AbortController();
    void loadOverview(month, controller.signal);
    return () => controller.abort();
  }, [loadOverview, month, refreshKey, showingBackups]);

  const needsCategories = activeTab === 'transactions' || activeTab === 'budgets';
  const [categoryError, setCategoryError] = useState<string | null>(null);
  useEffect(() => {
    if (!needsCategories) return;
    const controller = new AbortController();
    setCategoryError(null);
    void apiGet<CategoriesData>('/api/categories?includeArchived=1', controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.ok) setCategories(res.data);
        else if (res.kind === 'expired' || res.kind === 'forbidden' || res.kind === 'unconfigured') {
          setAuthError(res.kind);
        } else {
          setCategoryError(res.message || 'Không thể tải danh mục.');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setCategoryError('Mất kết nối khi tải danh mục.');
      });
    return () => controller.abort();
  }, [needsCategories, refreshKey]);
  const errorMessage = networkError || (needsCategories && categoryError);

  const navigateTab = useCallback((nextTab: NavTab) => {
    if (nextTab !== 'transactions') {
      setDrilledFromOverview(false);
      setTxFilterPreset(null);
    }
    if (nextTab === 'budgets') {
      setBudgetSection('limits');
    }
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
      setBudgetSection(budgetSectionFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleRefresh = () => {
    setRefreshKey((k) => k + 1);
  };

  const handleConsumeTxFilterPreset = useCallback(() => {
    setTxFilterPreset(null);
  }, []);

  const handleSelectDayFromOverview = (date: string) => {
    setTxFilterPreset({ fromDate: date, toDate: date, nonce: Date.now() });
    setDrilledFromOverview(true);
    navigateTab('transactions');
  };

  const handleSelectCategoryFromOverview = (categoryId: string) => {
    const targetMonth = overview?.month ?? month;
    const bounds = monthDateBounds(targetMonth);
    setTxFilterPreset({
      fromDate: bounds.fromDate,
      toDate: bounds.toDate,
      month: targetMonth,
      categoryId,
      type: 'EXPENSE',
      nonce: Date.now(),
    });
    setDrilledFromOverview(true);
    navigateTab('transactions');
  };

  const currentLedgerMonth = overview?.currentMonth ?? defaultCurrentMonth();
  const currentLedgerToday = overview?.today ?? defaultTodayIso();
  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0]!;

  return (
    <div className="min-h-screen">
      <div className="max-w-[1560px] mx-auto px-3 sm:px-5 pb-24 md:pb-16">
        {/* Tier 1 & 2: Fixed-position Sticky Header Shell (Zero vertical shift on scroll) */}
        <header className="sticky top-0 z-30 mb-5 pointer-events-none">
          {/* Tier 1: Command Topbar */}
          <div className="pt-3.5 pointer-events-auto" style={{ backgroundColor: 'var(--bg-page)' }}>
            <div
              className="rounded-2xl border px-3.5 sm:px-5 py-2.5 flex items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
              }}
            >
            {/* Left: Brand */}
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'var(--accent-subtle)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent)',
                }}
                aria-hidden="true"
              >
                <Landmark className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm sm:text-base font-bold tracking-tight truncate">
                    Finance Tracker
                  </span>
                </div>
                <p className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                  Quản lý thu chi cá nhân
                </p>
              </div>
            </div>

            {/* Center: Solar & Lunar Date Dock (Desktop) */}
            <div
              className="hidden lg:inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full border text-xs tabular-nums"
              title={overview ? `Cập nhật lúc ${formatTimestampVi(overview.updatedAt)}` : 'Đang đồng bộ...'}
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                {formatDateVi(currentLedgerToday)}
              </span>
              {formatLunarDateVi(currentLedgerToday) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatLunarDateVi(currentLedgerToday)}</span>
                </>
              )}
            </div>

            {/* Right: Privacy, Theme, Refresh (icon-only with hover tooltips) */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={togglePrivacy}
                aria-label={hideAmounts ? 'Hiện số tiền' : 'Ẩn số tiền'}
                title={hideAmounts ? 'Hiện số tiền' : 'Ẩn số tiền'}
                className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: hideAmounts ? 'var(--accent-subtle)' : 'var(--bg-elevated)',
                  borderColor: hideAmounts ? 'var(--accent-border)' : 'var(--border-subtle)',
                  color: hideAmounts ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {hideAmounts ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Chuyển chế độ sáng' : 'Chuyển chế độ tối'}
                title={isDark ? 'Chuyển chế độ sáng' : 'Chuyển chế độ tối'}
                className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-opacity hover:opacity-85"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={handleRefresh}
                disabled={loading}
                aria-label="Tải lại số liệu"
                title="Tải lại số liệu"
                className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-opacity hover:opacity-85 disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
          </div>

          {/* Tier 2: Centered Floating Sub-Nav Pill (transparent sides, width fits pill) */}
          <nav
            aria-label="Điều hướng chính"
            className="hidden md:flex items-center justify-center mt-2.5 pointer-events-none"
          >
            <div
              className="inline-flex w-fit items-center gap-1 p-1.5 rounded-full border pointer-events-auto shadow-sm"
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
                    aria-current={active ? 'page' : undefined}
                    className="inline-flex items-center gap-1.5 px-2 lg:px-4 py-2 rounded-full text-sm font-semibold border cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--accent-subtle)' : 'transparent',
                      borderColor: active ? 'var(--accent-border)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </header>

        {/* Tier 3: Workspace Main Content */}
        <main className="md:px-5 space-y-5">
          {/* Workspace Header */}
          <div
            className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <h1 className="text-2xl font-bold tracking-tight">{activeNav.label}</h1>
              <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {activeNav.description}
              </p>
            </div>
            {overview && !showingBackups && (
              <p className="text-xs tabular-nums lg:hidden" style={{ color: 'var(--text-secondary)' }}>
                Cập nhật: {formatTimestampVi(overview.updatedAt)}
              </p>
            )}
          </div>

          {authError === 'expired' && (
            <section
              className="rounded-2xl border p-5 space-y-3"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <p className="font-medium" style={{ color: 'var(--warning)' }}>
                Phiên đăng nhập đã hết hạn hoặc chưa xác thực qua Cloudflare Access.
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Tải lại để đăng nhập
              </button>
            </section>
          )}

          {authError === 'forbidden' && (
            <section
              className="rounded-2xl border p-5"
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
              className="rounded-2xl border p-5"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--warning)',
              }}
            >
              Máy chủ chưa cấu hình đủ thông tin xác thực truy cập. Yêu cầu đã bị từ chối an toàn.
            </section>
          )}

          {!authError && errorMessage && (
            <section
              className="rounded-2xl border p-4 flex items-center justify-between gap-3 text-sm"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--expense)',
              }}
            >
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={handleRefresh}
                className="px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer"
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
                  wallets={wallets}
                  month={month}
                  currentMonth={currentLedgerMonth}
                  loading={loading}
                  hideAmounts={hideAmounts}
                  refreshKey={refreshKey}
                  onChangeMonth={setMonth}
                  onSelectTransaction={setSelectedTx}
                  onSelectDay={handleSelectDayFromOverview}
                  onSelectCategory={handleSelectCategoryFromOverview}
                  onViewAllTransactions={() => navigateTab('transactions')}
                  onViewWallets={() => navigateTab('wallets')}
                  onAuthError={setAuthError}
                />
              )}

              {activeTab === 'transactions' && (
                <TransactionsPage
                  wallets={wallets?.items ?? []}
                  categories={(categories?.items ?? []).filter((c) => !c.isArchived)}
                  today={currentLedgerToday}
                  currentMonth={currentLedgerMonth}
                  hideAmounts={hideAmounts}
                  refreshKey={refreshKey}
                  initialFilter={txFilterPreset}
                  onConsumeInitialFilter={handleConsumeTxFilterPreset}
                  onBackToOverview={
                    drilledFromOverview
                      ? () => {
                          setDrilledFromOverview(false);
                          navigateTab('overview');
                        }
                      : undefined
                  }
                  onSelectTransaction={setSelectedTx}
                  onAuthError={setAuthError}
                />
              )}

              {activeTab === 'wallets' && (
                <WalletsPage wallets={wallets} hideAmounts={hideAmounts} />
              )}

              {showingBackups && <BackupsPage key={refreshKey} onAuthError={setAuthError} />}

              {activeTab === 'budgets' && (
                <BudgetsPage
                  loading={loading}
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
                  categories={categories}
                  initialSection={budgetSection}
                  totalExpense={overview?.summary.totalExpense ?? 0}
                  month={month}
                  currentMonth={currentLedgerMonth}
                  onChangeMonth={setMonth}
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
        className="md:hidden fixed bottom-0 inset-x-0 border-t grid grid-cols-5 z-30"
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
              aria-current={active ? 'page' : undefined}
              className="min-h-14 flex flex-col items-center justify-center gap-1 text-[10px] sm:text-[11px] font-semibold cursor-pointer"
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
