import { useEffect } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import {
  formatDateVi,
  formatSignedAmount,
  formatTimestampVi,
  TX_TYPE_LABELS,
} from '../format';
import type { TransactionItem } from '../types';

interface TransactionDrawerProps {
  transaction: TransactionItem | null;
  hideAmounts: boolean;
  onClose: () => void;
}

export function TransactionDrawer({
  transaction,
  hideAmounts,
  onClose,
}: TransactionDrawerProps) {
  useEffect(() => {
    if (!transaction) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [transaction, onClose]);

  if (!transaction) return null;

  const amountColor =
    transaction.type === 'INCOME'
      ? 'var(--income)'
      : transaction.type === 'EXPENSE'
        ? 'var(--expense)'
        : 'var(--transfer)';

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/30"
      role="dialog"
      aria-modal="true"
      aria-label="Chi tiết giao dịch"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full border-l p-5 flex flex-col justify-between overflow-y-auto"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-subtle)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-3 pb-3 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
            <h3 className="text-base font-semibold">Chi tiết giao dịch</h3>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng chi tiết"
              className="min-w-9 min-h-9 rounded-lg border flex items-center justify-center cursor-pointer"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded border" style={{ borderColor: 'var(--border-subtle)', color: amountColor }}>
              {transaction.type === 'TRANSFER' && <ArrowLeftRight className="w-3.5 h-3.5" />}
              <span>{TX_TYPE_LABELS[transaction.type]}</span>
            </div>
            <p className="text-2xl font-semibold tabular-nums pt-1" style={{ color: amountColor }}>
              {formatSignedAmount(transaction.type, transaction.amount, hideAmounts)}
            </p>
          </div>

          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4 py-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <dt style={{ color: 'var(--text-secondary)' }}>Ngày giao dịch</dt>
              <dd className="font-medium tabular-nums">{formatDateVi(transaction.date)}</dd>
            </div>

            {transaction.type === 'TRANSFER' ? (
              <>
                <div className="flex justify-between gap-4 py-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <dt style={{ color: 'var(--text-secondary)' }}>Ví nguồn</dt>
                  <dd className="font-medium">{transaction.walletName || '—'}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <dt style={{ color: 'var(--text-secondary)' }}>Ví đích</dt>
                  <dd className="font-medium">{transaction.toWalletName || '—'}</dd>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between gap-4 py-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <dt style={{ color: 'var(--text-secondary)' }}>Danh mục</dt>
                  <dd className="font-medium">{transaction.categoryName || '—'}</dd>
                </div>
                <div className="flex justify-between gap-4 py-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
                  <dt style={{ color: 'var(--text-secondary)' }}>Ví</dt>
                  <dd className="font-medium">{transaction.walletName || '—'}</dd>
                </div>
              </>
            )}

            <div className="flex justify-between gap-4 py-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <dt style={{ color: 'var(--text-secondary)' }}>Ghi chú</dt>
              <dd className="font-medium text-right break-words max-w-[65%]">
                {transaction.note || 'Không có ghi chú'}
              </dd>
            </div>

            <div className="flex justify-between gap-4 py-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <dt style={{ color: 'var(--text-secondary)' }}>Mã giao dịch</dt>
              <dd className="font-mono text-xs">{transaction.id.slice(0, 8)}</dd>
            </div>

            <div className="flex justify-between gap-4 py-2 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
              <dt style={{ color: 'var(--text-secondary)' }}>Phiên bản (revision)</dt>
              <dd className="tabular-nums">{transaction.revision}</dd>
            </div>

            <div className="flex justify-between gap-4 py-2">
              <dt style={{ color: 'var(--text-secondary)' }}>Tạo lúc</dt>
              <dd className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                {formatTimestampVi(transaction.createdAt)}
              </dd>
            </div>
          </dl>
        </div>

        <p className="text-xs pt-4 border-t" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
          Chế độ chỉ đọc. Để chỉnh sửa hoặc xóa giao dịch, dùng lệnh /edit hoặc /delete trên Telegram.
        </p>
      </div>
    </div>
  );
}
