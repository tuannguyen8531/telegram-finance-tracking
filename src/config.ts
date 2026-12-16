/**
 * Central application constants and operational limits shared across
 * the Telegram Bot Worker and the Web Dashboard.
 *
 * Keep this file dependency-free so both Workers and the browser bundle
 * can import it cleanly without pulling server-only modules.
 */

export const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';

export const AI_CONFIG = {
  chatModel: '@cf/google/gemma-4-26b-a4b-it',
  whisperModel: '@cf/openai/whisper-large-v3-turbo',
  intentTimeoutMs: 4_000,
  parseTimeoutMs: 8_000,
  narrationTimeoutMs: 6_000,
  maxBatchDrafts: 100,
  agentMaxSteps: 3,
  agentMaxToolsPerStep: 3,
  agentMaxListRows: 15,
} as const;

export const BUDGET_CONFIG = {
  warningPercent: 80,
} as const;

/**
 * Exact integer check for whether spending has reached the budget warning threshold
 * without floating-point rounding drift.
 */
export function isBudgetWarningReached(spent: number, amount: number): boolean {
  return spent * 100 >= amount * BUDGET_CONFIG.warningPercent;
}

export const LIMITS_CONFIG = {
  exportMaxRows: 3_000,
  transactionsDefaultLimit: 25,
  transactionsMaxLimit: 100,
  overviewRecentTransactions: 5,
  overviewOpenDebts: 4,
  backupRetentionDays: 7,
  draftRetentionDays: 30,
  telegramMaxFileBytes: 4 * 1024 * 1024,
  telegramMaxPhotoDimension: 1280,
} as const;

/** Normalized Vietnamese keyword used to locate the fallback "Other" category. */
export const FALLBACK_CATEGORY_KEYWORD = 'khac';
