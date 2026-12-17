# Telegram Finance Tracking

Ứng dụng quản lý thu chi cá nhân chạy trên **Cloudflare Workers + D1 (SQLite) + Workers AI**, thao tác trực tiếp qua **Telegram Bot** (Phase 1 – Phase 2.5 — Backend & Bot, chưa dựng giao diện Web).

## Tài liệu dự án

- [Kế hoạch & đặc tả nghiệp vụ](docs/plan.md)
- [Thiết kế cơ sở dữ liệu D1](docs/database.md)
- [Phase 2.5 — Kiểm thử, phục hồi và ghi sổ tiếng Việt](docs/phase-2.5.md)
- [Phase 3 — Web Dashboard trên Worker riêng](docs/phase-3.md)
- [Sao lưu toàn bộ D1 vào R2 qua Dashboard](docs/r2-backup.md)
- [Sao lưu D1 thủ công và kiểm tra bản phục hồi](docs/backup-restore.md)

## Tính năng hiện có (Phase 1 – Phase 2.5)

- **Cơ sở dữ liệu D1 (10 bảng):** 5 bảng sổ cái cốt lõi (`wallets`, `categories` seed sẵn 13 danh mục thu/chi, `transactions` hỗ trợ soft delete, khôi phục, optimistic locking qua `revision` và idempotency, `budgets` unique active theo tháng/danh mục với 3 trạng thái `WITHIN` / `REACHED` / `EXCEEDED`, `settings`) cùng 5 bảng mở rộng & vận hành (`recurring_rules`, `quick_templates`, `debts`, `telegram_pending_actions`, `telegram_processed_updates`).
- **Nhập 1 hoặc nhiều giao dịch bằng tiếng Việt tự nhiên (Workers AI):**
  - Sử dụng mô hình `@cf/google/gemma-4-26b-a4b-it` (`enable_thinking: false`) kèm bộ phân tích dự phòng (`fallbackParseTransactions`) hỗ trợ cả viết tắt (`45k`, `1.5tr`, `1tr5`, `40m`, `1m5`, `40 củ`) và dấu câu cuối dòng (`"Mua truyện 60k."`).
  - Khi tạo bản nháp, bot gọi AI trước, đối chiếu ngày tương đối như “thứ ba tuần trước” theo tuần bắt đầu từ thứ Hai. Với “mua dây điện 40m hết 500k”, khoản chi là 500.000đ. Hãy kiểm tra ngày và số tiền trước khi bấm lưu.
  - Hỗ trợ nhắn một hoặc nhiều khoản cùng lúc (ví dụ `"sáng ăn phở 45k, trưa cơm 50k, chiều đổ xăng 60k"`) -> hiện xem trước kèm nút **Lưu giao dịch / Lưu tất cả / Hủy** và cảnh báo ngay nếu chạm/vượt ngân sách tháng.
- **Đọc ảnh hóa đơn / biên lai chuyển khoản (OCR — Workers AI Vision):**
  - Gửi trực tiếp ảnh chụp hóa đơn hoặc ảnh chụp màn hình chuyển khoản ngân hàng/ví điện tử vào Bot (có thể kèm chú thích như tên ví/ghi chú) -> `@cf/google/gemma-4-26b-a4b-it` tự trích xuất số tiền, ngày, danh mục và hiện nút **Lưu giao dịch / Hủy** như luồng nhắn chữ.
- **Kỷ luật dữ liệu tài chính chặt chẽ:** Chặn ngày tương lai, chặn ngày trước ngày mở ví (`openedOn`), chặn lưu trữ ví còn số dư khác `0`, chống trùng tên danh mục active cùng loại (chuẩn hóa NFC giữ dấu tiếng Việt), chặn đổi loại danh mục đã phát sinh giao dịch hoặc ngân sách, chống trùng `update_id` và `requestId`.
- **Bảo mật hai lớp:** Xác thực `X-Telegram-Bot-Api-Secret-Token` bằng `timingSafeEqual` (Web Crypto SHA-256) và khóa quyền truy cập theo `TELEGRAM_ALLOWED_USER_ID` / `TELEGRAM_CHAT_ID`.
- **Xuất & Nhập Excel (CSV UTF-8 BOM):** Lệnh `/export [YYYY-MM]` gửi tệp `.csv` có BOM UTF-8 và lớp chống Formula Injection; gửi lại tệp `.csv` vào Bot để nhập hàng loạt có xem trước (tối đa 100 dòng/lượt, chống trùng theo `id`).
- **Ghi chi tiêu bằng tin nhắn thoại (Voice Note — Workers AI Whisper):** Gửi trực tiếp tin nhắn thoại tiếng Việt vào Bot -> `@cf/openai/whisper-large-v3-turbo` chuyển giọng nói thành văn bản và mở ngay thẻ xác nhận **Lưu / Hủy**.
- **Trợ lý phân tích sổ sách (`/ask`):** AI xác định phép tính và bộ lọc. Worker kiểm tra yêu cầu rồi dùng truy vấn chỉ đọc để D1 tính trên toàn bộ giao dịch phù hợp.
- **Sổ Vay / Cho vay / Ứng tiền (`/debt`):** Quản lý khoản cho vay (`LENT`) và đi vay (`BORROWED`), bấm 1 chạm **Đã trả** để tự ghi giao dịch thu/chi tương ứng vào ví.
- **Tự động hóa & Mẫu nhanh (Phase 2):**
  - **Cron Triggers (2 lịch miễn phí):** `08:00` sáng tự ghi giao dịch định kỳ (`/recurring`), gửi báo cáo + CSV sao lưu đầu tháng, dọn bản ghi cũ > 30 ngày; `22:00` tối nhắc ghi sổ nếu cả ngày chưa có giao dịch + gửi tổng kết Chủ nhật hàng tuần (kèm cảnh báo sớm ngân sách ≥ 80%).
  - **Mẫu giao dịch nhanh (`/quick`):** Lưu sẵn các khoản lặp lại hay dùng và bấm nút 1 chạm để mở thẻ xác nhận; mọi thẻ xác nhận đều hỗ trợ nút **Đổi ví / Đổi danh mục** và **Reply để sửa nhanh** trước khi lưu.

## Khởi chạy cục bộ (Local)

```powershell
# 1. Cài dependencies (bao gồm wrangler, vitest, cloudflared)
npm install

# 2. Sinh type Cloudflare bindings
npm run cf-typegen

# 3. Chạy D1 migrations trên máy local
npm run db:migrate:local

# 4. Tạo file .dev.vars (hoặc dùng .env) từ mẫu và điền token của bạn
Copy-Item .dev.vars.example .dev.vars

# 5. Tạo chuỗi ngẫu nhiên cho TELEGRAM_WEBHOOK_SECRET (tùy chọn ở local, khuyên dùng khi deploy)
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

## Test Telegram 2 chiều ngay trên máy Local

Gói gọn hoàn toàn trong dự án (không cần cài công cụ ngoài hệ thống):

```powershell
# Cửa sổ 1: Chạy Worker + D1 cục bộ (http://127.0.0.1:8787)
npm run dev

# Cửa sổ 2: Mở đường hầm HTTPS tạm (dùng cloudflared cài sẵn trong dự án)
npm run tunnel
# -> Copy URL dạng https://xxx.trycloudflare.com

# Cửa sổ 3: Gắn Webhook của Telegram trỏ về URL vừa mở (tự đọc biến từ .dev.vars / .env)
npm run webhook:set -- https://xxx.trycloudflare.com
```

> **Lưu ý:** Nếu `trycloudflare.com` báo lỗi giới hạn tần suất (`status 429`), có thể mở đường hầm tạm thay thế bằng lệnh có sẵn trên Windows:
> `ssh -R 80:127.0.0.1:8787 nokey@localhost.run` rồi truyền URL `https://...lhr.life` vào `npm run webhook:set -- <url>`.

Các lệnh quản lý local khác:

```powershell
npm run webhook:info     # Kiểm tra webhook đang gắn với Telegram
npm run webhook:delete   # Gỡ webhook khỏi Telegram
npm run bot:commands     # Đồng bộ 21 gợi ý lệnh (Menu) lên Telegram
npm run db:reset:local   # Xóa sạch dữ liệu thử trên D1 local và chạy lại migrations
```

## Triển khai lên Cloudflare (Production)

```powershell
# 1. Tạo cơ sở dữ liệu D1 trên Cloudflare (chỉ chạy 1 lần)
npx wrangler d1 create telegram-finance-tracking-db
# -> Copy database_id dán vào wrangler.jsonc

# 2. Chạy migrations lên D1 remote
npm run db:migrate:remote

# 3. Deploy Worker
npm run deploy

# 4. Nạp các khóa bí mật (Secrets)
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET

# 5. Gắn Webhook về Worker chính thức & đồng bộ menu gợi ý lệnh
npm run webhook:set -- https://<worker-url>.workers.dev
npm run bot:commands
npm run webhook:info
```

Sau khi deploy xong, kiểm tra trạng thái kết nối D1 bằng `GET https://<worker-url>.workers.dev/health` (kết quả chuẩn: `{"ok":true,"schemaVersion":1}`).

## Kiểm thử & Phát triển

```powershell
npm run typecheck   # Kiểm tra kiểu TypeScript (tsc --noEmit)
npm test            # Chạy toàn bộ bộ kiểm thử Vitest (gồm SQLite thật qua node:sqlite)
```

## Lệnh Telegram Bot

Có thể nhắn `Tiền ăn 40k` để tạo bản nháp hoặc `Hôm qua tôi có tiêu 40k tiền ăn không?` để hỏi về sổ. `/add` luôn chọn luồng ghi và `/ask` luôn chọn luồng phân tích. Trả lời bản nháp bằng văn bản thường để chỉnh sửa.

Bot kiểm tra dấu hiệu câu hỏi trước số tiền. Chỉ tin nhắn chưa rõ ý mới cần thêm một lượt AI để phân loại. Nếu chưa xác định được, chọn **Ghi giao dịch** hoặc **Hỏi về sổ** trong 15 phút. Nút ghi chỉ mở bản nháp, vẫn cần chọn **Lưu giao dịch**. Khi AI không khả dụng, bộ phân tích cục bộ vẫn xử lý được các khoản đơn giản.

**Hỏi tiếp trên Telegram** cần migration `0007_analysis_context.sql`. Đặt `vars.AI_CONTEXT_ENABLED` trong `wrangler.jsonc` thành chuỗi `"true"` và triển khai Worker để bật. Đổi thành `"false"` rồi triển khai lại để dừng đọc và ghi ngữ cảnh. Nếu thiếu biến hoặc giá trị khác `"true"`, tính năng cũng tắt. Cron vẫn dọn bản ghi hết hạn sau khi tắt.

Sau khi hỏi `/ask Tháng này ăn uống hết bao nhiêu?`, bạn có thể nhắn `Còn tháng trước?` trong 5 phút. Bot dùng lượt phân tích gần nhất của bạn trong cuộc trò chuyện. Nếu đã đổi chủ đề, hãy Reply trực tiếp câu trả lời cần hỏi tiếp trong vòng 7 ngày. Khi không tìm thấy tin được Reply, bot không tự chuyển sang chủ đề mới nhất.

D1 lưu phép tra cứu và bộ lọc đã kiểm tra (có thể gồm tên người, tên ví, từ khóa và số tiền), cùng mã người dùng, cuộc trò chuyện, tin trả lời và thời điểm. Bot truy vấn lại sổ mỗi lần hỏi. Cron hằng ngày dọn ngữ cảnh hết hạn. Luồng tạo và sửa giao dịch không dùng ngữ cảnh phân tích.

| Lệnh | Công dụng |
| --- | --- |
| `<tin nhắn tự nhiên>` | Tự nhận diện giao dịch hoặc câu hỏi về sổ. Nếu chưa rõ, bot hiển thị hai nút để chọn. |
| `/add <giao dịch>` | Tạo bản nháp để kiểm tra và xác nhận, ví dụ `/add Tiền ăn 40k` |
| `<ảnh hóa đơn / biên lai>` | Workers AI Vision đọc ảnh hóa đơn/chuyển khoản (hỗ trợ kèm chú thích) & hiện nút xác nhận |
| `<tin nhắn thoại (Voice)>` | Workers AI Whisper chuyển giọng nói tiếng Việt thành giao dịch & hiện nút xác nhận |
| `/wallet add <tên> \| <CASH\|BANK\|EWALLET\|OTHER> [\| <số_dư>]` | Tạo ví mới |
| `/wallet` hoặc `/balance` | Xem số dư động của các ví & tổng tài sản |
| `/wallet edit <cũ> \| <mới\|-> \| <loại\|-> \| <số_dư\|->` | Sửa tên, loại hoặc số dư ban đầu của ví |
| `/wallet archive <tên_ví>` | Lưu trữ ví (chỉ khi số dư = 0) |
| `/category` | Xem danh mục thu/chi |
| `/category add <INCOME\|EXPENSE> \| <tên>` | Thêm danh mục mới |
| `/category archive <tên> [\| <INCOME\|EXPENSE>]` | Lưu trữ danh mục |
| `/today` | Tổng kết thu chi hôm nay |
| `/day [DD/MM/YYYY\|DD/MM\|hôm qua]` | Tổng kết & danh sách chi tiết giao dịch của 1 ngày cụ thể |
| `/month [MM/YYYY]` | Tổng kết thu chi theo tháng |
| `/year [YYYY]` | Tổng kết thu chi theo năm |
| `/report <DD/MM/YYYY> [\| <DD/MM/YYYY>]` | Tổng kết theo 1 ngày hoặc khoảng ngày tùy chọn |
| `/budget set <số_tiền> [\| <danh_mục>] [\| <MM/YYYY>]` | Đặt/cập nhật hạn mức ngân sách |
| `/budget [MM/YYYY]` | Xem tiến độ & trạng thái ngân sách |
| `/budget delete <danh_mục> [\| <MM/YYYY>]` hoặc `/budget delete <MM/YYYY>` | Xóa mềm ngân sách |
| `/recent [số_lượng]` | Xem giao dịch gần nhất theo trang, tùy chọn giới hạn 1–30 giao dịch |
| `/search <từ_khóa>` | Tìm giao dịch theo ghi chú và xem theo trang |
| `/edit <mã_ngắn> amount=... date=DD/MM/YYYY note=...` | Sửa giao dịch đã lưu (có kiểm tra `revision`) |
| `/delete <mã_ngắn>` | Xóa mềm giao dịch |
| `/restore <mã_ngắn>` | Khôi phục giao dịch đã xóa mềm |
| `/export [YYYY-MM]` | Xuất tệp CSV (UTF-8 BOM, mở đẹp bằng Excel) |
| `<tệp .csv>` | Nhập hàng loạt giao dịch từ tệp CSV sao lưu (có xem trước & chống trùng) |
| `/recurring [add\|pause\|resume\|delete\|run]` | Quản lý lịch định kỳ (hỗ trợ gõ tự nhiên `ngày 5 tiền nhà 4tr VCB` hoặc dùng `\|`) |
| `/quick [add\|delete]` | Mẫu nhanh 1 chạm (hỗ trợ gõ tự nhiên `cà phê sáng 35k tiền mặt` hoặc dùng `\|`) |
| `/debt [all\|add\|settle\|delete]` | Sổ theo dõi Vay / Cho vay / Ứng tiền (có nút Đã trả 1 chạm) |
| `/ask <câu hỏi>` | Hỏi AI phân tích chi tiêu dựa trên số liệu D1 thật |

Mỗi trang hiển thị tối đa 10 giao dịch. Dùng **Trang trước** và **Trang sau** để đổi trang trong cùng tin nhắn. Với `/month`, `/year` và `/report`, chọn **Xem giao dịch** bên dưới báo cáo, sau đó chọn **Quay lại báo cáo** để xem lại tổng kết. `/today` và `/day` hiển thị chi tiết ngay dưới tổng kết ở trang đầu.

Các lệnh `/wallet`, `/category` và `/budget` mở danh sách kèm nút thao tác. Bấm nút rồi trả lời tin nhắn của bot bằng phần dữ liệu sau tên lệnh. Ví dụ, sau khi bấm **Thêm ví**, nhập `Tiền mặt | CASH | 500k`. Có thể gửi trực tiếp `/wallet add Tiền mặt | CASH | 500k`. Khi xem ngân sách tháng khác, nút thao tác mặc định dùng tháng đang xem.

### Hỏi về sổ

| Ví dụ | Phạm vi tính |
|---|---|
| `/ask Tháng này chi cho ăn uống bao nhiêu?` | Tổng chi của danh mục Ăn uống trong tháng. |
| `/ask Từ đầu năm đến nay uống cà phê hết bao nhiêu?` | Nếu không có danh mục cà phê, bot tìm từ khóa trong ghi chú. Ghi chú “latte” sẽ không khớp “cà phê”. |
| `/ask Khoản chi lớn nhất tháng trước là gì?` | Một giao dịch có số tiền lớn nhất, ưu tiên giao dịch mới nhất nếu bằng nhau. |
| `/ask Tháng này đi lại tốn hơn tháng trước bao nhiêu?` | Cùng bộ lọc cho hai kỳ, kèm chênh lệch. |

Có thể hỏi trực tiếp mà không cần `/ask`. Kiểm tra ngày và bộ lọc bot hiển thị. Khi không nêu kỳ, mặc định là đầu tháng đến hôm nay. Ngày đầu và cuối đều được tính. Trung bình tính theo giao dịch và làm tròn đến đồng. Bản tổng kết hiển thị tối đa 10 danh mục lớn nhất mỗi loại, tổng thu và tổng chi vẫn bao gồm tất cả danh mục.

AI nhận câu hỏi, tên ví và danh mục để chọn truy vấn. Worker kiểm tra tên, ngày, loại giao dịch và phép tính trước khi truy vấn. Bot không gửi danh sách 25 giao dịch gần nhất cho AI. Câu hỏi phân tích có thể dùng thêm một lượt AI để nhận xét dựa trên kết quả. Khi lượt nhận xét lỗi, bot vẫn hiển thị số liệu. Nếu không hiểu yêu cầu, bot đề nghị hỏi lại hoặc dùng các lệnh báo cáo.
