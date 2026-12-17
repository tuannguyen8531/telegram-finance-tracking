export type WalletType = 'CASH' | 'BANK' | 'EWALLET' | 'OTHER';
export type CategoryType = 'INCOME' | 'EXPENSE';
export type TransactionType = 'INCOME' | 'EXPENSE' | 'TRANSFER';
export type BudgetStatus = 'WITHIN' | 'REACHED' | 'EXCEEDED';

export interface Wallet {
  id: string;
  name: string;
  type: WalletType;
  openingBalance: number;
  openedOn: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WalletWithBalance extends Wallet {
  balance: number;
}

export interface Category {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  sortOrder: number;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Transaction {
  id: string;
  date: string;
  type: TransactionType;
  amount: number;
  walletId: string;
  toWalletId: string;
  categoryId: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string;
  revision: number;
}

export interface TransactionDetail extends Transaction {
  walletName: string;
  toWalletName: string;
  categoryName: string;
}

export interface Budget {
  id: string;
  month: string;
  categoryId: string;
  amount: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string;
  revision: number;
}

export interface BudgetWithUsage extends Budget {
  categoryName: string;
  spent: number;
  remaining: number;
  percentUsed: number;
  status: BudgetStatus;
}

export interface Setting {
  key: string;
  value: string;
}

export interface RecurringRule {
  id: string;
  name: string;
  type: TransactionType;
  amount: number;
  walletId: string;
  toWalletId: string;
  categoryId: string;
  dayOfMonth: number;
  note: string;
  isActive: boolean;
  lastRunMonth: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringRuleDetail extends RecurringRule {
  walletName: string;
  toWalletName: string;
  categoryName: string;
}

export interface QuickTemplate {
  id: string;
  name: string;
  type: TransactionType;
  amount: number;
  walletId: string;
  toWalletId: string;
  categoryId: string;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuickTemplateDetail extends QuickTemplate {
  walletName: string;
  toWalletName: string;
  categoryName: string;
}

export type DebtDirection = 'LENT' | 'BORROWED';
export type DebtStatus = 'OPEN' | 'SETTLED';

export interface Debt {
  id: string;
  direction: DebtDirection;
  person: string;
  amount: number;
  walletId: string;
  note: string;
  dueDate: string;
  status: DebtStatus;
  settledAt: string;
  settledTxId: string;
  createdAt: string;
  updatedAt: string;
}

export interface DebtDetail extends Debt {
  walletName: string;
}

export interface ParsedTransactionDraft {
  type: TransactionType;
  amount: number;
  date: string;
  walletId: string;
  walletName: string;
  toWalletId: string;
  toWalletName: string;
  categoryId: string;
  categoryName: string;
  note: string;
  source: 'ai' | 'fallback';
  requestId?: string;
}

export interface PendingBatchTransactions {
  drafts: Array<ParsedTransactionDraft & { requestId: string }>;
  previewMessageId?: number;
}

export interface WorkerSecrets {
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_ALLOWED_USER_ID?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
}

export type AppEnv = Omit<Env, 'AI_CONTEXT_ENABLED'> & WorkerSecrets & {
  AI_CONTEXT_ENABLED?: string;
};
