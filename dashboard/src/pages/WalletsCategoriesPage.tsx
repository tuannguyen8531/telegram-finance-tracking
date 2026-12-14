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
  const activeWallets = (wallets?.items ?? []).filter((w) => !w.isArchived);
  const archivedWallets = (wallets?.items ?? []).filter((w) => w.isArchived);
  const incomeCategories = (categories?.items ?? []).filter((c) => c.type === 'INCOME');
  const expenseCategories = (categories?.items ?? []).filter((c) => c.type === 'EXPENSE');

  return (
    <div className="space-y-4">
      {/* Wallets section */}
      <section
        className="rounded-xl border p-4 md:p-5 space-y-4"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold">Số dư các ví</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              Tính theo số dư ban đầu cộng toàn bộ thu, chi và chuyển ví
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Tổng tài sản hiện tại
            </p>
            <p className="text-xl font-semibold tabular-nums">
              {formatVnd(wallets?.totalAssets ?? 0, hideAmounts)}
            </p>
          </div>
        </div>

        {activeWallets.length === 0 ? (
          <p className="text-sm py-4" style={{ color: 'var(--text-secondary)' }}>
            Chưa có ví nào đang hoạt động.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {activeWallets.map((w) => (
              <div
                key={w.id}
                className="rounded-lg border p-4 space-y-2"
                style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-page)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold truncate">{w.name}</span>
                  <span
                    className="text-xs px-2 py-0.5 rounded border shrink-0"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    {WALLET_TYPE_LABELS[w.type]}
                    {wallets?.defaultWalletId === w.id ? ' · Mặc định' : ''}
                  </span>
                </div>
                <p
                  className="text-xl font-semibold tabular-nums"
                  style={{ color: w.balance < 0 ? 'var(--expense)' : 'var(--text-primary)' }}
                >
                  {formatVnd(w.balance, hideAmounts)}
                </p>
                <p className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                  Mở ngày {formatDateVi(w.openedOn)} · Ban đầu {formatVnd(w.openingBalance, hideAmounts)}
                </p>
              </div>
            ))}
          </div>
        )}

        {archivedWallets.length > 0 && (
          <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
            <h4 className="text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
              Ví đã lưu trữ
            </h4>
            <div className="divide-y text-sm" style={{ borderColor: 'var(--border-subtle)' }}>
              {archivedWallets.map((w) => (
                <div key={w.id} className="py-2 flex items-center justify-between gap-2">
                  <span style={{ color: 'var(--text-secondary)' }}>
                    {w.name} ({WALLET_TYPE_LABELS[w.type]})
                  </span>
                  <span className="tabular-nums font-medium">{formatVnd(w.balance, hideAmounts)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Categories section */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section
          className="rounded-xl border p-4 md:p-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="text-base font-semibold mb-3" style={{ color: 'var(--expense)' }}>
            Danh mục chi tiêu ({expenseCategories.length})
          </h3>
          <ul className="divide-y text-sm" style={{ borderColor: 'var(--border-subtle)' }}>
            {expenseCategories.map((c) => (
              <li key={c.id} className="py-2 flex items-center justify-between">
                <span>{c.name}</span>
              </li>
            ))}
          </ul>
        </section>

        <section
          className="rounded-xl border p-4 md:p-5"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="text-base font-semibold mb-3" style={{ color: 'var(--income)' }}>
            Danh mục thu nhập ({incomeCategories.length})
          </h3>
          <ul className="divide-y text-sm" style={{ borderColor: 'var(--border-subtle)' }}>
            {incomeCategories.map((c) => (
              <li key={c.id} className="py-2 flex items-center justify-between">
                <span>{c.name}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
