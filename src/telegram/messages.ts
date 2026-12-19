import { BUDGET_CONFIG, isBudgetWarningReached } from '../config';
import type { PeriodSummary } from '../db/transactions';
import type { BudgetWithUsage, DebtDetail, ParsedTransactionDraft, QuickTemplateDetail,
  RecurringRuleDetail, Transaction, TransactionDetail, TransactionType } from '../types';
import { formatDisplayDate, formatDisplayMonth } from '../utils/datetime';
import { formatVnd, transactionTypes as types } from '../utils/format';

export const walletTypes = { CASH: 'Tiền mặt', BANK: 'Bank', EWALLET: 'Ví điện tử', OTHER: 'Khác' };
// Monthly occurrences share the same rule prefix. Keep the month in their lookup code.
export function transactionCode(id: string): string {
  return /^(rec|debt)-/.test(id) ? id : id.slice(0, 8);
}

export function money(type: TransactionType, amount: number): string {
  if (type === 'TRANSFER') return `Chuyển ví: ${formatVnd(amount)}`;
  return (amount === 0 ? '' : type === 'INCOME' ? '+' : '-') + formatVnd(amount);
}

type Entry = Pick<TransactionDetail, 'type' | 'walletName' | 'toWalletName' | 'categoryName' | 'amount'>;

function accounts(t: Entry): string {
  if (t.type === 'TRANSFER') return `Từ ví: ${t.walletName}\nSang ví: ${t.toWalletName}`;
  return `Danh mục: ${t.categoryName}\nVí: ${t.walletName}`;
}

export function transactionList(
  entries: (ParsedTransactionDraft | TransactionDetail)[],
  numbered = false,
  defaultWalletId?: string,
): string {
  let day = '';
  const blocks: string[] = [];
  let currentLines: string[] = [];

  for (let i = 0; i < entries.length; i++) {
    const t = entries[i]!;
    if (day !== t.date) {
      if (currentLines.length) blocks.push(currentLines.join('\n'));
      day = t.date;
      currentLines = [`Ngày ${formatDisplayDate(t.date)}`];
    }
    const note = (t.note ?? '').trim().replace(/\s+/g, ' ');
    const transfer = t.type === 'TRANSFER';
    const amount = transfer ? formatVnd(t.amount) : money(t.type, t.amount);
    const prefix = numbered ? `${i + 1}. ` : '• ';
    const code = 'id' in t ? `${transactionCode(t.id)} | ` : '';
    const showWallet = Boolean(defaultWalletId && t.walletId !== defaultWalletId);
    const desc = transfer
      ? `${note || 'Chuyển ví'} (${t.walletName} → ${t.toWalletName})`
      : note && note !== t.categoryName
        ? showWallet
          ? `${note} (${t.categoryName} · ${t.walletName})`
          : `${note} (${t.categoryName})`
        : showWallet
          ? `${t.categoryName} (${t.walletName})`
          : t.categoryName;
    currentLines.push(`${prefix}${code}${amount} | ${desc}`);
  }
  if (currentLines.length) blocks.push(currentLines.join('\n'));
  return blocks.join('\n\n');
}

export function batchTotals(drafts: ParsedTransactionDraft[]): string {
  const lines = [];
  for (const type of ['INCOME', 'EXPENSE', 'TRANSFER'] as const) {
    const sum = drafts.reduce((n, t) => t.type === type ? n + t.amount : n, 0);
    if (sum) lines.push('• ' + (type === 'TRANSFER' ? money(type, sum) : `${types[type]}: ${money(type, sum)}`));
  }
  return lines.join('\n');
}

export function preview(drafts: ParsedTransactionDraft[], defaultWalletId?: string): string {
  const batch = drafts.length > 1;
  const title = batch ? `Xác nhận ${drafts.length} giao dịch` : 'Xác nhận giao dịch';
  const hint = batch ? 'dòng 1 đổi thành 55k' : '55k hoặc hôm qua';
  const walletLine = !batch && drafts[0] && drafts[0].type !== 'TRANSFER' ? `\n• Ví: ${drafts[0].walletName}` : '';
  const totals = batch ? `\n\n${batchTotals(drafts)}` : '';
  return `${title}\n\n${transactionList(drafts, batch, batch ? defaultWalletId : undefined)}${walletLine}${totals}\n\nTrả lời tin nhắn này để sửa, ví dụ: ${hint}.`;
}

export function templateText(t: QuickTemplateDetail | RecurringRuleDetail): string {
  const lines = [`• ${t.name}: ${money(t.type, t.amount)}`, accounts(t)];
  if ('dayOfMonth' in t) {
    lines.push(`Ngày ${t.dayOfMonth} hằng tháng. ${t.isActive ? 'Đang bật' : 'Tạm dừng'}.`);
    if (t.lastRunMonth) lines.push(`Lần cuối: ${formatDisplayMonth(t.lastRunMonth)}`);
  }
  lines.push(`Mã: ${t.id.slice(0, 8)}`);
  return lines.join('\n');
}

export function settlement(debt: DebtDetail, tx: Transaction | null): string {
  const action = debt.direction === 'LENT' ? 'Đã thu hồi khoản cho vay từ' : 'Đã trả nợ cho';
  if (!tx) {
    return `${action} ${debt.person}\n\nSố tiền: ${formatVnd(debt.amount)}\nĐã đánh dấu hoàn tất (không tạo giao dịch ví).`;
  }
  return `${action} ${debt.person}\n\n${types[tx.type]}: ${money(tx.type, tx.amount)}\nVí: ${debt.walletName}\nMã giao dịch: ${transactionCode(tx.id)}`;
}

export function summaryText(title: string, s: PeriodSummary, comparison = ''): string {
  const lines = [
    `Tổng kết ${title}`, '',
    `• Thu nhập: ${money('INCOME', s.totalIncome)}`,
    `• Chi tiêu: ${money('EXPENSE', s.totalExpense)}${comparison}`,
    `• Chênh lệch: ${s.net > 0 ? '+' : ''}${formatVnd(s.net)}`,
    `• Giao dịch thu chi: ${s.count}`,
    `• Chuyển ví: ${s.transferCount}`,
  ];
  for (const type of ['EXPENSE', 'INCOME'] as const) {
    const rows = s.byCategory.filter(item => item.type === type);
    if (!rows.length) continue;
    lines.push('', types[type] + ' theo danh mục');
    for (const item of rows) lines.push(`• ${item.categoryName}: ${money(type, item.total)}`);
  }
  return lines.join('\n');
}

export function warnBudget(b: BudgetWithUsage): boolean {
  return isBudgetWarningReached(b.spent, b.amount);
}

export function budgetText(b: BudgetWithUsage, includeMonth = false): string {
  const status = b.spent > b.amount ? 'Vượt hạn mức' : b.spent === b.amount ? 'Đã đạt hạn mức'
    : warnBudget(b) ? 'Sắp đạt hạn mức' : 'Trong hạn mức';
  const pct = b.spent < b.amount && b.percentUsed === 100 ? 'dưới 100'
    : b.spent > b.amount && b.percentUsed === 100 ? 'trên 100'
    : !warnBudget(b) && b.percentUsed === BUDGET_CONFIG.warningPercent
      ? `dưới ${BUDGET_CONFIG.warningPercent}`
      : b.percentUsed;
  const prefix = includeMonth ? `Ngân sách tháng ${formatDisplayMonth(b.month)}\n` : '';
  return [
    `${prefix}• ${b.categoryName}: ${status} (${pct}%)`,
    `Đã chi: ${formatVnd(b.spent)} / ${formatVnd(b.amount)}`,
    `${b.remaining < 0 ? 'Vượt' : 'Còn lại'}: ${formatVnd(Math.abs(b.remaining))}`,
  ].join('\n');
}

export function debtText(d: DebtDetail): string {
  return [
    `• ${d.direction === 'LENT' ? 'Cho vay' : 'Đi vay'}: ${d.person}`,
    `Số tiền: ${formatVnd(d.amount)}`,
    `Ví: ${d.walletName}`,
    d.dueDate && `Hạn trả: ${formatDisplayDate(d.dueDate)}`,
    d.note && `Ghi chú: ${d.note}`,
    d.status === 'SETTLED' && 'Đã tất toán',
    `Mã: ${d.id.slice(0, 8)}`,
  ].filter(Boolean).join('\n');
}
