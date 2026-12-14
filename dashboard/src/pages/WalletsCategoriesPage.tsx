import { useState } from 'react';
import { Tag } from 'lucide-react';
import { formatDateVi, formatVnd, WALLET_TYPE_LABELS } from '../format';
import type { CategoriesData, WalletsData } from '../types';

interface WalletsCategoriesPageProps {
  wallets: WalletsData | null;
  categories: CategoriesData | null;
  hideAmounts: boolean;
}

export function WalletsCategoriesPage({
  wallets,
  categories,
  hideAmounts,
}: WalletsCategoriesPageProps) {
  const [showArchivedWallets, setShowArchivedWallets] = useState(false);

  const allWallets = wallets?.items ?? [];
  const archivedCount = allWallets.filter((w) => w.isArchived).length;
  const visibleWallets = allWallets.filter((w) => !w.isArchived || showArchivedWallets);

  const incomeCategories = (categories?.items ?? []).filter((c) => c.type === 'INCOME');
  const expenseCategories = (categories?.items ?? []).filter((c) => c.type === 'EXPENSE');

  return (
    <div className="space-y-8">
      {/* Wallets Card Grid (matching finance-tracker #wallets-view) */}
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
                checked={showArchivedWallets}
                onChange={(e) => setShowArchivedWallets(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
              />
              <span>Hiện ví đã lưu trữ ({archivedCount})</span>
            </label>
          )}
        </div>

        {visibleWallets.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed py-10 px-6 text-center text-sm"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            Chưa có ví nào đang hoạt động.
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

                  <p className="text-xs tabular-nums pt-3 border-t" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                    Mở ngày {formatDateVi(w.openedOn)} · Ban đầu {formatVnd(w.openingBalance, hideAmounts)}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Categories Card Grids (matching finance-tracker #categories-view) */}
      <section className="space-y-6">
        <div className="space-y-3">
          <h3
            className="text-xs font-bold uppercase tracking-wider"
            style={{ color: 'var(--expense)' }}
          >
            Chi tiêu ({expenseCategories.length})
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {expenseCategories.map((c) => (
              <article
                key={c.id}
                className="rounded-2xl border p-4 flex items-center gap-3"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div
                  className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: c.color && /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : 'var(--border-subtle)',
                    color: 'var(--expense)',
                  }}
                  aria-hidden="true"
                >
                  <Tag className="w-4 h-4" />
                </div>
                <span className="font-semibold text-sm truncate">{c.name}</span>
              </article>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <h3
            className="text-xs font-bold uppercase tracking-wider"
            style={{ color: 'var(--income)' }}
          >
            Thu nhập ({incomeCategories.length})
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {incomeCategories.map((c) => (
              <article
                key={c.id}
                className="rounded-2xl border p-4 flex items-center gap-3"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div
                  className="w-9 h-9 rounded-xl border flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: c.color && /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : 'var(--border-subtle)',
                    color: 'var(--income)',
                  }}
                  aria-hidden="true"
                >
                  <Tag className="w-4 h-4" />
                </div>
                <span className="font-semibold text-sm truncate">{c.name}</span>
              </article>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
