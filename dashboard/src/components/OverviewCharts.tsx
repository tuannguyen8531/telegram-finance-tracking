import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatDateVi,
  formatMonthLabel,
  formatShortDayVi,
  formatShortMonth,
  formatVnd,
  formatWeekdayShortVi,
} from '../format';
import type { CategoryExpense, DailyTrendPoint, TrendPoint } from '../types';

interface OverviewChartsProps {
  trend: TrendPoint[];
  dailyTrend: DailyTrendPoint[];
  expenseByCategory: CategoryExpense[];
  hideAmounts: boolean;
  month: string;
  onSelectDay: (date: string) => void;
}

type TrendMode = '6m' | '7d';

function formatAxisVnd(value: number, hideAmounts: boolean): string {
  if (hideAmounts) return '•••';
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(1)}tỷ`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}tr`;
  if (abs >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
}

export default function OverviewCharts({
  trend,
  dailyTrend,
  expenseByCategory,
  hideAmounts,
  month,
  onSelectDay,
}: OverviewChartsProps) {
  const [mode, setMode] = useState<TrendMode>('7d');

  const trendData = trend.map((pt) => ({
    ...pt,
    label: formatShortMonth(pt.month),
    fullMonth: formatMonthLabel(pt.month),
  }));

  const dailyData = dailyTrend.map((pt) => ({
    ...pt,
    label: `${formatWeekdayShortVi(pt.date)} ${formatShortDayVi(pt.date)}`,
    fullDate: formatDateVi(pt.date),
  }));

  const sevenDayExpense = dailyTrend.reduce((sum, pt) => sum + pt.expense, 0);
  const topCategories = expenseByCategory.slice(0, 8);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-5">
      {/* Left (1.4fr): Toggleable 7-day daily bar chart / 6-month line chart */}
      <section
        className="rounded-2xl border p-5 sm:p-6 flex flex-col min-w-0"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <span
              className="text-[11px] font-bold uppercase tracking-wider"
              style={{ color: 'var(--accent)' }}
            >
              Xu hướng
            </span>
            <h3 className="text-base font-semibold mt-0.5">
              {mode === '7d' ? 'Chi tiêu 7 ngày gần nhất' : 'Xu hướng thu chi 6 tháng'}
            </h3>
            <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              {mode === '7d'
                ? `Tổng chi 7 ngày: ${formatVnd(sevenDayExpense, hideAmounts)} · chọn ngày để xem chi tiết`
                : `Kết thúc tại tháng ${formatMonthLabel(month)}`}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div
              className="inline-flex rounded-lg border p-0.5 text-xs"
              style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-page)' }}
              role="group"
              aria-label="Chọn khoảng thời gian biểu đồ"
            >
              <button
                type="button"
                onClick={() => setMode('7d')}
                className="px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors"
                style={{
                  backgroundColor: mode === '7d' ? 'var(--bg-card)' : 'transparent',
                  color: mode === '7d' ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                7 ngày qua
              </button>
              <button
                type="button"
                onClick={() => setMode('6m')}
                className="px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors"
                style={{
                  backgroundColor: mode === '6m' ? 'var(--bg-card)' : 'transparent',
                  color: mode === '6m' ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                6 tháng
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs mb-2">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: 'var(--income)' }} />
            Thu nhập
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: 'var(--expense)' }} />
            Chi tiêu
          </span>
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {mode === '7d' ? (
              <BarChart
                data={dailyData}
                margin={{ top: 8, right: 8, left: 4, bottom: 4 }}
                onClick={(state) => {
                  const idx = Number(state?.activeTooltipIndex);
                  const clicked = Number.isInteger(idx) ? dailyData[idx] : undefined;
                  if (clicked?.date) onSelectDay(clicked.date);
                }}
              >
                <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                  axisLine={{ stroke: 'var(--border-subtle)' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v: number) => formatAxisVnd(v, hideAmounts)}
                  tick={{ fill: 'var(--text-secondary)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-subtle)',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: 'var(--text-primary)',
                  }}
                  labelFormatter={(_label, payload) => {
                    const first = payload?.[0]?.payload as { fullDate?: string } | undefined;
                    return first?.fullDate ? `Ngày ${first.fullDate}` : '';
                  }}
                  formatter={(value, name) => [
                    formatVnd(Number(value ?? 0), hideAmounts),
                    name === 'income' ? 'Thu nhập' : 'Chi tiêu',
                  ]}
                />
                <Bar
                  dataKey="income"
                  fill="var(--income)"
                  radius={[4, 4, 0, 0]}
                  barSize={14}
                  isAnimationActive={false}
                  className="cursor-pointer"
                />
                <Bar
                  dataKey="expense"
                  fill="var(--expense)"
                  radius={[4, 4, 0, 0]}
                  barSize={14}
                  isAnimationActive={false}
                  className="cursor-pointer"
                />
              </BarChart>
            ) : (
              <LineChart data={trendData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: 'var(--text-secondary)', fontSize: 12 }}
                  axisLine={{ stroke: 'var(--border-subtle)' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v: number) => formatAxisVnd(v, hideAmounts)}
                  tick={{ fill: 'var(--text-secondary)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-subtle)',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: 'var(--text-primary)',
                  }}
                  labelFormatter={(_label, payload) => {
                    const first = payload?.[0]?.payload as { fullMonth?: string } | undefined;
                    return first?.fullMonth ? `Tháng ${first.fullMonth}` : '';
                  }}
                  formatter={(value, name) => [
                    formatVnd(Number(value ?? 0), hideAmounts),
                    name === 'income' ? 'Thu nhập' : 'Chi tiêu',
                  ]}
                />
                <Line
                  type="monotone"
                  dataKey="income"
                  stroke="var(--income)"
                  strokeWidth={2}
                  dot={{ r: 3, fill: 'var(--income)' }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="expense"
                  stroke="var(--expense)"
                  strokeWidth={2}
                  dot={{ r: 3, fill: 'var(--expense)' }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>

        {/* Quick-tap 7-day strip for direct drill-down into any specific day */}
        {mode === '7d' && dailyTrend.length > 0 && (
          <div
            className="grid grid-cols-7 gap-1 pt-3 mt-3 border-t"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {dailyTrend.map((pt) => (
              <button
                key={pt.date}
                type="button"
                onClick={() => onSelectDay(pt.date)}
                title={`Xem chi tiết ngày ${formatDateVi(pt.date)}`}
                className="rounded-lg border px-1 py-1.5 text-center transition-colors hover:opacity-85 cursor-pointer"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-page)',
                }}
              >
                <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {formatShortDayVi(pt.date)}
                </div>
                <div
                  className="text-[11px] font-medium tabular-nums truncate mt-0.5"
                  style={{ color: pt.expense > 0 ? 'var(--expense)' : 'var(--text-secondary)' }}
                >
                  {pt.expense > 0 ? formatAxisVnd(pt.expense, hideAmounts) : '—'}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Right (1fr): Expense by category horizontal bar + text breakdown */}
      <section
        className="rounded-2xl border p-5 sm:p-6 flex flex-col min-w-0"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        <div className="mb-4">
          <span
            className="text-[11px] font-bold uppercase tracking-wider"
            style={{ color: 'var(--accent)' }}
          >
            Phân bổ
          </span>
          <h3 className="text-base font-semibold mt-0.5">Phân bổ chi tiêu</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Tháng {formatMonthLabel(month)} (xếp giảm dần)
          </p>
        </div>

        {topCategories.length === 0 ? (
          <div className="flex-1 flex items-center justify-center py-10 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Chưa có khoản chi nào trong tháng này.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topCategories}
                  layout="vertical"
                  margin={{ top: 0, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={(v: number) => formatAxisVnd(v, hideAmounts)}
                    tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="categoryName"
                    width={96}
                    tick={{ fill: 'var(--text-primary)', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-subtle)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: 'var(--text-primary)',
                    }}
                    formatter={(value, _name, item) => {
                      const pct = (item?.payload as CategoryExpense | undefined)?.percent ?? 0;
                      return [
                        `${formatVnd(Number(value ?? 0), hideAmounts)} (${hideAmounts ? '••%' : `${pct}%`})`,
                        'Chi tiêu',
                      ];
                    }}
                  />
                  <Bar
                    dataKey="total"
                    fill="var(--accent)"
                    radius={[0, 4, 4, 0]}
                    barSize={14}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <ul className="space-y-1.5 pt-2 border-t text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
              {topCategories.map((cat) => (
                <li key={cat.categoryName} className="flex items-center justify-between gap-2">
                  <span className="truncate">{cat.categoryName}</span>
                  <span className="tabular-nums shrink-0 font-medium">
                    {formatVnd(cat.total, hideAmounts)}{' '}
                    <span style={{ color: 'var(--text-secondary)' }}>
                      ({hideAmounts ? '••%' : `${cat.percent}%`})
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
