import { lazy, Suspense } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { BudgetCardList } from '../components/BudgetCardList';
import {
  formatComparison,
  formatDateVi,
  formatMonthLabel,
  formatSignedAmount,
  formatTimestampVi,
  formatVnd,
  TX_TYPE_LABELS,
} from '../format';
import type { OverviewData, TransactionItem } from '../types';

const OverviewCharts = lazy(() => import('../components/OverviewCharts'));

interface OverviewPageProps {
  data: OverviewData | null;
  loading: boolean;
  hideAmounts: boolean;
  onSelectTransaction: (tx: TransactionItem) => void;
  onSelectDay: (date: string) => void;
  onViewAllTransactions: () => void;
}

export function OverviewPage({
  data,
  loading,
  hideAmounts,
  onSelectTransaction,
  onSelectDay,
  onViewAllTransactions,
}: OverviewPageProps) {
  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-28 rounded-xl border animate-pulse"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    return null;
  }

  const monthLabel = formatMonthLabel(data.month);

  return (
    <div className="space-y-4">
      {/* KPI Cards: mobile stacks Total Assets, pair Income+Expense, Net; desktop 2x2 / 4 cols */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 md:gap-4">
        <div
          className="col-span-2 md:col-span-1 rounded-xl border p-4 md:p-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Tổng tài sản hiện tại
          </p>
          <p className="text-2xl font-semibold tabular-nums mt-1.5 break-all">
            {formatVnd(data.totalAssets, hideAmounts)}
          </p>
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
            Tính đến {formatTimestampVi(data.updatedAt)}
            {data.archivedBalanceDiff !== 0 ? ' · gồm ví lưu trữ' : ''}
          </p>
        </div>

        <div
          className="col-span-1 rounded-xl border p-4 md:p-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Thu nhập tháng {monthLabel}
          </p>
          <p
            className="text-xl md:text-2xl font-semibold tabular-nums mt-1.5 break-all"
            style={{ color: 'var(--income)' }}
          >
            {formatVnd(data.summary.totalIncome, hideAmounts)}
          </p>
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
            Không tính chuyển ví
          </p>
        </div>

        <div
          className="col-span-1 rounded-xl border p-4 md:p-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Chi tiêu tháng {monthLabel}
          </p>
          <p
            className="text-xl md:text-2xl font-semibold tabular-nums mt-1.5 break-all"
            style={{ color: 'var(--expense)' }}
          >
            {formatVnd(data.summary.totalExpense, hideAmounts)}
          </p>
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
            {data.summary.count} giao dịch thu/chi
          </p>
        </div>

        <div
          className="col-span-2 md:col-span-1 rounded-xl border p-4 md:p-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Chênh lệch tháng {monthLabel}
          </p>
          <p
            className="text-2xl font-semibold tabular-nums mt-1.5 break-all"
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
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
            {formatComparison(data.previousMonthComparison, hideAmounts)}
          </p>
        </div>
      </div>

      {/* Charts (lazy-loaded Recharts) */}
      <Suspense
        fallback={
          <div
            className="h-64 rounded-xl border flex items-center justify-center text-sm"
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

      {/* Row 3: 5/7 split on desktop (Budgets + Recent transactions) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <section
          className="xl:col-span-5 rounded-xl border p-4 md:p-5 order-2 xl:order-1"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-4">
            <h3 className="text-base font-semibold">Ngân sách tháng {monthLabel}</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Cảnh báo sớm từ 80% hạn mức
            </p>
          </div>
          <BudgetCardList budgets={data.budgets} hideAmounts={hideAmounts} />
        </section>

        <section
          className="xl:col-span-7 rounded-xl border p-4 md:p-5 order-1 xl:order-2"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-semibold">Giao dịch gần nhất</h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Trong tháng {monthLabel} · chọn dòng để xem chi tiết
              </p>
            </div>
            <button
              type="button"
              onClick={onViewAllTransactions}
              className="text-xs font-medium cursor-pointer"
              style={{ color: 'var(--accent)' }}
            >
              Xem tất cả
            </button>
          </div>

          {data.recentTransactions.length === 0 ? (
            <p className="text-sm py-8 text-center" style={{ color: 'var(--text-secondary)' }}>
              Chưa có giao dịch nào trong tháng {monthLabel}.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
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
                    className="w-full py-3 px-2 -mx-2 rounded-lg flex items-center justify-between gap-3 text-left hover:opacity-90 transition-opacity cursor-pointer"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {tx.type === 'TRANSFER' && (
                          <ArrowLeftRight
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: 'var(--transfer)' }}
                          />
                        )}
                        <p className="font-medium truncate">
                          {tx.note || (tx.type === 'TRANSFER' ? 'Chuyển ví' : tx.categoryName)}
                        </p>
                      </div>
                      <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                        {formatDateVi(tx.date)} · {TX_TYPE_LABELS[tx.type]} ·{' '}
                        {tx.type === 'TRANSFER'
                          ? `${tx.walletName} → ${tx.toWalletName}`
                          : `${tx.categoryName} · ${tx.walletName}`}
                      </p>
                    </div>
                    <span
                      className="text-sm font-medium tabular-nums shrink-0 text-right"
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
    </div>
  );
}
