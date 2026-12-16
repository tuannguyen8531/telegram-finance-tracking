import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { apiDownloadCsv, apiGet, type ApiResult } from '../api';
import {
  formatDateVi,
  formatDayHeadingVi,
  formatSignedAmount,
  formatVnd,
  monthDateBounds,
  openNativePicker,
  shiftDateIso,
  TX_TYPE_LABELS,
} from '../format';
import type {
  CategoryItem,
  TransactionItem,
  TransactionsPageData,
  TransactionType,
  WalletItem,
} from '../types';

export interface TransactionFilterPreset {
  fromDate: string;
  toDate: string;
  month?: string;
  walletId?: string;
  categoryId?: string;
  type?: '' | TransactionType;
  nonce: number;
}

interface TransactionsPageProps {
  wallets: WalletItem[];
  categories: CategoryItem[];
  today: string;
  currentMonth: string;
  hideAmounts: boolean;
  refreshKey: number;
  initialFilter: TransactionFilterPreset | null;
  onConsumeInitialFilter?: () => void;
  onBackToOverview?: () => void;
  onSelectTransaction: (tx: TransactionItem) => void;
  onAuthError: (kind: 'expired' | 'forbidden' | 'unconfigured') => void;
}

interface DayGroup {
  date: string;
  income: number;
  expense: number;
  items: TransactionItem[];
}

export function TransactionsPage({
  wallets,
  categories,
  today,
  currentMonth,
  hideAmounts,
  refreshKey,
  initialFilter,
  onConsumeInitialFilter,
  onBackToOverview,
  onSelectTransaction,
  onAuthError,
}: TransactionsPageProps) {
  const [draftSearch, setDraftSearch] = useState('');
  const [search, setSearch] = useState('');
  const [filterMonth, setFilterMonth] = useState(initialFilter?.month ?? '');
  const [fromDate, setFromDate] = useState(initialFilter?.fromDate ?? '');
  const [toDate, setToDate] = useState(initialFilter?.toDate ?? '');
  const [walletId, setWalletId] = useState(initialFilter?.walletId ?? '');
  const [categoryId, setCategoryId] = useState(initialFilter?.categoryId ?? '');
  const [type, setType] = useState<'' | TransactionType>(initialFilter?.type ?? '');
  const [cursor, setCursor] = useState<number>(0);

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<TransactionsPageData | null>(null);

  useEffect(() => {
    if (!initialFilter) return;
    setDraftSearch('');
    setSearch('');
    setWalletId(initialFilter.walletId ?? '');
    setFilterMonth(initialFilter.month ?? '');
    setFromDate(initialFilter.fromDate);
    setToDate(initialFilter.toDate);
    setCategoryId(initialFilter.categoryId ?? '');
    setType(initialFilter.type ?? '');
    setCursor(0);
    onConsumeInitialFilter?.();
  }, [initialFilter, onConsumeInitialFilter]);

  const loadPage = useCallback(
    async (targetCursor: number, signal?: AbortSignal) => {
      setLoading(true);
      setPage(null);
      setExportNotice(null);
      setError(null);

      const params = new URLSearchParams();
      params.set('limit', '25');
      if (search.trim()) params.set('search', search.trim());
      if (fromDate) params.set('fromDate', fromDate);
      if (toDate) params.set('toDate', toDate);
      if (walletId) params.set('walletId', walletId);
      if (categoryId) params.set('categoryId', categoryId);
      if (type) params.set('type', type);
      if (targetCursor !== 0) params.set('cursor', String(targetCursor));

      try {
        const res: ApiResult<TransactionsPageData> = await apiGet<TransactionsPageData>(
          `/api/transactions?${params.toString()}`,
          signal,
        );
        if (signal?.aborted) return;
        if (!res.ok) {
          if (res.kind === 'expired' || res.kind === 'forbidden' || res.kind === 'unconfigured') {
            onAuthError(res.kind);
            return;
          }
          setError(res.message || 'Không thể tải danh sách giao dịch.');
          return;
        }
        setPage(res.data);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError('Mất kết nối khi tải giao dịch.');
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [search, fromDate, toDate, walletId, categoryId, type, onAuthError],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadPage(cursor, controller.signal);
    return () => controller.abort();
  }, [loadPage, cursor, refreshKey]);

  const applyDateRange = (nextFrom: string, nextTo: string, nextMonth = '') => {
    setFilterMonth(nextMonth);
    setFromDate(nextFrom);
    setToDate(nextTo);
    setCursor(0);
  };

  const resetFilters = () => {
    setDraftSearch('');
    setSearch('');
    setFilterMonth('');
    setFromDate('');
    setToDate('');
    setWalletId('');
    setCategoryId('');
    setType('');
    setCursor(0);
  };

  const handleExportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    setExportNotice(null);
    setError(null);

    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (fromDate) params.set('fromDate', fromDate);
    if (toDate) params.set('toDate', toDate);
    if (walletId) params.set('walletId', walletId);
    if (categoryId) params.set('categoryId', categoryId);
    if (type) params.set('type', type);

    const query = params.toString();
    const url = query ? `/api/transactions/export?${query}` : '/api/transactions/export';
    const res = await apiDownloadCsv(url);
    setExporting(false);

    if (!res.ok) {
      if (res.kind === 'expired' || res.kind === 'forbidden' || res.kind === 'unconfigured') {
        onAuthError(res.kind);
        return;
      }
      setError(res.message || 'Không thể xuất tệp CSV.');
      return;
    }

    const objectUrl = URL.createObjectURL(res.blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = res.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);

    if (res.truncated) {
      setExportNotice(`Đã xuất ${res.count.toLocaleString('vi-VN')} giao dịch mới nhất.`);
    } else {
      setExportNotice(`Đã xuất ${res.count.toLocaleString('vi-VN')} giao dịch ra tệp ${res.filename}.`);
    }
  };

  const yesterday = shiftDateIso(today, -1);
  const sevenDaysStart = shiftDateIso(today, -6);
  const monthBounds = monthDateBounds(currentMonth);

  const isSingleDay = Boolean(fromDate && fromDate === toDate);
  const activePreset =
    fromDate === today && toDate === today
      ? 'today'
      : fromDate === yesterday && toDate === yesterday
        ? 'yesterday'
        : fromDate === sevenDaysStart && toDate === today
          ? '7d'
          : fromDate === monthBounds.fromDate && toDate === monthBounds.toDate
            ? 'month'
            : !fromDate && !toDate
              ? 'all'
              : 'custom';

  const dayGroups = useMemo<DayGroup[]>(() => {
    if (!page || page.items.length === 0) return [];
    const groups: DayGroup[] = [];
    for (const tx of page.items) {
      let group = groups[groups.length - 1];
      if (!group || group.date !== tx.date) {
        group = { date: tx.date, income: 0, expense: 0, items: [] };
        groups.push(group);
      }
      if (tx.type === 'INCOME') group.income += tx.amount;
      if (tx.type === 'EXPENSE') group.expense += tx.amount;
      group.items.push(tx);
    }
    return groups;
  }, [page]);

  const hasActiveFilters = Boolean(draftSearch || search.trim() || fromDate || toDate || walletId || categoryId || type);
  const pageItemsCount = page?.items.length ?? 0;

  return (
    <div className="space-y-5">
      {onBackToOverview && (
        <button
          type="button"
          onClick={onBackToOverview}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full border text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--accent)',
          }}
        >
          ← Quay lại Tổng quan
        </button>
      )}

      {/* Unified Filter Panel */}
      <section className="rounded-3xl p-4 sm:p-6 space-y-4 surface-card">
        {/* Part 1: Quick Date Filter Box */}
        <div
          className="rounded-2xl p-3.5 sm:p-4 space-y-3"
          style={{ backgroundColor: 'var(--bg-elevated)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-sm font-semibold">
              <Calendar className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
              Lọc nhanh theo ngày
            </span>
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Xem nhanh thu chi trong ngày
            </span>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-end gap-3">
            {/* Segmented Preset Control with matching label */}
            <div className="flex flex-col gap-1 min-w-0">
              <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Khoảng nhanh
              </span>
              <div
                className="flex items-center gap-1 p-1 rounded-2xl border overflow-x-auto no-scrollbar max-w-full"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
                role="group"
                aria-label="Phím tắt ngày"
              >
                {[
                  { id: 'all', label: 'Tất cả', onClick: () => applyDateRange('', '') },
                  { id: 'today', label: 'Hôm nay', onClick: () => applyDateRange(today, today) },
                  { id: 'yesterday', label: 'Hôm qua', onClick: () => applyDateRange(yesterday, yesterday) },
                  { id: '7d', label: '7 ngày', onClick: () => applyDateRange(sevenDaysStart, today) },
                  {
                    id: 'month',
                    label: 'Tháng này',
                    onClick: () => applyDateRange(monthBounds.fromDate, monthBounds.toDate, currentMonth),
                  },
                ].map((preset) => {
                  const active = activePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={preset.onClick}
                      className={`min-h-9 px-3 sm:px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                        active ? '' : 'hover:bg-[var(--bg-elevated)]'
                      }`}
                      style={{
                        backgroundColor: active ? 'var(--accent)' : 'transparent',
                        color: active ? '#ffffff' : 'var(--text-secondary)',
                        boxShadow: active ? '0 4px 12px -2px rgba(37, 99, 235, 0.35)' : undefined,
                      }}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              className="hidden lg:block w-px h-9 self-end mb-1"
              style={{ backgroundColor: 'var(--border-subtle)' }}
              aria-hidden="true"
            />

            {/* Specific single day picker + prev/next day steppers */}
            <div className="flex items-end gap-2 w-full sm:w-auto">
              <label className="flex flex-col gap-1 flex-1 sm:flex-initial">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Chọn ngày cụ thể
                </span>
                <input
                  type="date"
                  value={isSingleDay ? fromDate : ''}
                  onClick={(e) => openNativePicker(e.currentTarget)}
                  onChange={(e) => {
                    const picked = e.target.value;
                    if (picked) {
                      applyDateRange(picked, picked);
                    } else {
                      applyDateRange('', '');
                    }
                  }}
                  className="w-full sm:w-auto min-h-11 rounded-2xl border px-3.5 py-2 text-sm tabular-nums cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>

              {isSingleDay && (
                <div
                  className="inline-flex items-center rounded-2xl border shrink-0"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      const prev = shiftDateIso(fromDate, -1);
                      applyDateRange(prev, prev);
                    }}
                    aria-label="Lùi 1 ngày"
                    title="Ngày trước"
                    className="min-w-10 min-h-11 flex items-center justify-center cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = shiftDateIso(fromDate, 1);
                      applyDateRange(next, next);
                    }}
                    aria-label="Tiến 1 ngày"
                    title="Ngày sau"
                    className="min-w-10 min-h-11 flex items-center justify-center cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Part 2: 6-Column Filter Grid (matching finance-tracker .filter-grid) */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Tháng</span>
            <input
              type="month"
              value={filterMonth}
              onClick={(e) => openNativePicker(e.currentTarget)}
              onChange={(e) => {
                const val = e.target.value;
                if (/^\d{4}-\d{2}$/.test(val)) {
                  const bounds = monthDateBounds(val);
                  applyDateRange(bounds.fromDate, bounds.toDate, val);
                } else {
                  applyDateRange('', '', '');
                }
              }}
              className="w-full min-h-10 rounded-xl border px-3 py-2 text-sm tabular-nums cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Từ ngày</span>
            <input
              type="date"
              value={fromDate}
              onClick={(e) => openNativePicker(e.currentTarget)}
              onChange={(e) => {
                setFilterMonth('');
                setFromDate(e.target.value);
                setCursor(0);
              }}
              className="w-full min-h-10 rounded-xl border px-3 py-2 text-sm tabular-nums cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Đến ngày</span>
            <input
              type="date"
              value={toDate}
              onClick={(e) => openNativePicker(e.currentTarget)}
              onChange={(e) => {
                setFilterMonth('');
                setToDate(e.target.value);
                setCursor(0);
              }}
              className="w-full min-h-10 rounded-xl border px-3 py-2 text-sm tabular-nums cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Ví</span>
            <select
              value={walletId}
              onChange={(e) => {
                setWalletId(e.target.value);
                setCursor(0);
              }}
              className="w-full min-h-10 rounded-xl border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">Tất cả ví</option>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {w.isArchived ? ' (lưu trữ)' : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Danh mục</span>
            <select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setCursor(0);
              }}
              className="w-full min-h-10 rounded-xl border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">Tất cả danh mục</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.type === 'INCOME' ? 'Thu' : 'Chi'})
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Loại</span>
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value as '' | TransactionType);
                setCursor(0);
              }}
              className="w-full min-h-10 rounded-xl border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="">Tất cả loại</option>
              <option value="EXPENSE">Chi tiêu</option>
              <option value="INCOME">Thu nhập</option>
              <option value="TRANSFER">Chuyển ví</option>
            </select>
          </label>
        </div>

        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setSearch(draftSearch.trim());
            setCursor(0);
            setExportNotice(null);
          }}
        >
          <label className="flex-1 min-w-[220px] flex flex-col gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span>Tìm trong ghi chú</span>
            <div className="relative">
              <Search
                className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                style={{ color: 'var(--text-secondary)' }}
              />
              <input
                type="search"
                value={draftSearch}
                onChange={(e) => setDraftSearch(e.target.value)}
                placeholder="Ví dụ: cà phê, tiền nhà, lương..."
                className="w-full min-h-10 rounded-xl border pl-9 pr-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </label>

          <button
            type="submit"
            className="min-h-10 px-4 rounded-xl border text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent-subtle)', borderColor: 'var(--accent-border)', color: 'var(--accent)' }}
          >
            Tìm kiếm
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-10 px-4 rounded-xl border inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <X className="w-3.5 h-3.5" />
              Bỏ lọc
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleExportCsv()}
            disabled={exporting}
            title="Xuất tối đa 3.000 giao dịch theo bộ lọc đã áp dụng ra tệp CSV (giữ nguyên số liệu thật)"
            className="min-h-10 px-4 rounded-xl border inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--accent-subtle)',
              borderColor: 'var(--accent-border)',
              color: 'var(--accent)',
            }}
          >
            <Download className={`w-3.5 h-3.5 ${exporting ? 'animate-pulse' : ''}`} />
            {exporting ? 'Đang xuất...' : 'Xuất CSV'}
          </button>
        </form>

        {draftSearch.trim() !== search && (
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Nhấn Enter hoặc Tìm kiếm để áp dụng từ khóa cho danh sách và tệp CSV.
          </p>
        )}

        {exportNotice && (
          <p className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            {exportNotice}
          </p>
        )}
      </section>

      {/* Filtered Totals Summary Strip (across ALL matching transactions, not just current page) */}
      {page && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div
            className="rounded-2xl px-4 py-3 flex flex-col gap-0.5 surface-card"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Tổng thu
            </span>
            <span className="text-base sm:text-lg font-bold tabular-nums" style={{ color: 'var(--income)' }}>
              {page.summary.totalIncome > 0 && !hideAmounts ? '+' : ''}
              {formatVnd(page.summary.totalIncome, hideAmounts)}
            </span>
          </div>

          <div
            className="rounded-2xl px-4 py-3 flex flex-col gap-0.5 surface-card"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Tổng chi
            </span>
            <span className="text-base sm:text-lg font-bold tabular-nums" style={{ color: 'var(--expense)' }}>
              {page.summary.totalExpense > 0 && !hideAmounts ? '−' : ''}
              {formatVnd(page.summary.totalExpense, hideAmounts)}
            </span>
          </div>

          <div
            className="col-span-2 sm:col-span-1 rounded-2xl px-4 py-3 flex flex-col gap-0.5 surface-card"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Chênh lệch
            </span>
            <span
              className="text-base sm:text-lg font-bold tabular-nums"
              style={{
                color:
                  page.summary.net > 0
                    ? 'var(--income)'
                    : page.summary.net < 0
                      ? 'var(--expense)'
                      : 'var(--text-primary)',
              }}
            >
              {page.summary.net > 0 && !hideAmounts ? '+' : ''}
              {formatVnd(page.summary.net, hideAmounts)}
            </span>
          </div>
        </div>
      )}

      {/* Section Heading */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <h2 className="text-base font-semibold">Lịch sử giao dịch</h2>
        <p className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          {loading
            ? 'Đang tải...'
            : !page ? 'Chưa tải được giao dịch.'
            : isSingleDay
              ? `Ngày ${formatDateVi(fromDate)} · ${page.summary.count} giao dịch`
              : `${pageItemsCount} / ${page.summary.count} giao dịch`}
        </p>
      </div>

      {/* Error */}
      {error && (
        <div
          className="rounded-2xl border p-4 text-sm"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--expense)',
          }}
        >
          {error}
        </div>
      )}

      {/* Transaction Cards Grouped by Day (matching finance-tracker .transaction-card) */}
      {loading && !page ? (
        <div className="space-y-2.5">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-18 rounded-2xl border"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            />
          ))}
        </div>
      ) : !page ? null : dayGroups.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed py-12 px-6 text-center space-y-2"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="text-base font-semibold">Không tìm thấy giao dịch phù hợp</h3>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Thử đổi khoảng ngày hoặc bỏ bớt điều kiện lọc để xem thêm giao dịch.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {dayGroups.map((group) => (
            <div key={group.date} className="space-y-2.5">
              {/* Day Group Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                  {formatDayHeadingVi(group.date)}
                </h3>
                <div className="flex items-center gap-3 text-xs font-semibold tabular-nums">
                  {group.income > 0 && (
                    <span style={{ color: 'var(--income)' }}>
                      +{formatVnd(group.income, hideAmounts)}
                    </span>
                  )}
                  {group.expense > 0 && (
                    <span style={{ color: 'var(--expense)' }}>
                      −{formatVnd(group.expense, hideAmounts)}
                    </span>
                  )}
                </div>
              </div>

              {/* Grouped Day Card matching Overview Recent Transactions */}
              <div className="rounded-3xl px-5 sm:px-6 py-2 surface-card">
                <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {group.items.map((tx) => {
                    const iconBg =
                      tx.type === 'INCOME'
                        ? 'var(--income-soft)'
                        : tx.type === 'EXPENSE'
                          ? 'var(--expense-soft)'
                          : 'var(--transfer-soft)';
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
                        className="w-full py-3.5 flex items-center gap-3.5 text-left cursor-pointer transition-opacity hover:opacity-80"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                          style={{ backgroundColor: iconBg, color: amountColor }}
                          aria-hidden="true"
                        >
                          {tx.type === 'INCOME' ? (
                            <Plus className="w-4.5 h-4.5" />
                          ) : tx.type === 'EXPENSE' ? (
                            <Minus className="w-4.5 h-4.5" />
                          ) : (
                            <ArrowLeftRight className="w-4 h-4" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-sm truncate">
                            {tx.note || (tx.type === 'TRANSFER' ? 'Chuyển ví' : tx.categoryName)}
                          </p>
                          <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                            {formatDateVi(tx.date)} ·{' '}
                            {tx.type === 'TRANSFER'
                              ? `${tx.walletName} → ${tx.toWalletName}`
                              : `${tx.categoryName} · ${tx.walletName}`}
                          </p>
                        </div>

                        <span
                          className="hidden sm:inline-flex text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0"
                          style={{ backgroundColor: iconBg, color: amountColor }}
                        >
                          {TX_TYPE_LABELS[tx.type]}
                        </span>

                        <span
                          className="text-sm font-bold tabular-nums shrink-0 text-right min-w-[92px]"
                          style={{ color: amountColor }}
                        >
                          {formatSignedAmount(tx.type, tx.amount, hideAmounts)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Pagination */}
      {page && (page.prevCursor !== null || page.nextCursor !== null) && (
        <div className="flex items-center justify-between gap-3 pt-2">
          <button
            type="button"
            disabled={page.prevCursor === null || loading}
            onClick={() => {
              if (page.prevCursor !== null) setCursor(page.prevCursor);
            }}
            className="min-h-10 px-4 rounded-xl border text-xs font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            ← Trang trước
          </button>

          <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            Hiển thị {page.items.length} / tối đa {page.limit} dòng
          </span>

          <button
            type="button"
            disabled={page.nextCursor === null || loading}
            onClick={() => {
              if (page.nextCursor !== null) setCursor(page.nextCursor);
            }}
            className="min-h-10 px-4 rounded-xl border text-xs font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            Trang sau →
          </button>
        </div>
      )}
    </div>
  );
}
