# Phase 2.5 — An toàn dữ liệu và độ tin cậy của sổ thu chi

**Trạng thái** — P0 đã kiểm chứng cục bộ và diễn tập Time Travel. P1 đã triển khai và kiểm chứng phục hồi cục bộ. P2 là đề xuất.

**Tài liệu liên quan** — [Kế hoạch dự án](plan.md) · [Thiết kế dữ liệu](database.md)

## 1. Mục tiêu và phạm vi

Mỗi thao tác hợp lệ chỉ được ghi sổ một lần, kể cả khi Telegram gửi lại sự kiện hoặc Worker dừng giữa chừng. Khi dữ liệu bị hỏng, người quản trị có thể khôi phục và kiểm chứng số dư từng ví trước khi mở lại bot.

Ưu tiên ghi sổ từ điện thoại qua Telegram trong hạn mức Cloudflare Free. Bot tiếp tục dùng Workers, D1, Workers AI và hai lịch cron hiện có. Duy trì báo cáo và CSV hằng tháng. Người dùng chủ động xuất toàn bộ sổ khi cần, không cần máy cá nhân chạy thường xuyên.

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

### P1 — Sao lưu thủ công và phục hồi thử

| Mốc | Công việc | Điều kiện hoàn thành |
|---|---|---|
| 2.5.7 | Thêm `npm run db:backup` dùng Wrangler xuất D1 từ xa vào `backups/` trên máy cá nhân | Tên tệp có thời gian UTC, không ghi đè, bỏ qua thư mục trong Git, báo lỗi nếu xuất dở |
| 2.5.8 | Thêm `npm run db:verify -- <file.sql>` để nhập thử vào D1 cục bộ trống, biệt lập | Phát hiện tệp hỏng và kiểm chứng dữ liệu mẫu theo mục 5, giữ nguyên DB phát triển và production |
| 2.5.9 | Viết hướng dẫn ngắn về sao lưu, chọn mốc phục hồi và chuyển sang DB đã kiểm chứng | Diễn tập được từ tệp SQL với dữ liệu giả và có đường quay lại DB cũ |

Không thêm cron, R2, Google Drive API, tác vụ sao lưu trong CI hoặc lệnh quản trị trên Telegram. Việc phục hồi production là thao tác quản trị có chủ đích.

### P2 — Ghi sổ ổn định trong hạn mức Free

1. Thử các tình huống ở mục 3 với AI bị gián đoạn. Tin nhắn đơn giản như “phở 45k, cà phê 25k” vẫn phải ra bản xem trước đúng số tiền. Nếu chưa đủ thông tin, yêu cầu nhập lại. Không tự ghi khi chưa xác nhận.
2. Đo CPU và số truy vấn cho một tin nhắn, một lô 100 dòng và nhiều lịch cùng đến hạn. Ghi riêng kết quả local và số đo trên Cloudflare. Chỉ tối ưu các luồng sát hạn mức hoặc đã gặp lỗi.
3. Giữ chat riêng làm luồng mặc định. Xem xét Group và Topics ở giai đoạn sau nếu cần tách báo cáo khỏi tin nhắn ghi sổ. Thống nhất nơi nhận báo cáo và CSV trước khi bật nhóm.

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
| P2-IN-01 | AI timeout, JSON sai, số tiền sai, ảnh mờ hoặc giọng nói rỗng | Chỉ cho xác nhận dữ liệu hợp lệ, yêu cầu nhập lại khi không thể phân tích |
| P2-IN-02 | Nhập lại CSV, sai cột hoặc ô chứa công thức | Không nhân đôi giao dịch theo ID, báo dòng lỗi và kiểm tra bảo vệ khi xuất CSV |

### Môi trường kiểm thử

- Dùng Vitest và [SQLite trong bộ giả lập D1](../tests/helpers/mock-d1.ts) cho các ca nhanh. Chọn phiên bản Node hỗ trợ `node:sqlite`.
- Kiểm tra hành vi batch, rollback và migration trên D1 cục bộ qua Wrangler. Dùng dữ liệu mẫu, đồng hồ cố định theo múi giờ Việt Nam và phản hồi Telegram, AI giả lập.
- Tách diễn tập Time Travel trên D1 từ xa dành riêng cho thử nghiệm khỏi CI thông thường. CI không cần khóa production. Bổ sung báo cáo độ phủ để tìm nhánh chưa kiểm thử.

## 4. Khi nào cần sao lưu?

| Nhu cầu | Cách xử lý |
|---|---|
| Xem lại giao dịch của một tháng | Dùng `/export YYYY-MM` hoặc CSV bot gửi hằng tháng. CSV không đủ để dựng lại toàn bộ sổ. |
| Khắc phục thay đổi sai gần đây | Theo [hướng dẫn Time Travel](disaster-recovery.md). Gói Free giữ lịch sử 7 ngày. Phục hồi ảnh hưởng toàn DB nên cần đối soát các giao dịch phát sinh sau mốc đã chọn. |
| Giữ bản độc lập lâu dài | Chạy lệnh sao lưu thủ công trước migration quan trọng hoặc khi muốn giữ một mốc sổ sách. Ưu tiên lúc ít ghi giao dịch vì [D1 Export](https://developers.cloudflare.com/api/d1/methods/export/) có thể tạm chặn truy vấn. |

Bản SQL chỉ chứa schema và dữ liệu D1. Giữ cấu hình triển khai và khóa bí mật riêng. SQL chứa thông tin tài chính dạng rõ, nên lưu trên thiết bị được bảo vệ và mã hóa trước khi chép lên kho đám mây cá nhân.

Nếu mất quyền truy cập Cloudflare, bản độc lập chỉ khôi phục được đến lần xuất gần nhất. Khoảng thời gian giữa hai lần xuất do người dùng lựa chọn.

## 5. Nghiệm thu P1

Xem [hướng dẫn sao lưu](backup-restore.md). Đã kiểm tra sổ mẫu và nhập thử bản xuất D1 từ xa vào D1 tạm ngày 12/12/2026. Không ghi đè DB đang chạy.

- [x] Dựng sổ mẫu có chuyển ví, giao dịch xóa mềm, ngân sách, khoản nợ đã tất toán và lịch định kỳ. Lưu số liệu đối chiếu trước khi xuất.
- [x] Xuất hai lần, kiểm tra tệp cũ còn nguyên. Chỉ công bố tệp hoàn chỉnh sau khi Wrangler thành công. Lưu SHA-256 kèm tệp để phát hiện thay đổi về sau.
- [x] Thử tệp rỗng, bị cắt và sai checksum. Lệnh kiểm tra phải báo lỗi và không chạm vào DB đang dùng.
- [x] Nhập tệp tốt vào DB trống. Kiểm tra schema, khóa ngoại, số dòng từng bảng, số dư từng ví, tổng tài sản, ngân sách và liên kết tất toán so với sổ mẫu.
- [x] Hướng dẫn phục hồi phải nêu cách tạm dừng ghi, giữ bản hiện trạng, đối soát giao dịch mới và kiểm tra trạng thái cron, bản nháp, update Telegram trước khi mở lại bot.
