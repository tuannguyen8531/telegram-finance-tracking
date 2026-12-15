import { useEffect, useState } from 'react';
import { ArrowRight, GitCompareArrows } from 'lucide-react';
import { apiGet } from '../api';
import { formatMonthLabel, formatVnd, openNativePicker, shiftMonth } from '../format';
import type { ComparisonData } from '../types';

interface PeriodComparisonCardProps {
  month: string;
  hideAmounts: boolean;
  refreshKey: number;
  onSelectCategory: (categoryId: string) => void;
  onAuthError: (kind: 'expired' | 'forbidden' | 'unconfigured') => void;
}

function formatDeltaBadge(
  delta: number,
  deltaPercent: number | null,
  hideAmounts: boolean,
): string {
  if (hideAmounts) return '••••';
  if (delta === 0) return 'Không đổi';
  const sign = delta > 0 ? '+' : '−';
  const vndPart = `${sign}${formatVnd(Math.abs(delta), false)}`;
  if (deltaPercent !== null) {
    const pctSign = deltaPercent > 0 ? '+' : '';
    return `${vndPart} (${pctSign}${deltaPercent}%)`;
  }
  return vndPart;
}

export function PeriodComparisonCard({
  month,
  hideAmounts,
  refreshKey,
  onSelectCategory,
  onAuthError,
}: PeriodComparisonCardProps) {
  const [compareMonth, setCompareMonth] = useState<string>(() => shiftMonth(month, -1));
  const [result, setData] = useState<ComparisonData | null>(null);
  const data = result?.monthA === month && result.monthB === compareMonth ? result : null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAllCategories, setShowAllCategories] = useState(false);

  useEffect(() => {
    setCompareMonth(shiftMonth(month, -1));
    setShowAllCategories(false);
  }, [month]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const url = `/api/compare?monthA=${encodeURIComponent(month)}&monthB=${encodeURIComponent(compareMonth)}`;
    void apiGet<ComparisonData>(url, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (!res.ok) {
          if (res.kind === 'expired' || res.kind === 'forbidden' || res.kind === 'unconfigured') {
            onAuthError(res.kind);
            return;
          }
          setError(res.message || 'Không thể tải dữ liệu so sánh kỳ.');
          return;
        }
        setData(res.data);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError('Mất kết nối khi tải dữ liệu so sánh kỳ.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [month, compareMonth, refreshKey, onAuthError]);

  const prevMonth = shiftMonth(month, -1);
  const sameMonthLastYear = shiftMonth(month, -12);
  const monthALabel = formatMonthLabel(month);
  const monthBLabel = formatMonthLabel(compareMonth);

  const visibleCategories = data
    ? showAllCategories
      ? data.expenseByCategory
      : data.expenseByCategory.slice(0, 6)
    : [];

  return (
    <section
      className="rounded-2xl border p-5 sm:p-6 space-y-4"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span
            className="text-[11px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
            style={{ color: 'var(--accent)' }}
          >
            <GitCompareArrows className="w-3.5 h-3.5" />
            So sánh kỳ
          </span>
          <h2 className="text-base font-semibold mt-0.5">
            Tháng {monthALabel} so với tháng {monthBLabel}
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Đối chiếu tổng thu, tổng chi và từng danh mục chi tiêu giữa hai tháng
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setCompareMonth(prevMonth)}
            className="min-h-9 px-3 rounded-xl border text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor:
                compareMonth === prevMonth ? 'var(--accent-subtle)' : 'var(--bg-elevated)',
              borderColor:
                compareMonth === prevMonth ? 'var(--accent-border)' : 'var(--border-subtle)',
              color: compareMonth === prevMonth ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            Tháng trước
          </button>

          <button
            type="button"
            onClick={() => setCompareMonth(sameMonthLastYear)}
            className="min-h-9 px-3 rounded-xl border text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor:
                compareMonth === sameMonthLastYear ? 'var(--accent-subtle)' : 'var(--bg-elevated)',
              borderColor:
                compareMonth === sameMonthLastYear ? 'var(--accent-border)' : 'var(--border-subtle)',
              color: compareMonth === sameMonthLastYear ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            Cùng kỳ năm trước
          </button>

          <label className="inline-flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <span className="sr-only">Chọn tháng đối chiếu</span>
            <input
              type="month"
              value={compareMonth}
              onClick={(e) => openNativePicker(e.currentTarget)}
              onChange={(e) => {
                if (/^\d{4}-\d{2}$/.test(e.target.value)) {
                  setCompareMonth(e.target.value);
                }
              }}
              aria-label="Tháng đối chiếu"
              className="min-h-9 rounded-xl border px-2.5 py-1 text-xs font-medium tabular-nums cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>
        </div>
      </div>

      {error && (
        <p className="text-xs" style={{ color: 'var(--expense)' }}>
          {error}
        </p>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-24 rounded-xl border"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            />
          ))}
        </div>
      ) : !data ? null : (
        <>
          {/* 3 Summary Comparison Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              {
                label: 'Tổng thu',
                valA: data.summaryA.totalIncome,
                valB: data.summaryB.totalIncome,
                delta: data.deltas.incomeDelta,
                deltaPct: data.deltas.incomeDeltaPercent,
                favorableWhenPositive: true,
              },
              {
                label: 'Tổng chi',
                valA: data.summaryA.totalExpense,
                valB: data.summaryB.totalExpense,
                delta: data.deltas.expenseDelta,
                deltaPct: data.deltas.expenseDeltaPercent,
                favorableWhenPositive: false,
              },
              {
                label: 'Dòng tiền ròng',
                valA: data.summaryA.net,
                valB: data.summaryB.net,
                delta: data.deltas.netDelta,
                deltaPct: data.deltas.netDeltaPercent,
                favorableWhenPositive: true,
              },
            ].map((metric) => {
              const deltaColor =
                metric.delta === 0
                  ? 'var(--text-secondary)'
                  : (metric.delta > 0) === metric.favorableWhenPositive
                    ? 'var(--income)'
                    : 'var(--expense)';

              return (
                <div
                  key={metric.label}
                  className="rounded-xl border p-3.5 space-y-1.5"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {metric.label}
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums" style={{ color: deltaColor }}>
                      {formatDeltaBadge(metric.delta, metric.deltaPct, hideAmounts)}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                    <span style={{ color: 'var(--text-secondary)' }}>Tháng {monthALabel}</span>
                    <span className="font-bold text-sm">{formatVnd(metric.valA, hideAmounts)}</span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                    <span style={{ color: 'var(--text-secondary)' }}>Tháng {monthBLabel}</span>
                    <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {formatVnd(metric.valB, hideAmounts)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Category Expense Breakdown Comparison */}
          {data.expenseByCategory.length === 0 ? (
            <p className="text-xs py-4 text-center" style={{ color: 'var(--text-secondary)' }}>
              Không có chi tiêu theo danh mục nào trong hai kỳ được chọn.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr
                      className="border-b text-[11px] uppercase tracking-wider"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <th className="text-left font-semibold py-2 pr-3">Danh mục chi</th>
                      <th className="text-right font-semibold py-2 px-2 tabular-nums">
                        Tháng {monthALabel}
                      </th>
                      <th className="text-right font-semibold py-2 px-2 tabular-nums">
                        Tháng {monthBLabel}
                      </th>
                      <th className="text-right font-semibold py-2 pl-2 tabular-nums">Chênh lệch</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleCategories.map((row) => {
                      const deltaColor =
                        row.delta === 0
                          ? 'var(--text-secondary)'
                          : row.delta > 0
                            ? 'var(--expense)'
                            : 'var(--income)';
                      const canDrill = Boolean(row.categoryId);

                      return (
                        <tr
                          key={row.categoryId || row.categoryName}
                          className="border-b last:border-b-0"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <td className="py-2.5 pr-3">
                            {canDrill ? (
                              <button
                                type="button"
                                onClick={() => onSelectCategory(row.categoryId)}
                                className="inline-flex items-center gap-1.5 font-medium text-left hover:underline cursor-pointer"
                                style={{ color: 'var(--text-primary)' }}
                                title={`Xem giao dịch ${row.categoryName} tháng ${monthALabel}`}
                              >
                                <span>{row.categoryName}</span>
                                <ArrowRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                              </button>
                            ) : (
                              <span className="font-medium">{row.categoryName}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right font-semibold tabular-nums whitespace-nowrap">
                            {formatVnd(row.amountA, hideAmounts)}
                          </td>
                          <td
                            className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {formatVnd(row.amountB, hideAmounts)}
                          </td>
                          <td
                            className="py-2.5 pl-2 text-right text-xs font-semibold tabular-nums whitespace-nowrap"
                            style={{ color: deltaColor }}
                          >
                            {formatDeltaBadge(row.delta, row.deltaPercent, hideAmounts)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {data.expenseByCategory.length > 6 && (
                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={() => setShowAllCategories((prev) => !prev)}
                    className="text-xs font-semibold cursor-pointer"
                    style={{ color: 'var(--accent)' }}
                  >
                    {showAllCategories
                      ? 'Thu gọn danh sách'
                      : `Xem thêm ${data.expenseByCategory.length - 6} danh mục khác`}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
