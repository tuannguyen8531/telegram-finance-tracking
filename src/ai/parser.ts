import type { Category, ParsedTransactionDraft, TransactionType, Wallet } from '../types';
import { isValidCalendarDate, shiftDays } from '../utils/datetime';
import { normalizeVietnamese, parseVietnameseAmount } from '../utils/format';

const AI_MODEL = '@cf/google/gemma-4-26b-a4b-it' as const;
const WHISPER_MODEL = '@cf/openai/whisper-large-v3-turbo' as const;
const MAX_BATCH_DRAFTS = 100;

interface RawAiResult {
  type?: string;
  amount?: number | string;
  date?: string;
  walletName?: string;
  toWalletName?: string;
  categoryName?: string;
  note?: string;
}

function matchWallet(wallets: Wallet[], hint?: string): Wallet | null {
  if (!hint) return null;
  const target = normalizeVietnamese(hint);
  if (!target) return null;
  return (
    wallets.find((w) => normalizeVietnamese(w.name) === target) ??
    wallets.find((w) => normalizeVietnamese(w.name).includes(target)) ??
    wallets.find((w) => target.includes(normalizeVietnamese(w.name))) ??
    null
  );
}

function matchCategory(
  categories: Category[],
  type: 'INCOME' | 'EXPENSE',
  hint?: string,
): Category | null {
  const pool = categories.filter((c) => c.type === type);
  if (pool.length === 0) return null;
  if (hint) {
    const target = normalizeVietnamese(hint);
    const exact =
      pool.find((c) => normalizeVietnamese(c.name) === target) ??
      pool.find((c) => normalizeVietnamese(c.name).includes(target)) ??
      pool.find((c) => target.includes(normalizeVietnamese(c.name)));
    if (exact) return exact;
  }
  return (
    pool.find((c) => normalizeVietnamese(c.name).includes('khac')) ??
    pool[pool.length - 1] ??
    null
  );
}

function extractRawItems(raw: string): RawAiResult[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const arrayStart = trimmed.indexOf('[');
  const arrayEnd = trimmed.lastIndexOf(']');
  if (arrayStart !== -1 && arrayEnd > arrayStart) {
    try {
      const parsed = JSON.parse(trimmed.slice(arrayStart, arrayEnd + 1)) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is RawAiResult => typeof item === 'object' && item !== null,
        );
      }
    } catch {
      // Fall through to object extraction
    }
  }

  const objStart = trimmed.indexOf('{');
  const objEnd = trimmed.lastIndexOf('}');
  if (objStart !== -1 && objEnd > objStart) {
    try {
      const parsed = JSON.parse(trimmed.slice(objStart, objEnd + 1)) as unknown;
      if (typeof parsed === 'object' && parsed !== null) {
        if ('items' in parsed && Array.isArray((parsed as { items: unknown }).items)) {
          return (parsed as { items: unknown[] }).items.filter(
            (item): item is RawAiResult => typeof item === 'object' && item !== null,
          );
        }
        return [parsed as RawAiResult];
      }
    } catch {
      return [];
    }
  }

  return [];
}

function inferRelativeDate(text: string, today: string): string {
  const norm = normalizeVietnamese(text);
  if (norm.includes('hom kia')) return shiftDays(today, -2);
  if (norm.includes('hom qua')) return shiftDays(today, -1);
  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch?.[1] && isValidCalendarDate(isoMatch[1])) {
    return isoMatch[1];
  }
  const dmyMatch = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/);
  if (dmyMatch?.[1] && dmyMatch[2]) {
    const year = dmyMatch[3] ? Number(dmyMatch[3]) : Number(today.slice(0, 4));
    const candidate = `${year}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
    if (isValidCalendarDate(candidate)) return candidate;
  }
  return today;
}

/**
 * Rule-based Vietnamese fallback parser for a single transaction clause.
 */
export function fallbackParseTransaction(
  text: string,
  wallets: Wallet[],
  categories: Category[],
  today: string,
): ParsedTransactionDraft | null {
  const tokens = text.trim().split(/\s+/);
  let amount: number | null = null;
  let amountTokenIndex = -1;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token) continue;
    if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(token) || /^\d{4}-\d{2}-\d{2}$/.test(token)) {
      continue;
    }
    const parsed = parseVietnameseAmount(token);
    if (parsed !== null && Math.abs(parsed) > 0) {
      amount = Math.abs(parsed);
      amountTokenIndex = i;
      break;
    }
  }

  if (!amount || !Number.isSafeInteger(amount)) {
    return null;
  }

  const defaultWallet = wallets[0];
  if (!defaultWallet) {
    return null;
  }

  const norm = normalizeVietnamese(text);
  let type: TransactionType = 'EXPENSE';
  if (
    text.trim().startsWith('+') ||
    /\b(luong|thuong|thu nhap|nhan tien|ban hang|lai|co tuc)\b/.test(norm)
  ) {
    type = 'INCOME';
  } else if (/\b(chuyen tien|chuyen vi|chuyen khoan sang|rut tien ve|chuyen)\b/.test(norm)) {
    const mentioned = wallets.filter((w) => norm.includes(normalizeVietnamese(w.name)));
    if (mentioned.length >= 2) {
      type = 'TRANSFER';
    }
  }

  const mentionedWallets = wallets.filter((w) => norm.includes(normalizeVietnamese(w.name)));
  const sourceWallet = mentionedWallets[0] ?? defaultWallet;
  const destWallet =
    type === 'TRANSFER'
      ? mentionedWallets.find((w) => w.id !== sourceWallet.id) ??
        wallets.find((w) => w.id !== sourceWallet.id) ??
        null
      : null;

  if (type === 'TRANSFER' && !destWallet) {
    type = 'EXPENSE';
  }

  let categoryHint: string | undefined;
  if (type === 'EXPENSE') {
    if (/\b(an|pho|com|bun|cafe|ca phe|tra sua|nhau|uong|bua|sieu thi|do an)\b/.test(norm)) {
      categoryHint = 'Ăn uống';
    } else if (/\b(xang|grab|be|xanh sm|taxi|gui xe|ve xe|may bay|tau)\b/.test(norm)) {
      categoryHint = 'Di chuyển';
    } else if (/\b(mua|shopee|lazada|tiki|quan ao|giay|sach)\b/.test(norm)) {
      categoryHint = 'Mua sắm';
    } else if (/\b(tien nha|thue nha|phong tro|chung cu)\b/.test(norm)) {
      categoryHint = 'Nhà ở';
    } else if (/\b(dien|nuoc|internet|wifi|4g|dien thoai|hoa don)\b/.test(norm)) {
      categoryHint = 'Hóa đơn';
    } else if (/\b(phim|game|du lich|giai tri|netflix|spotify)\b/.test(norm)) {
      categoryHint = 'Giải trí';
    } else if (/\b(thuoc|kham|benh vien|gym|suc khoe)\b/.test(norm)) {
      categoryHint = 'Sức khỏe';
    } else if (/\b(hoc|khoa hoc|hoc phi|giao duc)\b/.test(norm)) {
      categoryHint = 'Giáo dục';
    }
  } else if (type === 'INCOME') {
    if (/\bluong\b/.test(norm)) categoryHint = 'Lương';
    else if (/\bthuong\b/.test(norm)) categoryHint = 'Thưởng';
    else if (/\b(dau tu|co tuc|chung khoan|lai)\b/.test(norm)) categoryHint = 'Đầu tư';
  }

  const category =
    type === 'TRANSFER' ? null : matchCategory(categories, type, categoryHint);

  const note = tokens
    .filter((_, idx) => idx !== amountTokenIndex)
    .join(' ')
    .replace(/[.,!?;:]+$/, '')
    .trim();

  return {
    type,
    amount,
    date: inferRelativeDate(text, today),
    walletId: sourceWallet.id,
    walletName: sourceWallet.name,
    toWalletId: destWallet?.id ?? '',
    toWalletName: destWallet?.name ?? '',
    categoryId: category?.id ?? '',
    categoryName: category?.name ?? '',
    note: note || text.trim(),
    source: 'fallback',
  };
}

function hasDateHint(text: string): boolean {
  const norm = normalizeVietnamese(text);
  return (
    norm.includes('hom kia') ||
    norm.includes('hom qua') ||
    norm.includes('hom nay') ||
    /\b\d{4}-\d{2}-\d{2}\b/.test(text) ||
    /\b\d{1,2}\/\d{1,2}(?:\/\d{4})?\b/.test(text)
  );
}

/**
 * Splits a multi-clause message (by newline, semicolon, or comma followed by space)
 * into up to 100 parsed drafts, inheriting the message-level relative date if clauses omit it.
 */
export function fallbackParseTransactions(
  text: string,
  wallets: Wallet[],
  categories: Category[],
  today: string,
): ParsedTransactionDraft[] {
  const defaultDate = inferRelativeDate(text, today);
  const clauses = text
    .split(/\r?\n|;|,\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (clauses.length <= 1) {
    const single = fallbackParseTransaction(text, wallets, categories, today);
    return single ? [single] : [];
  }

  const drafts: ParsedTransactionDraft[] = [];
  for (const clause of clauses) {
    const parsed = fallbackParseTransaction(clause, wallets, categories, today);
    if (parsed) {
      if (!hasDateHint(clause)) {
        parsed.date = defaultDate;
      }
      drafts.push(parsed);
    }
    if (drafts.length >= MAX_BATCH_DRAFTS) {
      break;
    }
  }

  if (drafts.length === 0) {
    const single = fallbackParseTransaction(text, wallets, categories, today);
    return single ? [single] : [];
  }

  return drafts;
}

function normalizeAiDraft(
  parsed: RawAiResult,
  rawText: string,
  wallets: Wallet[],
  categories: Category[],
  defaultWallet: Wallet,
  today: string,
): ParsedTransactionDraft | null {
  const amountNum =
    typeof parsed.amount === 'number'
      ? Math.round(parsed.amount)
      : typeof parsed.amount === 'string'
        ? parseVietnameseAmount(parsed.amount)
        : null;

  if (!amountNum || !Number.isSafeInteger(amountNum) || amountNum <= 0) {
    return null;
  }

  const rawType = (parsed.type ?? 'EXPENSE').toUpperCase();
  let type: TransactionType =
    rawType === 'INCOME' || rawType === 'TRANSFER' ? rawType : 'EXPENSE';

  const wallet = matchWallet(wallets, parsed.walletName) ?? defaultWallet;
  let toWallet: Wallet | null = null;
  if (type === 'TRANSFER') {
    toWallet = matchWallet(wallets, parsed.toWalletName);
    if (!toWallet || toWallet.id === wallet.id) {
      type = 'EXPENSE';
      toWallet = null;
    }
  }

  const category =
    type === 'TRANSFER' ? null : matchCategory(categories, type, parsed.categoryName);

  const date =
    typeof parsed.date === 'string' && isValidCalendarDate(parsed.date)
      ? parsed.date
      : inferRelativeDate(rawText, today);

  return {
    type,
    amount: amountNum,
    date,
    walletId: wallet.id,
    walletName: wallet.name,
    toWalletId: toWallet?.id ?? '',
    toWalletName: toWallet?.name ?? '',
    categoryId: category?.id ?? '',
    categoryName: category?.name ?? '',
    note: (parsed.note ?? rawText).trim(),
    source: 'ai',
  };
}

function extractAiText(response: unknown): string {
  if (typeof response !== 'object' || response === null) {
    return '';
  }
  if ('choices' in response && Array.isArray((response as { choices?: unknown }).choices)) {
    const firstChoice = (response as { choices: Array<{ message?: { content?: unknown } }> }).choices[0];
    if (typeof firstChoice?.message?.content === 'string') {
      return firstChoice.message.content;
    }
  }
  if ('response' in response) {
    return String((response as { response?: unknown }).response ?? '');
  }
  return '';
}

/**
 * Uses Cloudflare Workers AI to parse 1 or multiple Vietnamese transactions from a single message,
 * with automatic rule-based fallback.
 */
export async function parseTransactionMessages(
  ai: Ai,
  text: string,
  wallets: Wallet[],
  categories: Category[],
  today: string,
): Promise<ParsedTransactionDraft[]> {
  const defaultWallet = wallets[0];
  if (!defaultWallet) {
    return [];
  }

  const walletList = wallets.map((w) => w.name).join(', ');
  const incomeCats = categories
    .filter((c) => c.type === 'INCOME')
    .map((c) => c.name)
    .join(', ');
  const expenseCats = categories
    .filter((c) => c.type === 'EXPENSE')
    .map((c) => c.name)
    .join(', ');

  const systemPrompt = [
    'Bạn là bộ phân tích giao dịch tài chính cá nhân (đơn vị VND).',
    'Hãy trích xuất tin nhắn tiếng Việt (có thể chứa 1 hoặc nhiều giao dịch) thành ĐÚNG MỘT MẢNG JSON thuần (không markdown, không giải thích).',
    `Hôm nay là ${today} (múi giờ Asia/Ho_Chi_Minh). Không trả ngày tương lai.`,
    `Danh sách ví hiện có: [${walletList}]. Ví mặc định nếu không nhắc tới: "${defaultWallet.name}".`,
    `Danh mục INCOME: [${incomeCats}].`,
    `Danh mục EXPENSE: [${expenseCats}].`,
    'Quy đổi tiền VND sang số nguyên dương: "45k" -> 45000, "1.5tr" -> 1500000, "1tr5" -> 1500000.',
    'Mỗi phần tử trong mảng JSON có dạng:',
    '{"type":"EXPENSE"|"INCOME"|"TRANSFER","amount":number,"date":"YYYY-MM-DD","walletName":string,"toWalletName":string,"categoryName":string,"note":string}',
    'Nếu tin nhắn KHÔNG chứa giao dịch tài chính nào, trả về [].',
  ].join('\n');

  try {
    const response = await ai.run(AI_MODEL, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: text },
      ],
      temperature: 0.1,
      max_tokens: 768,
      chat_template_kwargs: {
        enable_thinking: false,
      },
    });

    const rawText = extractAiText(response);

    const items = extractRawItems(rawText);
    const drafts: ParsedTransactionDraft[] = [];
    for (const item of items) {
      const normalized = normalizeAiDraft(
        item,
        text,
        wallets,
        categories,
        defaultWallet,
        today,
      );
      if (normalized) {
        drafts.push(normalized);
      }
      if (drafts.length >= MAX_BATCH_DRAFTS) {
        break;
      }
    }

    if (drafts.length > 0) {
      return drafts;
    }
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: 'workers_ai_parse_fallback',
        reason: err instanceof Error ? err.message : 'unknown',
      }),
    );
  }

  return fallbackParseTransactions(text, wallets, categories, today);
}

export async function parseTransactionMessage(
  ai: Ai,
  text: string,
  wallets: Wallet[],
  categories: Category[],
  today: string,
): Promise<ParsedTransactionDraft | null> {
  const drafts = await parseTransactionMessages(ai, text, wallets, categories, today);
  return drafts[0] ?? null;
}

/**
 * Converts binary bytes into a raw base64 string using chunked conversion
 * to stay fast and avoid call-stack limits on Cloudflare Workers.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Converts binary image bytes into a base64 data URI.
 */
export function bytesToDataUrl(bytes: Uint8Array, mimeType = 'image/jpeg'): string {
  return `data:${mimeType};base64,${bytesToBase64(bytes)}`;
}

/**
 * Transcribes Vietnamese voice messages using Cloudflare Workers AI Whisper Large v3 Turbo.
 */
export async function transcribeVietnameseAudio(
  ai: Ai,
  audioBytes: Uint8Array,
): Promise<string> {
  if (audioBytes.byteLength === 0) {
    return '';
  }

  try {
    const response = await ai.run(WHISPER_MODEL, {
      audio: bytesToBase64(audioBytes),
      language: 'vi',
      task: 'transcribe',
      vad_filter: true,
    });
    if (typeof response === 'object' && response !== null && 'text' in response) {
      return String((response as { text?: unknown }).text ?? '').trim();
    }
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: 'workers_ai_whisper_failed',
        reason: err instanceof Error ? err.message : 'unknown',
      }),
    );
  }

  return '';
}

/**
 * Uses Cloudflare Workers AI Vision (Gemma 4) to extract 1 or more Vietnamese
 * financial transactions from a receipt or bank transfer screenshot.
 */
export async function parseTransactionImage(
  ai: Ai,
  imageDataUrl: string,
  caption: string,
  wallets: Wallet[],
  categories: Category[],
  today: string,
): Promise<ParsedTransactionDraft[]> {
  const defaultWallet = wallets[0];
  if (!defaultWallet) {
    return [];
  }

  const walletList = wallets.map((w) => w.name).join(', ');
  const incomeCats = categories
    .filter((c) => c.type === 'INCOME')
    .map((c) => c.name)
    .join(', ');
  const expenseCats = categories
    .filter((c) => c.type === 'EXPENSE')
    .map((c) => c.name)
    .join(', ');

  const systemPrompt = [
    'Bạn là bộ phân tích hóa đơn và biên lai chuyển khoản tài chính cá nhân (đơn vị VND).',
    'Hãy đọc ảnh (hóa đơn bán lẻ, hóa đơn ăn uống, siêu thị, biên lai chuyển khoản ngân hàng hoặc ví điện tử) và trích xuất thành ĐÚNG MỘT MẢNG JSON thuần (không markdown, không giải thích).',
    `Hôm nay là ${today} (múi giờ Asia/Ho_Chi_Minh). Không trả ngày tương lai; nếu không thấy ngày rõ ràng trên ảnh hoặc ngày lớn hơn hôm nay thì dùng "${today}".`,
    `Danh sách ví hiện có: [${walletList}]. Ví mặc định nếu không xác định được: "${defaultWallet.name}".`,
    `Danh mục INCOME: [${incomeCats}].`,
    `Danh mục EXPENSE: [${expenseCats}].`,
    'Quy tắc trích xuất:',
    '- Với hóa đơn mua hàng / ăn uống / siêu thị: chỉ trả 1 giao dịch với TỔNG SỐ TIỀN CUỐI CÙNG PHẢI THANH TOÁN (Tổng cộng / Thành tiền / Total / Grand Total). KHÔNG lấy tiền khách đưa, tiền thừa, và không tách từng món lẻ trừ khi ghi chú người dùng yêu cầu.',
    '- Với ảnh chuyển khoản / ví điện tử: xác định đúng EXPENSE (chuyển tiền đi / thanh toán), INCOME (nhận tiền / biến động số dư dương), hoặc TRANSFER (chỉ khi chuyển giữa 2 ví có trong danh sách ví).',
    '- Quy đổi số tiền VND sang số nguyên dương (ví dụ: 125.000 đ -> 125000).',
    '- Ghi chú (note) viết ngắn gọn bằng tiếng Việt (tên cửa hàng/dịch vụ hoặc nội dung chuyển khoản). Nếu người dùng có ghi chú kèm ảnh, ưu tiên thông tin ví/danh mục/ghi chú của người dùng.',
    'Mỗi phần tử trong mảng JSON có dạng:',
    '{"type":"EXPENSE"|"INCOME"|"TRANSFER","amount":number,"date":"YYYY-MM-DD","walletName":string,"toWalletName":string,"categoryName":string,"note":string}',
    'Nếu ảnh KHÔNG chứa giao dịch tài chính nào hoặc quá mờ không đọc được số tiền, trả về [].',
  ].join('\n');

  const trimmedCaption = caption.trim();
  const userText = trimmedCaption
    ? `Trích xuất giao dịch tài chính từ ảnh này. Ghi chú kèm theo của người dùng: "${trimmedCaption}"`
    : 'Trích xuất giao dịch tài chính từ ảnh hóa đơn/biên lai này.';

  try {
    const response = await ai.run(AI_MODEL, {
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'text', text: userText },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
      temperature: 0.1,
      max_tokens: 768,
      chat_template_kwargs: {
        enable_thinking: false,
      },
    });

    const rawText = extractAiText(response);
    const items = extractRawItems(rawText);
    const drafts: ParsedTransactionDraft[] = [];

    for (const item of items) {
      const normalized = normalizeAiDraft(
        item,
        trimmedCaption || 'Hóa đơn từ ảnh',
        wallets,
        categories,
        defaultWallet,
        today,
      );
      if (normalized) {
        if (normalized.date > today) {
          normalized.date = today;
        }
        drafts.push(normalized);
      }
      if (drafts.length >= MAX_BATCH_DRAFTS) {
        break;
      }
    }

    if (drafts.length > 0) {
      return drafts;
    }
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: 'workers_ai_vision_parse_failed',
        reason: err instanceof Error ? err.message : 'unknown',
      }),
    );
  }

  if (trimmedCaption) {
    return fallbackParseTransactions(trimmedCaption, wallets, categories, today);
  }

  return [];
}

function fallbackEditSingleDraft(
  draft: ParsedTransactionDraft,
  instruction: string,
  wallets: Wallet[],
  categories: Category[],
  today: string,
): ParsedTransactionDraft | null {
  const updated: ParsedTransactionDraft = { ...draft };
  let changed = false;

  const tokens = instruction.trim().split(/\s+/);
  for (const token of tokens) {
    if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(token) || /^\d{4}-\d{2}-\d{2}$/.test(token)) {
      continue;
    }
    const parsedAmount = parseVietnameseAmount(token);
    if (parsedAmount !== null && Math.abs(parsedAmount) > 0) {
      updated.amount = Math.abs(parsedAmount);
      changed = true;
      break;
    }
  }

  if (hasDateHint(instruction)) {
    const inferredDate = inferRelativeDate(instruction, today);
    updated.date = inferredDate > today ? today : inferredDate;
    changed = true;
  }

  const norm = normalizeVietnamese(instruction);
  const matchedWallet = wallets.find((w) => norm.includes(normalizeVietnamese(w.name)));
  if (matchedWallet) {
    updated.walletId = matchedWallet.id;
    updated.walletName = matchedWallet.name;
    changed = true;
  }

  if (updated.type !== 'TRANSFER') {
    const matchedCat = categories.find(
      (c) => c.type === updated.type && norm.includes(normalizeVietnamese(c.name)),
    );
    if (matchedCat) {
      updated.categoryId = matchedCat.id;
      updated.categoryName = matchedCat.name;
      changed = true;
    }
  }

  const noteMatch = instruction.match(/(?:ghi\s*ch[uú]|note)\s*[:=]?\s*(.+)$/i);
  if (noteMatch?.[1]?.trim()) {
    updated.note = noteMatch[1].trim();
    changed = true;
  }

  return changed ? { ...updated, source: 'fallback' } : null;
}

/**
 * Applies a natural-language Vietnamese edit instruction (replied to a preview message)
 * onto the current pending transaction draft(s) using Workers AI with a rule-based fallback.
 */
export async function applyDraftEdit(
  ai: Ai,
  currentDrafts: ParsedTransactionDraft[],
  instruction: string,
  wallets: Wallet[],
  categories: Category[],
  today: string,
): Promise<ParsedTransactionDraft[]> {
  const defaultWallet = wallets[0];
  if (!defaultWallet || currentDrafts.length === 0) {
    return [];
  }

  const walletList = wallets.map((w) => w.name).join(', ');
  const incomeCats = categories
    .filter((c) => c.type === 'INCOME')
    .map((c) => c.name)
    .join(', ');
  const expenseCats = categories
    .filter((c) => c.type === 'EXPENSE')
    .map((c) => c.name)
    .join(', ');

  const currentJson = JSON.stringify(
    currentDrafts.map((d) => ({
      type: d.type,
      amount: d.amount,
      date: d.date,
      walletName: d.walletName,
      toWalletName: d.toWalletName,
      categoryName: d.categoryName,
      note: d.note,
    })),
  );

  const systemPrompt = [
    'Bạn là trợ lý chỉnh sửa bản nháp giao dịch tài chính cá nhân (đơn vị VND).',
    'Người dùng gửi một yêu cầu chỉnh sửa cho danh sách giao dịch nháp hiện tại. Hãy áp dụng ĐÚNG các thay đổi người dùng yêu cầu, GIỮ NGUYÊN toàn bộ các trường không được nhắc tới, và trả về ĐÚNG MỘT MẢNG JSON thuần (không markdown, không giải thích).',
    `Hôm nay là ${today} (múi giờ Asia/Ho_Chi_Minh). Không trả ngày tương lai.`,
    `Danh sách ví hiện có: [${walletList}].`,
    `Danh mục INCOME: [${incomeCats}].`,
    `Danh mục EXPENSE: [${expenseCats}].`,
    'Quy đổi tiền VND sang số nguyên dương: "45k" -> 45000, "1.5tr" -> 1500000, "1tr5" -> 1500000.',
    'Mỗi phần tử trong mảng JSON có dạng:',
    '{"type":"EXPENSE"|"INCOME"|"TRANSFER","amount":number,"date":"YYYY-MM-DD","walletName":string,"toWalletName":string,"categoryName":string,"note":string}',
  ].join('\n');

  const userPrompt = [
    `Bản nháp hiện tại: ${currentJson}`,
    `Yêu cầu chỉnh sửa của người dùng: ${instruction.trim()}`,
  ].join('\n');

  try {
    const response = await ai.run(AI_MODEL, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.1,
      max_tokens: 768,
      chat_template_kwargs: {
        enable_thinking: false,
      },
    });

    const rawText = extractAiText(response);
    const items = extractRawItems(rawText);
    const drafts: ParsedTransactionDraft[] = [];

    for (const item of items) {
      const normalized = normalizeAiDraft(
        item,
        currentDrafts[0]?.note ?? instruction,
        wallets,
        categories,
        defaultWallet,
        today,
      );
      if (normalized) {
        if (normalized.date > today) {
          normalized.date = today;
        }
        drafts.push(normalized);
      }
      if (drafts.length >= MAX_BATCH_DRAFTS) {
        break;
      }
    }

    if (drafts.length > 0) {
      return drafts;
    }
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: 'workers_ai_edit_fallback',
        reason: err instanceof Error ? err.message : 'unknown',
      }),
    );
  }

  if (currentDrafts.length === 1 && currentDrafts[0]) {
    const fallback = fallbackEditSingleDraft(
      currentDrafts[0],
      instruction,
      wallets,
      categories,
      today,
    );
    return fallback ? [fallback] : [];
  }

  return [];
}
