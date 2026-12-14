import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { apiGet, type ApiResult } from '../api';
import {
  formatDateVi,
  formatDayHeadingVi,
  formatSignedAmount,
  formatVnd,
  monthDateBounds,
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

export interface DateRangePreset {
  fromDate: string;
  toDate: string;
  nonce: number;
}

interface TransactionsPageProps {
  wallets: WalletItem[];
  categories: CategoryItem[];
  today: string;
  currentMonth: string;
  hideAmounts: boolean;
  refreshKey: number;
  initialDateRange: DateRangePreset | null;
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
  initialDateRange,
  onSelectTransaction,
  onAuthError,
}: TransactionsPageProps) {
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState(initialDateRange?.fromDate ?? '');
  const [toDate, setToDate] = useState(initialDateRange?.toDate ?? '');
  const [walletId, setWalletId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [type, setType] = useState<'' | TransactionType>('');
  const [cursor, setCursor] = useState<number>(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<TransactionsPageData | null>(null);

  useEffect(() => {
    if (!initialDateRange) return;
    setFromDate(initialDateRange.fromDate);
    setToDate(initialDateRange.toDate);
    setCursor(0);
  }, [initialDateRange]);

  const loadPage = useCallback(
    async (targetCursor: number, signal?: AbortSignal) => {
      setLoading(true);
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

  const applyDateRange = (nextFrom: string, nextTo: string) => {
    setFromDate(nextFrom);
    setToDate(nextTo);
    setCursor(0);
  };

  const resetFilters = () => {
    setSearch('');
    setFromDate('');
    setToDate('');
    setWalletId('');
    setCategoryId('');
    setType('');
    setCursor(0);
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

  const hasFilters = Boolean(search || fromDate || toDate || walletId || categoryId || type);

  const quickButtons: Array<{ id: string; label: string; onClick: () => void }> = [
    { id: 'today', label: 'Hôm nay', onClick: () => applyDateRange(today, today) },
    { id: 'yesterday', label: 'Hôm qua', onClick: () => applyDateRange(yesterday, yesterday) },
    { id: '7d', label: '7 ngày qua', onClick: () => applyDateRange(sevenDaysStart, today) },
    {
      id: 'month',
      label: 'Tháng này',
      onClick: () => applyDateRange(monthBounds.fromDate, monthBounds.toDate),
    },
    { id: 'all', label: 'Tất cả', onClick: () => applyDateRange('', '') },
  ];

  return (
    <div className="space-y-4">
      {/* Quick day/period presets + single-day stepper */}
      <section
        className="rounded-xl border p-4 space-y-3"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Chọn nhanh khoảng ngày">
            {quickButtons.map((btn) => {
              const active = activePreset === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={btn.onClick}
                  className="px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors"
                  style={{
                    borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                    backgroundColor: active ? 'var(--bg-page)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          {isSingleDay && (
            <div
              className="inline-flex items-center rounded-lg border"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <button
                type="button"
                onClick={() => {
                  const prev = shiftDateIso(fromDate, -1);
                  applyDateRange(prev, prev);
                }}
                aria-label="Ngày trước"
                className="min-w-8 min-h-8 flex items-center justify-center cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-medium tabular-nums">
                {formatDateVi(fromDate)}
              </span>
              <button
                type="button"
                disabled={fromDate >= today}
                onClick={() => {
                  const next = shiftDateIso(fromDate, 1);
                  applyDateRange(next, next);
                }}
                aria-label="Ngày sau"
                className="min-w-8 min-h-8 flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
          <div className="relative xl:col-span-2">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-secondary)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCursor(0);
              }}
              placeholder="Tìm theo ghi chú..."
              aria-label="Tìm theo ghi chú"
              className="w-full pl-9 pr-3 py-2 rounded-lg border text-sm bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setCursor(0);
            }}
            aria-label="Từ ngày"
            className="w-full px-3 py-2 rounded-lg border text-sm bg-transparent"
            style={{ borderColor: 'var(--border-subtle)' }}
          />

          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setCursor(0);
            }}
            aria-label="Đến ngày"
            className="w-full px-3 py-2 rounded-lg border text-sm bg-transparent"
            style={{ borderColor: 'var(--border-subtle)' }}
          />

          <select
            value={walletId}
            onChange={(e) => {
              setWalletId(e.target.value);
              setCursor(0);
            }}
            aria-label="Lọc theo ví"
            className="w-full px-3 py-2 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <option value="">Tất cả ví</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
                {w.isArchived ? ' (lưu trữ)' : ''}
              </option>
            ))}
          </select>

          <select
            value={type}
            onChange={(e) => {
              setType(e.target.value as '' | TransactionType);
              setCursor(0);
            }}
            aria-label="Lọc theo loại giao dịch"
            className="w-full px-3 py-2 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <option value="">Mọi loại</option>
            <option value="EXPENSE">Chi tiêu</option>
            <option value="INCOME">Thu nhập</option>
            <option value="TRANSFER">Chuyển ví</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <select
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setCursor(0);
            }}
            aria-label="Lọc theo danh mục"
            className="px-3 py-1.5 rounded-lg border text-sm max-w-xs"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <option value="">Tất cả danh mục</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.type === 'INCOME' ? 'Thu' : 'Chi'})
              </option>
            ))}
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border cursor-pointer"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <X className="w-3.5 h-3.5" />
              Xóa bộ lọc
            </button>
          )}
        </div>
      </section>

      {error && (
        <div
          className="rounded-xl border p-4 text-sm"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--expense)',
          }}
        >
          {error}
        </div>
      )}

      {/* Day-grouped transaction table */}
      <section
        className="rounded-xl border overflow-hidden"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        {loading && !page ? (
          <p className="p-6 text-sm text-center" style={{ color: 'var(--text-secondary)' }}>
            Đang tải giao dịch...
          </p>
        ) : dayGroups.length === 0 ? (
          <p className="p-8 text-sm text-center" style={{ color: 'var(--text-secondary)' }}>
            {isSingleDay
              ? `Không có giao dịch nào trong ngày ${formatDateVi(fromDate)}.`
              : 'Không tìm thấy giao dịch phù hợp.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="border-b text-xs uppercase tracking-wider"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  <th className="py-3 px-4 font-medium">Loại</th>
                  <th className="py-3 px-4 font-medium">Nội dung</th>
                  <th className="py-3 px-4 font-medium hidden md:table-cell">Danh mục / Ví</th>
                  <th className="py-3 px-4 font-medium text-right">Số tiền</th>
                </tr>
              </thead>
              <tbody>
                {dayGroups.map((group) => (
                  <Fragment key={group.date}>
                    <tr
                      className="border-y"
                      style={{
                        backgroundColor: 'var(--bg-page)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <td colSpan={4} className="py-2 px-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold">
                            {formatDayHeadingVi(group.date, today)}
                          </span>
                          <div className="flex items-center gap-3 tabular-nums">
                            {group.income > 0 && (
                              <span style={{ color: 'var(--income)' }}>
                                Thu +{formatVnd(group.income, hideAmounts)}
                              </span>
                            )}
                            {group.expense > 0 && (
                              <span style={{ color: 'var(--expense)' }}>
                                Chi −{formatVnd(group.expense, hideAmounts)}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>

                    {group.items.map((tx) => {
                      const amountColor =
                        tx.type === 'INCOME'
                          ? 'var(--income)'
                          : tx.type === 'EXPENSE'
                            ? 'var(--expense)'
                            : 'var(--transfer)';

                      return (
                        <tr
                          key={tx.id}
                          onClick={() => onSelectTransaction(tx)}
                          className="border-b cursor-pointer hover:opacity-85 transition-opacity"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <td className="py-3 px-4 text-xs whitespace-nowrap">
                            <span
                              className="inline-flex items-center gap-1 font-medium"
                              style={{ color: amountColor }}
                            >
                              {tx.type === 'TRANSFER' && <ArrowLeftRight className="w-3.5 h-3.5" />}
                              {TX_TYPE_LABELS[tx.type]}
                            </span>
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            <p className="font-medium truncate">
                              {tx.note || (tx.type === 'TRANSFER' ? 'Chuyển ví' : tx.categoryName)}
                            </p>
                            <p
                              className="text-xs md:hidden truncate mt-0.5"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {tx.type === 'TRANSFER'
                                ? `${tx.walletName} → ${tx.toWalletName}`
                                : `${tx.categoryName} · ${tx.walletName}`}
                            </p>
                          </td>
                          <td
                            className="py-3 px-4 text-xs hidden md:table-cell whitespace-nowrap"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {tx.type === 'TRANSFER'
                              ? `${tx.walletName} → ${tx.toWalletName}`
                              : `${tx.categoryName} · ${tx.walletName}`}
                          </td>
                          <td
                            className="py-3 px-4 text-sm font-medium tabular-nums text-right whitespace-nowrap"
                            style={{ color: amountColor }}
                          >
                            {formatSignedAmount(tx.type, tx.amount, hideAmounts)}
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination footer */}
        {page && (page.prevCursor !== null || page.nextCursor !== null) && (
          <div
            className="px-4 py-3 border-t flex items-center justify-between gap-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              type="button"
              disabled={page.prevCursor === null || loading}
              onClick={() => page.prevCursor !== null && setCursor(page.prevCursor)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <ChevronLeft className="w-4 h-4" />
              Trang trước
            </button>
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Hiển thị {page.items.length} dòng
            </span>
            <button
              type="button"
              disabled={page.nextCursor === null || loading}
              onClick={() => page.nextCursor !== null && setCursor(page.nextCursor)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              Trang sau
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
