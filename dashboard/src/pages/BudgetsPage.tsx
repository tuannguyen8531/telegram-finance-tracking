import { BudgetCardList } from '../components/BudgetCardList';
import { formatMonthLabel } from '../format';
import type { BudgetsData } from '../types';

interface BudgetsPageProps {
  data: BudgetsData | null;
  month: string;
  hideAmounts: boolean;
}

export function BudgetsPage({ data, month, hideAmounts }: BudgetsPageProps) {
  const items = data?.items ?? [];
  const warningCount = items.filter((b) => b.uiStatus === 'warning' || b.uiStatus === 'reached').length;
  const exceededCount = items.filter((b) => b.uiStatus === 'exceeded').length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Tổng số ngân sách tháng {formatMonthLabel(month)}
          </p>
          <p className="text-2xl font-semibold tabular-nums mt-1">{items.length}</p>
        </div>

        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Sắp đạt / Đã đạt hạn mức
          </p>
          <p className="text-2xl font-semibold tabular-nums mt-1" style={{ color: 'var(--warning)' }}>
            {warningCount}
          </p>
        </div>

        <div
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Vượt hạn mức
          </p>
          <p className="text-2xl font-semibold tabular-nums mt-1" style={{ color: 'var(--expense)' }}>
            {exceededCount}
          </p>
        </div>
      </div>

      <section
        className="rounded-xl border p-4 md:p-5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="mb-4">
          <h3 className="text-base font-semibold">Tiến độ ngân sách tháng {formatMonthLabel(month)}</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Ngưỡng màu: dưới 80% (xanh), 80% đến 100% (cam), trên 100% (đỏ). Thanh dừng tại 100%, nhãn hiển thị tỷ lệ thực.
          </p>
        </div>
        <BudgetCardList
          budgets={items}
          hideAmounts={hideAmounts}
          emptyText={`Chưa có ngân sách nào cho tháng ${formatMonthLabel(month)}. Dùng lệnh /budget set trên Telegram để thiết lập.`}
        />
      </section>
    </div>
  );
}
