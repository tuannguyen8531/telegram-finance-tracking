import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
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
  DebtsData,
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
    description: 'Số dư các ví hiện tại và theo dõi sổ nợ, cho vay.',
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
  const [debts, setDebts] = useState<DebtsData | null>(null);
  const [debtsLoading, setDebtsLoading] = useState(false);
  const [debtsError, setDebtsError] = useState<string | null>(null);
  const [focusDebtsNonce, setFocusDebtsNonce] = useState(0);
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
  const needsDebts = activeTab === 'wallets';
  useEffect(() => {
    if (!needsDebts) return;
    const controller = new AbortController();
    setDebtsLoading(true);
    setDebtsError(null);
    void apiGet<DebtsData>('/api/debts?includeSettled=1', controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.ok) {
          setDebts(res.data);
          setOverview((prev) =>
            prev
              ? {
                  ...prev,
                  totalAssets: res.data.wallets.totalAssets,
                  wallets: res.data.wallets,
                }
              : prev,
          );
        }
        else if (res.kind === 'expired' || res.kind === 'forbidden' || res.kind === 'unconfigured') {
          setAuthError(res.kind);
        } else {
          setDebtsError(res.message || 'Không thể tải sổ nợ.');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setDebtsError('Mất kết nối khi tải sổ nợ.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setDebtsLoading(false);
      });
    return () => controller.abort();
  }, [needsDebts, refreshKey]);
  const errorMessage =
    networkError || (needsCategories && categoryError) || (needsDebts && debtsError);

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

  const handleSelectWallet = (walletId: string) => {
    setTxFilterPreset({
      fromDate: '',
      toDate: '',
      walletId,
      nonce: Date.now(),
    });
    setDrilledFromOverview(false);
    navigateTab('transactions');
  };

  const handleViewDebtsFromOverview = () => {
    setFocusDebtsNonce((n) => n + 1);
    navigateTab('wallets');
  };

  const currentLedgerMonth = overview?.currentMonth ?? defaultCurrentMonth();
  const currentLedgerToday = overview?.today ?? defaultTodayIso();
  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0]!;

  return (
    <div className="min-h-screen flex">
      {/* Desktop Left Dark Icon Sidebar (matching bright modern finance dashboard) */}
      <aside
        aria-label="Điều hướng chính"
        className="hidden md:flex fixed inset-y-0 left-0 z-40 w-[76px] flex-col items-center py-6 justify-between"
        style={{ backgroundColor: 'var(--sidebar-bg)' }}
      >
        {/* Top Brand Mark */}
        <button
          type="button"
          onClick={() => navigateTab('overview')}
          title="Finance Tracker"
          aria-label="Finance Tracker — Tổng quan"
          className="w-11 h-11 rounded-2xl p-1 flex items-center justify-center cursor-pointer transition-transform hover:scale-105"
        >
          <img
            src="/app-icon.png"
            alt="Finance Tracker"
            className="w-full h-full object-contain"
          />
        </button>

        {/* Center Navigation Icons */}
        <nav className="flex flex-col items-center gap-3 w-full">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigateTab(id)}
                aria-current={active ? 'page' : undefined}
                aria-label={label}
                title={label}
                className="relative w-full h-11 flex items-center justify-center cursor-pointer transition-colors"
                style={{
                  color: active ? 'var(--sidebar-active)' : 'var(--sidebar-text)',
                }}
              >
                {active && (
                  <span
                    className="absolute left-2.5 w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--sidebar-brand)' }}
                    aria-hidden="true"
                  />
                )}
                <span
                  className="w-10 h-10 rounded-xl flex items-center justify-center transition-colors"
                  style={{
                    backgroundColor: active ? 'rgba(255, 255, 255, 0.10)' : 'transparent',
                  }}
                >
                  <Icon className="w-5 h-5" />
                </span>
              </button>
            );
          })}
        </nav>

        {/* Bottom Theme Shortcut */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? 'Chuyển chế độ sáng' : 'Chuyển chế độ tối'}
          title={isDark ? 'Chuyển chế độ sáng' : 'Chuyển chế độ tối'}
          className="w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer transition-colors hover:bg-white/10"
          style={{ color: 'var(--sidebar-text)' }}
        >
          {isDark ? <Sun className="w-4.5 h-4.5" /> : <Moon className="w-4.5 h-4.5" />}
        </button>
      </aside>

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 md:pl-[76px]">
        <div className="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 pb-24 md:pb-12">
          {/* Clean Sticky Topbar */}
          <header
            className="sticky top-0 z-30 py-3.5 sm:py-5 mb-2 flex items-center justify-between gap-3"
            style={{ backgroundColor: 'var(--bg-page)' }}
          >
            {/* Left: Mobile Brand / Desktop Page Title */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="md:hidden w-9 h-9 rounded-xl flex items-center justify-center shrink-0">
                <img
                  src="/app-icon.png"
                  alt="Finance Tracker"
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg sm:text-2xl font-bold tracking-tight truncate">
                  <span className="md:hidden">Finance Tracker</span>
                  <span className="hidden md:inline">{activeNav.label}</span>
                </h1>
                <p className="hidden md:block text-xs truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  {activeNav.description}
                </p>
                <p className="md:hidden text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
                  {activeNav.label}
                </p>
              </div>
            </div>

            {/* Center: Solar & Lunar Date Pill (Desktop) */}
            <div
              className="hidden lg:inline-flex items-center gap-2.5 px-4 py-2 rounded-full text-xs tabular-nums surface-card"
              title={overview ? `Cập nhật lúc ${formatTimestampVi(overview.updatedAt)}` : 'Đang đồng bộ...'}
              style={{ color: 'var(--text-secondary)' }}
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

            {/* Right: Circular Action Buttons (Privacy, Theme, Refresh) */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={togglePrivacy}
                aria-label={hideAmounts ? 'Hiện số tiền' : 'Ẩn số tiền'}
                title={hideAmounts ? 'Hiện số tiền' : 'Ẩn số tiền'}
                className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-opacity hover:opacity-85 surface-card"
                style={{
                  backgroundColor: hideAmounts ? 'var(--accent-subtle)' : 'var(--bg-card)',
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
                className="md:hidden w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-opacity hover:opacity-85 surface-card"
                style={{ color: 'var(--text-secondary)' }}
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={handleRefresh}
                disabled={loading}
                aria-label="Tải lại số liệu"
                title="Tải lại số liệu"
                className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-opacity hover:opacity-85 disabled:opacity-50 disabled:cursor-not-allowed surface-card"
                style={{ color: 'var(--text-secondary)' }}
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </header>

          {/* Main Content */}
          <main className="space-y-5">
            {overview && !showingBackups && (
              <p className="text-xs tabular-nums md:hidden -mt-2" style={{ color: 'var(--text-secondary)' }}>
                Cập nhật: {formatTimestampVi(overview.updatedAt)}
              </p>
            )}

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
                  onViewDebts={handleViewDebtsFromOverview}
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
                <WalletsPage
                  wallets={debts?.wallets ?? wallets}
                  debts={debts}
                  debtsLoading={debtsLoading}
                  today={currentLedgerToday}
                  hideAmounts={hideAmounts}
                  focusDebtsNonce={focusDebtsNonce}
                  onSelectWallet={handleSelectWallet}
                />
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
