# Sao lưu D1 thủ công

Dùng Node 24 và `npm ci` ở thư mục dự án. Đăng nhập bằng `npx wrangler login` nếu chưa có phiên Cloudflare. Kiểm tra binding `DB` trong `wrangler.jsonc` trỏ đúng sổ cần xuất.

## Sao lưu

Chọn lúc ít sử dụng, tránh giờ cron và đợi xuất xong rồi mới ghi giao dịch. [D1 Export](https://developers.cloudflare.com/api/d1/methods/export/) có thể chặn truy vấn tạm thời. Lệnh chạy trên máy cá nhân, không gọi Worker của bot.

```bash
npm run db:backup
```

Mỗi lần thành công tạo một thư mục mới trong `backups/` theo giờ UTC. Giữ chung `database.sql` và `database.sql.sha256`. Git bỏ qua thư mục này. SQL ở dạng rõ, bao gồm cả dữ liệu đã xóa mềm và bản nháp. Bảo vệ thiết bị, mã hóa trước khi chép lên kho cá nhân và giữ bản dự phòng ở nơi khác nếu cần. Tự quản lý số bản giữ lại.

## Kiểm tra

Chạy dòng lệnh do bước trên in ra, thay đường dẫn ví dụ bằng tệp thực tế.

```bash
npm run db:verify -- "backups/finance-YYYY-MM-DDThh-mm-ss.sssZ-xxxxxx/database.sql"
```

Chỉ dùng bản xuất tin cậy. SHA-256 phát hiện thay đổi sau khi xuất, không xác thực người tạo. Lệnh nhập SQL vào D1 tạm trong bộ nhớ, cần cổng loopback và tự đóng sau khi kiểm tra. Không đụng đến DB phát triển hoặc production. Lệnh đọc toàn bộ tệp vào RAM và phù hợp với sổ cá nhân nhỏ.

Đối chiếu số dòng, số dư từng ví, tổng tài sản và chi ngân sách hiển thị tại máy với sổ tại thời điểm xuất. Giữ kín đầu ra. Lệnh kiểm tra schema phiên bản 1, các bảng nghiệp vụ, khóa ngoại, tính toàn vẹn SQLite và liên kết tất toán. Kết quả đạt không bảo đảm mọi giao dịch mong muốn đều có trong bản xuất. Nếu lỗi, giữ bản tốt gần nhất, kiểm tra đường dẫn và tệp SHA-256, sau đó xuất lại nếu còn truy cập được nguồn.

## Khi cần phục hồi thật

1. Với sự cố gần đây, cân nhắc [Time Travel](disaster-recovery.md). Nếu dùng bản SQL, chạy bước kiểm tra trên trước. Xác định những thay đổi sau mốc sao lưu cần đối soát.
2. Tạm dừng webhook và cron, giữ các update đang chờ. Lấy bookmark và xuất hiện trạng nếu có thể. Lưu UUID của DB cũ và phiên bản Worker tương ứng.
3. Tạo D1 mới bằng tên chưa dùng. Dừng nếu tạo thất bại. Kiểm tra UUID vừa tạo, không nhập vào DB đang chạy. Bản xuất đã có schema nên không áp dụng migration khởi tạo trước khi nhập.

```bash
npx wrangler d1 create finance-recovery-example --update-config=false
npx wrangler d1 execute finance-recovery-example --remote --file="path/to/database.sql"
```

4. Kiểm tra khóa ngoại, migration, số dư, giao dịch và ngân sách trên DB mới so với kết quả kiểm tra cục bộ. Chỉ áp dụng migration còn thiếu nếu phiên bản Worker yêu cầu. Đối soát giao dịch sau mốc sao lưu theo ID, trạng thái nợ, kỳ cron, bản nháp và update Telegram để tránh ghi lặp.
5. Sau khi quản trị viên xác nhận, đổi tên và UUID đích của binding `DB` sang DB mới, triển khai phiên bản tương thích và kiểm tra `/health` cùng số dư trước khi mở lại luồng ghi. Nếu đối soát thất bại, giữ các nguồn ghi tạm dừng, trả binding và phiên bản Worker về trạng thái cũ rồi kiểm tra lại. Không xóa DB cũ trong quá trình này.

SQL chỉ chứa dữ liệu và schema D1. Mã nguồn, secrets và cấu hình Telegram cần được quản lý riêng.
