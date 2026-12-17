# Đo CPU của Worker

Chạy từ thư mục gốc với Node 24 và các gói đã cài theo lockfile.

```bash
out=$(mktemp -d)
node_modules/.bin/esbuild scripts/bench-worker.ts --bundle --platform=node --format=esm --outfile="$out/bench.mjs"
node "$out/bench.mjs"
node --cpu-prof --cpu-prof-dir="$out" "$out/bench.mjs"
```

Script dùng SQLite trong bộ nhớ, dữ liệu giả và phản hồi AI giả lập. Không cần token. Khi so sánh hai phiên bản, dùng cùng script ở cả hai bản. Script làm nóng 30 lượt rồi lấy trung vị của 7 lô, tính bằng micro giây CPU mỗi thao tác. Tách lần chạy profiler khỏi số liệu benchmark.

Trung vị của ba lần chạy trên Node 24.14.0, so với `543cc63` cùng máy.

| Tác vụ | Trước (µs) | Sau (µs) |
|---|---:|---:|
| Định dạng câu ngắn | 1,17 | 0,86 |
| Định dạng báo cáo 120 dòng | 24,99 | 18,89 |
| Phân tích bản nháp bằng quy tắc | 8,89 | 7,90 |
| Reply không khớp trong 20 bản nháp | 63,88 | 34,27 |
| Phân tích hai bước | 263,16 | 169,32 |
| Hỏi số dư với 1.000 khoản nợ | 2.031,28 | 167,70 |

Thời gian local gồm cả SQLite chạy trong tiến trình Node. Để kiểm tra hạn mức Worker, dùng CPU time trên Cloudflare theo phiên bản. Tách cron và HTTP. Loại các lượt kiểm tra /health khi so sánh webhook. Số liệu tổng hợp theo phiên bản có thể lẫn nhiều loại thao tác.

Trong Workers Logs, tìm sự kiện `worker_task`, đối chiếu với bản ghi invocation theo request ID để xem CPU. Trường `task` chỉ nhận nhãn cố định. `firstInIsolate` đánh dấu tác vụ đầu tiên được ghi trong isolate, chỉ dùng để khảo sát ảnh hưởng khởi tạo. Log này không chứa câu hỏi, dữ liệu sổ, mã người dùng hay token.

## Đo toàn bộ webhook

Từ thư mục gốc, chạy với SQLite trong bộ nhớ và Telegram, AI giả lập.

```bash
out=$(mktemp -d)
node_modules/.bin/esbuild scripts/bench-webhook.ts --bundle --platform=node --format=esm --outfile="$out/webhook.mjs"
node "$out/webhook.mjs"
```

Script kiểm tra phản hồi của cả hai lệnh với bốn ví, tắt ghi log ra terminal và không gửi request ra ngoài. Mỗi lệnh chạy 30 lượt làm nóng và 7 lô 100 lượt. Dùng cùng script trên hai bản, lấy trung vị của 5 lần chạy xen kẽ trên Node 24.14.0.

| Lệnh | Bản 07560c0 (µs) | Sau tối ưu lần hai (µs) |
|---|---:|---:|
| /balance | 417,55 | 344,07 |
| /ask Tổng tài sản hiện tại là bao nhiêu? | 400,07 | 382,42 |

Hai nhóm mẫu /ask có khoảng dao động chồng lấn. Để kiểm tra trên production, đối chiếu nhãn `balance` và `ai_ask` với CPU của từng invocation từ lưu lượng sử dụng thường ngày.
