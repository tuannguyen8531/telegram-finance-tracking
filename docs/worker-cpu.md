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
