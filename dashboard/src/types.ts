export type TransactionType = 'INCOME' | 'EXPENSE' | 'TRANSFER';
export type WalletType = 'CASH' | 'BANK' | 'EWALLET' | 'OTHER';
export type CategoryType = 'INCOME' | 'EXPENSE';
export type DebtDirection = 'LENT' | 'BORROWED';
export type DebtStatus = 'OPEN' | 'SETTLED';
export type BudgetUiStatus = 'within' | 'warning' | 'reached' | 'exceeded';

export interface SessionData {
  ok: true;
  authenticated: true;
  email: string;
  mode: 'read-only';
  dbBound: boolean;
  schemaVersion: number | null;
}

export interface TransactionItem {
  id: string;
  date: string;
  type: TransactionType;
  amount: number;
  walletId: string;
  walletName: string;
  toWalletId: string;
  toWalletName: string;
  categoryId: string;
  categoryName: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface BudgetItem {
  id: string;
  month: string;
  categoryId: string;
  categoryName: string;
  amount: number;
  spent: number;
  remaining: number;
  percentUsed: number;
  status: 'WITHIN' | 'REACHED' | 'EXCEEDED';
  uiStatus: BudgetUiStatus;
}

export interface WalletItem {
  id: string;
  name: string;
  type: WalletType;
  openingBalance: number;
  openedOn: string;
  isArchived: boolean;
  balance: number;
}

export interface CategoryItem {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  sortOrder: number;
  isArchived: boolean;
}

export interface DebtItem {
  id: string;
  direction: DebtDirection;
  person: string;
  amount: number;
  walletId: string;
  walletName: string;
  note: string;
  dueDate: string;
  status: DebtStatus;
  settledAt: string;
  settledTxId: string;
  createdAt: string;
  updatedAt: string;
}

export interface DebtsSummary {
  totalLent: number;
  totalBorrowed: number;
  net: number;
  openCount: number;
  lentCount: number;
  borrowedCount: number;
  overdueCount: number;
}

export interface TrendPoint {
  month: string;
  income: number;
  expense: number;
  net: number;
  hasData: boolean;
}

export interface DailyTrendPoint {
  date: string;
  income: number;
  expense: number;
  net: number;
  count: number;
}

export interface CategoryExpense {
  categoryId: string;
  categoryName: string;
  total: number;
  percent: number;
}

export type PreviousMonthComparison =
  | { kind: 'no_data' }
  | { kind: 'percent'; previousNet: number; deltaVnd: number; deltaPercent: number }
  | { kind: 'vnd'; previousNet: number; deltaVnd: number };

export interface OverviewData {
  ok: true;
  month: string;
  currentMonth: string;
  today: string;
  timezone: string;
  updatedAt: string;
  totalAssets: number;
  wallets: WalletsData;
  archivedBalanceDiff: number;
  summary: {
    totalIncome: number;
    totalExpense: number;
    net: number;
    count: number;
    transferCount: number;
  };
  previousMonthComparison: PreviousMonthComparison;
  trend: TrendPoint[];
  dailyTrend: DailyTrendPoint[];
  expenseByCategory: CategoryExpense[];
  budgets: BudgetItem[];
  recentTransactions: TransactionItem[];
  debts: {
    summary: DebtsSummary;
    openItems: DebtItem[];
  };
}

export interface TransactionsPageData {
  ok: true;
  items: TransactionItem[];
  limit: number;
  nextCursor: number | null;
  prevCursor: number | null;
  summary: {
    totalIncome: number;
    totalExpense: number;
    net: number;
    count: number;
  };
}

export interface WalletsData {
  ok: true;
  totalAssets: number;
  defaultWalletId: string | null;
  items: WalletItem[];
}

export interface CategoriesData {
  ok: true;
  items: CategoryItem[];
}

export interface DebtsData {
  ok: true;
  today: string;
  timezone: string;
  wallets: WalletsData;
  summary: DebtsSummary;
  items: DebtItem[];
}

export interface BudgetsData {
  ok: true;
  month: string;
  currentMonth: string;
  items: BudgetItem[];
}

export interface PeriodSummaryData {
  totalIncome: number;
  totalExpense: number;
  net: number;
  count: number;
  transferCount: number;
}

export interface ComparisonCategoryItem {
  categoryId: string;
  categoryName: string;
  amountA: number;
  amountB: number;
  delta: number;
  deltaPercent: number | null;
}

export interface ComparisonData {
  ok: true;
  monthA: string;
  monthB: string;
  summaryA: PeriodSummaryData;
  summaryB: PeriodSummaryData;
  deltas: {
    incomeDelta: number;
    incomeDeltaPercent: number | null;
    expenseDelta: number;
    expenseDeltaPercent: number | null;
    netDelta: number;
    netDeltaPercent: number | null;
  };
  expenseByCategory: ComparisonCategoryItem[];
}
