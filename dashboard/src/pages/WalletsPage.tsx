import { useState } from 'react';
import { ArrowRight, Banknote, Landmark, Smartphone, Star, Wallet } from 'lucide-react';
import { formatDateVi, formatVnd, WALLET_TYPE_LABELS } from '../format';
import type { WalletsData, WalletType } from '../types';

interface WalletsPageProps {
  wallets: WalletsData | null;
  hideAmounts: boolean;
  onSelectWallet: (walletId: string) => void;
}

const WALLET_TYPE_META: Record<WalletType, { icon: typeof Wallet; color: string }> = {
  BANK: { icon: Landmark, color: '#2563eb' },
  CASH: { icon: Banknote, color: '#fb7155' },
  EWALLET: { icon: Smartphone, color: '#10b981' },
  OTHER: { icon: Wallet, color: '#f5b942' },
};

const SEGMENT_COLORS = ['#2563eb', '#fb7155', '#10b981', '#f5b942', '#8b5cf6', '#06b6d4'];

export function WalletsPage({ wallets, hideAmounts, onSelectWallet }: WalletsPageProps) {
  const [showArchived, setShowArchived] = useState(false);

  const allWallets = wallets?.items ?? [];
  const activeWallets = allWallets.filter((w) => !w.isArchived);
  const archivedCount = allWallets.length - activeWallets.length;
  const visibleWallets = allWallets.filter((w) => !w.isArchived || showArchived);

  const totalAssets = wallets?.totalAssets ?? 0;
  const totalOpening = allWallets.reduce((sum, w) => sum + w.openingBalance, 0);
  const totalChange = totalAssets - totalOpening;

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
    </section>
  );
}
