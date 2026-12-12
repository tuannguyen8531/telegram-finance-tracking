# Phase 2.5 — An toàn dữ liệu và độ tin cậy của sổ thu chi

**Trạng thái** — P0 đã kiểm chứng cục bộ và diễn tập Time Travel. Chờ lần chạy CI trên GitHub. P1 và P2 đang ở mức đề xuất.

**Tài liệu liên quan** — [Kế hoạch dự án](plan.md) · [Thiết kế dữ liệu](database.md)

## 1. Mục tiêu và phạm vi

Mỗi thao tác hợp lệ chỉ được ghi sổ một lần, kể cả khi Telegram gửi lại sự kiện hoặc Worker dừng giữa chừng. Khi dữ liệu bị hỏng, người quản trị có thể khôi phục và kiểm chứng số dư từng ví trước khi mở lại bot.

Ưu tiên kiểm thử các đường ghi dữ liệu và tập phục hồi trên D1 trước khi xây dựng kho sao lưu dài hạn. Giữ luồng CSV hiện có để người dùng tra cứu và trao đổi giao dịch. CSV không chứa đủ dữ liệu để dựng lại toàn bộ sổ.

## 2. Lộ trình và tiêu chí nghiệm thu

### P0 — Bảo vệ các nghiệp vụ đang chạy

| Mốc | Công việc | Điều kiện hoàn thành |
|---|---|---|
| 2.5.1 | Chạy `npm ci`, `npm run typecheck`, `npm test` trên môi trường sạch | Ghi lại phiên bản Node, số test đạt, lỗi có sẵn và cách tái hiện |
| 2.5.2 | Soạn `docs/disaster-recovery.md` và diễn tập D1 Time Travel trên D1 thử nghiệm | Lấy bookmark trước migration, tạo thay đổi mẫu, phục hồi và đối soát thành công |
| 2.5.3 | Bổ sung test tài chính, mô phỏng lỗi giữa các bước ghi và yêu cầu đồng thời | Có test cho từng tình huống P0 ở mục 3, ghi nhận rõ lỗi tái hiện được |
| 2.5.4 | Sửa lỗi đã tái hiện, ưu tiên tất toán và giao dịch định kỳ | Test tái hiện lỗi chuyển sang đạt, chạy lại yêu cầu không làm sai số dư |
| 2.5.5 | Kiểm thử từ webhook đến callback và dữ liệu lưu trong D1 | Yêu cầu trái phép không thay đổi sổ, xác nhận lặp chỉ tạo một kết quả |
| 2.5.6 | Tạo `.github/workflows/ci.yml` cho push và pull request | CI kiểm tra kiểu, áp dụng migration trên DB tạm và chạy các bộ test ngoại tuyến |

**Điều kiện kết thúc P0** — CI đạt trên môi trường sạch, có biên bản diễn tập phục hồi và không còn lỗi đã biết gây ghi trùng hoặc sai số dư trong các luồng đã kiểm thử.

### Kết quả P0 ngày 12/12/2026

- Môi trường sạch với Node 24.14.0 và `npm ci`. Ban đầu 37/37 test đạt, không có lỗi TypeScript. Sau thay đổi, 47/47 test đạt, kiểm tra kiểu và 6 migration cục bộ đều thành công.
- [Diễn tập phục hồi](disaster-recovery.md) đã kiểm chứng bookmark trên D1 thử nghiệm từ xa.
- [Các test P0](../tests/reliability.test.ts) tái hiện bốn lỗi trước khi sửa. Hai luồng ghi giao dịch và cập nhật trạng thái nợ hoặc kỳ cron đã được gom vào cùng batch. Webhook kiểm tra đồng thời người gửi và chat trước khi đánh dấu update. Bot giữ nút thử lại nếu lưu thất bại.
- [D1 cục bộ](../tests/d1.test.ts) kiểm tra rollback, bản nháp bị sửa đồng thời và lô 100 dòng. Mỗi lô dùng một câu INSERT đọc JSON. Thử nghiệm này chưa đo CPU hoặc tổng số truy vấn của toàn bộ webhook và cron trên Workers Free.
- [Workflow CI](../.github/workflows/ci.yml) chạy khi push hoặc mở PR. Để chạy lại trên bản sao sạch, dùng Node 24 và lần lượt chạy `npm ci`, `npm run cf-typegen`, `npm run typecheck`, `npm run db:migrate:local`, `npm test`. D1 thử nghiệm của Vitest chạy trong bộ nhớ và cần quyền mở cổng loopback.

### P1 và P2 — Sao lưu dài hạn và theo dõi

| Mốc | Ưu tiên | Công việc | Điều kiện hoàn thành |
|---|---|---|---|
| 2.5.7 | P1 | Viết `scripts/backup.mjs`, `scripts/restore.mjs` và `docs/backup-restore.md` | Xuất và phục hồi trọn vẹn DB mẫu, vượt qua kiểm tra ở mục 5 |
| 2.5.8 | P1 | Tự động sao lưu hằng ngày vào R2, áp dụng thời hạn lưu và cảnh báo | Thử thành công cả lịch chạy bình thường, chạy lại, lỗi tải lên và dọn bản cũ |
| 2.5.9 | P2 | Thêm `/backup`, `/backups`, `/backup_status` | Chỉ chủ tài khoản được thao tác, bot báo đúng trạng thái và không gửi nội dung DB |

Chỉ tự động hóa sau khi phục hồi thủ công thành công. Thao tác phục hồi thuộc CLI quản trị. Không cấp quyền phục hồi cho bot.

## 3. Ma trận kiểm thử

Giữ các test hiện có trong [finance-rules.test.ts](../tests/finance-rules.test.ts), [parser.test.ts](../tests/parser.test.ts) và [utils.test.ts](../tests/utils.test.ts). Đối chiếu từng dòng dưới đây với test hiện hữu trước khi bổ sung.

| Mã | Tình huống | Kết quả cần kiểm chứng |
|---|---|---|
| P0-FIN-01 | Chuyển ví, sửa, xóa mềm và khôi phục | Số dư từng ví đúng sau mỗi bước, tổng tài sản không đổi khi chuyển nội bộ |
| P0-FIN-02 | Hai yêu cầu lưu cùng mã hoặc sửa cùng revision | Chỉ một lần ghi có hiệu lực, yêu cầu còn lại không ghi đè dữ liệu mới |
| P0-FIN-03 | Một câu SQL lỗi giữa lô giao dịch hợp lệ | Không có giao dịch nào trong lô được lưu một phần |
| P0-FIN-04 | Tất toán đồng thời hoặc dừng sau khi tạo giao dịch | Khi thử lại, khoản nợ đã tất toán liên kết đúng một giao dịch, số dư chỉ thay đổi một lần |
| P0-FIN-05 | Cron chạy trùng, gián đoạn, gặp tháng ngắn hoặc giao dịch đã xóa mềm | Mỗi quy tắc tạo tối đa một giao dịch mỗi kỳ, không tự khôi phục khoản đã xóa |
| P0-FIN-06 | Đổi ngày giao dịch sang tháng khác | Ngân sách cả tháng cũ và tháng mới được tính lại đúng |
| P0-TG-01 | Sai secret khi đã cấu hình, sai người dùng hoặc sai chat | Không ghi sổ, không trả dữ liệu tài chính |
| P0-TG-02 | Gửi lại update, bấm lưu hai lần, bấm sau khi hủy hoặc hết hạn | Chỉ xác nhận hợp lệ đầu tiên có hiệu lực |
| P0-TG-03 | DB lỗi trước khi lưu hoặc Telegram lỗi sau khi lưu | Có cách thử lại khi chưa ghi, không ghi thêm khi chỉ gửi phản hồi thất bại |
| P1-IN-01 | AI timeout, JSON sai, số tiền sai, ảnh mờ hoặc giọng nói rỗng | Chỉ cho xác nhận dữ liệu hợp lệ, yêu cầu nhập lại khi không thể phân tích |
| P1-IN-02 | Nhập lại CSV, sai cột hoặc ô chứa công thức | Không nhân đôi giao dịch theo ID, báo dòng lỗi và kiểm tra bảo vệ khi xuất CSV |

### Hai luồng cần kiểm tra trước

- [Tất toán khoản nợ](../src/db/debts.ts) tạo giao dịch rồi cập nhật trạng thái nợ ở bước riêng. Mô phỏng lỗi tại bước cập nhật, sau đó gọi lại cùng yêu cầu. Nếu tái hiện trạng thái dang dở, đánh giá cách gộp hai lệnh ghi trong một D1 batch và kiểm tra điều kiện cập nhật khi có cạnh tranh.
- [Giao dịch định kỳ](../src/db/recurring.ts) dùng ID xác định trước và xử lý trùng khi cập nhật `last_run_month`. Kiểm tra cơ chế này khi chạy lại sau lỗi và khi hai lượt cron chồng nhau.

Đây là giả thuyết cần kiểm chứng. Mỗi bản sửa phải kèm test tái hiện được lỗi trước khi sửa.

### Môi trường kiểm thử

- Dùng Vitest và [SQLite trong bộ giả lập D1](../tests/helpers/mock-d1.ts) cho các ca nhanh. Chọn phiên bản Node hỗ trợ `node:sqlite`.
- Kiểm tra hành vi batch, rollback và migration trên D1 cục bộ qua Wrangler. Dùng dữ liệu mẫu, đồng hồ cố định theo múi giờ Việt Nam và phản hồi Telegram, AI giả lập.
- Tách diễn tập Time Travel trên D1 từ xa dành riêng cho thử nghiệm khỏi CI thông thường. CI không cần khóa production. Bổ sung báo cáo độ phủ để tìm nhánh chưa kiểm thử.

## 4. Thiết kế sao lưu

### Phục hồi sự cố gần đây

[D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) tự hoạt động với lịch sử 7 ngày trên Workers Free và 30 ngày trên Workers Paid. Xác minh gói đang dùng trước khi chọn mốc phục hồi. Trước mỗi migration production, lưu tên môi trường, ID database, bookmark, thời gian UTC và phiên bản mã nguồn vào nhật ký triển khai.

### Bản sao dài hạn

1. Dùng [D1 Export](https://developers.cloudflare.com/d1/best-practices/import-export-data/) để xuất schema và dữ liệu của toàn bộ bảng. Kiểm tra giới hạn xuất và ảnh hưởng đến các yêu cầu ghi trước khi chọn giờ chạy.
2. Nén SQL, mã hóa bằng AES-256-GCM với nonce riêng cho mỗi bản. Giữ khóa ngoài bucket và lưu bản dự phòng khóa ở nơi độc lập.
3. Lưu tệp mã hóa cùng `manifest.json` trong R2 riêng tư. Ghi mã bản sao, giờ UTC, phiên bản migration, mã khóa, kích thước và SHA-256 của tệp mã hóa. Lấy số dòng đối soát từ cùng bản xuất để tránh sai lệch khi bot đang hoạt động.
4. Xác minh tệp đã tải lên trước khi đánh dấu thành công. Nếu lỗi, cảnh báo quản trị viên và giữ bản tốt gần nhất. Dùng quyền tối thiểu cho tác vụ sao lưu.
5. Chọn nơi chạy lịch sau khi đo thời gian, bộ nhớ và kích thước tệp thực tế. Tách tác vụ xuất dữ liệu khỏi thời gian xử lý webhook.

| Loại bản sao | Lịch đề xuất theo giờ Việt Nam | Giữ lại |
|---|---|---|
| Ngày | Mỗi ngày, ngoài giờ cao điểm | 7 ngày |
| Tuần | Chủ nhật | 4 tuần |
| Tháng | Ngày đầu tháng | 12 tháng |
| Thủ công | Khi quản trị viên yêu cầu | Đến khi chủ động xóa |

Nếu một bản thuộc nhiều lịch, giữ theo thời hạn dài nhất. Bản sao R2 cùng tài khoản vẫn có rủi ro mất quyền truy cập cùng D1. Cân nhắc thêm bản ngoại tuyến mã hóa khi cần bảo vệ trước tình huống này.

## 5. Diễn tập phục hồi và nghiệm thu

- [ ] Dựng DB mẫu từ migration, có nhiều ví, chuyển khoản, ngân sách, nợ, giao dịch định kỳ và bản ghi đã xóa mềm.
- [ ] Xuất bản sao, kiểm tra checksum, xác thực khi giải mã và nhập vào DB trống biệt lập. Thử tệp hỏng, sai khóa và schema không tương thích. Các trường hợp lỗi phải dừng trước khi chuyển DB.
- [ ] So sánh danh sách bảng, số dòng, liên kết nợ với giao dịch, số dư từng ví, tổng tài sản và ngân sách từng tháng với dữ liệu mẫu.
- [ ] Kiểm tra trạng thái chờ xác nhận, lịch sử update Telegram và kỳ cron đã xử lý để tránh phát lại thao tác cũ khi mở bot.
- [ ] Ghi nhận thời gian phục hồi, khoảng dữ liệu có nguy cơ bị mất và cách xử lý các giao dịch phát sinh sau mốc sao lưu.
- [ ] Diễn tập lại sau thay đổi schema quan trọng và ít nhất mỗi quý.

**Khi phục hồi production**, tạm dừng các đường ghi và cron, lưu bản hiện trạng, xác nhận DB đích và mốc phục hồi. Đối soát các thay đổi sau mốc đó trước khi mở lại bot. Với bản SQL, ưu tiên chuyển binding sang DB mới đã kiểm chứng và giữ DB cũ để quay lại nếu cần. Với Time Travel, ghi lại bookmark trước phục hồi để có đường quay lại.
