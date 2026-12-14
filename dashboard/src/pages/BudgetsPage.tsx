import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { BudgetCardList } from '../components/BudgetCardList';
import { formatMonthLabel, shiftMonth } from '../format';
import type { BudgetsData } from '../types';

interface BudgetsPageProps {
  data: BudgetsData | null;
  month: string;
  currentMonth: string;
  onChangeMonth: (month: string) => void;
  hideAmounts: boolean;
}

export function BudgetsPage({
  data,
  month,
  currentMonth,
  onChangeMonth,
  hideAmounts,
}: BudgetsPageProps) {
  const items = data?.items ?? [];
  const warningCount = items.filter((b) => b.uiStatus === 'warning' || b.uiStatus === 'reached').length;
  const exceededCount = items.filter((b) => b.uiStatus === 'exceeded').length;
  const monthLabel = formatMonthLabel(month);

  return (
    <div className="space-y-5">
      {/* Month selector bar */}
      <div
        className="rounded-2xl border px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Tháng ngân sách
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
              Tháng {monthLabel}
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

        <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
          <Calendar className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <span>Ngân sách kỳ tháng {monthLabel}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div
          className="rounded-2xl border p-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Tổng số ngân sách
          </p>
          <p className="text-2xl font-bold tabular-nums mt-1.5">{items.length}</p>
        </div>

        <div
          className="rounded-2xl border p-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Sắp đạt / Đã đạt hạn mức
          </p>
          <p className="text-2xl font-bold tabular-nums mt-1.5" style={{ color: 'var(--warning)' }}>
            {warningCount}
          </p>
        </div>

        <div
          className="rounded-2xl border p-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
            Vượt hạn mức
          </p>
          <p className="text-2xl font-bold tabular-nums mt-1.5" style={{ color: 'var(--expense)' }}>
            {exceededCount}
          </p>
        </div>
      </div>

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
          <h3 className="text-base font-semibold mt-0.5">Tiến độ ngân sách tháng {monthLabel}</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Ngưỡng màu: dưới 80% (xanh), 80% đến 100% (cam), trên 100% (đỏ). Thanh dừng tại 100%, nhãn hiển thị tỷ lệ thực.
          </p>
        </div>
        <BudgetCardList
          budgets={items}
          hideAmounts={hideAmounts}
          emptyText={`Chưa có ngân sách nào cho tháng ${monthLabel}. Dùng lệnh /budget set trên Telegram để thiết lập.`}
        />
      </section>
    </div>
  );
}
