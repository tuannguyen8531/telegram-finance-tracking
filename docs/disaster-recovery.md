# Phục hồi D1 bằng Time Travel

[Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) áp dụng cho D1 từ xa. Gói Free giữ lịch sử 7 ngày. Khôi phục sẽ thay đổi toàn bộ DB đích, kể cả trạng thái bot, cron và lịch sử migration. Bookmark chỉ dùng cho chính DB đã tạo ra nó.

## Trước khi áp dụng migration

1. Đối chiếu tài khoản, tên và UUID của DB với môi trường định thao tác. Dùng tên DB cụ thể, tránh nhầm binding giữa các môi trường.
2. Tạm dừng các nguồn ghi, kể cả cron và webhook. Bảo toàn các update đang chờ. Ghi lại giờ UTC, commit, migration, số giao dịch và số dư từng ví ở nơi riêng tư.
3. Chạy các lệnh dưới đây trong Bash. Lưu kết quả bookmark bên ngoài DB. Dừng nếu chưa lấy được bookmark hoặc thông tin môi trường không khớp.

```bash
npx wrangler d1 list
read -r -p "Verified database name: " DB_NAME
npx wrangler d1 time-travel info "${DB_NAME:?}" --json
```

Sau khi migration hoàn tất, kiểm tra schema, số dư và trạng thái bot trước khi mở ghi trở lại.

## Diễn tập trên DB dùng một lần

Dùng tên mới chưa có trong danh sách D1. Nếu bước tạo thất bại, dừng ngay. Không dùng DB đang có dữ liệu.

```bash
DB_NAME="tft-drill-$(date -u +%Y%m%d%H%M%S)"
npx wrangler d1 create "$DB_NAME" --update-config=false
npx wrangler d1 execute "$DB_NAME" --remote --command "CREATE TABLE ledger(id INTEGER PRIMARY KEY, amount INTEGER); INSERT INTO ledger VALUES(1,45000); SELECT SUM(amount) FROM ledger"
npx wrangler d1 time-travel info "$DB_NAME" --json
```

Lưu trường `bookmark` vừa nhận rồi mô phỏng thay đổi sau mốc đó.

```bash
npx wrangler d1 execute "$DB_NAME" --remote --command "UPDATE ledger SET amount=1; SELECT SUM(amount) FROM ledger"
```

Thực hiện mục phục hồi dưới đây. Sau đó kiểm tra tổng bằng truy vấn sau. Kết quả phải là 45000. Đối chiếu UUID rồi xóa riêng DB diễn tập qua Wrangler sau khi lưu biên bản.

```bash
npx wrangler d1 execute "$DB_NAME" --remote --command "SELECT SUM(amount) FROM ledger"
```

## Phục hồi theo bookmark

- Tạm dừng ghi. Xác định mốc tốt cuối cùng và các thay đổi hợp lệ sau mốc đó cần nhập lại. Ghi lại bookmark hiện trạng bằng lệnh info. Khi xử lý sự cố thật, lưu thêm bản xuất hiện trạng an toàn nếu có thể.
- Xác nhận đúng DB, phiên bản Worker tương thích với schema và phạm vi dữ liệu bị thay thế. Chỉ chạy sau khi người quản trị đồng ý phục hồi.

```bash
read -r -p "Verified recovery bookmark: " BOOKMARK
npx wrangler d1 time-travel restore "${DB_NAME:?}" --bookmark "${BOOKMARK:?}" --json
```

- Lưu `previous_bookmark` trong kết quả để có thể quay lại trạng thái ngay trước lần phục hồi. Nếu kiểm tra thất bại, giữ chế độ tạm dừng và đánh giá phục hồi lại với bookmark này.
- Với DB của bot, kiểm tra `PRAGMA foreign_key_check`, phiên bản migration và `/health`. So sánh số giao dịch còn hiệu lực, số dư từng ví kể cả ví đã lưu trữ, ngân sách, trạng thái nợ và giao dịch tất toán với mốc đối soát. Xem lại các kỳ cron, update đã xử lý và bản nháp còn hạn trước khi mở webhook.
- Đối soát và nhập lại từng thay đổi hợp lệ bị mất theo ID, tránh chạy lại toàn bộ update. Chỉ mở cron và webhook sau khi xác minh số dư cuối cùng.

## Biên bản ngày 12/12/2026

Wrangler 4.173.1, D1 từ xa riêng `tft-p0-drill-261212`. Đã tạo bảng mẫu, ghi nhận tổng 45.000, lấy bookmark, sửa tổng thành 1, phục hồi theo bookmark và đọc lại đúng 45.000. DB tạm đã được xóa. Phạm vi diễn tập là thao tác Time Travel trên dữ liệu giả. Đối soát toàn bộ schema và thử bản sao độc lập thuộc P1.
