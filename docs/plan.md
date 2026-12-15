# PLAN — Telegram Finance Tracking

**Project:** Telegram Finance Tracking  
**Platform:** Cloudflare Workers + D1 + Workers AI + Telegram Bot  
**Version:** 1.0 (Phase 1 — Backend & Telegram Bot)  
**Language:** Vietnamese (giao diện Telegram) / English (CLI & logs)  
**Deployment:** Cloudflare Workers (`*.workers.dev`)

---

## 1. Project Overview

### 1.1. Mục tiêu

Xây dựng trợ lý quản lý thu chi cá nhân vận hành 24/7 trên hạ tầng **Cloudflare Workers**, sử dụng **Telegram Bot** làm kênh nhập liệu, tra cứu, báo cáo và xuất sổ sách Excel (CSV UTF-8 BOM), giúp ghi nhận chi tiêu mọi lúc mọi nơi với độ trễ thấp và chi phí vận hành 0 đồng trong hạn mức miễn phí.

### 1.2. Đối tượng sử dụng

- Một người dùng duy nhất (Single-user).
- Khóa quyền truy cập tuyệt đối theo `TELEGRAM_ALLOWED_USER_ID` / `TELEGRAM_CHAT_ID` kết hợp `X-Telegram-Bot-Api-Secret-Token`.
- Không cần hệ thống đăng ký tài khoản hoặc giao diện Web trong Phase 1.

### 1.3. Nguyên tắc thiết kế

- **Data Integrity First:** Tiền VND là số nguyên an toàn; số dư ví và tiến độ ngân sách tính động, không lưu cứng; mọi ràng buộc được bảo vệ cả ở tầng TypeScript và ràng buộc SQLite (`CHECK`, `FOREIGN KEY`, Partial Unique Index).
- **Privacy First:** Khóa truy cập theo Telegram User ID; không log nội dung giao dịch tài chính hay secrets; không đưa token/secrets vào mã nguồn hoặc Git.
- **Cost Efficiency:** Toàn bộ hệ thống (Workers, D1, Workers AI) hoạt động gọn trong gói Free của Cloudflare.
- **Zero-FE First (Phase 1):** Chưa dựng Frontend/UI; tập trung hoàn thiện phần lõi nghiệp vụ và trải nghiệm nhập liệu tự nhiên trên Telegram.

---

## 2. Technology Stack

- **Runtime & Routing:** Cloudflare Workers + TypeScript + Hono (`src/index.ts`).
- **Database:** Cloudflare D1 (SQLite) truy cập bằng SQL thuần qua `src/db/*.ts` và quản lý schema qua `migrations/`.
- **AI Natural Language Parsing:** Cloudflare Workers AI (`@cf/google/gemma-4-26b-a4b-it`, `enable_thinking: false`) kèm bộ phân tích quy tắc tiếng Việt dự phòng (`fallbackParseTransactions`).
- **Messaging Channel:** Telegram Bot API (`sendMessage`, `editMessageText`, `answerCallbackQuery`, `sendDocument`, `setWebhook`, `setMyCommands`).
- **Testing:** Vitest + adapter `D1Database` chạy trên SQLite thật qua `node:sqlite` (`DatabaseSync(':memory:')`) nạp trực tiếp toàn bộ tệp trong `migrations/`.
- **Local Dev & Ops:** Wrangler CLI (`wrangler dev`, `wrangler d1`, `wrangler deploy`, `wrangler types`), `cloudflared` (cài cục bộ trong `devDependencies`), và bộ script quản trị trong `scripts/`.

---

## 3. Project Structure

```text
telegram-finance-tracking/
├── migrations/
│   ├── 0001_initial_schema.sql      # 5 bảng lõi + telegram_pending_actions + indexes
│   ├── 0002_seed_defaults.sql       # settings mặc định + 13 danh mục thu/chi
│   └── 0003_idempotency.sql         # telegram_processed_updates (chống retry trùng)
├── src/
│   ├── ai/
│   │   └── parser.ts                # Workers AI + fallback parser (1 hoặc nhiều khoản)
│   ├── db/
│   │   ├── budgets.ts               # CRUD ngân sách, tính spent/remaining/status
│   │   ├── categories.ts            # CRUD danh mục, check trùng NFC & đổi loại
│   │   ├── pending.ts               # Pending inline buttons & update_id deduplication
│   │   ├── settings.ts              # Đọc cấu hình, timezone & schemaVersion
│   │   ├── transactions.ts          # CRUD, batch atomic, soft delete, restore, summary
│   │   └── wallets.ts               # CRUD ví, số dư động, tổng tài sản, archive guard
│   ├── telegram/
│   │   ├── client.ts                # Telegram Bot HTTP client
│   │   ├── commands.ts              # Xử lý toàn bộ slash commands & xuất CSV
│   │   └── webhook.ts               # Điều phối webhook, idempotency & inline confirm
│   ├── utils/
│   │   ├── crypto.ts                # UUID, shortToken, timingSafeEqual (SHA-256)
│   │   ├── datetime.ts              # Calendar date, month, shiftDays, timezone helpers
│   │   ├── format.ts                # Format/parse tiền VND, CSV BOM, NFC key, escapeHtml
│   │   └── validation.ts            # Kiểm tra kiểu và miền giá trị đầu vào
│   ├── errors.ts                    # AppError & ErrorCode
│   ├── index.ts                     # Hono app (/health, /telegram/webhook)
│   └── types.ts                     # Domain types & AppEnv
├── scripts/
│   ├── reset-local-db.mjs           # Xóa DB D1 local và migrate lại
│   └── webhook.mjs                  # setWebhook, getWebhookInfo, deleteWebhook, setMyCommands
├── tests/
│   ├── helpers/
│   │   ├── mock-d1.ts               # D1Database adapter trên node:sqlite
│   │   └── node-builtins.d.ts       # Ambient types cho test helpers
│   ├── finance-rules.test.ts        # Kiểm thử toàn bộ nghiệp vụ trên SQLite thật
│   ├── parser.test.ts               # Kiểm thử parser đơn/đa giao dịch & dấu câu
│   └── utils.test.ts                # Kiểm thử tiền VND, CSV injection, ngày, crypto
├── docs/
│   ├── database.md                  # Đặc tả schema D1 & repository
│   └── plan.md                      # Tài liệu này
├── package.json
├── tsconfig.json
└── wrangler.jsonc
```

---

## 4. Business Rules (Đã áp dụng)

### 4.1. Ví (Wallets)
- Phân loại: `CASH`, `BANK`, `EWALLET`, `OTHER`.
- `openingBalance` là số nguyên an toàn VND (có thể âm).
- Số dư tính động: `Balance = OpeningBalance + Income - Expense + IncomingTransfer - OutgoingTransfer`.
- Cho phép số dư ví âm để phản ánh giao dịch thực tế.
- `TotalAssets` cộng toàn bộ ví, bao gồm ví đã lưu trữ nếu còn số dư.
- Cho phép sửa tên, loại ví và `openingBalance`.
- **Chặn lưu trữ (`archive`) ví đang có số dư khác 0**; không xóa cứng ví.

### 4.2. Danh mục (Categories)
- 13 danh mục mặc định (`INCOME`: 4, `EXPENSE`: 9).
- Cho phép tạo mới, sửa tên/metadata và lưu trữ danh mục.
- Chống trùng tên danh mục **đang hoạt động** trong cùng `type` (`INCOME` hoặc `EXPENSE`) bằng chuẩn hóa Unicode NFC, trim, gộp khoảng trắng, bỏ phân biệt hoa/thường nhưng **giữ nguyên dấu tiếng Việt**.
- Cho phép trùng tên giữa `INCOME` và `EXPENSE`, và cho phép dùng lại tên của danh mục đã lưu trữ.
- **Chặn đổi loại (`INCOME <-> EXPENSE`)** nếu danh mục từng được `transactions` hoặc `budgets` tham chiếu (kể cả lịch sử đã soft delete).

### 4.3. Giao dịch (Transactions) & Chuyển tiền (Transfer)
- `amount` luôn là số nguyên dương an toàn (`> 0`).
- `INCOME` và `EXPENSE` bắt buộc có danh mục khớp loại và không có `toWalletId`.
- `TRANSFER` bắt buộc có `walletId != toWalletId`, không có `categoryId`, và **không được tính vào tổng thu/tổng chi** hay chi tiêu ngân sách.
- **Chặn ngày giao dịch trong tương lai** (theo `timezone` trong `settings`, mặc định `Asia/Ho_Chi_Minh`).
- **Chặn ngày giao dịch trước `openedOn`** của ví nguồn (và cả ví đích đối với `TRANSFER`).
- Chỉnh sửa (`/edit`) và xóa mềm (`/delete`) bắt buộc kiểm tra `revision` (optimistic locking) để tránh ghi đè xung đột; hỗ trợ khôi phục (`/restore`).
- Nhập nhiều giao dịch trong 1 tin nhắn (tối đa 100 dòng/đợt): validate toàn bộ trước khi ghi nguyên tử bằng `D1 batch`; gắn `requestId` bền vững để chống ghi trùng (`DUPLICATE_REQUEST`, kể cả khi bản ghi trước đó đã soft delete).

### 4.4. Ngân sách (Budgets)
- Mỗi tháng `YYYY-MM` có tối đa 1 ngân sách tổng (`categoryId` trống) và 1 ngân sách cho mỗi danh mục `EXPENSE`.
- `spent` chỉ cộng `EXPENSE` active trong tháng; tính trạng thái `WITHIN` (`spent < amount`), `REACHED` (`spent === amount`), `EXCEEDED` (`spent > amount`).
- Vẫn cho phép ghi nhận chi tiêu khi vượt hạn mức, đồng thời tự động gửi cảnh báo ngay trên Telegram sau khi lưu giao dịch.
- Cho phép cập nhật hạn mức trên ngân sách hiện có ngay cả khi danh mục đã bị archive; không tạo ngân sách mới cho danh mục archive.
- Hỗ trợ xóa mềm ngân sách (`/budget delete`) và tạo lại phạm vi mới sau khi xóa.

### 4.5. Bảo mật & Xuất dữ liệu
- Kiểm tra `X-Telegram-Bot-Api-Secret-Token` bằng `timingSafeEqual` và từ chối mọi tin nhắn không khớp `TELEGRAM_ALLOWED_USER_ID` / `TELEGRAM_CHAT_ID`.
- Loại bỏ tin nhắn webhook trùng lặp theo `update_id` qua bảng `telegram_processed_updates`.
- Xuất CSV UTF-8 BOM (`/export [YYYY-MM]`) chống Spreadsheet Formula Injection (`=`, `+`, `-`, `@`, tab, CR).

---

## 5. Development Roadmap

### Phase 1 — Core Backend, AI Parser & Telegram Bot *(Đã hoàn thành & Deploy)*
- [x] Khởi tạo dự án Cloudflare Workers + Hono + TypeScript (`wrangler.jsonc`, `tsconfig.json`, `package.json`).
- [x] Thiết kế và triển khai 3 D1 migrations (`0001_initial_schema.sql`, `0002_seed_defaults.sql`, `0003_idempotency.sql`).
- [x] Xây dựng tầng Repository SQL thuần (`wallets`, `categories`, `transactions`, `budgets`, `settings`, `pending`) thực thi đầy đủ ràng buộc nghiệp vụ.
- [x] Tích hợp Workers AI (`@cf/google/gemma-4-26b-a4b-it`) + fallback parser hỗ trợ đơn/đa giao dịch và dấu câu cuối dòng.
- [x] Hoàn thiện Telegram Bot webhook, inline confirmation, cảnh báo ngân sách, 21 slash commands và xuất CSV UTF-8 BOM.
- [x] Đóng gói bộ công cụ test local (`cloudflared` local, `scripts/webhook.mjs`, `scripts/reset-local-db.mjs`).
- [x] Kiểm thử tự động bằng Vitest trên SQLite thật (`node:sqlite`, 20 tests pass) và TypeScript `tsc --noEmit`.
- [x] Tạo D1 remote (APAC), chạy migrations remote, nạp secrets, deploy Worker lên `*.workers.dev`, xác thực `/health`, gắn webhook và đồng bộ 21 gợi ý lệnh.

### Future Enhancements *(Đề xuất cho các giai đoạn sau)*
- **Phase 2 — Tự động hóa & AI nâng cao trên Bot *(Đã hoàn thành)*:**
  - [x] Đọc ảnh chụp hóa đơn / biên lai chuyển khoản (OCR) bằng Workers AI Vision (`@cf/google/gemma-4-26b-a4b-it`, hỗ trợ kèm caption, xử lý nền `waitUntil`, nút sửa nhanh & reply-to-edit).
  - [x] Giao dịch định kỳ hàng tháng (`/recurring`) & tự động gửi báo cáo + backup CSV đầu tháng bằng Cloudflare Cron Triggers (`0 1 * * *`).
  - [x] Import dữ liệu từ CSV sao lưu (gửi tệp `.csv` vào Bot) và mẫu giao dịch nhanh 1 chạm (`/quick`).
- **[Phase 3 — Web Dashboard trên Worker riêng](phase-3.md) (đã triển khai bản chỉ đọc)**
  - [x] Bảo vệ API bằng Cloudflare Access, dùng chung D1 với Bot. Xem tổng quan, giao dịch, ví, danh mục và ngân sách.
  - [x] So sánh kỳ, xem giao dịch theo danh mục và xuất tối đa 3.000 giao dịch mỗi tệp CSV.
  - [ ] Đối soát với Telegram và đo CPU, số dòng D1 đọc trên Cloudflare Free trước khi cân nhắc mở quyền ghi.
- **[Sao lưu toàn bộ D1 vào R2](r2-backup.md) (đã phát hành Dashboard production)**
  - [x] Thử nghiệm D1 → R2, điều phối tác vụ và giữ 7 ngày sao lưu thành công gần nhất trên Worker thử nghiệm.
  - [x] Dashboard tính SHA-256 trong trình duyệt, R2 kiểm tra khi ghi. Tải SQL và SHA-256 qua API bảo vệ bằng Access.
  - [x] Cấu hình secret và kiểm tra Access khi chưa đăng nhập trên Dashboard production.
  - [x] Đã phục hồi thử bản đầu tiên tải qua Dashboard production và đối chiếu với SQL dự phòng trước deploy.
  - [ ] Kiểm chứng phục hồi và giới hạn Workers Free trước khi cân nhắc bật lịch tháng.
