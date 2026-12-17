import type {
  BudgetStatus,
  CategoryType,
  DebtDirection,
  DebtStatus,
  TransactionType,
  WalletType,
} from '../../src/types';

export interface DashboardEnv {
  DB?: D1Database;
  BACKUPS?: R2Bucket;
  BACKUP_ACCOUNT_ID?: string;
  BACKUP_DATABASE_ID?: string;
  D1_EXPORT_TOKEN?: string;
  ASSETS?: Fetcher;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ACCESS_ALLOWED_EMAIL?: string;
}

export interface AccessIdentity {
  email: string;
  sub: string;
}

export interface DashboardSessionResponse {
  ok: true;
  authenticated: true;
  email: string;
  mode: 'read-only';
  dbBound: boolean;
  schemaVersion: number | null;
}

export interface DashboardHealthResponse {
  ok: true;
  service: 'finance-dashboard';
  mode: 'read-only';
  dbBound: boolean;
  schemaVersion: number | null;
}

export interface DashboardErrorResponse {
  ok: false;
  error:
    | 'AUTH_NOT_CONFIGURED'
    | 'UNAUTHORIZED'
    | 'FORBIDDEN'
    | 'METHOD_NOT_ALLOWED'
    | 'NOT_FOUND'
    | 'VALIDATION_ERROR'
    | 'STORAGE_ERROR';
  message?: string;
}

export type BudgetUiStatus = 'within' | 'warning' | 'reached' | 'exceeded';

export interface DashboardTransactionItem {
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

export interface DashboardBudgetItem {
  id: string;
  month: string;
  categoryId: string;
  categoryName: string;
  amount: number;
  spent: number;
  remaining: number;
  percentUsed: number;
  status: BudgetStatus;
  uiStatus: BudgetUiStatus;
}

export interface DashboardWalletItem {
  id: string;
  name: string;
  type: WalletType;
  openingBalance: number;
  openedOn: string;
  isArchived: boolean;
  balance: number;
}

export interface DashboardCategoryItem {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  sortOrder: number;
  isArchived: boolean;
}

export interface DashboardDebtItem {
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

export interface DashboardDebtsSummary {
  totalLent: number;
  totalBorrowed: number;
  net: number;
  openCount: number;
  lentCount: number;
  borrowedCount: number;
  overdueCount: number;
}

export interface DashboardTrendPoint {
  month: string;
  income: number;
  expense: number;
  net: number;
  hasData: boolean;
}

export interface DashboardDailyTrendPoint {
  date: string;
  income: number;
  expense: number;
  net: number;
  count: number;
}

export interface DashboardCategoryExpense {
  categoryId: string;
  categoryName: string;
  total: number;
  percent: number;
}

export type PreviousMonthComparison =
  | { kind: 'no_data' }
  | { kind: 'percent'; previousNet: number; deltaVnd: number; deltaPercent: number }
  | { kind: 'vnd'; previousNet: number; deltaVnd: number };

export interface DashboardOverviewResponse {
  ok: true;
  month: string;
  currentMonth: string;
  today: string;
  timezone: string;
  updatedAt: string;
  totalAssets: number;
  wallets: DashboardWalletsResponse;
  archivedBalanceDiff: number;
  summary: {
    totalIncome: number;
    totalExpense: number;
    net: number;
    count: number;
    transferCount: number;
  };
  previousMonthComparison: PreviousMonthComparison;
  trend: DashboardTrendPoint[];
  dailyTrend: DashboardDailyTrendPoint[];
  expenseByCategory: DashboardCategoryExpense[];
  budgets: DashboardBudgetItem[];
  recentTransactions: DashboardTransactionItem[];
  debts: {
    summary: DashboardDebtsSummary;
    openItems: DashboardDebtItem[];
  };
}

export interface DashboardTransactionsResponse {
  ok: true;
  items: DashboardTransactionItem[];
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

export interface DashboardTransactionDetailResponse {
  ok: true;
  item: DashboardTransactionItem;
}

export interface DashboardWalletsResponse {
  ok: true;
  totalAssets: number;
  defaultWalletId: string | null;
  items: DashboardWalletItem[];
}

export interface DashboardCategoriesResponse {
  ok: true;
  items: DashboardCategoryItem[];
}

export interface DashboardDebtsResponse {
  ok: true;
  today: string;
  timezone: string;
  wallets: DashboardWalletsResponse;
  summary: DashboardDebtsSummary;
  items: DashboardDebtItem[];
}

export interface DashboardBudgetsResponse {
  ok: true;
  month: string;
  currentMonth: string;
  items: DashboardBudgetItem[];
}

export interface DashboardPeriodSummary {
  totalIncome: number;
  totalExpense: number;
  net: number;
  count: number;
  transferCount: number;
}

export interface DashboardComparisonCategoryItem {
  categoryId: string;
  categoryName: string;
  amountA: number;
  amountB: number;
  delta: number;
  deltaPercent: number | null;
}

export interface DashboardComparisonResponse {
  ok: true;
  monthA: string;
  monthB: string;
  summaryA: DashboardPeriodSummary;
  summaryB: DashboardPeriodSummary;
  deltas: {
    incomeDelta: number;
    incomeDeltaPercent: number | null;
    expenseDelta: number;
    expenseDeltaPercent: number | null;
    netDelta: number;
    netDeltaPercent: number | null;
  };
  expenseByCategory: DashboardComparisonCategoryItem[];
}
