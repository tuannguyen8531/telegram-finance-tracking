import type { Context } from 'hono';
import { isBudgetWarningReached, LIMITS_CONFIG } from '../../src/config';
import { listBudgetsWithUsage } from '../../src/db/budgets';
import { listCategories } from '../../src/db/categories';
import { listDebts } from '../../src/db/debts';
import { getDefaultWalletId, getTimezone } from '../../src/db/settings';
import {
  findTransactionById,
  getDailyTrend,
  getMonthlyTrend,
  getPeriodSummary,
  listTransactionPage,
  listTransactions,
  summarizeFilteredTransactions,
} from '../../src/db/transactions';
import { listWalletsWithBalances } from '../../src/db/wallets';
import { AppError } from '../../src/errors';
import type { BudgetWithUsage, DebtDetail, TransactionDetail, TransactionType } from '../../src/types';
import { currentMonthInTimezone, nowIso, todayInTimezone } from '../../src/utils/datetime';
import { assertCalendarDate, assertMonth, assertTransactionType } from '../../src/utils/validation';
import { buildTransactionsCsv } from './csv';
import type {
  AccessIdentity,
  BudgetUiStatus,
  DashboardBudgetItem,
  DashboardBudgetsResponse,
  DashboardCategoriesResponse,
  DashboardComparisonCategoryItem,
  DashboardComparisonResponse,
  DashboardDebtItem,
  DashboardDebtsResponse,
  DashboardDebtsSummary,
  DashboardEnv,
  DashboardErrorResponse,
  DashboardOverviewResponse,
  DashboardTransactionDetailResponse,
  DashboardTransactionItem,
  DashboardTransactionsResponse,
  DashboardWalletsResponse,
  PreviousMonthComparison,
} from './types';

type DashboardContext = Context<{
  Bindings: DashboardEnv;
  Variables: { identity: AccessIdentity };
}>;

/**
 * Classifies budget progress using exact integer comparison before any rounding:
 * - spent > amount: exceeded (> 100%)
 * - spent === amount: reached (= 100%)
 * - spent * 5 >= amount * 4: warning (>= 80% and < 100%)
 * - otherwise: within (< 80%)
 */
export function classifyBudgetUiStatus(spent: number, amount: number): BudgetUiStatus {
  if (spent > amount) return 'exceeded';
  if (spent === amount) return 'reached';
  if (isBudgetWarningReached(spent, amount)) return 'warning';
  return 'within';
}

function mapBudget(b: BudgetWithUsage): DashboardBudgetItem {
  return {
    id: b.id,
    month: b.month,
    categoryId: b.categoryId,
    categoryName: b.categoryName,
    amount: b.amount,
    spent: b.spent,
    remaining: b.remaining,
    percentUsed: b.percentUsed,
    status: b.status,
    uiStatus: classifyBudgetUiStatus(b.spent, b.amount),
  };
}

function mapTransaction(t: TransactionDetail): DashboardTransactionItem {
  return {
    id: t.id,
    date: t.date,
    type: t.type,
    amount: t.amount,
    walletId: t.walletId,
    walletName: t.walletName,
    toWalletId: t.toWalletId,
    toWalletName: t.toWalletName,
    categoryId: t.categoryId,
    categoryName: t.categoryName,
    note: t.note,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    revision: t.revision,
  };
}

function mapDebt(d: DebtDetail): DashboardDebtItem {
  return {
    id: d.id,
    direction: d.direction,
    person: d.person,
    amount: d.amount,
    walletId: d.walletId,
    walletName: d.walletName,
    note: d.note,
    dueDate: d.dueDate,
    status: d.status,
    settledAt: d.settledAt,
    settledTxId: d.settledTxId,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
  };
}

function summarizeDebts(items: DebtDetail[], today: string): DashboardDebtsSummary {
  let totalLent = 0;
  let totalBorrowed = 0;
  let lentCount = 0;
  let borrowedCount = 0;
  let overdueCount = 0;

  for (const item of items) {
    if (item.status !== 'OPEN') continue;
    if (item.direction === 'LENT') {
      totalLent += item.amount;
      lentCount += 1;
    } else {
      totalBorrowed += item.amount;
      borrowedCount += 1;
    }
    if (item.dueDate && item.dueDate < today) {
      overdueCount += 1;
    }
  }

  return {
    totalLent,
    totalBorrowed,
    net: totalLent - totalBorrowed,
    openCount: lentCount + borrowedCount,
    lentCount,
    borrowedCount,
    overdueCount,
  };
}

function sortOpenDebtsForOverview(items: DebtDetail[], today: string): DebtDetail[] {
  return [...items].sort((a, b) => {
    const aOverdue = a.dueDate !== '' && a.dueDate < today ? 0 : a.dueDate !== '' ? 1 : 2;
    const bOverdue = b.dueDate !== '' && b.dueDate < today ? 0 : b.dueDate !== '' ? 1 : 2;
    if (aOverdue !== bOverdue) return aOverdue - bOverdue;
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
      return a.dueDate.localeCompare(b.dueDate);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

function requireDb(c: DashboardContext): D1Database | null {
  return c.env.DB ?? null;
}

function handleRouteError(c: DashboardContext, err: unknown) {
  if (err instanceof AppError && err.code === 'VALIDATION_ERROR') {
    const body: DashboardErrorResponse = {
      ok: false,
      error: 'VALIDATION_ERROR',
      message: err.message,
    };
    return c.json(body, 400);
  }
  const body: DashboardErrorResponse = { ok: false, error: 'STORAGE_ERROR' };
  return c.json(body, 500);
}

export async function handleOverview(c: DashboardContext) {
  const db = requireDb(c);
  if (!db) {
    return c.json<DashboardErrorResponse>({ ok: false, error: 'STORAGE_ERROR' }, 503);
  }

  try {
    const tz = await getTimezone(db);
    const currentMonth = currentMonthInTimezone(tz);
    const today = todayInTimezone(tz);
    const monthParam = c.req.query('month')?.trim();
    const month = monthParam ? assertMonth(monthParam, 'Tháng báo cáo') : currentMonth;

    const [wallets, summary, trend, dailyTrend, budgets, recentTransactions, openDebts] =
      await Promise.all([
        loadWallets(db),
        getPeriodSummary(db, { month }),
        getMonthlyTrend(db, month, 6),
        getDailyTrend(db, today, 7),
        listBudgetsWithUsage(db, month),
        listTransactions(db, { month, limit: 8 }),
        listDebts(db, false),
      ]);

    const { totalAssets } = wallets;
    const activeAssets = wallets.items
      .filter((w) => !w.isArchived)
      .reduce((sum, w) => sum + w.balance, 0);
    const archivedBalanceDiff = totalAssets - activeAssets;

    const prevPoint = trend.length >= 2 ? trend[trend.length - 2] : undefined;
    let previousMonthComparison: PreviousMonthComparison;
    if (!prevPoint || !prevPoint.hasData) {
      previousMonthComparison = { kind: 'no_data' };
    } else if (prevPoint.net > 0) {
      const deltaVnd = summary.net - prevPoint.net;
      const deltaPercent = Math.round((deltaVnd / prevPoint.net) * 1000) / 10;
      previousMonthComparison = {
        kind: 'percent',
        previousNet: prevPoint.net,
        deltaVnd,
        deltaPercent,
      };
    } else {
      previousMonthComparison = {
        kind: 'vnd',
        previousNet: prevPoint.net,
        deltaVnd: summary.net - prevPoint.net,
      };
    }

    const expenseByCategory = summary.byCategory
      .filter((item) => item.type === 'EXPENSE')
      .map((item) => ({
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        total: item.total,
        percent:
          summary.totalExpense > 0
            ? Math.round((item.total / summary.totalExpense) * 1000) / 10
            : 0,
      }));

    const body: DashboardOverviewResponse = {
      ok: true,
      month,
      currentMonth,
      today,
      timezone: tz,
      updatedAt: nowIso(),
      totalAssets,
      wallets,
      archivedBalanceDiff,
      summary: {
        totalIncome: summary.totalIncome,
        totalExpense: summary.totalExpense,
        net: summary.net,
        count: summary.count,
        transferCount: summary.transferCount,
      },
      previousMonthComparison,
      trend,
      dailyTrend,
      expenseByCategory,
      budgets: budgets.map(mapBudget),
      recentTransactions: recentTransactions.map(mapTransaction),
      debts: {
        summary: summarizeDebts(openDebts, today),
        openItems: sortOpenDebtsForOverview(openDebts, today).map(mapDebt),
      },
    };
    return c.json(body);
  } catch (err) {
    return handleRouteError(c, err);
  }
}

export async function handleTransactionsList(c: DashboardContext) {
  const db = requireDb(c);
  if (!db) {
    return c.json<DashboardErrorResponse>({ ok: false, error: 'STORAGE_ERROR' }, 503);
  }

  try {
    const monthParam = c.req.query('month')?.trim();
    const fromDateParam = c.req.query('fromDate')?.trim();
    const toDateParam = c.req.query('toDate')?.trim();
    const walletId = c.req.query('walletId')?.trim() || undefined;
    const categoryId = c.req.query('categoryId')?.trim() || undefined;
    const typeParam = c.req.query('type')?.trim();
    const search = c.req.query('search')?.trim() || undefined;
    const limitParam = c.req.query('limit')?.trim();
    const cursorParam = c.req.query('cursor')?.trim();

    const month = monthParam ? assertMonth(monthParam, 'Tháng lọc') : undefined;
    const fromDate = fromDateParam ? assertCalendarDate(fromDateParam, 'Từ ngày') : undefined;
    const toDate = toDateParam ? assertCalendarDate(toDateParam, 'Đến ngày') : undefined;
    const type: TransactionType | undefined = typeParam
      ? assertTransactionType(typeParam)
      : undefined;

    let limit: number = LIMITS_CONFIG.transactionsDefaultLimit;
    if (limitParam) {
      const parsed = Number(limitParam);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > LIMITS_CONFIG.transactionsMaxLimit) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Giới hạn mỗi trang phải là số nguyên từ 1 đến ${LIMITS_CONFIG.transactionsMaxLimit}.`,
        );
      }
      limit = parsed;
    }

    let cursor = 0;
    if (cursorParam) {
      const parsed = Number(cursorParam);
      if (!Number.isSafeInteger(parsed)) {
        throw new AppError('VALIDATION_ERROR', 'Con trỏ phân trang không hợp lệ.');
      }
      cursor = parsed;
    }

    const filterArgs = {
      month,
      fromDate,
      toDate,
      walletId,
      categoryId,
      type,
      search,
    };

    const [rows, summary] = await Promise.all([
      listTransactionPage(
        db,
        {
          ...filterArgs,
          limit: limit + 1,
        },
        cursor,
      ),
      summarizeFilteredTransactions(db, filterArgs),
    ]);

    const hasMoreInDirection = rows.length > limit;
    const sliced = hasMoreInDirection ? rows.slice(0, limit) : rows;
    const ordered = cursor < 0 ? [...sliced].reverse() : sliced;

    let nextCursor: number | null = null;
    let prevCursor: number | null = null;

    if (ordered.length > 0) {
      const firstCursor = ordered[0]!.cursor;
      const lastCursor = ordered[ordered.length - 1]!.cursor;
      if (cursor === 0) {
        nextCursor = hasMoreInDirection ? lastCursor : null;
        prevCursor = null;
      } else if (cursor > 0) {
        nextCursor = hasMoreInDirection ? lastCursor : null;
        prevCursor = -firstCursor;
      } else {
        nextCursor = lastCursor;
        prevCursor = hasMoreInDirection ? -firstCursor : null;
      }
    }

    const body: DashboardTransactionsResponse = {
      ok: true,
      items: ordered.map(mapTransaction),
      limit,
      nextCursor,
      prevCursor,
      summary,
    };
    return c.json(body);
  } catch (err) {
    return handleRouteError(c, err);
  }
}

export async function handleTransactionDetail(c: DashboardContext) {
  const db = requireDb(c);
  if (!db) {
    return c.json<DashboardErrorResponse>({ ok: false, error: 'STORAGE_ERROR' }, 503);
  }

  try {
    const id = c.req.param('id')?.trim();
    if (!id) {
      return c.json<DashboardErrorResponse>({ ok: false, error: 'NOT_FOUND' }, 404);
    }

    const tx = await findTransactionById(db, id);
    if (!tx || tx.deletedAt) {
      return c.json<DashboardErrorResponse>({ ok: false, error: 'NOT_FOUND' }, 404);
    }

    const body: DashboardTransactionDetailResponse = {
      ok: true,
      item: mapTransaction(tx),
    };
    return c.json(body);
  } catch (err) {
    return handleRouteError(c, err);
  }
}

async function loadWallets(db: D1Database): Promise<DashboardWalletsResponse> {
  const [wallets, defaultWalletId] = await Promise.all([
    listWalletsWithBalances(db, true),
    getDefaultWalletId(db),
  ]);

  const totalAssets = wallets.reduce((sum, w) => sum + w.balance, 0);
  return {
    ok: true,
    totalAssets,
    defaultWalletId,
    items: wallets.map((w) => ({
      id: w.id,
      name: w.name,
      type: w.type,
      openingBalance: w.openingBalance,
      openedOn: w.openedOn,
      isArchived: w.isArchived,
      balance: w.balance,
    })),
  };
}

export async function handleWallets(c: DashboardContext) {
  const db = requireDb(c);
  if (!db) {
    return c.json<DashboardErrorResponse>({ ok: false, error: 'STORAGE_ERROR' }, 503);
  }

  try {
    const body = await loadWallets(db);
    return c.json(body);
  } catch (err) {
    return handleRouteError(c, err);
  }
}

export async function handleCategories(c: DashboardContext) {
  const db = requireDb(c);
  if (!db) {
    return c.json<DashboardErrorResponse>({ ok: false, error: 'STORAGE_ERROR' }, 503);
  }

  try {
    const includeArchived = c.req.query('includeArchived') === '1';
    const categories = await listCategories(db, { includeArchived });
    const body: DashboardCategoriesResponse = {
      ok: true,
      items: categories.map((cat) => ({
        id: cat.id,
        name: cat.name,
        type: cat.type,
        icon: cat.icon,
        color: cat.color,
        sortOrder: cat.sortOrder,
        isArchived: cat.isArchived,
      })),
    };
    return c.json(body);
  } catch (err) {
    return handleRouteError(c, err);
  }
}

export async function handleBudgets(c: DashboardContext) {
  const db = requireDb(c);
  if (!db) {
    return c.json<DashboardErrorResponse>({ ok: false, error: 'STORAGE_ERROR' }, 503);
  }

  try {
    const tz = await getTimezone(db);
    const currentMonth = currentMonthInTimezone(tz);
    const monthParam = c.req.query('month')?.trim();
    const month = monthParam ? assertMonth(monthParam, 'Tháng ngân sách') : currentMonth;

    const budgets = await listBudgetsWithUsage(db, month);
    const body: DashboardBudgetsResponse = {
      ok: true,
      month,
      currentMonth,
      items: budgets.map(mapBudget),
    };
    return c.json(body);
  } catch (err) {
    return handleRouteError(c, err);
  }
}

const EXPORT_BATCH_SIZE = 500;
const EXPORT_MAX_ROWS = LIMITS_CONFIG.exportMaxRows;

function sanitizeFilenameSegment(value: string): string {
  return value.replace(/[^0-9A-Za-z_-]/g, '');
}

export async function handleTransactionsExport(c: DashboardContext) {
  const db = requireDb(c);
  if (!db) {
    return c.json<DashboardErrorResponse>({ ok: false, error: 'STORAGE_ERROR' }, 503);
  }

  try {
    const monthParam = c.req.query('month')?.trim();
    const fromDateParam = c.req.query('fromDate')?.trim();
    const toDateParam = c.req.query('toDate')?.trim();
    const walletId = c.req.query('walletId')?.trim() || undefined;
    const categoryId = c.req.query('categoryId')?.trim() || undefined;
    const typeParam = c.req.query('type')?.trim();
    const search = c.req.query('search')?.trim() || undefined;

    const month = monthParam ? assertMonth(monthParam, 'Tháng lọc') : undefined;
    const fromDate = fromDateParam ? assertCalendarDate(fromDateParam, 'Từ ngày') : undefined;
    const toDate = toDateParam ? assertCalendarDate(toDateParam, 'Đến ngày') : undefined;
    const type: TransactionType | undefined = typeParam
      ? assertTransactionType(typeParam)
      : undefined;

    if (fromDate && toDate && fromDate > toDate) {
      throw new AppError('VALIDATION_ERROR', 'Từ ngày không được lớn hơn đến ngày.');
    }

    const collected: TransactionDetail[] = [];
    let cursor = 0;
    let truncated = false;

    while (collected.length < EXPORT_MAX_ROWS) {
      const remaining = EXPORT_MAX_ROWS - collected.length;
      const batchLimit = Math.min(EXPORT_BATCH_SIZE, remaining);
      const rows = await listTransactionPage(
        db,
        {
          month,
          fromDate,
          toDate,
          walletId,
          categoryId,
          type,
          search,
          limit: batchLimit + 1,
        },
        cursor,
      );

      const hasMore = rows.length > batchLimit;
      const pageRows = hasMore ? rows.slice(0, batchLimit) : rows;
      collected.push(...pageRows);

      if (!hasMore || pageRows.length === 0) {
        break;
      }

      if (collected.length >= EXPORT_MAX_ROWS) {
        truncated = true;
        break;
      }

      cursor = pageRows[pageRows.length - 1]!.cursor;
    }

    const tz = await getTimezone(db);
    const today = todayInTimezone(tz);
    const suffix = month
      ? sanitizeFilenameSegment(month)
      : fromDate && toDate
        ? fromDate === toDate
          ? sanitizeFilenameSegment(fromDate)
          : `${sanitizeFilenameSegment(fromDate)}_${sanitizeFilenameSegment(toDate)}`
        : sanitizeFilenameSegment(today);

    const filename = `so-thu-chi-${suffix || 'export'}.csv`;
    const csv = buildTransactionsCsv(collected);

    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Export-Count': String(collected.length),
        ...(truncated ? { 'X-Export-Truncated': '1' } : {}),
      },
    });
  } catch (err) {
    return handleRouteError(c, err);
  }
}

function shiftMonthString(yyyyMm: string, deltaMonths: number): string {
  const year = Number(yyyyMm.slice(0, 4));
  const monthIndex = Number(yyyyMm.slice(5, 7)) - 1 + deltaMonths;
  const targetYear = year + Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12 + 1;
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
}

function calcDeltaPercent(current: number, base: number): number | null {
  if (base <= 0) return null;
  return Math.round(((current - base) / base) * 1000) / 10;
}

export async function handleCompare(c: DashboardContext) {
  const db = requireDb(c);
  if (!db) {
    return c.json<DashboardErrorResponse>({ ok: false, error: 'STORAGE_ERROR' }, 503);
  }

  try {
    const tz = await getTimezone(db);
    const currentMonth = currentMonthInTimezone(tz);
    const monthAParam = c.req.query('monthA')?.trim();
    const monthBParam = c.req.query('monthB')?.trim();

    const monthA = monthAParam ? assertMonth(monthAParam, 'Tháng kỳ hiện tại') : currentMonth;
    const monthB = monthBParam
      ? assertMonth(monthBParam, 'Tháng kỳ so sánh')
      : shiftMonthString(monthA, -1);

    const [summaryA, summaryB] = await Promise.all([
      getPeriodSummary(db, { month: monthA }),
      getPeriodSummary(db, { month: monthB }),
    ]);

    const categoryMap = new Map<
      string,
      { categoryId: string; categoryName: string; amountA: number; amountB: number }
    >();

    for (const item of summaryA.byCategory) {
      if (item.type !== 'EXPENSE') continue;
      const key = item.categoryId || `name:${item.categoryName}`;
      const existing = categoryMap.get(key) ?? {
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        amountA: 0,
        amountB: 0,
      };
      existing.amountA += item.total;
      categoryMap.set(key, existing);
    }

    for (const item of summaryB.byCategory) {
      if (item.type !== 'EXPENSE') continue;
      const key = item.categoryId || `name:${item.categoryName}`;
      const existing = categoryMap.get(key) ?? {
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        amountA: 0,
        amountB: 0,
      };
      existing.amountB += item.total;
      categoryMap.set(key, existing);
    }

    const expenseByCategory: DashboardComparisonCategoryItem[] = Array.from(categoryMap.values())
      .map((entry) => ({
        categoryId: entry.categoryId,
        categoryName: entry.categoryName,
        amountA: entry.amountA,
        amountB: entry.amountB,
        delta: entry.amountA - entry.amountB,
        deltaPercent: calcDeltaPercent(entry.amountA, entry.amountB),
      }))
      .sort((a, b) => Math.max(b.amountA, b.amountB) - Math.max(a.amountA, a.amountB));

    const body: DashboardComparisonResponse = {
      ok: true,
      monthA,
      monthB,
      summaryA: {
        totalIncome: summaryA.totalIncome,
        totalExpense: summaryA.totalExpense,
        net: summaryA.net,
        count: summaryA.count,
        transferCount: summaryA.transferCount,
      },
      summaryB: {
        totalIncome: summaryB.totalIncome,
        totalExpense: summaryB.totalExpense,
        net: summaryB.net,
        count: summaryB.count,
        transferCount: summaryB.transferCount,
      },
      deltas: {
        incomeDelta: summaryA.totalIncome - summaryB.totalIncome,
        incomeDeltaPercent: calcDeltaPercent(summaryA.totalIncome, summaryB.totalIncome),
        expenseDelta: summaryA.totalExpense - summaryB.totalExpense,
        expenseDeltaPercent: calcDeltaPercent(summaryA.totalExpense, summaryB.totalExpense),
        netDelta: summaryA.net - summaryB.net,
        netDeltaPercent: calcDeltaPercent(summaryA.net, summaryB.net),
      },
      expenseByCategory,
    };

    return c.json(body);
  } catch (err) {
    return handleRouteError(c, err);
  }
}

export async function handleDebts(c: DashboardContext) {
  const db = requireDb(c);
  if (!db) {
    return c.json<DashboardErrorResponse>({ ok: false, error: 'STORAGE_ERROR' }, 503);
  }

  try {
    const includeSettledParam = c.req.query('includeSettled')?.trim().toLowerCase();
    const includeSettled = includeSettledParam === '1' || includeSettledParam === 'true';

    const [tz, wallets, items] = await Promise.all([
      getTimezone(db),
      loadWallets(db),
      listDebts(db, includeSettled),
    ]);
    const today = todayInTimezone(tz);

    const body: DashboardDebtsResponse = {
      ok: true,
      today,
      timezone: tz,
      wallets,
      summary: summarizeDebts(items, today),
      items: items.map(mapDebt),
    };
    return c.json(body);
  } catch (err) {
    return handleRouteError(c, err);
  }
}
