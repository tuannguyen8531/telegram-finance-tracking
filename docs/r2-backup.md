# Sao lưu toàn bộ D1 vào R2 từ Dashboard

**Trạng thái** — Đợt 3 đã được kiểm thử trên Worker riêng với sổ giả. Bucket Standard `finance-backups` đã tạo, r2.dev bị tắt và không có tên miền công khai. Đã phát hành Dashboard production ngày 15/12/2026 với phiên bản `255e1b90-7859-4b42-abaa-3cfe4c1380a2`. Đã kiểm tra bản SQL dự phòng trước khi phát hành, các binding và chuyển hướng Access cho khách chưa đăng nhập. Bản đầu tiên tải từ Dashboard production đã qua kiểm tra SHA-256 và phục hồi trên D1 tạm. SQL khớp từng byte với bản dự phòng trước khi phát hành. Chưa có cron sao lưu SQL.

## Sử dụng trên Dashboard

1. Vào **Sao lưu** (`/backups`), chọn **Tạo bản sao lưu**. Kiểm tra thời điểm bản sẽ bị thay thế rồi xác nhận. Tránh lúc bot đang bận vì D1 có thể tạm khóa trong khi xuất.
2. Giữ trang mở để trình duyệt tải SQL vào bộ nhớ và tính SHA-256. Dung lượng truyền về máy xấp xỉ một bản SQL, chưa tính lần tải về để lưu. Nếu mất mạng, tải lại trạng thái. Mở lại trang để tiếp tục tác vụ còn hạn. Không cần tạo lại từ đầu.
3. Khi bản mới xuất hiện trong lịch sử, tải **SQL** và **SHA-256** về cùng thư mục. Tệp SQL chứa dữ liệu tài chính ở dạng rõ. Giữ một bản ở nơi an toàn ngoài tài khoản Cloudflare.
4. Kiểm tra bằng `npm run db:verify -- "đường-dẫn/tệp.sql"` và đối chiếu số liệu. Xem [hướng dẫn phục hồi](backup-restore.md) khi cần. Dashboard không có nút khôi phục hoặc xóa tùy ý.

## Thiết lập trước khi phát hành

Dùng đúng tài khoản Cloudflare của sổ. Xác nhận `BACKUP_DATABASE_ID` trùng UUID binding `DB` và `BACKUPS` trỏ đến bucket riêng tư trong [dashboard/wrangler.jsonc](../dashboard/wrangler.jsonc). Khi đổi D1 phục hồi phải đổi cả hai UUID. Cấu hình Access hiện có vẫn bắt buộc. Tắt traces trên Dashboard để tránh ghi URL ký số vào trace của subrequest.

Tạo token riêng với D1 Edit cho tài khoản phù hợp. Token cấp cho Worker thử nghiệm không tự chuyển sang Dashboard. Trong thư mục gốc, nhập lần lượt Account ID và token khi Wrangler nhắc. Các lệnh secret cập nhật Worker thật. Không nhập token vào mã nguồn, đối số lệnh hay hội thoại.

```bash
npx wrangler secret put BACKUP_ACCOUNT_ID -c dashboard/wrangler.jsonc
npx wrangler secret put D1_EXPORT_TOKEN -c dashboard/wrangler.jsonc
npm run deploy:dashboard
```

Khi thử cục bộ, dùng D1 và R2 thử nghiệm, đặt lại cả UUID xuất và tài khoản tương ứng. Binding DB cục bộ không làm cho REST API D1 Export trở thành cục bộ. Nếu thiếu cấu hình, trang Sao lưu báo chưa cấu hình và không gọi D1 Export.

## Mục tiêu và phạm vi

Chủ sổ có thể dùng điện thoại để tạo, xem và tải lại bản SQL đầy đủ của D1. Tiếp tục ghi giao dịch qua Telegram. Giữ nguyên CSV tháng, [Time Travel](disaster-recovery.md) và [quy trình SQL trên máy cá nhân](backup-restore.md). Không mở chức năng sửa sổ, xóa bản sao tùy ý hoặc phục hồi production trên Web.

| Quyết định đề xuất | Cách thực hiện |
|---|---|
| Hạ tầng | Dùng Worker `finance-dashboard` và D1 hiện tại. Gắn R2 Standard riêng tư `finance-backups` qua binding `BACKUPS` trong `dashboard/wrangler.jsonc`. Không đổi Worker Bot hoặc schema D1. |
| Lịch sử | Giữ 7 ngày có bản sao thành công gần nhất, mỗi ngày một bản theo múi giờ của sổ. Không đặt hạn xóa 365 ngày. |
| Cách tạo | Thủ công trước. Sau nghiệm thu, có thể bật lịch tháng dùng chung 7 vị trí. |
| Tệp | SQL đầy đủ, gồm schema, giao dịch đã xóa mềm và trạng thái bot. Không áp dụng giới hạn 3.000 dòng của CSV. Kèm SHA-256, không nén ở bản đầu. |
| Chi phí | Ước tính 7 bản × 12 MB ≈ 84 MB sau 10 năm ở mức 10 giao dịch/ngày. Theo dõi tổng sử dụng của tài khoản theo [giá R2 Standard](https://developers.cloudflare.com/r2/pricing/). |

**Ví dụ** — Có 7 bản từ tháng 6 đến tháng 12. Tạo thành công ngày 01/01 thì loại bản tháng 6. Tạo lại ngày 01/01 chỉ thay bản của ngày đó. Nếu tạo thêm vào 02/01 thì loại bản tháng 7. Bảy ngày sao lưu liên tiếp có thể thay hết lịch sử tháng. Tải bản cần giữ lâu về nơi độc lập trước khi thử nghiệm nhiều lần.

## Đợt 1 — Kiểm chứng với dữ liệu giả

Chạy `npx vitest run tests/r2-backup.test.mjs` với Node 24. Miniflare chạy Worker, D1 và R2 cục bộ. Kiểm thử mô phỏng API polling và máy chủ tải tệp, dùng câu lệnh export D1 cục bộ của Wrangler để tạo SQL. Mã [backup.ts](../dashboard/api/backup.ts) chưa nối với route hay cron.

- [x] Xuất và nhập lại sổ mẫu nhỏ và sổ 10.000 giao dịch qua `verifyBackup`. Đối chiếu SHA-256 độc lập và số dư sau khi nhập.
- [x] Truyền tệp giả 16 MiB có Content-Length, xác minh checksum ở R2 mô phỏng và đối chiếu bằng Node. Đã thử lỗi HTTP, tệp rỗng, thiếu độ dài và phản hồi JSON. Token chỉ đi đến API D1.
- [x] Thử một PUT và một GET R2 cho bản nhỏ. Truyền thẳng body vào PUT để giữ độ dài luồng. Dùng GET ở request sau để kiểm tra ETag và kích thước trước khi băm bằng Web Crypto. GET thay cho HEAD trong thử nghiệm. Khóa tệp dùng UUID, ngày nằm trong chỉ mục.

### Kết quả trên Cloudflare ngày 15/12/2026

- [x] Worker riêng `finance-backup-probe-54ae0fd2`, D1 `finance-backup-test` và R2 Standard `finance-backups-test`. Worker không mở URL công khai. Đã gỡ lịch tạm sau phép thử. Khóa R2 chặn lượt xuất thứ hai.
- [x] Sau nghiệm thu production, đã xóa Worker, D1, bucket R2 thử nghiệm cùng dữ liệu giả và khóa ký JWT thử nghiệm cục bộ. Giữ bộ kiểm thử Miniflare trong repo.
- [x] Worker Secret `D1_EXPORT_TOKEN` gọi [D1 Export](https://developers.cloudflare.com/api/d1/methods/export/) thành công. Quyền yêu cầu theo [Cloudflare](https://developers.cloudflare.com/d1/observability/debug-d1/#error-10000-and-token-permissions) là D1 Write (Edit). Token có thể ảnh hưởng các D1 khác cùng tài khoản. Không đưa vào Git, frontend hoặc log.
- [x] Phản hồi có Content-Length. Worker truyền 3.259.252 byte sang R2 và đọc lại tính SHA-256. Tệp tải xuống khớp từng byte với SQL xuất độc lập bằng Wrangler. `verifyBackup` xác nhận checksum, nhập thử đủ 10.000 giao dịch và đối soát số dư −400.000.000 VND.
- [x] **Đo ban đầu trước tối ưu.** Một lượt cron chạy trọn quy trình báo `outcome=ok`, 7.942 ms thời gian thực (7,942 giây), 27 ms CPU. [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) quy định 10 ms CPU mỗi lần gọi HTTP hoặc cron. Không lấy số đo của lượt chỉ kiểm tra khóa làm chi phí sao lưu. Chưa đo riêng từng bước, bộ nhớ hoặc thời gian D1 chặn truy vấn.

### Tách request và đo lại trên Worker thử nghiệm

Worker riêng được gọi qua service binding, không mở URL công khai. Với cùng SQL 3.259.252 byte, đọc R2 rồi dùng DigestStream có lượt tốn 30–38 ms CPU. Đổi sang `crypto.subtle.digest` trên ArrayBuffer cho kết quả SHA-256 giống hệt, mất 5 ms trong ba lần thử riêng.

Ba lượt sau đã tính cả chi phí đọc và cập nhật trạng thái tác vụ trong R2 theo ETag. Mỗi ô là CPU của một request độc lập, đơn vị ms.

| Bước | Lượt 1 | Lượt 2 | Lượt 3 |
|---|---:|---:|---:|
| Gọi D1 Export | 2 | 1 | 1 |
| Poll hoàn tất và truyền SQL vào R2 | 2 | 3 | 2 |
| Đọc R2, kiểm tra và tính SHA-256 | 6 | 5 | 5 |

Ba kết quả có cùng SHA-256 với SQL đối chứng. Tải lại bản cuối, so khớp từng byte và phục hồi đủ 10.000 giao dịch, số dư −400.000.000 VND.

- [x] Đợt 3 đã thay thế băm trong Worker và bỏ ngưỡng 4 MiB. Thử nghiệm với sổ giả được mô tả bên dưới.
- [ ] Đo chi phí tải khóa Access thực tế và bộ nhớ trình duyệt trên thiết bị di động với sổ lớn.
- [ ] Đo thời gian D1 chặn truy vấn. Nếu triển khai cron, tách các bước thành các lần gọi độc lập và đo lại. Không cộng dồn các bước trong một lần gọi rồi áp dụng kết quả ở bảng trên.

## Đợt 2 — Tạo và lưu an toàn

[Bộ điều phối](../dashboard/api/backup-jobs.ts) chạy phía server, dùng chỉ mục `backups/<databaseId>/index.json`. Trong Đợt 3, gọi `startBackup`, `listBackups` và `advanceBackup` sau khi kiểm tra Access. Gọi `cleanupBackups` ở yêu cầu bảo trì riêng sau khi lưu, kể cả khi cần thử lại việc dọn. Lệnh liệt kê chỉ đọc. Múi giờ, UUID D1 và nguồn tạo do server chọn.

- Mã yêu cầu được nhớ 24 giờ, lâu hơn nếu bản còn trong lịch sử. Khoảng chờ giữa hai lượt tạo là 60 giây. Tác vụ đang chạy dùng chung một mã giữa các tab.
- Khóa khởi tạo và polling có hiệu lực 120 giây. Tác vụ có bookmark hoặc tệp chờ xác minh hết hạn sau 30 phút không tiến triển. Chờ từ 2 đến 15 giây giữa các lần poll, dừng sau 3 lỗi liên tiếp. Khi mất phản hồi lúc khởi tạo, trạng thái `unknown` yêu cầu đối soát trước khi dùng mã mới.
- Khóa riêng bước xác nhận khi ghi bản đã kiểm tra sang R2. Chỉ lượt khớp ETag chỉ mục mới được công bố. Không trả bookmark, ETag, khóa R2 hay URL ký số trong danh sách.
- Dọn theo từng trang 100 tệp, chỉ xét thư mục SQL riêng của DB. Tệp đã thay thế được dọn sau khi công bố bản mới. Tệp mồ côi phải quá 24 giờ. Dừng nếu mất chỉ mục mà vẫn còn tệp, hoặc nếu chỉ mục hỏng.
- [Kiểm thử cục bộ](../tests/backup-jobs.test.mjs) bao gồm 8 ngày, thay cùng ngày, chạy song song, qua nửa đêm, tiếp quản khóa, hỏng chỉ mục, lỗi ghi/xóa và dọn tệp. Trên Cloudflare đã thử hai yêu cầu đồng thời và thay bản cùng ngày. Chưa chạy qua 8 ngày thật.
- Với SQL 3.259.252 byte, lần đầu xác minh tốn 6 ms CPU, lần thay bản có lượt tốn 11 ms. Đã bỏ bước ghi khóa trước khi đọc SQL, giữ kiểm tra ETag khi công bố. Lượt thay bản sau điều chỉnh dùng 12 ms CPU cho bước xác minh, còn các request khác tối đa 6 ms. Bản mới vẫn khớp từng byte và phục hồi đủ 10.000 giao dịch. Chưa đạt mục tiêu CPU 10 ms một cách ổn định. Trước khi phát hành cần thử băm trong trình duyệt cho luồng thủ công, ràng buộc kết quả với đúng tác vụ và phiên bản tệp bất biến. Không tự động áp dụng cách này cho cron.

### Trình tự xử lý

1. Dashboard gửi yêu cầu tạo với mã yêu cầu ổn định. Worker kiểm tra Access, giới hạn tần suất và chỉ cho một tác vụ chạy. Nếu có tác vụ đang chạy, trả trạng thái hiện có. Dùng một tệp chỉ mục riêng trên R2, cập nhật có điều kiện theo ETag (`onlyIf`). Tạo lần đầu với điều kiện chưa tồn tại. Ghi mã tác vụ, hạn giữ khóa và danh sách bản tốt trước khi gọi export.
2. Gọi D1 Export. Lưu bookmark để tiếp tục đúng tác vụ. Mỗi lần kiểm tra gọi một bước, tăng dần khoảng chờ nếu còn chạy. Trình duyệt đóng thì có thể tiếp tục khi mở lại trang. Nếu mất phản hồi lúc khởi tạo và chưa có bookmark, báo trạng thái chưa xác định, không tự tạo liên tiếp.
3. Khi D1 báo hoàn tất, Worker lấy SQL từ `signed_url` ngay trong phiên xử lý. Không gửi URL cho trình duyệt hoặc lưu vào chỉ mục. Kiểm tra HTTP, nội dung lỗi, số byte khác 0 và độ dài nhận được. Ghi vào khóa mới `backups/<databaseId>/sql/<uuid>.sql`. Mỗi lần thử ghi dùng UUID riêng.
4. Lưu trạng thái nội bộ `uploaded` kèm khóa tệp, kích thước và ETag. Trình duyệt lấy tệp tạm, kiểm tra số byte, tính SHA-256 rồi gửi mã băm. Worker so ETag và kích thước với chỉ mục, chuyển luồng từ tệp tạm sang một khóa mới kèm tham số `sha256` của R2. Nếu checksum sai, R2 từ chối ghi. Tệp tạm được đưa vào danh sách chờ dọn khi công bố thành công. Khi đã xác minh thành công, lưu mã băm, thời điểm, nguồn tạo, kích thước và khóa tệp trong chỉ mục. Chỉ công bố bản mới nếu mã tác vụ và ETag còn khớp. Tính ngày lưu theo thời điểm bắt đầu tác vụ, kể cả khi hoàn tất sau nửa đêm. Gộp cùng ngày, sắp mới trước, giữ 7 ngày và đánh dấu khóa bị thay thế để dọn.
5. Sau khi cập nhật chỉ mục thành công mới xóa các khóa đã loại. Nếu xóa lỗi, báo chờ dọn và thử lại ở lần bảo trì tiếp theo. Có thể tạm có hơn 7 tệp vật lý. Đối chiếu lại chỉ mục trước khi dọn tệp mồ côi, bỏ qua tác vụ đang chạy và tệp mới. Không xóa khi không đọc được chỉ mục.
6. Khi timeout, hết hạn URL, lỗi R2 hoặc tranh chấp cập nhật, đọc lại trạng thái trước khi thử lại. Khóa hết hạn cho phép tác vụ mới tiếp quản bằng ETag. Tác vụ cũ không được công bố kết quả hoặc xóa bản đang giữ. Nếu chưa công bố thành công, giữ nguyên lịch sử trước đó.

**Phân biệt** — Lưu thành công xác nhận đã nhận và ghi đủ tệp. Chỉ sau khi nhập thử và đối soát mới có thể xác nhận khả năng phục hồi. Trước khi bật dọn tự động trên production, kiểm tra bản đầu tiên bằng CLI.

## Đợt 3 — Dashboard và bảo vệ truy cập

Thử nghiệm ngày 15/12/2026 dùng giao diện build chạy trong jsdom, Worker Cloudflare riêng, JWT ký bằng khóa thử nghiệm, D1 và R2 thử nghiệm. Phiên ẩn danh bị từ chối. Lượt tạo, tải tệp tạm, xác nhận, dọn và tải lại SQL cùng SHA-256 dùng tối đa 6 ms CPU mỗi request trong lượt đo. Bản tải lại khớp 3.259.252 byte với bản đối chứng, phục hồi đủ 10.000 giao dịch và số dư −400.000.000 VND. Sau khi phát hành, chủ sổ đã tải thành công cả hai tệp từ Dashboard production.

Trang **Sao lưu** hiển thị lần thành công gần nhất, số bản trên 7, tổng dung lượng, thời điểm, nguồn tạo và nút tải SQL cùng SHA-256. Trước khi tạo, cảnh báo D1 có thể tạm bận và chỉ rõ bản nào sẽ bị thay thế. Khóa nút trong lúc chạy. Cho phép tiếp tục tác vụ khi tải lại trang. Chỉ kiểm tra tiến độ khi đang có tác vụ.

| API | Hành vi |
|---|---|
| `GET /api/backups` | Trả lịch sử và trạng thái an toàn, không trả bookmark, khóa nội bộ hay URL ký số. |
| `POST /api/backups` | Tạo hoặc trả lại tác vụ đang chạy. |
| `GET /api/backups/:id/pending` | Chỉ đọc SQL tạm của tác vụ đang chờ băm và còn hạn. |
| `POST /api/backups/:id/advance` | Gửi `{}` để poll, `{"sha256":"…"}` để xác nhận hoặc `{"cleanup":true}` để dọn các tệp do chỉ mục xác định. |
| `GET /api/backups/:id/sql` và `GET /api/backups/:id/sha256` | Chỉ tải ID còn trong chỉ mục. Trả tệp đính kèm cùng tên gốc, dạng `finance-YYYY-MM-DD-<id>.sql` và `.sql.sha256`. Checksum gồm chuỗi hex và xuống dòng, tương thích CLI. |

- [x] Giữ xác minh JWT và email cho mọi API trong `dashboard/api/index.ts`. Chỉ ngoại lệ cho hai POST nêu trên, kiểm tra Origin cùng nguồn, JSON và CSRF. Không tạo, tiếp tục hoặc dọn bản sao bằng GET/HEAD. Giữ 405 cho thao tác ghi sổ.
- [x] Trả `Cache-Control: private, no-store`. Không nhận tên bucket, URL, khóa tệp hay UUID D1 từ client. Không ghi SQL, token, bookmark hoặc URL ký số vào log. Kiểm tra cả traces tự động của subrequest và tắt nếu lộ URL.
- [x] Thiếu cấu hình backup chỉ vô hiệu hóa chức năng này. Số dư, giao dịch và báo cáo vẫn dùng được. Tệp SQL chứa dữ liệu nhạy cảm ở dạng rõ, cần bảo vệ thiết bị và mã hóa khi lưu ngoài.

## Đợt 4 — Lịch tháng tùy chọn

Sau khi bản thủ công ổn định, đề xuất bật cron trên Dashboard lúc 03:00 giờ Việt Nam ngày 1, thử lại ngày 2 và 3 khi chưa thành công. Dùng lịch UTC `0 20 * * *` và kiểm tra ngày địa phương trong handler để xử lý đúng ranh giới tháng. Không trùng hai lịch Telegram lúc 08:00 và 22:00.

- [ ] Dùng chung hàm tạo, khóa và quy tắc giữ 7 bản. Mỗi lượt cron chỉ xử lý một bước, lưu bookmark và trạng thái cho lượt tiếp theo. Cần thiết kế lịch tiếp tục trong ngày trước khi bật tự động. Cần cơ chế xác minh độc lập vì luồng thủ công hiện phụ thuộc trình duyệt.
- [ ] Ghi nhận tháng hoàn tất cùng lần cập nhật chỉ mục. Bản thủ công thành công trong tháng trước lượt cron cũng được tính cho tháng đó. Nếu thất bại cả ba ngày, hiển thị cảnh báo và cho tạo lại thủ công. Không lưu bot token trên Dashboard.

## Nghiệm thu và quay lui

- [ ] Thử hai tab đồng thời, gửi lại cùng mã, đóng tab, mất mạng, khóa hết hạn, cron trùng thao tác tay và qua nửa đêm. Kiểm tra đúng 7 bản, bản thứ 8, thay cùng ngày, lỗi ghi, lỗi cập nhật chỉ mục và lỗi xóa. Bản lỗi không làm mất bản tốt.
- [ ] Thử truy cập ẩn danh, sai email, khác Origin, ID không hợp lệ và URL bucket công khai. Xác nhận không lấy được SQL. Chạy test Bot và Dashboard, typecheck, build và dry-run riêng Dashboard.
- [ ] Tải cả hai tệp vào cùng thư mục. Chạy `npm run db:verify -- "đường-dẫn/tệp.sql"` trên máy cá nhân, đối chiếu số dư, giao dịch, ngân sách và thử sửa một byte để xác nhận kiểm tra thất bại. Lưu định kỳ một bản ngoài tài khoản Cloudflare.
- [ ] Khi phát hành, tạo bản CLI dự phòng trước, triển khai riêng Dashboard, thử một lần vào giờ ít dùng và kiểm tra Telegram sau export. Chỉ bật lịch khi đã quyết định dùng tự động.
- [ ] Nếu lỗi, tắt lịch và API backup, quay về phiên bản Dashboard trước, thu hồi token nếu cần. Giữ nguyên bucket, D1 và Worker Bot. Khi phục hồi thật, dùng [quy trình nhập vào D1 mới](backup-restore.md) và kiểm tra lại binding của cả hai Worker cùng UUID xuất SQL.
