import { listBudgetsWithUsage } from '../db/budgets';
import { getPeriodSummary, listTransactions } from '../db/transactions';
import { calculateTotalAssets, listWalletsWithBalances } from '../db/wallets';
import { parseFlexibleMonth, shiftDays } from '../utils/datetime';

const AI_MODEL = '@cf/google/gemma-4-26b-a4b-it' as const;

function extractAiText(response: unknown): string {
  if (typeof response !== 'object' || response === null) return '';
  if ('choices' in response && Array.isArray((response as { choices?: unknown }).choices)) {
    const first = (response as { choices: Array<{ message?: { content?: unknown } }> }).choices[0];
    if (typeof first?.message?.content === 'string') {
      return first.message.content.trim();
    }
  }
  if ('response' in response) {
    return String((response as { response?: unknown }).response ?? '').trim();
  }
  return '';
}

/**
 * Answers a natural-language Vietnamese personal finance question using real D1 data
 * and Cloudflare Workers AI (Gemma 4).
 */
export async function answerFinanceQuestion(
  db: D1Database,
  ai: Ai,
  question: string,
  today: string,
): Promise<string> {
  const currentMonth = today.slice(0, 7);
  const prevMonth = parseFlexibleMonth('tháng trước', currentMonth) ?? currentMonth;
  const weekStart = shiftDays(today, -6);
  const prevWeekStart = shiftDays(today, -13);
  const prevWeekEnd = shiftDays(today, -7);

  const [
    wallets,
    totalAssets,
    thisMonthSummary,
    prevMonthSummary,
    thisWeekSummary,
    prevWeekSummary,
    budgets,
    recentTxs,
  ] = await Promise.all([
    listWalletsWithBalances(db, false),
    calculateTotalAssets(db),
    getPeriodSummary(db, { month: currentMonth }),
    getPeriodSummary(db, { month: prevMonth }),
    getPeriodSummary(db, { fromDate: weekStart, toDate: today }),
    getPeriodSummary(db, { fromDate: prevWeekStart, toDate: prevWeekEnd }),
    listBudgetsWithUsage(db, currentMonth),
    listTransactions(db, { limit: 25 }),
  ]);

  const context = {
    today,
    currentMonth,
    prevMonth,
    totalAssets,
    wallets: wallets.map((w) => ({ name: w.name, type: w.type, balance: w.balance })),
    thisMonth: thisMonthSummary,
    prevMonthSummary,
    last7Days: { from: weekStart, to: today, ...thisWeekSummary },
    previous7Days: { from: prevWeekStart, to: prevWeekEnd, ...prevWeekSummary },
    budgets: budgets.map((b) => ({
      category: b.categoryName,
      limit: b.amount,
      spent: b.spent,
      remaining: b.remaining,
      percentUsed: b.percentUsed,
      status: b.status,
    })),
    recentTransactions: recentTxs.map((t) => ({
      date: t.date,
      type: t.type,
      amount: t.amount,
      wallet: t.walletName,
      toWallet: t.toWalletName || undefined,
      category: t.categoryName || undefined,
      note: t.note,
    })),
  };

  const systemPrompt = [
    'Bạn là trợ lý phân tích tài chính cá nhân (đơn vị VND).',
    'Hãy trả lời câu hỏi của người dùng bằng tiếng Việt trung tính, súc tích, rõ ràng, CHỈ dựa trên dữ liệu JSON được cung cấp — tuyệt đối không bịa số liệu.',
    'Nếu dữ liệu không đủ để trả lời (ví dụ hỏi về năm trước mà chưa có), hãy nói rõ phạm vi dữ liệu hiện có.',
    'Định dạng số tiền VND dễ đọc (VD: 1.250.000 ₫). Hiển thị ngày theo định dạng DD/MM/YYYY và tháng theo MM/YYYY. Không dùng cú pháp Markdown phức tạp (tránh bảng, tránh ** hoặc #), chỉ dùng văn bản thuần và dấu gạch đầu dòng "-" ngắn gọn.',
  ].join('\n');

  const userPrompt = [
    `Dữ liệu sổ thu chi (JSON): ${JSON.stringify(context)}`,
    '',
    `Câu hỏi của người dùng: ${question.trim()}`,
  ].join('\n');

  try {
    const response = await ai.run(AI_MODEL, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.2,
      max_tokens: 768,
      chat_template_kwargs: {
        enable_thinking: false,
      },
    });
    const answer = extractAiText(response);
    if (answer) {
      return answer;
    }
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: 'workers_ai_ask_failed',
        reason: err instanceof Error ? err.message : 'unknown',
      }),
    );
  }

  return 'Hiện chưa thể phân tích câu hỏi này bằng AI. Bạn có thể dùng /month, /day hoặc /budgets để xem số liệu trực tiếp.';
}
