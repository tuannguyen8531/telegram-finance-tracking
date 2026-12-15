import { budgetMeta, formatVnd } from '../format';
import type { BudgetItem } from '../types';

interface BudgetCardListProps {
  budgets: BudgetItem[];
  hideAmounts: boolean;
  emptyText?: string;
}

export function BudgetCardList({
  budgets,
  hideAmounts,
  emptyText = 'Chưa đặt ngân sách cho tháng này.',
}: BudgetCardListProps) {
  if (budgets.length === 0) {
    return (
      <p className="text-sm py-6 text-center" style={{ color: 'var(--text-secondary)' }}>
        {emptyText}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {budgets.map((budget) => {
        const meta = budgetMeta(budget, hideAmounts);
        const isReachedOrExceeded =
          budget.uiStatus === 'reached' || budget.uiStatus === 'exceeded';

        return (
          <div key={budget.id} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium truncate">{budget.categoryName}</span>
              <span
                className={`text-xs px-2 py-0.5 rounded border shrink-0 ${isReachedOrExceeded ? 'font-semibold' : 'font-medium'}`}
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: meta.colorVar,
                }}
              >
                {meta.label} · {meta.percentText}
              </span>
            </div>

            <div
              className="h-2 w-full rounded-full overflow-hidden"
              style={{ backgroundColor: 'var(--bg-page)' }}
              role="progressbar"
              aria-label={`Ngân sách ${budget.categoryName}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(meta.barWidth)}
            >
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${meta.barWidth}%`,
                  backgroundColor: meta.colorVar,
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
              <span style={{ color: 'var(--text-secondary)' }}>
                Đã chi {formatVnd(budget.spent, hideAmounts)} / {formatVnd(budget.amount, hideAmounts)}
              </span>
              <span
                className={isReachedOrExceeded ? 'font-semibold' : 'font-medium'}
                style={{ color: meta.colorVar }}
              >
                {meta.detail}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
