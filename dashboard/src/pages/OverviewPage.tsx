import { lazy, Suspense } from 'react';
import { ArrowLeftRight, Calendar, ChevronLeft, ChevronRight, Minus, Plus, Star } from 'lucide-react';
import { BudgetCardList } from '../components/BudgetCardList';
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
  onChangeMonth: (month: string) => void;
  onSelectTransaction: (tx: TransactionItem) => void;
  onSelectDay: (date: string) => void;
  onViewAllTransactions: () => void;
  onViewWallets: () => void;
}

export function OverviewPage({
  data,
  wallets,
  month,
  currentMonth,
  loading,
  hideAmounts,
  onChangeMonth,
  onSelectTransaction,
  onSelectDay,
  onViewAllTransactions,
  onViewWallets,
}: OverviewPageProps) {
  const monthLabel = formatMonthLabel(data?.month ?? month);
  const activeWallets = (wallets?.items ?? []).filter((w) => !w.isArchived);

  return (
    <div className="space-y-5">
      {/* Row 0: Period Filter Bar */}
      <div
        className="rounded-2xl border px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Tháng thống kê
          </span>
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
              Tháng hiện tại
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          <Calendar className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <span>
            {data
              ? `Kỳ tháng ${monthLabel} · ${data.summary.count} giao dịch thu/chi`
              : 'Đang tải thống kê...'}
          </span>
        </div>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div
            className="lg:col-span-7 h-64 rounded-2xl border"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          />
          <div
            className="lg:col-span-5 h-64 rounded-2xl border"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          />
        </div>
      ) : !data ? null : (
        <>
          {/* Row 1: Asymmetric Master Financial Overview (7:5) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left (7 cols): Hero Net Worth & Monthly Cashflow Card */}
            <article
              className="lg:col-span-7 rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-5"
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

              {/* 3 Flow Pills: Income / Expense / Net Flow */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div
                  className="rounded-xl border p-3.5 flex flex-col gap-1"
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
                    className="text-lg sm:text-xl font-bold tabular-nums mt-0.5 break-all"
                    style={{ color: 'var(--income)' }}
                  >
                    {formatVnd(data.summary.totalIncome, hideAmounts)}
                  </p>
                  <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    Tháng {monthLabel} · không gồm chuyển ví
                  </span>
                </div>

                <div
                  className="rounded-xl border p-3.5 flex flex-col gap-1"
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
                    className="text-lg sm:text-xl font-bold tabular-nums mt-0.5 break-all"
                    style={{ color: 'var(--expense)' }}
                  >
                    {formatVnd(data.summary.totalExpense, hideAmounts)}
                  </p>
                  <span className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                    {data.summary.count} giao dịch thu/chi
                  </span>
                </div>

                <div
                  className="rounded-xl border p-3.5 flex flex-col gap-1"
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

            {/* Right (5 cols): Wallets Distribution Snapshot */}
            <article
              className="lg:col-span-5 rounded-2xl border p-5 sm:p-6 flex flex-col"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-start justify-between gap-2 mb-4">
                <div>
                  <span
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--accent)' }}
                  >
                    Ngân ví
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
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5 flex-1 content-start">
                  {activeWallets.slice(0, 5).map((wallet) => {
                    const isDefault = wallets?.defaultWalletId === wallet.id;
                    return (
                      <div
                        key={wallet.id}
                        className="rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3"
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
                          <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {WALLET_TYPE_LABELS[wallet.type] ?? wallet.type}
                          </p>
                        </div>
                        <span
                          className="text-sm font-bold tabular-nums shrink-0 text-right"
                          style={{ color: wallet.balance < 0 ? 'var(--expense)' : 'var(--text-primary)' }}
                        >
                          {formatVnd(wallet.balance, hideAmounts)}
                        </span>
                      </div>
                    );
                  })}
                  {activeWallets.length > 5 && (
                    <p className="text-xs text-center pt-1" style={{ color: 'var(--text-secondary)' }}>
                      +{activeWallets.length - 5} ví khác trong mục Ví & Danh mục
                    </p>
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
            />
          </Suspense>

          {/* Row 3: Budgets (5 cols) + Recent Activity Feed (7 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section
              className="lg:col-span-5 rounded-2xl border p-5 sm:p-6 order-2 lg:order-1"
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

            <section
              className="lg:col-span-7 rounded-2xl border p-5 sm:p-6 order-1 lg:order-2"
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
                  Xem tất cả →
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
                        className="w-full rounded-xl border px-3.5 py-3 flex items-center gap-3 text-left cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div
                          className="w-9 h-9 rounded-lg border flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: 'var(--bg-card)',
                            borderColor: 'var(--border-subtle)',
                            color: amountColor,
                          }}
                          aria-hidden="true"
                        >
                          {tx.type === 'INCOME' ? (
                            <Plus className="w-4 h-4" />
                          ) : tx.type === 'EXPENSE' ? (
                            <Minus className="w-4 h-4" />
                          ) : (
                            <ArrowLeftRight className="w-3.5 h-3.5" />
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
                          className="text-sm font-bold tabular-nums shrink-0 text-right"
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
          </div>
        </>
      )}
    </div>
  );
}
