import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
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
  variant?: 'trend' | 'category';
  trend: TrendPoint[];
  dailyTrend: DailyTrendPoint[];
  expenseByCategory: CategoryExpense[];
  hideAmounts: boolean;
  month: string;
  onSelectDay: (date: string) => void;
  onSelectCategory: (categoryId: string) => void;
}

type TrendMode = '6m' | '7d';
type SeriesFilter = 'expense' | 'income' | 'both';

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
  variant = 'trend',
  trend,
  dailyTrend,
  expenseByCategory,
  hideAmounts,
  month,
  onSelectDay,
  onSelectCategory,
}: OverviewChartsProps) {
  const [mode, setMode] = useState<TrendMode>('7d');
  const [series, setSeries] = useState<SeriesFilter>('expense');

  const handleChangeMode = (nextMode: TrendMode) => {
    setMode(nextMode);
    setSeries(nextMode === '7d' ? 'expense' : 'both');
  };

  const cycleSeries = () => {
    setSeries((prev) => (prev === 'expense' ? 'income' : prev === 'income' ? 'both' : 'expense'));
  };

  const seriesLabel = series === 'expense' ? 'Chi' : series === 'income' ? 'Thu' : 'All';

  if (variant === 'category') {
    const categoryChartHeight = Math.max(240, expenseByCategory.length * 36);

    return (
      <section className="rounded-3xl p-5 sm:p-6 flex flex-col min-w-0 surface-card">
        <div className="mb-4 shrink-0">
          <h3 className="text-base font-bold tracking-tight">Phân bổ chi tiêu</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            Tháng {formatMonthLabel(month)}
          </p>
        </div>

        {expenseByCategory.length === 0 ? (
          <div
            className="flex-1 flex items-center justify-center py-10 text-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            Chưa có khoản chi nào trong tháng này.
          </div>
        ) : (
          <div className="max-h-[320px] overflow-y-auto overflow-x-hidden pr-1">
            <div style={{ height: `${categoryChartHeight}px`, width: '100%' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={expenseByCategory}
                  layout="vertical"
                  margin={{ top: 0, right: 12, left: -8, bottom: 0 }}
                  onClick={(state) => {
                    const idx = Number(state?.activeTooltipIndex);
                    const clicked = Number.isInteger(idx) ? expenseByCategory[idx] : undefined;
                    if (clicked?.categoryId) onSelectCategory(clicked.categoryId);
                  }}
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
                    width={84}
                    tick={{ fill: 'var(--text-primary)', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'var(--accent)', fillOpacity: 0.08, stroke: 'none' }}
                    isAnimationActive={false}
                    allowEscapeViewBox={{ x: false, y: false }}
                    contentStyle={{
                      backgroundColor: 'var(--tooltip-bg)',
                      border: 'none',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: 'var(--tooltip-text)',
                    }}
                    itemStyle={{ color: 'var(--tooltip-text)' }}
                    labelStyle={{ color: 'rgba(255,255,255,0.75)', marginBottom: '2px' }}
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
                    fill="var(--accent-bright)"
                    radius={[0, 8, 8, 0]}
                    barSize={14}
                    isAnimationActive={false}
                    activeBar={false}
                    className="cursor-pointer"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </section>
    );
  }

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
  const sevenDayIncome = dailyTrend.reduce((sum, pt) => sum + pt.income, 0);
  const showIncome = series === 'income' || series === 'both';
  const showExpense = series === 'expense' || series === 'both';
  const singleBarSize = series === 'both' ? 14 : 22;

  const subtitle7d =
    series === 'expense'
      ? `Tổng chi 7 ngày: ${formatVnd(sevenDayExpense, hideAmounts)}${
          sevenDayIncome > 0 ? ` · Thu: +${formatVnd(sevenDayIncome, hideAmounts)}` : ''
        }`
      : series === 'income'
        ? `Tổng thu 7 ngày: ${formatVnd(sevenDayIncome, hideAmounts)}`
        : `Thu: ${formatVnd(sevenDayIncome, hideAmounts)} · Chi: ${formatVnd(sevenDayExpense, hideAmounts)}`;

  return (
    <section className="rounded-3xl p-5 sm:p-6 flex flex-col min-w-0 lg:h-[420px] surface-card">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 shrink-0">
        <div>
          <h3 className="text-base font-bold tracking-tight">
            {mode === '7d' ? 'Xu hướng 7 ngày' : 'Xu hướng 6 tháng'}
          </h3>
          <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {mode === '7d' ? subtitle7d : `Kết thúc tại tháng ${formatMonthLabel(month)}`}
          </p>
        </div>

        {/* Radio-style period switcher + single cycle button (Chi -> Thu -> All) */}
        <div className="flex items-center gap-3.5 text-xs">
          <div className="flex items-center gap-3.5" role="group" aria-label="Chọn khoảng thời gian biểu đồ">
            {(
              [
                { id: '7d', label: '7 ngày' },
                { id: '6m', label: '6 tháng' },
              ] as const
            ).map((item) => {
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleChangeMode(item.id)}
                  className="inline-flex items-center gap-1.5 font-semibold cursor-pointer transition-colors"
                  style={{ color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center"
                    style={{ borderColor: active ? 'var(--accent-bright)' : 'var(--border-subtle)' }}
                    aria-hidden="true"
                  >
                    {active && (
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: 'var(--accent-bright)' }}
                      />
                    )}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={cycleSeries}
            title="Chuyển chế độ hiển thị: Chi → Thu → All"
            aria-label={`Chế độ hiển thị biểu đồ: ${seriesLabel} (bấm để chuyển)`}
            className="w-14 py-1.5 rounded-xl border text-xs font-semibold text-center cursor-pointer transition-colors hover:opacity-85 shrink-0"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color:
                series === 'expense'
                  ? 'var(--expense)'
                  : series === 'income'
                    ? 'var(--income)'
                    : 'var(--accent)',
            }}
          >
            {seriesLabel}
          </button>
        </div>
      </div>

      <div className="h-56 lg:flex-1 lg:min-h-0 w-full">
        <ResponsiveContainer width="100%" height="100%">
          {mode === '7d' ? (
            <BarChart
              data={dailyData}
              margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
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
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v: number) => formatAxisVnd(v, hideAmounts)}
                tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip
                cursor={{ fill: 'var(--accent)', fillOpacity: 0.08, stroke: 'none' }}
                contentStyle={{
                  backgroundColor: 'var(--tooltip-bg)',
                  border: 'none',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: 'var(--tooltip-text)',
                }}
                itemStyle={{ color: 'var(--tooltip-text)' }}
                labelStyle={{ color: 'rgba(255,255,255,0.75)', marginBottom: '2px' }}
                labelFormatter={(_label, payload) => {
                  const first = payload?.[0]?.payload as { fullDate?: string } | undefined;
                  return first?.fullDate ? `Ngày ${first.fullDate}` : '';
                }}
                formatter={(value, name) => [
                  formatVnd(Number(value ?? 0), hideAmounts),
                  name === 'income' ? 'Thu nhập' : 'Chi tiêu',
                ]}
              />
              {showIncome && (
                <Bar
                  dataKey="income"
                  fill="var(--income)"
                  radius={[6, 6, 0, 0]}
                  barSize={singleBarSize}
                  isAnimationActive={false}
                  activeBar={false}
                  className="cursor-pointer"
                />
              )}
              {showExpense && (
                <Bar
                  dataKey="expense"
                  fill="var(--expense)"
                  radius={[6, 6, 0, 0]}
                  barSize={singleBarSize}
                  isAnimationActive={false}
                  activeBar={false}
                  className="cursor-pointer"
                />
              )}
            </BarChart>
          ) : (
            <AreaChart data={trendData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
              <defs>
                <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--income)" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="var(--income)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--expense)" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="var(--expense)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: 'var(--text-secondary)', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v: number) => formatAxisVnd(v, hideAmounts)}
                tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip
                cursor={{ stroke: 'var(--text-secondary)', strokeDasharray: '3 3', strokeOpacity: 0.4 }}
                contentStyle={{
                  backgroundColor: 'var(--tooltip-bg)',
                  border: 'none',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: 'var(--tooltip-text)',
                }}
                itemStyle={{ color: 'var(--tooltip-text)' }}
                labelStyle={{ color: 'rgba(255,255,255,0.75)', marginBottom: '2px' }}
                labelFormatter={(_label, payload) => {
                  const first = payload?.[0]?.payload as { fullMonth?: string } | undefined;
                  return first?.fullMonth ? `Tháng ${first.fullMonth}` : '';
                }}
                formatter={(value, name) => [
                  formatVnd(Number(value ?? 0), hideAmounts),
                  name === 'income' ? 'Thu nhập' : 'Chi tiêu',
                ]}
              />
              {showIncome && (
                <Area
                  type="monotone"
                  dataKey="income"
                  stroke="var(--income)"
                  strokeWidth={2.5}
                  fill="url(#incomeGrad)"
                  dot={{ r: 3, fill: 'var(--bg-card)', stroke: 'var(--income)', strokeWidth: 2 }}
                  activeDot={{ r: 5, fill: 'var(--bg-card)', stroke: 'var(--income)', strokeWidth: 2.5 }}
                  isAnimationActive={false}
                />
              )}
              {showExpense && (
                <Area
                  type="monotone"
                  dataKey="expense"
                  stroke="var(--expense)"
                  strokeWidth={2.5}
                  fill="url(#expenseGrad)"
                  dot={{ r: 3, fill: 'var(--bg-card)', stroke: 'var(--expense)', strokeWidth: 2 }}
                  activeDot={{ r: 5, fill: 'var(--bg-card)', stroke: 'var(--expense)', strokeWidth: 2.5 }}
                  isAnimationActive={false}
                />
              )}
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Fixed-height bottom summary strip */}
      <div
        className="pt-3 mt-3 border-t shrink-0"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {mode === '7d' ? (
          <div className="grid grid-cols-7 gap-1.5">
            {dailyTrend.map((pt) => {
              const displayValue =
                series === 'income'
                  ? pt.income
                  : series === 'expense'
                    ? pt.expense
                    : pt.expense > 0
                      ? pt.expense
                      : pt.income;
              const isIncomeCell =
                series === 'income' || (series === 'both' && pt.expense === 0 && pt.income > 0);
              const cellColor =
                displayValue > 0
                  ? isIncomeCell
                    ? 'var(--income)'
                    : 'var(--expense)'
                  : 'var(--text-secondary)';

              return (
                <button
                  key={pt.date}
                  type="button"
                  onClick={() => onSelectDay(pt.date)}
                  title={`Ngày ${formatDateVi(pt.date)} · Thu: ${formatVnd(pt.income, hideAmounts)} · Chi: ${formatVnd(pt.expense, hideAmounts)}`}
                  className="rounded-xl px-1 py-1.5 text-center transition-colors hover:opacity-85 cursor-pointer"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {formatShortDayVi(pt.date)}
                  </div>
                  <div
                    className="text-[11px] font-semibold tabular-nums truncate mt-0.5"
                    style={{ color: cellColor }}
                  >
                    {displayValue > 0
                      ? `${isIncomeCell && !hideAmounts ? '+' : ''}${formatAxisVnd(displayValue, hideAmounts)}`
                      : '—'}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-6 gap-1.5">
            {trendData.map((pt) => {
              const displayValue =
                series === 'income'
                  ? pt.income
                  : series === 'expense'
                    ? pt.expense
                    : pt.expense > 0
                      ? pt.expense
                      : pt.income;
              const isIncomeCell =
                series === 'income' || (series === 'both' && pt.expense === 0 && pt.income > 0);
              const cellColor =
                displayValue > 0
                  ? isIncomeCell
                    ? 'var(--income)'
                    : 'var(--expense)'
                  : 'var(--text-secondary)';

              return (
                <div
                  key={pt.month}
                  title={`Tháng ${pt.fullMonth} · Thu: ${formatVnd(pt.income, hideAmounts)} · Chi: ${formatVnd(pt.expense, hideAmounts)}`}
                  className="rounded-xl px-1 py-1.5 text-center"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                    {pt.label}
                  </div>
                  <div
                    className="text-[11px] font-semibold tabular-nums truncate mt-0.5"
                    style={{ color: cellColor }}
                  >
                    {displayValue > 0
                      ? `${isIncomeCell && !hideAmounts ? '+' : ''}${formatAxisVnd(displayValue, hideAmounts)}`
                      : '—'}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
