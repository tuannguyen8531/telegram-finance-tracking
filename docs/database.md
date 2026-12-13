# Database — Schema Version 1 (Cloudflare D1 / SQLite)

Cơ sở dữ liệu sử dụng **Cloudflare D1 (SQLite)**, quản lý cấu trúc qua các tệp SQL trong `migrations/` và tầng truy cập dữ liệu SQL thuần trong `src/db/`.

## Migrations & Khởi tạo

| Tệp migration | Mục đích |
| --- | --- |
| `migrations/0001_initial_schema.sql` | Bật `PRAGMA foreign_keys = ON`, tạo 5 bảng tài chính lõi (`wallets`, `categories`, `transactions`, `budgets`, `settings`), bảng vận hành `telegram_pending_actions` cùng các chỉ mục (index) |
| `migrations/0002_seed_defaults.sql` | Nạp cấu hình mặc định trong `settings` và 13 danh mục thu/chi mặc định bằng `INSERT OR IGNORE` (idempotent, không ghi đè chỉnh sửa của người dùng) |
| `migrations/0003_idempotency.sql` | Tạo bảng `telegram_processed_updates` để chống xử lý trùng khi Telegram retry webhook |

Lệnh quản trị migration:

- Local: `npm run db:migrate:local` (làm mới hoàn toàn: `npm run db:reset:local`)
- Remote: `npm run db:migrate:remote`

---

## Các bảng tài chính lõi

### 1. `wallets`

Lưu thông tin các ví và tài khoản tài chính. Không lưu số dư hiện tại vào bảng; số dư luôn được tính động từ `opening_balance` và các giao dịch đang hoạt động (`deleted_at IS NULL`).

| Cột | Kiểu SQLite | Ràng buộc & Ý nghĩa |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID (`crypto.randomUUID()`) |
| `name` | `TEXT NOT NULL` | Tên ví |
| `type` | `TEXT NOT NULL` | `CHECK (type IN ('CASH', 'BANK', 'EWALLET', 'OTHER'))` |
| `opening_balance` | `INTEGER NOT NULL` | Số dư ban đầu (VND, số nguyên an toàn, có thể âm) |
| `opened_on` | `TEXT NOT NULL` | Ngày mở ví `YYYY-MM-DD`, `CHECK (length(opened_on) = 10)` |
| `is_archived` | `INTEGER NOT NULL DEFAULT 0` | `0` (hoạt động) hoặc `1` (đã lưu trữ) |
| `created_at` | `TEXT NOT NULL` | UTC ISO 8601 |
| `updated_at` | `TEXT NOT NULL` | UTC ISO 8601 |

Chỉ mục: `idx_wallets_archived_name (is_archived, name)`.

### 2. `categories`

Lưu danh mục thu nhập và chi tiêu.

| Cột | Kiểu SQLite | Ràng buộc & Ý nghĩa |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `name` | `TEXT NOT NULL` | Tên danh mục |
| `type` | `TEXT NOT NULL` | `CHECK (type IN ('INCOME', 'EXPENSE'))` |
| `icon` | `TEXT NOT NULL` | Mã icon (metadata cho giai đoạn UI) |
| `color` | `TEXT NOT NULL` | Mã màu hex (metadata cho giai đoạn UI) |
| `sort_order` | `INTEGER NOT NULL` | Thứ tự hiển thị |
| `is_archived` | `INTEGER NOT NULL DEFAULT 0` | `0` hoặc `1` |
| `created_at` | `TEXT NOT NULL` | UTC ISO 8601 |
| `updated_at` | `TEXT NOT NULL` | UTC ISO 8601 |

Chỉ mục: `idx_categories_type_order (type, is_archived, sort_order)`.

**13 danh mục mặc định** (seed bằng `0002_seed_defaults.sql`, `sort_order` từ 1 đến 13):
- `INCOME`: Lương, Thưởng, Đầu tư, Thu nhập khác.
- `EXPENSE`: Ăn uống, Di chuyển, Mua sắm, Nhà ở, Hóa đơn, Giải trí, Sức khỏe, Giáo dục, Chi tiêu khác.

### 3. `transactions`

Lưu toàn bộ lịch sử thu nhập, chi tiêu và chuyển tiền giữa các ví.

| Cột | Kiểu SQLite | Ràng buộc & Ý nghĩa |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID hoặc request ID bền vững |
| `date` | `TEXT NOT NULL` | Ngày giao dịch `YYYY-MM-DD`, `CHECK (length(date) = 10)` |
| `type` | `TEXT NOT NULL` | `CHECK (type IN ('INCOME', 'EXPENSE', 'TRANSFER'))` |
| `amount` | `INTEGER NOT NULL` | Số tiền VND nguyên dương, `CHECK (amount > 0)` |
| `wallet_id` | `TEXT NOT NULL` | Khóa ngoại `REFERENCES wallets(id)` (ví nhận nếu `INCOME`, ví nguồn nếu `EXPENSE`/`TRANSFER`) |
| `to_wallet_id` | `TEXT` | Khóa ngoại `REFERENCES wallets(id)`, chỉ có với `TRANSFER` |
| `category_id` | `TEXT` | Khóa ngoại `REFERENCES categories(id)`, chỉ có với `INCOME`/`EXPENSE` |
| `note` | `TEXT NOT NULL DEFAULT ''` | Ghi chú |
| `created_at` | `TEXT NOT NULL` | UTC ISO 8601 |
| `updated_at` | `TEXT NOT NULL` | UTC ISO 8601 |
| `deleted_at` | `TEXT` | UTC ISO 8601 nếu đã soft delete, `NULL` khi active |
| `revision` | `INTEGER NOT NULL DEFAULT 1` | Phiên bản bản ghi (`CHECK (revision > 0)`), tăng mỗi lần sửa/xóa/khôi phục |

**Ràng buộc quan hệ cấp bảng (`CHECK`):**
- `TRANSFER`: bắt buộc có `to_wallet_id`, `to_wallet_id != wallet_id`, và `category_id IS NULL`.
- `INCOME` / `EXPENSE`: bắt buộc `to_wallet_id IS NULL` và có `category_id`.

**Chỉ mục (Partial Indexes cho bản ghi active `WHERE deleted_at IS NULL`):**
- `idx_transactions_active_date (date DESC, created_at DESC)`
- `idx_transactions_active_wallet (wallet_id)`
- `idx_transactions_active_to_wallet (to_wallet_id)`
- `idx_transactions_active_category_date (category_id, date)`

### 4. `budgets`

Lưu hạn mức ngân sách chi tiêu theo tháng (`YYYY-MM`). Không lưu số tiền đã chi/còn lại vào DB; mọi số liệu tiến độ được tính lại động từ các giao dịch `EXPENSE` active trong tháng.

| Cột | Kiểu SQLite | Ràng buộc & Ý nghĩa |
| --- | --- | --- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `month` | `TEXT NOT NULL` | `YYYY-MM`, `CHECK (length(month) = 7)` |
| `category_id` | `TEXT` | Khóa ngoại `REFERENCES categories(id)`; `NULL` nghĩa là ngân sách tổng tháng |
| `amount` | `INTEGER NOT NULL` | Hạn mức VND nguyên dương, `CHECK (amount > 0)` |
| `created_at` | `TEXT NOT NULL` | UTC ISO 8601 |
| `updated_at` | `TEXT NOT NULL` | UTC ISO 8601 |
| `deleted_at` | `TEXT` | UTC ISO 8601 nếu đã soft delete |
| `revision` | `INTEGER NOT NULL DEFAULT 1` | `CHECK (revision > 0)` |

**Partial Unique Index:**
- `idx_budgets_active_unique ON budgets (month, COALESCE(category_id, '')) WHERE deleted_at IS NULL` — bảo đảm mỗi tháng có tối đa một ngân sách tổng và một ngân sách cho mỗi danh mục chi tiêu đang hoạt động, đồng thời cho phép tạo lại phạm vi đã xóa mềm mà vẫn giữ lịch sử.

### 5. `settings`

Lưu cấu hình ứng dụng dạng `key` / `value` (`TEXT PRIMARY KEY`). Không lưu token, mật khẩu hoặc secrets trong bảng này (secrets nằm trong Cloudflare Workers Secrets / `.dev.vars` / `.env`).

| `key` | Giá trị mặc định |
| --- | --- |
| `schemaVersion` | `'1'` |
| `currency` | `'VND'` |
| `timezone` | `'Asia/Ho_Chi_Minh'` |
| `appName` | `'Personal Finance Tracker'` |

---

## Các bảng vận hành nội bộ Telegram

| Bảng | Mục đích |
| --- | --- |
| `telegram_pending_actions` | Lưu tạm bản nháp giao dịch (1 hoặc nhiều dòng kèm `requestId`) chờ **Lưu / Hủy**. Loại `CHOOSE_INTENT` lưu nội dung tin nhắn chưa rõ ý trong lúc chờ chọn ghi hoặc hỏi. Lựa chọn có hiệu lực 15 phút, dùng một lần theo `chat_id`. Bản ghi hết hạn được dọn định kỳ. |
| `telegram_processed_updates` | Lưu `update_id` đã xử lý để chống lặp giao dịch hoặc tin nhắn trùng khi Telegram gửi lại webhook |

---

## Tầng Repository & Quy tắc toàn vẹn dữ liệu (`src/db/`)

| Module | Trách nhiệm & Ràng buộc thực thi |
| --- | --- |
| `src/db/settings.ts` | Đọc `settings`, lấy `timezone` mặc định `Asia/Ho_Chi_Minh`, kiểm tra `schemaVersion === '1'` (`/health`) |
| `src/db/wallets.ts` | `listWalletsWithBalances` tính số dư động từng ví; `calculateTotalAssets` cộng tất cả ví kể cả ví đã archive còn số dư; `updateWallet` kiểm tra trùng tên & số nguyên an toàn; `archiveWallet` chặn nếu số dư khác `0` |
| `src/db/categories.ts` | `createCategory` / `updateCategory` chống trùng tên danh mục active cùng loại theo chuẩn Unicode NFC giữ dấu tiếng Việt (`normalizeCategoryNameKey`), cho phép trùng tên khác loại hoặc dùng lại tên danh mục đã archive; chặn đổi loại `INCOME`/`EXPENSE` nếu đã có bản ghi `transactions` hoặc `budgets` tham chiếu (kể cả đã soft delete); `archiveCategory` không xóa cứng |
| `src/db/transactions.ts` | `createTransaction` & `createTransactionsBatch` (tối đa 100 dòng/đợt, atomic qua `db.batch`) kiểm tra số nguyên dương, ngày hợp lệ, không nhập ngày tương lai, không nhập ngày trước `openedOn` của ví liên quan, chống trùng `id` (`DUPLICATE_REQUEST` kể cả đã soft delete); `updateTransaction` & `softDeleteTransaction` kiểm tra `revision` (`CONFLICT`); `restoreTransaction` khôi phục bản ghi soft delete; `listTransactions` & `getPeriodSummary` lọc theo ngày, tháng, năm, khoảng ngày (`fromDate <= toDate`), ví, danh mục, loại và tìm kiếm `note` |
| `src/db/budgets.ts` | `upsertBudget` kiểm tra danh mục `EXPENSE` active khi tạo mới, cho phép cập nhật `amount` trên ngân sách hiện có kể cả khi danh mục đã archive; `listBudgetsWithUsage` tính `spent`, `remaining`, `percentUsed` và trạng thái `WITHIN` / `REACHED` / `EXCEEDED`; `softDeleteBudget` xóa mềm có kiểm tra `revision` |
| `src/db/pending.ts` | Tạo/tiêu thụ/xóa `telegram_pending_actions` theo `chat_id` và `tryMarkUpdateProcessed` với `INSERT OR IGNORE` |

### Bảo vệ xuất dữ liệu & Log
- Toàn bộ tiền tệ VND là số nguyên an toàn (`Number.isSafeInteger`), không dùng `float`.
- Xuất CSV (`buildCsv` trong `src/utils/format.ts`) chèn **UTF-8 BOM (`\uFEFF`)** và tiền tố `'` cho các ô bắt đầu bằng `=`, `+`, `-`, `@`, tab hoặc CR để chặn *Spreadsheet Formula Injection*.
- Log lỗi hệ thống không bao giờ ghi nội dung giao dịch tài chính hay giá trị token/secret.

## Truy vấn từ câu hỏi Telegram

`src/ai/query-plan.ts` kiểm tra đối tượng JSON do AI đề xuất. Worker chỉ nhận các trường đã định nghĩa. Kỳ so sánh dùng chung bộ lọc với kỳ chính. Tên danh mục được đối chiếu theo loại, kể cả danh mục đã lưu trữ. Nếu một tên được dùng lại, phép tính bao gồm các mã trùng tên và loại. Tên không khớp hoặc bộ lọc sai định dạng khiến bot yêu cầu làm rõ.

`src/db/analysis.ts` dùng SELECT với tham số ràng buộc để tính tổng, đếm, trung bình và tìm khoản lớn nhất hoặc nhỏ nhất. Truy vấn loại bỏ giao dịch đã xóa, tách riêng chuyển ví và lọc ngày trước khi tổng hợp. Tìm theo ví bao gồm cả hai đầu chuyển ví. Tìm ghi chú dùng INSTR với chữ tiếng Việt đã chuyển về dạng không dấu, không dùng ký tự đại diện. Tìm khoảng thời gian dài có thể tăng số dòng D1 đọc. Số dư hiện tại, ngân sách và tổng kết dùng lại các truy vấn của báo cáo.
