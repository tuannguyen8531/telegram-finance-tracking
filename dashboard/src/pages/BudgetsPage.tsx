import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { budgetMeta, formatMonthLabel, formatVnd, openNativePicker, shiftMonth } from '../format';
import type { BudgetsData } from '../types';

interface BudgetsPageProps {
  loading: boolean;
  data: BudgetsData | null;
  totalExpense: number;
  month: string;
  currentMonth: string;
  onChangeMonth: (month: string) => void;
  hideAmounts: boolean;
}

export function BudgetsPage({
  loading,
  data,
  totalExpense,
  month,
  currentMonth,
  onChangeMonth,
  hideAmounts,
}: BudgetsPageProps) {
  const items = data?.items ?? [];
  const monthLabel = formatMonthLabel(month);

  return (
    <div className="space-y-5">
      {/* Toolbar: Month picker + monthly expense summary */}
      <div
        className="rounded-2xl border px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2.5 flex-wrap">
          <label className="flex items-center gap-2.5 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            <span>Tháng ngân sách</span>
            <input
              type="month"
              value={month}
              onClick={(e) => openNativePicker(e.currentTarget)}
              onChange={(e) => {
                if (/^\d{4}-\d{2}$/.test(e.target.value)) {
                  onChangeMonth(e.target.value);
                }
              }}
              className="rounded-xl border px-3 py-1.5 text-sm font-medium normal-case tracking-normal tabular-nums cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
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
              className="text-xs font-semibold px-3 py-2 rounded-xl border cursor-pointer"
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

        {data && <div className="flex items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          <Calendar className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <span>
            {monthLabel} · Đã chi <strong style={{ color: 'var(--text-primary)' }}>{formatVnd(totalExpense, hideAmounts)}</strong> · Không tính thu nhập/chuyển tiền
          </span>
        </div>}
      </div>

      {/* Budget Card Grid (matching finance-tracker .card-grid + .budget-card) */}
      {!data ? (loading ? <p role="status">Đang tải ngân sách...</p> : null) : items.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed py-12 px-6 text-center space-y-2"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="text-base font-semibold">Chưa có ngân sách cho tháng {monthLabel}</h3>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Dùng lệnh <code className="font-mono">/budget set</code> trên Telegram để đặt hạn mức chi tiêu tổng hoặc theo danh mục.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {items.map((budget) => {
            const meta = budgetMeta(budget, hideAmounts);
            const isReachedOrExceeded =
              budget.uiStatus === 'reached' || budget.uiStatus === 'exceeded';

            return (
              <article
                key={budget.id}
                className="rounded-2xl border border-t-4 p-5 flex flex-col justify-between gap-4"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                  borderTopColor: meta.colorVar,
                }}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-base font-semibold leading-snug">{budget.categoryName}</h2>
                    <span
                      className={`text-xs px-2.5 py-0.5 rounded-full border shrink-0 tabular-nums ${isReachedOrExceeded ? 'font-bold' : 'font-semibold'}`}
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: meta.colorVar,
                      }}
                    >
                      {meta.percentText}
                    </span>
                  </div>
                  <p className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    Đã chi {formatVnd(budget.spent, hideAmounts)} / {formatVnd(budget.amount, hideAmounts)}
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div
                    className="h-2.5 w-full rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--bg-elevated)' }}
                    role="progressbar"
                    aria-label={`Ngân sách ${budget.categoryName}: ${meta.percentText}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(meta.barWidth)}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${meta.barWidth}%`,
                        backgroundColor: meta.colorVar,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span style={{ color: 'var(--text-secondary)' }}>{meta.label}</span>
                    <span
                      className={`tabular-nums ${isReachedOrExceeded ? 'font-bold' : 'font-semibold'}`}
                      style={{ color: meta.colorVar }}
                    >
                      {meta.detail}
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
