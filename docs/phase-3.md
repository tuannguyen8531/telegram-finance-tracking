# Phase 3 — Web Dashboard cho sổ thu chi cá nhân

**Trạng thái** — Đã triển khai bản chỉ đọc (P0, P1) và báo cáo P3. P2 mở quyền ghi vẫn để sau. Chưa thay đổi schema D1.

## 1. Mục tiêu và quyết định kiến trúc

Tiếp tục ghi chi tiêu hằng ngày qua Telegram. Khi cần xem lại sổ, chủ tài khoản mở Dashboard trên máy tính hoặc điện thoại để xem biến động thu chi, tìm giao dịch và đối soát số dư. Chỉ mở quyền ghi sau khi đối chiếu được báo cáo với bot.

Dùng cùng repository và tài khoản Cloudflare, hai Worker triển khai độc lập và một D1 production. Mục tiêu là vận hành trong hạn mức Free, không cần mua tên miền.

```mermaid
flowchart LR
    T[Telegram] --> B[telegram-finance-tracking]
    C[Cron hiện tại] --> B
    B --> AI[Workers AI]
    B --> D[(D1 dùng chung)]
    U[Trình duyệt] --> A[Cloudflare Access]
    A --> W[finance-dashboard]
    W --> S[React Static Assets]
    W --> H[Hono API]
    H --> D
```

| Thành phần | Worker Bot | Worker Dashboard |
|---|---|---|
| Cấu hình | [wrangler.jsonc](../wrangler.jsonc) | `dashboard/wrangler.jsonc` |
| Đường dẫn | `/telegram/webhook`, `/health` | `/`, các trang SPA và `/api/*` |
| Xác thực | Giữ webhook secret, user ID và chat ID | Access giới hạn một email, API xác minh JWT |
| Binding | `DB`, `AI`, secrets Telegram, hai lịch cron | `DB` cùng database ID, cấu hình xác minh Access |
| Deploy | `npm run deploy` giữ nguyên | `npm run deploy:dashboard` |

Bot và Dashboard đọc cùng sổ. Web tải lại khi mở trang, thay đổi bộ lọc, bấm làm mới và sau thao tác ghi. Hiển thị thời điểm cập nhật gần nhất. Chưa cần đồng bộ thời gian thực, polling nền, đăng ký người dùng hay database thứ hai cho production.

## 2. Tổ chức mã nguồn

- `dashboard/src/` chứa React, TypeScript, Vite, Tailwind CSS, shadcn/ui, Recharts và Lucide. Tải thư viện biểu đồ theo nhu cầu (lazy-load). Không cài thư viện tạo `.xlsx` nặng trên trình duyệt; dùng xuất CSV UTF-8 BOM theo bộ lọc.
- `dashboard/api/` chứa Hono, xác thực, kiểm tra đầu vào và chuyển kết quả sang JSON. Cùng origin với SPA. Trình duyệt không có thông tin truy cập D1 hay token Telegram.
- `dashboard/wrangler.jsonc` trỏ tới API và thư mục build tĩnh. Cấu hình SPA fallback và [ưu tiên Worker cho đường dẫn API](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/) bằng `assets.run_worker_first` cho `/api` và `/api/*`. API không tồn tại phải trả JSON 404. Kiểm tra cả khi mở trực tiếp URL trên trình duyệt.
- Tái sử dụng [src/db](../src/db) và [src/utils](../src/utils) ở phía server. Tách kiểu dữ liệu gửi đến trình duyệt khỏi kiểu binding của Worker. Giữ cấu hình TypeScript, kiểu binding sinh tự động và đầu ra build riêng cho từng Worker.
- [migrations](../migrations) là nguồn schema duy nhất. Không cần thay đổi schema cho bản chỉ đọc. Chạy migration riêng một lần nếu thật sự cần. Khi thư viện chung thay đổi, kiểm thử cả hai Worker và lên lịch triển khai các phiên bản tương thích.

### Phong cách giao diện và bố cục

Giữ phong cách **Clean Financial Ledger**, ưu tiên đọc và đối chiếu số tiền VND. Dùng nền phẳng, viền nhẹ, biểu đồ 2D và biểu tượng Lucide SVG. Tránh gradient trang trí, kính mờ, bóng đậm, emoji và hiệu ứng đếm tiền. Chuyển động kéo dài 150–250 ms và tôn trọng `prefers-reduced-motion`.

#### Màu sắc và chữ số

| Vai trò | Chế độ sáng | Chế độ tối |
|---|---|---|
| Nền trang | `#F8FAFC` | `#0F172A` |
| Nền thẻ | `#FFFFFF` | `#192134` |
| Viền | `#E2E8F0` | `rgba(255,255,255,0.08)` |
| Chữ chính | `#0F172A` | `#F8FAFC` |
| Chữ phụ | `#475569` | `#94A3B8` |
| Màu chủ đạo | `#1E40AF` | `#60A5FA` |
| Thu nhập | `#047857` | `#34D399` |
| Chi tiêu và vượt ngân sách | `#DC2626` | `#F87171` |
| Chuyển ví | `#64748B` | `#94A3B8` |
| Cảnh báo ngân sách | `#B45309` | `#FBBF24` |

Kiểm tra độ tương phản tối thiểu 4,5:1 cho chữ thông thường trên nền thực tế. Mỗi giao dịch có nhãn loại, dấu `+` cho thu, `−` cho chi và biểu tượng hai chiều cho chuyển ví.

Dùng **Be Vietnam Pro** có đủ dấu tiếng Việt, phục vụ cùng Static Assets. Bật `tabular-nums` và căn phải các cột tiền. Hiển thị đủ số tiền nguyên theo dạng `1.250.000 đ`.

| Thành phần | Cỡ chữ | Độ đậm |
|---|---:|---:|
| Tiêu đề trang | 24px | 600 |
| Chỉ số chính | 24–28px | 600 |
| Tiêu đề thẻ | 16px | 600 |
| Nội dung | 14px | 400 |
| Số tiền giao dịch | 14px | 500 |
| Nhãn phụ | 12px | 400 |

#### Bố cục theo chiều rộng màn hình

Giữ bốn mục điều hướng **Tổng quan**, **Giao dịch**, **Ví & Danh mục**, **Ngân sách**. Thanh trên có bộ chọn tháng, nút làm mới và nút ẩn số tiền. Bổ sung xuất CSV ở P3. Luôn có nút đổi giao diện sáng/tối và thời điểm cập nhật gần nhất.

| Chiều rộng | Điều hướng và bố cục Tổng quan |
|---|---|
| Dưới 768px | Thanh dưới 4 tab, vùng chạm tối thiểu 44 × 44px. Xếp từ trên xuống theo thứ tự tổng tài sản, cặp thẻ thu và chi, chênh lệch, giao dịch gần nhất, biểu đồ gọn và ngân sách. |
| 768–1023px | Thanh bên thu gọn, bốn chỉ số xếp 2 × 2. Xếp biểu đồ thành một cột khi thiếu chỗ cho nhãn. |
| 1024–1279px | Thanh bên nhỏ, lưới linh hoạt. Chuyển bốn thẻ sang 2 × 2 nếu số tiền dài. |
| Từ 1280px | Thanh bên trái khoảng 220px, có nút đổi giao diện và mốc cập nhật. Nội dung dùng lưới 12 cột. |

Trên màn hình rộng, hàng đầu hiển thị bốn thẻ chỉ số. Hàng hai chia 7/5 cho biểu đồ xu hướng thu chi (chuyển nhanh giữa **7 ngày gần nhất** để bấm xem chi tiết từng ngày và **6 tháng** kết thúc ở tháng đã chọn) và biểu đồ thanh ngang chi theo danh mục, xếp giảm dần kèm số tiền và tỷ trọng. Hàng ba chia 5/7 cho tiến độ ngân sách và giao dịch gần nhất trong kỳ. Chọn giao dịch để mở bảng chi tiết bên phải.

#### Kỳ báo cáo và quyền riêng tư

- **Tổng tài sản hiện tại** luôn kèm thời điểm cập nhật. Đổi tháng chỉ thay đổi ba thẻ thu, chi, chênh lệch và dữ liệu theo kỳ. Ghi rõ tháng trên từng thẻ để tránh hiểu nhầm đây là số dư cuối tháng.
- **Chênh lệch tháng** bằng thu trừ chi. Nếu chênh lệch tháng trước dương, hiển thị phần trăm thay đổi so với tháng trước. Nếu bằng 0 hoặc âm, hiển thị mức tăng hoặc giảm bằng VND. Nếu thiếu dữ liệu đối chiếu, ghi “Chưa có dữ liệu so sánh”.
- **Ẩn số tiền** dùng nút Lucide Eye/EyeOff có nhãn truy cập. Che đồng thời số dư, chỉ số, giao dịch, ngân sách, bảng chi tiết, nhãn và chú giải khi rê chuột trên biểu đồ. Lưu lựa chọn trên trình duyệt và áp dụng trước lần hiển thị đầu tiên để tránh lộ số tiền khi tải lại. Chế độ này chỉ che trên màn hình, tệp CSV vẫn chứa số liệu thật.

#### Tiến độ ngân sách

Xác định trạng thái từ số tiền thực chi và hạn mức trước khi làm tròn tỷ lệ. Giữ ba trạng thái nghiệp vụ hiện có, tách thêm mức cảnh báo trong `WITHIN` ở giao diện.

| Tỷ lệ sử dụng | Nhãn | Màu và thông tin bổ sung |
|---|---|---|
| Dưới 80% | Trong hạn mức | Xanh, số tiền còn lại |
| Từ 80% đến dưới 100% | Sắp đạt hạn mức | Cam, số tiền còn lại |
| Đúng 100% | Đã đạt hạn mức | Cam, nhãn đậm, còn 0 đ |
| Trên 100% | Vượt hạn mức | Đỏ, số tiền vượt |

Thanh tiến độ dừng ở 100%. Nhãn vẫn hiển thị tỷ lệ thực tế. Ví dụ, chi 2.300.000 đ trên hạn mức 2.000.000 đ hiển thị 115% và “Vượt 300.000 đ”.

## 3. Lộ trình triển khai

### P0 — Dựng nền tảng và khóa truy cập

- [x] Tạo nhánh `feat/phase-3-web-dashboard` từ phiên bản đã tích hợp Phase 2.5. Thiết lập `npm run dev:dashboard`, `build:dashboard`, `test:dashboard` và `deploy:dashboard`. Tất cả lệnh Dashboard chỉ định rõ cấu hình riêng.
- [x] Dùng D1 cục bộ với migration hiện có và dữ liệu giả. Xác thực thử chỉ tồn tại trong môi trường test. Thiếu cấu hình xác thực khi chạy thật phải từ chối truy cập trước khi đọc DB.
- [x] Deploy khung không có binding D1 thật lên `finance-dashboard.<subdomain>.workers.dev`. Đặt tường minh `"preview_urls": false`, `compatibility_date` mới và bật `observability.enabled` cùng `observability.traces.enabled` trong `dashboard/wrangler.jsonc`. Bật [Cloudflare Access riêng cho Worker này](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/), chỉ cho phép email chủ sổ qua OTP hoặc Google. Giữ nguyên khả năng Telegram gọi webhook.
- [x] Mọi API [xác minh JWT của Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) gồm chữ ký (cache JWKS trong bộ nhớ isolate), issuer, audience, thời hạn và danh tính cho phép. Không tin riêng header email. Không ghi token, nội dung giao dịch hoặc tham số tìm kiếm vào log. Trả `Cache-Control: private, no-store` cho dữ liệu tài chính.
- [x] Kiểm tra trình duyệt ẩn danh, tài khoản ngoài danh sách, JWT sai hoặc hết hạn, gọi API trực tiếp và URL preview. Chỉ gắn D1 production sau khi các kiểm tra truy cập đạt.

**Nghiệm thu** — Chủ sổ mở được trang qua Access. Người khác không xem được dữ liệu. Deploy Dashboard không đổi URL, secrets, lịch cron hay phiên bản Worker Bot.

### P1 — Bản đầu tiên có thể sử dụng, chỉ đọc

| Trang | Nội dung và hành vi | API |
|---|---|---|
| Tổng quan | Chọn tháng, xem tổng số dư hiện tại, thu, chi, chênh lệch trong kỳ, xu hướng 7 ngày qua / 6 tháng và giao dịch gần nhất | `GET /api/overview?month=YYYY-MM` |
| Giao dịch | Lọc nhanh (Hôm nay, Hôm qua, 7 ngày qua, Tháng này, lùi/tiến từng ngày), tìm theo ghi chú bằng nút Tìm kiếm hoặc Enter, khoảng ngày, ví, danh mục và loại; gom nhóm kèm tổng theo ngày, mở chi tiết, phân trang 25 dòng, tối đa 100 | `GET /api/transactions`, `GET /api/transactions/:id` |
| Ví và danh mục | Số dư từng ví, danh mục thu chi và bộ lọc | `GET /api/wallets`, `GET /api/categories` |
| Ngân sách | Đã dùng, còn lại, đạt hoặc vượt hạn mức tháng | `GET /api/overview?month=YYYY-MM` |

Tổng quan trả kèm danh sách ví và ví mặc định để tránh tính số dư hai lần. Trang Ngân sách dùng dữ liệu từ Tổng quan. Chỉ tải danh mục khi mở Giao dịch hoặc Danh mục. Khi đổi tháng, ẩn số liệu khác kỳ ngay cả khi tải thất bại. Thẻ so sánh phải khớp cả hai tháng.

Dùng `getPeriodSummary`, `listTransactions`, `listTransactionPage` (phân trang theo cursor/keyset thay cho `OFFSET` sâu), `listWalletsWithBalances` và `listBudgetsWithUsage`. Bổ sung truy vấn gom nhóm 6 tháng trong một câu SQL (`GROUP BY substr(date, 1, 7), type` theo khoảng `date BETWEEN ? AND ?`) và ưu tiên lọc khoảng ngày `date BETWEEN` để tận dụng chỉ mục D1. Chọn đúng một tháng theo múi giờ của sổ, dùng VND nguyên. Loại giao dịch xóa mềm khỏi báo cáo. Chuyển ví làm đổi số dư từng ví, không cộng vào thu chi. Phân biệt số dư hiện tại với chênh lệch trong tháng đã chọn.

Trên điện thoại, ưu tiên số dư, thu chi và danh sách giao dịch. Trên máy tính, đặt biểu đồ và bảng chi tiết cạnh nhau khi đủ rộng. Có trạng thái đang tải, chưa có giao dịch, mất kết nối và phiên đăng nhập hết hạn (phát hiện qua HTTP `401`, phản hồi không phải JSON hoặc chuyển hướng Access dạng `opaqueredirect` khi gọi `fetch('/api/*')` với `redirect: 'manual'`, kèm nút tải lại toàn trang để đăng nhập lại). Biểu đồ có số liệu dạng chữ và không chỉ dùng màu để báo vượt ngân sách.

**Nghiệm thu** — So sánh cùng kỳ với Telegram trên sổ mẫu có chuyển ví, hoàn tác và giao dịch sát ranh giới tháng. Sau khi ghi bằng bot và tải lại trang, số dư và giao dịch khớp. Các phương thức ghi bị từ chối. Binding D1 vẫn có quyền ghi về mặt kỹ thuật nên cần kiểm thử giới hạn tại API.

**Kiểm tra giao diện P1**

- [ ] Thử cả hai chế độ màu ở 375, 768, 1024 và 1280px. Kiểm tra tiếng Việt, độ tương phản, điều hướng bàn phím, giảm chuyển động và số tiền hàng tỷ đồng không bị cắt.
- [ ] Bật ẩn số tiền, mở chi tiết, rê chuột trên biểu đồ, đổi trang rồi tải lại. Không để lộ số tiền trong các bước này.
- [ ] Đổi sang tháng cũ và xác nhận tổng tài sản vẫn ghi rõ thời điểm hiện tại. Thử kỳ trước dương, bằng 0, âm và thiếu dữ liệu.
- [ ] Thử ngân sách ở 79,99%, 80%, 99,99%, 100% và 115%. Kiểm tra nhãn, số tiền còn lại hoặc vượt và chiều dài thanh.

**Điểm dừng đề xuất** — Dùng P1 với dữ liệu thật trước khi quyết định mở P2. Nếu nhu cầu chính là xem báo cáo, có thể giữ bản chỉ đọc lâu dài.

### P2 — Chỉnh sửa sổ có kiểm soát

- [ ] Thêm, sửa, xóa mềm và khôi phục giao dịch qua các hàm nghiệp vụ chung. Dùng ID yêu cầu ổn định khi gửi lại. Khi sửa hoặc xóa, gửi revision hiện có. Nếu bot đã sửa trước, trả HTTP 409 và yêu cầu tải lại.
- [ ] Xác nhận thao tác ảnh hưởng số dư, kiểm tra Origin và chống CSRF cho mọi yêu cầu ghi. Không thay đổi dữ liệu qua GET. Hiển thị lỗi nhập liệu tại trường tương ứng.
- [ ] Làm mới số dư, ngân sách, bảng giao dịch và biểu đồ sau khi ghi. Không tự động ghi lại nếu phản hồi bị mất. Đối soát theo ID trước khi thử lại.
- [ ] Quản lý ví, danh mục và ngân sách sau khi luồng giao dịch đã ổn định. Giữ nghiệp vụ nợ, cron và mẫu nhanh trên Telegram trong đợt đầu.

**Nghiệm thu** — Hai tab sửa cùng giao dịch chỉ có một lần ghi hợp lệ. Thao tác lặp không tạo bản sao. Sửa ngày sang tháng khác cập nhật đúng cả hai tháng. Bot đọc đúng kết quả sau khi Web ghi.

### P3 — Báo cáo và xuất dữ liệu theo nhu cầu

- [x] So sánh các kỳ, xem chi tiết từ từng danh mục trên biểu đồ và xuất CSV UTF-8 BOM theo bộ lọc (chống thực thi công thức khi mở bằng Excel/Google Sheets).
- [x] Xuất báo cáo không thay thế [bản sao SQL](backup-restore.md). Không đưa thao tác khôi phục D1 lên giao diện Web.

CSV dùng bộ lọc đã áp dụng, bỏ qua từ khóa đang gõ. Mỗi tệp chứa tối đa 3.000 giao dịch mới nhất, đọc theo lô 500 dòng. Nếu còn giao dịch, API trả `X-Export-Truncated: 1` và giao diện đề nghị thu hẹp khoảng ngày. Kiểm tra cả trường hợp đúng 3.000 và 3.001 dòng.

## 4. Kiểm thử, hạn mức và vận hành

| Hạng mục | Cách kiểm tra |
|---|---|
| Hạn mức Free | [Tài nguyên tĩnh](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) được phục vụ trực tiếp. Hai Worker chia sẻ hạn mức tài khoản. Theo dõi CPU, số yêu cầu động và số dòng D1 đọc/ghi của cả hai trước và sau khi mở Dashboard. |
| Tải | Dùng sổ giả 10.000 giao dịch, 20 ví, 100 danh mục và 30 ngân sách. Kiểm tra phân trang ổn định, lọc nhanh và không tải toàn bộ sổ để vẽ biểu đồ. Đặt mục tiêu ban đầu dưới 10 câu SQL cho một lần tải trang tổng quan và đo lại trên Cloudflare. |
| CI | Chạy test Bot, test API và giao diện, typecheck cùng build thử hai Worker. Không dùng secrets production trong CI. Kiểm tra màn hình điện thoại và desktop, điều hướng bàn phím, đăng nhập lại và tải lại URL sâu. |
| Phát hành | Ghi nhận phiên bản Bot và Dashboard, kiểm tra binding, chạy dry-run, deploy riêng Dashboard rồi kiểm tra Access, API và webhook. Không chạy migration tự động khi deploy giao diện. |
| Quay lui | Nếu lỗi giao diện hoặc xác thực, khóa Access và quay về phiên bản Dashboard đã kiểm chứng. Nếu nghi sai dữ liệu, dừng ghi từ cả hai Worker, đối soát và dùng [quy trình phục hồi](disaster-recovery.md) khi cần. Rollback mã không hoàn tác thay đổi dữ liệu. |

Trước khi mở P2 hoặc thay đổi schema production, tạo và kiểm tra bản sao SQL thủ công. Các quyết định cần chốt lúc triển khai gồm email được phép truy cập, phương thức đăng nhập và có mở quyền ghi sau P1 hay không.
