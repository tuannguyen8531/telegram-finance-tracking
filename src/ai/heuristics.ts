/**
 * Rule-based Vietnamese keyword tables and regex heuristics used by the Bot AI layer.
 *
 * Centralizing these rules makes it easy to review, tune, or extend Vietnamese slang
 * and intent classification without digging through parser/handler code.
 */

export interface CategoryHintRule {
  readonly categoryName: string;
  readonly pattern: RegExp;
}

/** Patterns indicating the user is asking a question, report, or hypothetical analysis. */
export const INTENT_ASK_PATTERNS: readonly RegExp[] = [
  /[?？]/,
  /\b(bao nhieu|bao gio|may lan|may tien|khi nao|the nao|tai sao|vi sao|lam sao|ra sao|thi sao|o dau|khoan nao|muc nao|vi nao|tieu gi|mua gi|chi gi|con du khong)\b/,
  /^(sao |lieu |co nen |cho (minh|toi) (xem|biet) |xem |tim |tinh giup )/,
  /\b(neu|gia su|kiem tra|liet ke|phan tich|thong ke|tong ket|tong hop|bao cao|so sanh|so voi|tra cuu|vuot ngan sach)\b/,
  /\b(khong|chua|ko|khong vay|khong a|khong nao|khong nhi|roi nhi|vay nhi)[.!]*$/,
  /^(so du|tong chi|tong thu|tong tai san|tinh hinh chi tieu)( |$)/,
  /\b(khoan chi|khoan thu|giao dich|chi tieu|danh muc)\b.*\b(lon nhat|nho nhat|nhieu nhat|it nhat|trung binh)\b/,
  /\b(so no|ai dang no|ai no|no ai|dang no ai|no qua han|co khoan[^.!?\n]*qua han|cac khoan dinh ky|danh sach[^.!?\n]*dinh ky|top \d+)\b/,
];

/** Patterns indicating a plan, balance mention, or non-committed expense (not a new transaction). */
export const INTENT_UNKNOWN_PATTERNS: readonly RegExp[] = [
  /\b(du dinh|du kien|dinh mua|sap mua|se mua|se chi|du tinh|ngan sach|con lai|duoc phep|han muc|dang tinh|chua mua|chua chi|con du|da ghi|so du|du kien chi|tiet kiem duoc)\b/,
  /^(con |du |chua |khong )/,
  /\b(thang nay|tuan nay|thang truoc|tuan truoc)\b.*\b(da (chi|tieu|thu)|tong cong|het tan)\b/,
];

/** Ambiguous arithmetic/split expressions that the rule-based fallback should refuse to guess. */
export const FALLBACK_BLOCKED_PHRASES = /\b(chia doi|chia deu|giam gia|duoc giam)\b/;

/** Keywords signaling an INCOME transaction in fallback parsing. */
export const INCOME_KEYWORDS_PATTERN =
  /\b(luong|thuong|thu nhap|nhan tien|ban hang|lai|co tuc)\b/;

/** Keywords signaling a TRANSFER between wallets in fallback parsing. */
export const TRANSFER_KEYWORDS_PATTERN =
  /\b(chuyen tien|chuyen vi|chuyen khoan sang|rut tien ve|chuyen)\b/;

/** Rule-based category hints for EXPENSE clauses (matched against normalized Vietnamese). */
export const EXPENSE_CATEGORY_HINTS: readonly CategoryHintRule[] = [
  {
    categoryName: 'Ăn uống',
    pattern: /\b(an|pho|com|bun|cafe|ca phe|tra sua|nhau|uong|bua|sieu thi|do an)\b/,
  },
  {
    categoryName: 'Di chuyển',
    pattern: /\b(xang|grab|be|xanh sm|taxi|gui xe|ve xe|may bay|tau)\b/,
  },
  {
    categoryName: 'Mua sắm',
    pattern: /\b(mua|shopee|lazada|tiki|quan ao|giay|sach)\b/,
  },
  {
    categoryName: 'Nhà ở',
    pattern: /\b(tien nha|thue nha|phong tro|chung cu)\b/,
  },
  {
    categoryName: 'Hóa đơn',
    pattern: /\b(dien|nuoc|internet|wifi|4g|dien thoai|hoa don)\b/,
  },
  {
    categoryName: 'Giải trí',
    pattern: /\b(phim|game|du lich|giai tri|netflix|spotify)\b/,
  },
  {
    categoryName: 'Sức khỏe',
    pattern: /\b(thuoc|kham|benh vien|gym|suc khoe)\b/,
  },
  {
    categoryName: 'Giáo dục',
    pattern: /\b(hoc|khoa hoc|hoc phi|giao duc)\b/,
  },
];

/** Rule-based category hints for INCOME clauses (matched against normalized Vietnamese). */
export const INCOME_CATEGORY_HINTS: readonly CategoryHintRule[] = [
  { categoryName: 'Lương', pattern: /\bluong\b/ },
  { categoryName: 'Thưởng', pattern: /\bthuong\b/ },
  { categoryName: 'Đầu tư', pattern: /\b(dau tu|co tuc|chung khoan|lai)\b/ },
];

/** Pattern to capture explicit note edits in fallback draft editing. */
export const DRAFT_NOTE_EDIT_PATTERN = /(?:ghi\s*ch[uú]|note)\s*[:=]?\s*(.+)$/i;

/**
 * Infers a suggested category name from normalized Vietnamese text using the rule tables above.
 */
export function inferCategoryHint(
  type: 'INCOME' | 'EXPENSE',
  normalizedText: string,
): string | undefined {
  const rules = type === 'EXPENSE' ? EXPENSE_CATEGORY_HINTS : INCOME_CATEGORY_HINTS;
  return rules.find((rule) => rule.pattern.test(normalizedText))?.categoryName;
}
