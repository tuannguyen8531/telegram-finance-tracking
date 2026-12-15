import { useEffect, useState } from 'react';
import { Calendar } from 'lucide-react';
import { budgetMeta, formatMonthLabel, formatVnd, openNativePicker } from '../format';
import type { BudgetsData, CategoriesData } from '../types';
import { CategoriesPage } from './CategoriesPage';

export type BudgetSection = 'limits' | 'categories';

interface BudgetsPageProps {
  loading: boolean;
  data: BudgetsData | null;
  categories: CategoriesData | null;
  initialSection?: BudgetSection;
  totalExpense: number;
  month: string;
  currentMonth: string;
  onChangeMonth: (month: string) => void;
  hideAmounts: boolean;
}

export function BudgetsPage({
  loading,
  data,
  categories,
  initialSection = 'limits',
  totalExpense,
  month,
  currentMonth,
  onChangeMonth,
  hideAmounts,
}: BudgetsPageProps) {
  const [section, setSection] = useState<BudgetSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const items = data?.items ?? [];
  const monthLabel = formatMonthLabel(month);

  return (
    <div className="space-y-5">
      {/* Sub-view Switcher: Hạn mức | Danh mục */}
      <div
        className="inline-flex items-center gap-1 p-1 rounded-xl border"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        role="tablist"
        aria-label="Mục con Ngân sách"
      >
        {(
          [
            { id: 'limits', label: 'Hạn mức' },
            { id: 'categories', label: 'Danh mục' },
          ] as const
        ).map((tab) => {
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSection(tab.id)}
              className="min-h-9 px-4 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors"
              style={{
                backgroundColor: active ? 'var(--accent-subtle)' : 'transparent',
                borderColor: active ? 'var(--accent-border)' : 'transparent',
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {section === 'categories' ? (
        <CategoriesPage categories={categories} />
      ) : (
        <>
          {/* Toolbar: Month picker + monthly expense summary */}
      <div
        className="rounded-2xl border px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center justify-between sm:justify-start gap-2.5 flex-wrap w-full sm:w-auto">
          <label
            className="flex items-center justify-between sm:justify-start gap-3 text-xs font-semibold uppercase tracking-wider w-full sm:w-auto"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="shrink-0">Tháng ngân sách</span>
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
          {month !== currentMonth && (
            <button
              type="button"
              onClick={() => onChangeMonth(currentMonth)}
              className="text-xs font-semibold px-3 py-1.5 rounded-xl border cursor-pointer"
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
        </>
      )}
    </div>
  );
}
