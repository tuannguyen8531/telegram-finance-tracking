import { useState } from 'react';
import { formatDateVi, formatVnd, WALLET_TYPE_LABELS } from '../format';
import type { WalletsData } from '../types';

interface WalletsPageProps {
  wallets: WalletsData | null;
  hideAmounts: boolean;
}

export function WalletsPage({ wallets, hideAmounts }: WalletsPageProps) {
  const [showArchived, setShowArchived] = useState(false);

  const allWallets = wallets?.items ?? [];
  const archivedCount = allWallets.filter((w) => w.isArchived).length;
  const visibleWallets = allWallets.filter((w) => !w.isArchived || showArchived);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Các ví của bạn</h2>
          <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
            Tổng tài sản hiện tại:{' '}
            <strong style={{ color: 'var(--text-primary)' }}>
              {formatVnd(wallets?.totalAssets ?? 0, hideAmounts)}
            </strong>
          </p>
        </div>

        {archivedCount > 0 && (
          <label
            className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
            />
            <span>Hiện ví đã lưu trữ ({archivedCount})</span>
          </label>
        )}
      </div>

      {visibleWallets.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed py-12 px-6 text-center space-y-2"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="text-base font-semibold">Chưa có ví đang hoạt động</h3>
          <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Dùng lệnh <code className="font-mono">/wallet add</code> trên Telegram để thêm ví tiền mặt hoặc ngân hàng.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {visibleWallets.map((w) => {
            const isDefault = wallets?.defaultWalletId === w.id;
            return (
              <article
                key={w.id}
                className="rounded-2xl border p-5 flex flex-col justify-between gap-4"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-base truncate">{w.name}</h3>
                    <span
                      className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border shrink-0"
                      style={{
                        backgroundColor: isDefault ? 'var(--accent-subtle)' : 'var(--bg-elevated)',
                        borderColor: isDefault ? 'var(--accent-border)' : 'var(--border-subtle)',
                        color: isDefault ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {w.isArchived ? 'Đã lưu trữ' : isDefault ? 'Mặc định' : 'Đang dùng'}
                    </span>
                  </div>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {WALLET_TYPE_LABELS[w.type] ?? w.type}
                  </p>
                </div>

                <p
                  className="text-2xl font-bold tracking-tight tabular-nums break-all"
                  style={{ color: w.balance < 0 ? 'var(--expense)' : 'var(--text-primary)' }}
                >
                  {formatVnd(w.balance, hideAmounts)}
                </p>

                <p
                  className="text-xs tabular-nums pt-3 border-t"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  Mở ngày {formatDateVi(w.openedOn)} · Ban đầu {formatVnd(w.openingBalance, hideAmounts)}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
