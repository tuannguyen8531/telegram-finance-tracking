import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Clock,
  Landmark,
  Scale,
  Smartphone,
  Star,
  Wallet,
} from 'lucide-react';
import { formatDateVi, formatIsoDateVi, formatVnd, WALLET_TYPE_LABELS } from '../format';
import type { DebtDirection, DebtStatus, DebtsData, WalletsData, WalletType } from '../types';

interface WalletsPageProps {
  wallets: WalletsData | null;
  debts: DebtsData | null;
  debtsLoading: boolean;
  today: string;
  hideAmounts: boolean;
  focusDebtsNonce: number;
  onSelectWallet: (walletId: string) => void;
}

const WALLET_TYPE_META: Record<WalletType, { icon: typeof Wallet; color: string }> = {
  BANK: { icon: Landmark, color: '#2563eb' },
  CASH: { icon: Banknote, color: '#fb7155' },
  EWALLET: { icon: Smartphone, color: '#10b981' },
  OTHER: { icon: Wallet, color: '#f5b942' },
};

const SEGMENT_COLORS = ['#2563eb', '#fb7155', '#10b981', '#f5b942', '#8b5cf6', '#06b6d4'];

export function WalletsPage({
  wallets,
  debts,
  debtsLoading,
  today,
  hideAmounts,
  focusDebtsNonce,
  onSelectWallet,
}: WalletsPageProps) {
  const [showArchived, setShowArchived] = useState(false);
  const [debtStatusFilter, setDebtStatusFilter] = useState<'ALL' | DebtStatus>('OPEN');
  const [debtDirectionFilter, setDebtDirectionFilter] = useState<'ALL' | DebtDirection>('ALL');
  const debtsSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (focusDebtsNonce > 0) {
      debtsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusDebtsNonce]);

  const allWallets = wallets?.items ?? [];
  const activeWallets = allWallets.filter((w) => !w.isArchived);
  const archivedCount = allWallets.length - activeWallets.length;
  const visibleWallets = allWallets.filter((w) => !w.isArchived || showArchived);

  const totalAssets = wallets?.totalAssets ?? 0;
  const totalOpening = allWallets.reduce((sum, w) => sum + w.openingBalance, 0);
  const totalChange = totalAssets - totalOpening;

  const debtItems = debts?.items ?? [];
  const debtSummary = debts?.summary ?? {
    totalLent: 0,
    totalBorrowed: 0,
    net: 0,
    openCount: 0,
    lentCount: 0,
    borrowedCount: 0,
    overdueCount: 0,
  };
  const effectiveToday = debts?.today || today;
  const effectiveTimezone = debts?.timezone;
  const settledDebtCount = debtItems.filter((d) => d.status === 'SETTLED').length;
  const filteredDebts = debtItems.filter((d) => {
    if (debtStatusFilter !== 'ALL' && d.status !== debtStatusFilter) return false;
    if (debtDirectionFilter !== 'ALL' && d.direction !== debtDirectionFilter) return false;
    return true;
  });
  const netWorthAfterDebts = totalAssets + debtSummary.net;

  const positiveSum = activeWallets.reduce((sum, w) => sum + (w.balance > 0 ? w.balance : 0), 0);
  const distribution = activeWallets.map((w, idx) => ({
    id: w.id,
    name: w.name,
    balance: w.balance,
    percent:
      positiveSum > 0 && w.balance > 0
        ? Math.round((w.balance / positiveSum) * 1000) / 10
        : 0,
    color: SEGMENT_COLORS[idx % SEGMENT_COLORS.length]!,
  }));

  return (
    <section className="space-y-5">
      {/* Top Net Worth & Asset Allocation Banner */}
      <div className="rounded-3xl p-5 sm:p-6 surface-card">
        <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-5 items-center">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Tổng tài sản hiện tại
            </p>
            <p className="text-3xl sm:text-4xl font-bold tracking-tight tabular-nums break-all">
              {formatVnd(totalAssets, hideAmounts)}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
              <span style={{ color: 'var(--text-secondary)' }}>
                {activeWallets.length} ví đang dùng
                {archivedCount > 0 ? ` · ${archivedCount} ví lưu trữ` : ''}
              </span>
              {allWallets.length > 0 && (
                <>
                  <span style={{ color: 'var(--text-secondary)' }}>·</span>
                  <span
                    className="font-semibold px-2.5 py-0.5 rounded-full"
                    style={{
                      backgroundColor:
                        totalChange > 0
                          ? 'var(--income-soft)'
                          : totalChange < 0
                            ? 'var(--expense-soft)'
                            : 'var(--bg-elevated)',
                      color:
                        totalChange > 0
                          ? 'var(--income)'
                          : totalChange < 0
                            ? 'var(--expense)'
                            : 'var(--text-secondary)',
                    }}
                  >
                    {totalChange > 0 && !hideAmounts ? '+' : ''}
                    {formatVnd(totalChange, hideAmounts)} so với ban đầu
                  </span>
                </>
              )}
              {debtSummary.openCount > 0 && (
                <>
                  <span style={{ color: 'var(--text-secondary)' }}>·</span>
                  <span style={{ color: 'var(--text-secondary)' }}>
                    Thực có sau vay nợ:{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>
                      {formatVnd(netWorthAfterDebts, hideAmounts)}
                    </strong>
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Asset Allocation Bar */}
          <div
            className="rounded-2xl p-4 space-y-3"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">Phân bổ tài sản theo ví</span>
              {archivedCount > 0 && (
                <label
                  className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => setShowArchived(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[var(--accent)] cursor-pointer"
                  />
                  <span>Hiện ví lưu trữ ({archivedCount})</span>
                </label>
              )}
            </div>

            <div
              className="h-3 w-full rounded-full overflow-hidden flex gap-0.5"
              style={{ backgroundColor: 'var(--bg-card)' }}
              aria-label="Thanh phân bổ tỷ trọng các ví"
            >
              {positiveSum > 0 ? (
                distribution
                  .filter((d) => d.percent > 0)
                  .map((d) => (
                    <div
                      key={d.id}
                      style={{ width: `${d.percent}%`, backgroundColor: d.color }}
                      title={`${d.name}: ${hideAmounts ? '••%' : `${d.percent}%`}`}
                    />
                  ))
              ) : (
                <div className="w-full h-full" style={{ backgroundColor: 'var(--border-subtle)' }} />
              )}
            </div>

            {distribution.length > 0 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                {distribution.map((d) => (
                  <span key={d.id} className="inline-flex items-center gap-1.5 tabular-nums">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: d.color }}
                      aria-hidden="true"
                    />
                    <span className="font-medium">{d.name}</span>
                    <span style={{ color: 'var(--text-secondary)' }}>
                      {hideAmounts ? '••%' : `${d.percent}%`}
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Wallets Grid */}
      {visibleWallets.length === 0 ? (
        <div
          className="rounded-3xl border border-dashed py-12 px-6 text-center space-y-2 surface-card"
        >
          <h3 className="text-base font-semibold">Chưa có ví đang hoạt động</h3>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Dùng lệnh <code className="font-mono">/wallet add</code> trên Telegram để thêm ví tiền mặt hoặc ngân hàng.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleWallets.map((w) => {
            const isDefault = wallets?.defaultWalletId === w.id;
            const typeMeta = WALLET_TYPE_META[w.type] ?? WALLET_TYPE_META.OTHER;
            const TypeIcon = typeMeta.icon;
            const delta = w.balance - w.openingBalance;
            const sharePct =
              positiveSum > 0 && w.balance > 0
                ? Math.round((w.balance / positiveSum) * 1000) / 10
                : 0;

            if (isDefault && !w.isArchived) {
              return (
                <article
                  key={w.id}
                  className="relative overflow-hidden rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5"
                  style={{
                    background: 'var(--hero-wallet-bg)',
                    color: 'var(--hero-wallet-text)',
                  }}
                >
                  <div
                    className="pointer-events-none absolute -right-10 -top-10 w-40 h-40 rounded-full border-2 border-white/20"
                    aria-hidden="true"
                  />
                  <div
                    className="pointer-events-none absolute -right-4 -top-4 w-24 h-24 rounded-full border-2 border-white/15"
                    aria-hidden="true"
                  />

                  <div className="relative flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                        <TypeIcon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-base truncate">{w.name}</h3>
                        <p className="text-xs" style={{ color: 'var(--hero-wallet-muted)' }}>
                          {WALLET_TYPE_LABELS[w.type] ?? w.type}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/20 shrink-0">
                      <Star className="w-3 h-3" />
                      Ví chính
                    </span>
                  </div>

                  <div className="relative space-y-1">
                    <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums break-all">
                      {formatVnd(w.balance, hideAmounts)}
                    </p>
                    <p className="text-xs tabular-nums" style={{ color: 'var(--hero-wallet-muted)' }}>
                      Chiếm {hideAmounts ? '••%' : `${sharePct}%`} tài sản · Mở {formatDateVi(w.openedOn)}
                    </p>
                  </div>

                  <div className="relative flex items-center justify-between gap-2 pt-3 border-t border-white/20 text-xs">
                    <span className="tabular-nums" style={{ color: 'var(--hero-wallet-muted)' }}>
                      Ban đầu: {formatVnd(w.openingBalance, hideAmounts)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectWallet(w.id)}
                      className="inline-flex items-center gap-1 font-semibold cursor-pointer hover:underline"
                    >
                      Xem giao dịch
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              );
            }

            return (
              <article
                key={w.id}
                className="rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5 surface-card"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: typeMeta.color }}
                      aria-hidden="true"
                    >
                      <TypeIcon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-base truncate">{w.name}</h3>
                      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {WALLET_TYPE_LABELS[w.type] ?? w.type}
                      </p>
                    </div>
                  </div>
                  <span
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {w.isArchived ? 'Đã lưu trữ' : hideAmounts ? '••%' : `${sharePct}%`}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <p
                    className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums break-all"
                    style={{ color: w.balance < 0 ? 'var(--expense)' : 'var(--text-primary)' }}
                  >
                    {formatVnd(w.balance, hideAmounts)}
                  </p>

                  <div
                    className="h-1.5 w-full rounded-full overflow-hidden"
                    style={{ backgroundColor: 'var(--bg-elevated)' }}
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.min(100, Math.max(0, sharePct))}%`,
                        backgroundColor: typeMeta.color,
                      }}
                    />
                  </div>

                  <p className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    {delta === 0
                      ? `Không đổi so với ban đầu (${formatVnd(w.openingBalance, hideAmounts)})`
                      : `${delta > 0 && !hideAmounts ? '+' : ''}${formatVnd(delta, hideAmounts)} so với ban đầu`}
                  </p>
                </div>

                <div
                  className="flex items-center justify-between gap-2 pt-3 border-t text-xs"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <span className="tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                    Mở {formatDateVi(w.openedOn)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectWallet(w.id)}
                    className="inline-flex items-center gap-1 font-semibold cursor-pointer hover:underline"
                    style={{ color: 'var(--accent)' }}
                  >
                    Xem giao dịch
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Debts & Lending Section */}
      <div
        ref={debtsSectionRef}
        id="debts-section"
        className="rounded-3xl p-5 sm:p-6 space-y-5 surface-card scroll-mt-24"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold tracking-tight">Sổ nợ & Cho vay</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Theo dõi các khoản cho vay, ứng trước và đi vay từ sổ Telegram.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Status segmented filter */}
            <div
              className="inline-flex items-center p-1 rounded-xl border text-xs font-semibold"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              role="group"
              aria-label="Lọc trạng thái khoản vay nợ"
            >
              {(
                [
                  { id: 'OPEN', label: `Đang mở (${debtSummary.openCount})` },
                  { id: 'SETTLED', label: `Đã tất toán (${settledDebtCount})` },
                  { id: 'ALL', label: 'Tất cả' },
                ] as const
              ).map((opt) => {
                const active = debtStatusFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDebtStatusFilter(opt.id)}
                    className="px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors"
                    style={
                      active
                        ? { backgroundColor: 'var(--bg-card)', color: 'var(--accent)' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Direction segmented filter */}
            <div
              className="inline-flex items-center p-1 rounded-xl border text-xs font-semibold"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              role="group"
              aria-label="Lọc loại cho vay hoặc đi vay"
            >
              {(
                [
                  { id: 'ALL', label: 'Tất cả' },
                  { id: 'LENT', label: 'Cho vay' },
                  { id: 'BORROWED', label: 'Đi vay' },
                ] as const
              ).map((opt) => {
                const active = debtDirectionFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setDebtDirectionFilter(opt.id)}
                    className="px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors"
                    style={
                      active
                        ? { backgroundColor: 'var(--bg-card)', color: 'var(--accent)' }
                        : { color: 'var(--text-secondary)' }
                    }
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 3 Pastel Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div
            className="rounded-2xl p-4 flex items-center gap-3.5"
            style={{ backgroundColor: 'var(--kpi-mint-bg)' }}
          >
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: 'var(--kpi-mint-icon)' }}
              aria-hidden="true"
            >
              <ArrowUpRight className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Đang cho vay
              </p>
              <p className="text-lg font-bold tracking-tight tabular-nums truncate">
                {formatVnd(debtSummary.totalLent, hideAmounts)}
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {debtSummary.lentCount} khoản chưa thu
              </p>
            </div>
          </div>

          <div
            className="rounded-2xl p-4 flex items-center gap-3.5"
            style={{ backgroundColor: 'var(--kpi-coral-bg)' }}
          >
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: 'var(--kpi-coral-icon)' }}
              aria-hidden="true"
            >
              <ArrowDownLeft className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Đang đi vay
              </p>
              <p className="text-lg font-bold tracking-tight tabular-nums truncate">
                {formatVnd(debtSummary.totalBorrowed, hideAmounts)}
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {debtSummary.borrowedCount} khoản chưa trả
              </p>
            </div>
          </div>

          <div
            className="rounded-2xl p-4 flex items-center gap-3.5"
            style={{ backgroundColor: 'var(--kpi-amber-bg)' }}
          >
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: 'var(--kpi-amber-icon)' }}
              aria-hidden="true"
            >
              <Scale className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Cân đối vay nợ
              </p>
              <p className="text-lg font-bold tracking-tight tabular-nums truncate">
                {debtSummary.net > 0 && !hideAmounts ? '+' : ''}
                {formatVnd(debtSummary.net, hideAmounts)}
              </p>
              <p
                className="text-[11px]"
                style={{
                  color: debtSummary.overdueCount > 0 ? 'var(--expense)' : 'var(--text-secondary)',
                }}
              >
                {debtSummary.overdueCount > 0
                  ? `${debtSummary.overdueCount} khoản quá hạn`
                  : 'Cho vay − Đi vay'}
              </p>
            </div>
          </div>
        </div>

        {/* Debts List */}
        {debtsLoading && !debts ? (
          <div className="py-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
            Đang tải danh sách vay nợ...
          </div>
        ) : filteredDebts.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed py-10 px-5 text-center space-y-1.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <p className="text-sm font-semibold">
              {debtStatusFilter === 'OPEN'
                ? 'Không có khoản vay nợ đang mở'
                : debtStatusFilter === 'SETTLED'
                  ? 'Chưa có khoản vay nợ đã tất toán'
                  : 'Chưa có khoản vay nợ nào'}
            </p>
            <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
              Dùng lệnh <code className="font-mono">/debt</code> trên Telegram để ghi nhận khoản cho vay, ứng trước hoặc đi vay.
            </p>
          </div>
        ) : (
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {filteredDebts.map((debt) => {
              const isLent = debt.direction === 'LENT';
              const isSettled = debt.status === 'SETTLED';
              const isOverdue = !isSettled && Boolean(debt.dueDate && debt.dueDate < effectiveToday);
              const isDueToday =
                !isSettled && Boolean(debt.dueDate && debt.dueDate === effectiveToday);

              const accentColor = isSettled
                ? 'var(--text-secondary)'
                : isLent
                  ? 'var(--income)'
                  : 'var(--expense)';
              const softBg = isSettled
                ? 'var(--bg-elevated)'
                : isLent
                  ? 'var(--income-soft)'
                  : 'var(--expense-soft)';

              const createdDateText = formatIsoDateVi(debt.createdAt, effectiveTimezone);
              const settledDateText = debt.settledAt
                ? formatIsoDateVi(debt.settledAt, effectiveTimezone)
                : '';

              return (
                <div
                  key={debt.id}
                  className={`py-3.5 first:pt-1 last:pb-1 flex items-start sm:items-center gap-3.5 ${
                    isSettled ? 'opacity-75' : ''
                  }`}
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 mt-0.5 sm:mt-0"
                    style={{ backgroundColor: softBg, color: accentColor }}
                    aria-hidden="true"
                  >
                    {isSettled ? (
                      <CheckCircle2 className="w-4.5 h-4.5" />
                    ) : isLent ? (
                      <ArrowUpRight className="w-4.5 h-4.5" />
                    ) : (
                      <ArrowDownLeft className="w-4.5 h-4.5" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-semibold text-sm truncate">{debt.person}</p>
                      <span
                        className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: isLent ? 'var(--income-soft)' : 'var(--expense-soft)',
                          color: isLent ? 'var(--income)' : 'var(--expense)',
                        }}
                      >
                        {isLent ? 'Cho vay' : 'Đi vay'}
                      </span>
                      {isSettled ? (
                        <span
                          className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          Đã tất toán
                        </span>
                      ) : isOverdue ? (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: 'var(--expense-soft)',
                            color: 'var(--expense)',
                          }}
                        >
                          <Clock className="w-3 h-3" />
                          Quá hạn
                        </span>
                      ) : isDueToday ? (
                        <span
                          className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full"
                          style={{
                            backgroundColor: 'var(--warning-soft)',
                            color: 'var(--warning)',
                          }}
                        >
                          <Clock className="w-3 h-3" />
                          Đến hạn hôm nay
                        </span>
                      ) : null}
                    </div>

                    <p className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                      {[
                        debt.note || null,
                        debt.walletName,
                        `Tạo ${createdDateText}`,
                        debt.dueDate ? `Hạn ${formatDateVi(debt.dueDate)}` : null,
                        isSettled && settledDateText ? `Tất toán ${settledDateText}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className="text-sm sm:text-base font-bold tabular-nums"
                      style={{ color: accentColor }}
                    >
                      {formatVnd(debt.amount, hideAmounts)}
                    </p>
                    <p className="text-[11px] font-mono" style={{ color: 'var(--text-secondary)' }}>
                      #{debt.id.slice(0, 6)}
                    </p>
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
