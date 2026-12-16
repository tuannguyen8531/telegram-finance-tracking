import { lazy, Suspense } from 'react';
import { LIMITS_CONFIG } from '../../../src/config';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Star,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { BudgetCardList } from '../components/BudgetCardList';
import { PeriodComparisonCard } from '../components/PeriodComparisonCard';
import {
  formatComparison,
  formatDateVi,
  formatMonthLabel,
  formatSignedAmount,
  formatTimestampVi,
  formatVnd,
  shiftMonth,
  TX_TYPE_LABELS,
  WALLET_TYPE_LABELS,
} from '../format';
import type { OverviewData, TransactionItem, WalletsData } from '../types';

const OverviewCharts = lazy(() => import('../components/OverviewCharts'));

interface OverviewPageProps {
  data: OverviewData | null;
  wallets: WalletsData | null;
  month: string;
  currentMonth: string;
  loading: boolean;
  hideAmounts: boolean;
  refreshKey: number;
  onChangeMonth: (month: string) => void;
  onSelectTransaction: (tx: TransactionItem) => void;
  onSelectDay: (date: string) => void;
  onSelectCategory: (categoryId: string) => void;
  onViewAllTransactions: () => void;
  onViewWallets: () => void;
  onViewDebts: () => void;
  onAuthError: (kind: 'expired' | 'forbidden' | 'unconfigured') => void;
}

const SECONDARY_WALLET_DOTS = ['var(--kpi-coral-icon)', 'var(--kpi-amber-icon)', 'var(--kpi-sky-icon)'];

export function OverviewPage({
  data,
  wallets,
  month,
  currentMonth,
  loading,
  hideAmounts,
  refreshKey,
  onChangeMonth,
  onSelectTransaction,
  onSelectDay,
  onSelectCategory,
  onViewAllTransactions,
  onViewWallets,
  onViewDebts,
  onAuthError,
}: OverviewPageProps) {
  const monthLabel = formatMonthLabel(data?.month ?? month);
  const activeWallets = (wallets?.items ?? []).filter((w) => !w.isArchived);

  // Pick default wallet as featured card, fall back to first active wallet
  const featuredWallet =
    activeWallets.find((w) => w.id === wallets?.defaultWalletId) ?? activeWallets[0] ?? null;
  const secondaryWallets = activeWallets
    .filter((w) => w.id !== featuredWallet?.id)
    .slice(0, 2);
  const remainingWalletCount = Math.max(0, activeWallets.length - (featuredWallet ? 1 : 0) - secondaryWallets.length);

  return (
    <div className="space-y-5">
      {/* Compact Period Bar + Net Flow Pill */}
      <div className="rounded-2xl px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 surface-card">
        <div className="flex items-center justify-between sm:justify-start gap-2.5 flex-wrap w-full sm:w-auto">
          <span
            className="text-xs font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            Tháng thống kê
          </span>
          <div className="flex items-center gap-2">
            <div
              className="inline-flex items-center rounded-xl border"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => onChangeMonth(shiftMonth(month, -1))}
                aria-label="Tháng trước"
                className="min-w-9 min-h-9 flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onChangeMonth(currentMonth)}
                title="Về tháng hiện tại"
                className="px-2.5 text-xs font-semibold tabular-nums cursor-pointer"
              >
                Tháng {formatMonthLabel(month)}
              </button>
              <button
                type="button"
                onClick={() => onChangeMonth(shiftMonth(month, 1))}
                aria-label="Tháng sau"
                className="min-w-9 min-h-9 flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            {month !== currentMonth && (
              <button
                type="button"
                onClick={() => onChangeMonth(currentMonth)}
                className="text-xs font-semibold px-2.5 py-1.5 rounded-xl border cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent-subtle)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent)',
                }}
              >
                Hiện tại
              </button>
            )}
          </div>
        </div>

        {data && (
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <span style={{ color: 'var(--text-secondary)' }}>Dòng tiền ròng:</span>
            <span
              className="font-bold px-2.5 py-1 rounded-full"
              style={{
                backgroundColor:
                  data.summary.net > 0
                    ? 'var(--income-soft)'
                    : data.summary.net < 0
                      ? 'var(--expense-soft)'
                      : 'var(--bg-elevated)',
                color:
                  data.summary.net > 0
                    ? 'var(--income)'
                    : data.summary.net < 0
                      ? 'var(--expense)'
                      : 'var(--text-primary)',
              }}
            >
              {data.summary.net > 0 && !hideAmounts ? '+' : ''}
              {formatVnd(data.summary.net, hideAmounts)}
            </span>
            <span className="hidden sm:inline" style={{ color: 'var(--text-secondary)' }}>
              · {formatComparison(data.previousMonthComparison, hideAmounts)}
            </span>
          </div>
        )}
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-5">
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-36 rounded-3xl surface-card" />
              ))}
            </div>
            <div className="h-96 rounded-3xl surface-card" />
          </div>
          <div className="h-96 rounded-3xl surface-card" />
        </div>
      ) : !data ? null : (
        /* Master 2-Column Layout matching bright modern finance dashboard */
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_350px] gap-5 items-start">
          {/* LEFT MAIN COLUMN: 3 Pastel KPIs + Trend Chart + Recent Transactions + Comparison */}
          <div className="min-w-0 space-y-5">
            {/* 3 Pastel KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5 sm:gap-4">
              {/* KPI 1: Total Balance (Warm Amber Pastel) */}
              <article
                className="col-span-2 sm:col-span-1 rounded-3xl p-5 flex flex-col justify-between gap-4 min-w-0"
                style={{ backgroundColor: 'var(--kpi-amber-bg)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: 'var(--kpi-amber-icon)' }}
                    aria-hidden="true"
                  >
                    <Wallet className="w-5 h-5" />
                  </div>
                  <span
                    className="text-[11px] font-medium tabular-nums truncate"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {formatTimestampVi(data.updatedAt)}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Tổng tài sản
                  </p>
                  <p className="text-xl sm:text-2xl font-bold tracking-tight tabular-nums mt-1 break-all">
                    {formatVnd(data.totalAssets, hideAmounts)}
                  </p>
                </div>
              </article>

              {/* KPI 2: Total Income (Mint Pastel) */}
              <article
                className="rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-4 min-w-0"
                style={{ backgroundColor: 'var(--kpi-mint-bg)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: 'var(--kpi-mint-icon)' }}
                    aria-hidden="true"
                  >
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <span
                    className="hidden sm:inline text-[11px] font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    T{monthLabel}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Tổng thu
                  </p>
                  <p className="text-lg sm:text-2xl font-bold tracking-tight tabular-nums mt-1 break-all">
                    {formatVnd(data.summary.totalIncome, hideAmounts)}
                  </p>
                </div>
              </article>

              {/* KPI 3: Total Expense (Coral Pastel) */}
              <article
                className="rounded-3xl p-4 sm:p-5 flex flex-col justify-between gap-4 min-w-0"
                style={{ backgroundColor: 'var(--kpi-coral-bg)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: 'var(--kpi-coral-icon)' }}
                    aria-hidden="true"
                  >
                    <TrendingDown className="w-5 h-5" />
                  </div>
                  <span
                    className="hidden sm:inline text-[11px] font-medium tabular-nums"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {data.summary.count} GD
                  </span>
                </div>
                <div>
                  <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Tổng chi
                  </p>
                  <p className="text-lg sm:text-2xl font-bold tracking-tight tabular-nums mt-1 break-all">
                    {formatVnd(data.summary.totalExpense, hideAmounts)}
                  </p>
                </div>
              </article>
            </div>

            {/* Trend Chart (Statistic) */}
            <Suspense
              fallback={
                <div
                  className="h-[420px] rounded-3xl flex items-center justify-center text-sm surface-card"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Đang tải biểu đồ...
                </div>
              }
            >
              <OverviewCharts
                variant="trend"
                trend={data.trend}
                dailyTrend={data.dailyTrend}
                expenseByCategory={data.expenseByCategory}
                hideAmounts={hideAmounts}
                month={data.month}
                onSelectDay={onSelectDay}
                onSelectCategory={onSelectCategory}
              />
            </Suspense>

            {/* Recent Transactions (clean list with circular pastel icons & status pills) */}
            <section className="rounded-3xl p-5 sm:p-6 surface-card">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-base font-bold tracking-tight">Giao dịch gần đây</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Tháng {monthLabel} · chọn dòng để xem chi tiết
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onViewAllTransactions}
                  className="text-xs font-semibold cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Xem tất cả →
                </button>
              </div>

              {data.recentTransactions.length === 0 ? (
                <p className="text-sm py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                  Chưa có giao dịch nào trong tháng {monthLabel}.
                </p>
              ) : (
                <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {data.recentTransactions.slice(0, LIMITS_CONFIG.overviewRecentTransactions).map((tx) => {
                    const iconBg =
                      tx.type === 'INCOME'
                        ? 'var(--income-soft)'
                        : tx.type === 'EXPENSE'
                          ? 'var(--expense-soft)'
                          : 'var(--transfer-soft)';
                    const accentColor =
                      tx.type === 'INCOME'
                        ? 'var(--income)'
                        : tx.type === 'EXPENSE'
                          ? 'var(--expense)'
                          : 'var(--transfer)';

                    return (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => onSelectTransaction(tx)}
                        className="w-full py-3.5 first:pt-1 last:pb-1 flex items-center gap-3.5 text-left cursor-pointer transition-opacity hover:opacity-80"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                          style={{ backgroundColor: iconBg, color: accentColor }}
                          aria-hidden="true"
                        >
                          {tx.type === 'INCOME' ? (
                            <Plus className="w-4.5 h-4.5" />
                          ) : tx.type === 'EXPENSE' ? (
                            <Minus className="w-4.5 h-4.5" />
                          ) : (
                            <ArrowLeftRight className="w-4 h-4" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-sm truncate">
                            {tx.note || (tx.type === 'TRANSFER' ? 'Chuyển ví' : tx.categoryName)}
                          </p>
                          <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                            {formatDateVi(tx.date)} ·{' '}
                            {tx.type === 'TRANSFER'
                              ? `${tx.walletName} → ${tx.toWalletName}`
                              : `${tx.categoryName} · ${tx.walletName}`}
                          </p>
                        </div>

                        <span
                          className="hidden sm:inline-flex text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0"
                          style={{ backgroundColor: iconBg, color: accentColor }}
                        >
                          {TX_TYPE_LABELS[tx.type]}
                        </span>

                        <span
                          className="text-sm font-bold tabular-nums shrink-0 text-right min-w-[92px]"
                          style={{ color: accentColor }}
                        >
                          {formatSignedAmount(tx.type, tx.amount, hideAmounts)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Period Comparison */}
            <PeriodComparisonCard
              month={data.month}
              hideAmounts={hideAmounts}
              refreshKey={refreshKey}
              onSelectCategory={onSelectCategory}
              onAuthError={onAuthError}
            />
          </div>

          {/* RIGHT SIDEBAR COLUMN: My Wallets (Featured Card + List) + Expense Breakdown + Budgets */}
          <div className="min-w-0 space-y-5">
            {/* Wallets Card (My Cards style) */}
            <section className="rounded-3xl p-5 sm:p-6 space-y-4 surface-card">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight">Ví tiền</h2>
                <button
                  type="button"
                  onClick={onViewWallets}
                  className="text-xs font-semibold cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Xem tất cả →
                </button>
              </div>

              {!featuredWallet ? (
                <p className="text-sm py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                  Chưa có ví đang hoạt động.
                </p>
              ) : (
                <>
                  {/* Featured Primary Wallet Card */}
                  <div
                    className="relative overflow-hidden rounded-2xl p-5 space-y-5"
                    style={{
                      background: 'var(--hero-wallet-bg)',
                      color: 'var(--hero-wallet-text)',
                    }}
                  >
                    {/* Subtle geometric rings matching card motif */}
                    <div
                      className="pointer-events-none absolute -right-10 -top-10 w-36 h-36 rounded-full border-2 border-white/25"
                      aria-hidden="true"
                    />
                    <div
                      className="pointer-events-none absolute -right-4 -top-4 w-24 h-24 rounded-full border-2 border-white/20"
                      aria-hidden="true"
                    />

                    <div className="relative flex items-center justify-between gap-2">
                      <span
                        className="text-xs font-semibold"
                        style={{ color: 'var(--hero-wallet-muted)' }}
                      >
                        Số dư ví chính
                      </span>
                      {wallets?.defaultWalletId === featuredWallet.id && (
                        <Star className="w-4 h-4 shrink-0" aria-label="Ví mặc định" />
                      )}
                    </div>

                    <p className="relative text-2xl font-bold tracking-tight tabular-nums break-all">
                      {formatVnd(featuredWallet.balance, hideAmounts)}
                    </p>

                    <div className="relative flex items-end justify-between gap-2 pt-1">
                      <span className="font-bold text-sm truncate">{featuredWallet.name}</span>
                      <span
                        className="text-[11px] font-semibold uppercase tracking-wider shrink-0"
                        style={{ color: 'var(--hero-wallet-muted)' }}
                      >
                        {WALLET_TYPE_LABELS[featuredWallet.type] ?? featuredWallet.type}
                      </span>
                    </div>
                  </div>

                  {/* Secondary Wallets List */}
                  {secondaryWallets.length > 0 && (
                    <div className="space-y-2.5">
                      {secondaryWallets.map((wallet, index) => (
                        <div
                          key={wallet.id}
                          className="rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-3"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className="w-9 h-9 rounded-full flex items-center justify-center text-white shrink-0"
                              style={{
                                backgroundColor:
                                  SECONDARY_WALLET_DOTS[index % SECONDARY_WALLET_DOTS.length],
                              }}
                              aria-hidden="true"
                            >
                              <Wallet className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold truncate">{wallet.name}</p>
                              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                                {WALLET_TYPE_LABELS[wallet.type] ?? wallet.type}
                              </p>
                            </div>
                          </div>
                          <span
                            className="text-sm font-bold tabular-nums shrink-0 text-right"
                            style={{
                              color: wallet.balance < 0 ? 'var(--expense)' : 'var(--text-primary)',
                            }}
                          >
                            {formatVnd(wallet.balance, hideAmounts)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Dashed View All Wallets button */}
                  <button
                    type="button"
                    onClick={onViewWallets}
                    className="w-full py-2.5 rounded-xl border border-dashed text-xs font-semibold cursor-pointer transition-opacity hover:opacity-80"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {remainingWalletCount > 0
                      ? `+ Xem thêm ${remainingWalletCount} ví khác`
                      : 'Quản lý danh sách ví'}
                  </button>
                </>
              )}
            </section>

            {/* Expense by Category Breakdown */}
            <Suspense
              fallback={
                <div
                  className="h-72 rounded-3xl flex items-center justify-center text-sm surface-card"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Đang tải phân bổ...
                </div>
              }
            >
              <OverviewCharts
                variant="category"
                trend={data.trend}
                dailyTrend={data.dailyTrend}
                expenseByCategory={data.expenseByCategory}
                hideAmounts={hideAmounts}
                month={data.month}
                onSelectDay={onSelectDay}
                onSelectCategory={onSelectCategory}
              />
            </Suspense>

            {/* Monthly Budgets Snapshot (under Expense Breakdown in right column) */}
            {data.budgets.length > 0 && (
              <section className="rounded-3xl p-5 sm:p-6 surface-card">
                <div className="mb-4">
                  <h2 className="text-base font-bold tracking-tight">Ngân sách tháng {monthLabel}</h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    Cảnh báo sớm từ 80% hạn mức
                  </p>
                </div>
                <BudgetCardList budgets={data.budgets} hideAmounts={hideAmounts} />
              </section>
            )}

            {/* Debts & Lending Snapshot */}
            <section className="rounded-3xl p-5 sm:p-6 space-y-4 surface-card">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold tracking-tight">Sổ nợ & Cho vay</h2>
                <button
                  type="button"
                  onClick={onViewDebts}
                  className="text-xs font-semibold cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Xem chi tiết →
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div
                  className="rounded-2xl p-3 space-y-1 min-w-0"
                  style={{ backgroundColor: 'var(--income-soft)' }}
                >
                  <p className="text-[11px] font-semibold" style={{ color: 'var(--income)' }}>
                    Cho vay ({data.debts.summary.lentCount})
                  </p>
                  <p
                    className="text-sm font-bold tabular-nums truncate"
                    style={{ color: 'var(--income)' }}
                  >
                    {formatVnd(data.debts.summary.totalLent, hideAmounts)}
                  </p>
                </div>

                <div
                  className="rounded-2xl p-3 space-y-1 min-w-0"
                  style={{ backgroundColor: 'var(--expense-soft)' }}
                >
                  <p className="text-[11px] font-semibold" style={{ color: 'var(--expense)' }}>
                    Đi vay ({data.debts.summary.borrowedCount})
                  </p>
                  <p
                    className="text-sm font-bold tabular-nums truncate"
                    style={{ color: 'var(--expense)' }}
                  >
                    {formatVnd(data.debts.summary.totalBorrowed, hideAmounts)}
                  </p>
                </div>
              </div>

              {data.debts.summary.overdueCount > 0 && (
                <p
                  className="text-xs font-semibold px-3 py-2 rounded-xl"
                  style={{
                    backgroundColor: 'var(--expense-soft)',
                    color: 'var(--expense)',
                  }}
                >
                  Có {data.debts.summary.overdueCount} khoản đã quá hạn thanh toán.
                </p>
              )}

              {data.debts.openItems.length === 0 ? (
                <p className="text-xs py-2 text-center" style={{ color: 'var(--text-secondary)' }}>
                  Hiện không có khoản vay nợ nào đang mở.
                </p>
              ) : (
                <>
                  <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {data.debts.openItems.slice(0, LIMITS_CONFIG.overviewOpenDebts).map((debt) => {
                      const isLent = debt.direction === 'LENT';
                      const isOverdue = Boolean(debt.dueDate && debt.dueDate < data.today);
                      const isDueToday = Boolean(debt.dueDate && debt.dueDate === data.today);
                      const accentColor = isLent ? 'var(--income)' : 'var(--expense)';
                      const softBg = isLent ? 'var(--income-soft)' : 'var(--expense-soft)';

                      return (
                        <div
                          key={debt.id}
                          className="py-2.5 first:pt-0 last:pb-0 flex items-center gap-3"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <div
                            className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                            style={{ backgroundColor: softBg, color: accentColor }}
                            aria-hidden="true"
                          >
                            {isLent ? (
                              <ArrowUpRight className="w-4 h-4" />
                            ) : (
                              <ArrowDownLeft className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold truncate">{debt.person}</p>
                            <p
                              className="text-[11px] truncate"
                              style={{
                                color: isOverdue
                                  ? 'var(--expense)'
                                  : isDueToday
                                    ? 'var(--warning)'
                                    : 'var(--text-secondary)',
                              }}
                            >
                              {isOverdue
                                ? `Quá hạn ${formatDateVi(debt.dueDate)}`
                                : isDueToday
                                  ? 'Đến hạn hôm nay'
                                  : debt.dueDate
                                    ? `Hạn ${formatDateVi(debt.dueDate)}`
                                    : debt.note || debt.walletName}
                            </p>
                          </div>
                          <span
                            className="text-xs font-bold tabular-nums shrink-0 text-right"
                            style={{ color: accentColor }}
                          >
                            {formatVnd(debt.amount, hideAmounts)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {data.debts.openItems.length > LIMITS_CONFIG.overviewOpenDebts && (
                    <button
                      type="button"
                      onClick={onViewDebts}
                      className="w-full py-2 rounded-xl border border-dashed text-xs font-semibold cursor-pointer transition-opacity hover:opacity-80"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      + Xem thêm {data.debts.openItems.length - LIMITS_CONFIG.overviewOpenDebts} khoản khác
                    </button>
                  )}
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
