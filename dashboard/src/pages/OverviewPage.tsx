import { lazy, Suspense } from 'react';
import { ArrowLeftRight, Calendar, ChevronLeft, ChevronRight, Minus, Plus, Star } from 'lucide-react';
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
  onAuthError: (kind: 'expired' | 'forbidden' | 'unconfigured') => void;
}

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
  onAuthError,
}: OverviewPageProps) {
  const monthLabel = formatMonthLabel(data?.month ?? month);
  const activeWallets = (wallets?.items ?? []).filter((w) => !w.isArchived);

  return (
    <div className="space-y-5">
      {/* Row 0: Period Filter Bar */}
      <div
        className="rounded-2xl border px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between sm:justify-start gap-2.5 flex-wrap w-full sm:w-auto">
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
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
                className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border cursor-pointer"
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

        <div className="flex items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          <Calendar className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <span>
            {data
              ? `Kỳ tháng ${monthLabel} · ${data.summary.count} giao dịch thu/chi`
              : loading ? 'Đang tải thống kê...' : 'Chưa tải được thống kê.'}
          </span>
        </div>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-5">
          <div
            className="h-64 rounded-2xl border"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          />
          <div
            className="h-64 rounded-2xl border"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          />
        </div>
      ) : !data ? null : (
        <>
          {/* Row 1: Asymmetric Master Financial Overview (1.5fr : 1fr) */}
          <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-5">
            {/* Left (1.5fr): Hero Net Worth & Monthly Cashflow Card */}
            <article
              className="rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-5 min-w-0"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="pb-5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                <span
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Tổng tài sản hiện tại
                </span>
                <p className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums mt-1.5 break-all">
                  {formatVnd(data.totalAssets, hideAmounts)}
                </p>
                <p className="text-xs mt-1.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  Tính đến {formatTimestampVi(data.updatedAt)} · bao gồm tất cả các ví
                  {data.archivedBalanceDiff !== 0 ? ' (gồm ví lưu trữ)' : ''}
                </p>
              </div>

              {/* 3 Flow Pills: Income & Expense side-by-side on mobile, Net Flow full-width below; 3 cols on sm+ */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
                <div
                  className="rounded-xl border p-3 sm:p-3.5 flex flex-col gap-1 min-w-0"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: 'var(--income)' }} />
                    <span
                      className="text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Tổng thu
                    </span>
                  </div>
                  <p
                    className="text-base sm:text-xl font-bold tabular-nums mt-0.5 break-all"
                    style={{ color: 'var(--income)' }}
                  >
                    {formatVnd(data.summary.totalIncome, hideAmounts)}
                  </p>
                  <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Tháng {monthLabel} · không gồm chuyển ví
                  </span>
                </div>

                <div
                  className="rounded-xl border p-3 sm:p-3.5 flex flex-col gap-1 min-w-0"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: 'var(--expense)' }} />
                    <span
                      className="text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Tổng chi
                    </span>
                  </div>
                  <p
                    className="text-base sm:text-xl font-bold tabular-nums mt-0.5 break-all"
                    style={{ color: 'var(--expense)' }}
                  >
                    {formatVnd(data.summary.totalExpense, hideAmounts)}
                  </p>
                  <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {data.summary.count} giao dịch thu/chi
                  </span>
                </div>

                <div
                  className="col-span-2 sm:col-span-1 rounded-xl border p-3 sm:p-3.5 flex flex-col gap-1 min-w-0"
                  style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: 'var(--transfer)' }} />
                    <span
                      className="text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Dòng tiền ròng
                    </span>
                  </div>
                  <p
                    className="text-lg sm:text-xl font-bold tabular-nums mt-0.5 break-all"
                    style={{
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
                  </p>
                  <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {formatComparison(data.previousMonthComparison, hideAmounts)}
                  </span>
                </div>
              </div>
            </article>

            {/* Right (1fr): Wallets Distribution Snapshot */}
            <article
              className="rounded-2xl border p-5 sm:p-6 flex flex-col min-w-0"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-start justify-between gap-2 mb-4">
                <div>
                  <span
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--accent)' }}
                  >
                    Ví tiền
                  </span>
                  <h2 className="text-base font-semibold mt-0.5">Số dư các ví</h2>
                </div>
                <button
                  type="button"
                  onClick={onViewWallets}
                  className="text-xs font-semibold cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  Xem tất cả →
                </button>
              </div>

              {activeWallets.length === 0 ? (
                <p className="text-sm py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                  Chưa có ví đang hoạt động.
                </p>
              ) : (
                <div className="flex-1 flex flex-col gap-3">
                  <div className="flex-1 flex flex-col gap-3">
                    {activeWallets.slice(0, 2).map((wallet) => {
                      const isDefault = wallets?.defaultWalletId === wallet.id;
                      return (
                        <div
                          key={wallet.id}
                          className="flex-1 rounded-xl border px-4 py-3.5 flex items-center justify-between gap-3"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-sm truncate">{wallet.name}</span>
                              {isDefault && (
                                <Star
                                  className="w-3.5 h-3.5 shrink-0"
                                  style={{ color: 'var(--accent)' }}
                                  aria-label="Ví mặc định"
                                />
                              )}
                            </div>
                            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                              {WALLET_TYPE_LABELS[wallet.type] ?? wallet.type}
                            </p>
                          </div>
                          <span
                            className="text-sm sm:text-base font-bold tabular-nums shrink-0 text-right"
                            style={{ color: wallet.balance < 0 ? 'var(--expense)' : 'var(--text-primary)' }}
                          >
                            {formatVnd(wallet.balance, hideAmounts)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {activeWallets.length > 2 && (
                    <button
                      type="button"
                      onClick={onViewWallets}
                      className="text-xs text-center font-medium cursor-pointer hover:underline"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      +{activeWallets.length - 2} ví khác trong mục Ví tiền
                    </button>
                  )}
                </div>
              )}
            </article>
          </div>

          {/* Row 2: Analytics Visual Stage (Lazy-loaded Recharts) */}
          <Suspense
            fallback={
              <div
                className="h-64 rounded-2xl border flex items-center justify-center text-sm"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                Đang tải biểu đồ...
              </div>
            }
          >
            <OverviewCharts
              trend={data.trend}
              dailyTrend={data.dailyTrend}
              expenseByCategory={data.expenseByCategory}
              hideAmounts={hideAmounts}
              month={data.month}
              onSelectDay={onSelectDay}
              onSelectCategory={onSelectCategory}
            />
          </Suspense>

          {/* Row 2.5: Period Comparison */}
          <PeriodComparisonCard
            month={data.month}
            hideAmounts={hideAmounts}
            refreshKey={refreshKey}
            onSelectCategory={onSelectCategory}
            onAuthError={onAuthError}
          />

          {/* Row 3: Full-width Recent Activity Feed (matching finance-tracker .recent-panel) */}
          <section
            className="rounded-2xl border p-5 sm:p-6"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <span
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--accent)' }}
                >
                  Nhật ký hoạt động
                </span>
                <h2 className="text-base font-semibold mt-0.5">Giao dịch gần đây</h2>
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
                Xem tất cả giao dịch →
              </button>
            </div>

            {data.recentTransactions.length === 0 ? (
              <p className="text-sm py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
                Chưa có giao dịch nào trong tháng {monthLabel}.
              </p>
            ) : (
              <div className="space-y-2">
                {data.recentTransactions.map((tx) => {
                  const amountColor =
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
                      className="w-full rounded-xl border px-4 py-3 flex items-center gap-3.5 text-left cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div
                        className="w-10 h-10 rounded-xl border flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          borderColor: 'var(--border-subtle)',
                          color: amountColor,
                        }}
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
                          {formatDateVi(tx.date)} · {TX_TYPE_LABELS[tx.type]} ·{' '}
                          {tx.type === 'TRANSFER'
                            ? `${tx.walletName} → ${tx.toWalletName}`
                            : `${tx.categoryName} · ${tx.walletName}`}
                        </p>
                      </div>
                      <span
                        className="text-sm sm:text-base font-bold tabular-nums shrink-0 text-right"
                        style={{ color: amountColor }}
                      >
                        {formatSignedAmount(tx.type, tx.amount, hideAmounts)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Row 4: Monthly Budgets Snapshot (when budgets exist) */}
          {data.budgets.length > 0 && (
            <section
              className="rounded-2xl border p-5 sm:p-6"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="mb-4">
                <span
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--accent)' }}
                >
                  Ngân sách
                </span>
                <h2 className="text-base font-semibold mt-0.5">Ngân sách tháng {monthLabel}</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  Cảnh báo sớm từ 80% hạn mức
                </p>
              </div>
              <BudgetCardList budgets={data.budgets} hideAmounts={hideAmounts} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
