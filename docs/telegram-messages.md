# Danh mục tin nhắn Telegram

## Quy ước sau khi chuẩn hóa

Bot gửi văn bản thuần và đánh dấu riêng mã, số tiền (gồm dấu và đơn vị đ) và từng lệnh kèm tham số bằng định dạng `code` của Telegram. Lệnh đứng riêng như /today giữ thao tác chạy trực tiếp. Màu và thao tác sao chép tùy ứng dụng Telegram. Tiêu đề viết như câu thông thường. Nút dùng chữ, lựa chọn hiện tại có thêm “(đang chọn)”. Mã loại như CASH, EXPENSE hoặc LENT chỉ xuất hiện khi cần nhập đúng cú pháp.

### Phân trang

Mỗi trang có tối đa 10 giao dịch. Nút Trang trước và Trang sau chỉnh sửa tin nhắn hiện tại. Chỉ hiện nút khi có thể đi theo hướng đó.

| Lệnh | Trang đầu | Điều hướng |
|---|---|---|
| `/today`, `/day` | Tổng kết và chi tiết | Lật trang để xem thêm. Quay về trang đầu để xem lại tổng kết. |
| `/month`, `/year`, `/report` | Tổng kết | Khi có dữ liệu, nút Xem N giao dịch mở danh sách gồm cả chuyển ví. Nút Quay lại báo cáo trở về tổng kết. |
| `/recent` | Giao dịch mới nhất | Lật trang đến hết sổ. `/recent 12` chỉ hiển thị 12 giao dịch trên hai trang. |
| `/search` | Các giao dịch khớp ghi chú | Giữ từ khóa ở dòng đầu tin nhắn khi lật trang. |

Báo cáo dùng tổng số giao dịch lúc mở để hiện số trang, ví dụ `2/13`. Tra cứu trực tiếp hiện `Trang 2` để tránh đếm toàn bộ dữ liệu. Nếu sổ thay đổi trong lúc xem, gửi lại lệnh để cập nhật. Tên và ghi chú quá dài có thể được rút gọn trên màn hình, dữ liệu gốc vẫn giữ nguyên.

### Tra cứu giao dịch

Ví dụ kết quả của /recent 2

```text
2 giao dịch gần nhất

Ngày 12/12/2026

Ăn tối: -40.000 đ | Mã: 966729a4
Mục: Ăn uống | Ví: Ngân hàng

Ăn trưa: -45.000 đ | Mã: 241ecb02
Mục: Ăn uống | Ví: Ngân hàng

Dùng /edit <mã> ... hoặc /delete <mã>.
```

/search, báo cáo ngày, bản nháp và xác nhận lưu dùng chung thứ tự. Ngày chỉ hiện khi đổi ngày, giữ thứ tự nhập để số dòng khớp với thao tác sửa. Khi thiếu ghi chú, tên danh mục đứng đầu. Mã chỉ hiện sau khi lưu. Giao dịch định kỳ giữ cả phần tháng trong mã để phân biệt các lần ghi.

```text
Ngày 12/12/2026

Chuyển ví: 500.000 đ | Mã: 17c02ab9
Từ Ngân hàng sang Tiền mặt
```

### Quy tắc cho các nhóm còn lại

- /start giới thiệu cách ghi khoản đầu tiên. /help mở hướng dẫn theo chủ đề.
- Bản nháp nhiều dòng cộng riêng thu nhập, chi tiêu và chuyển ví. Phiếu lưu hiển thị tối đa 15 giao dịch. Xem trước nhập CSV hiển thị tối đa 5 dòng hợp lệ.
- Khi bấm lại nút cũ, bot báo trạng thái nếu còn dữ liệu. Sau khi dọn bản nháp hết hạn, bot hướng dẫn kiểm tra /recent. Bot giữ nguyên tin xác nhận đã lưu.
- Mẫu nhanh và giao dịch định kỳ dùng chung bố cục cho cả hai cách nhập. Vay và cho vay có nút Trả nợ hoặc Thu hồi tùy chiều khoản vay.
- Báo cáo tính số giao dịch thu chi riêng với số lần chuyển ví. Chuyển ví không ảnh hưởng chênh lệch thu chi.
- Ngân sách dưới 80% hiển thị “Trong hạn mức”, từ 80% đến dưới 100% là “Sắp đạt hạn mức”, đúng 100% là “Đã đạt hạn mức”, trên 100% là “Vượt hạn mức”. So sánh số tiền thực trước khi làm tròn phần trăm.

Các mẫu dùng chung nằm trong [messages.ts](../src/telegram/messages.ts) và [help.ts](../src/telegram/help.ts). Khi phát hành, cập nhật thêm phần mô tả lệnh bằng `npm run bot:commands`.

## Danh mục trước khi chuẩn hóa

Bản đối chiếu ngày 13/12/2026 theo mã nguồn tại commit `aecc3ae`. Các mã bên dưới giữ nguyên câu chữ cũ để đối chiếu. Không chứa dữ liệu tài chính thật.

**Tra cứu nhanh** · [Menu và trợ giúp](#menu) · [Ghi sổ](#entry) · [Nút và xác nhận](#actions) · [Lệnh](#commands) · [Thông báo tự động](#cron) · [Lỗi dùng chung](#errors) · [Khi bot im lặng](#silent)

| Nhóm cần duyệt | Mã |
|---|---|
| Hướng dẫn, nhập chữ, sửa và xem trước | M001–M013 |
| Giọng nói, hình ảnh, nhập CSV | M014–M033 |
| Nút, chọn ví, chọn danh mục, lưu và hủy | M034–M063 |
| Lỗi nhập CSV | M064–M073 |
| Ví và danh mục | M074–M093 |
| Báo cáo và ngân sách | M094–M110 |
| Tra cứu, sửa, xóa, khôi phục, xuất CSV | M111–M131 |
| Lịch định kỳ và mẫu nhanh | M132–M171 |
| Hỏi AI, vay nợ, lệnh lạ và lỗi chung | M172–M191 |
| Báo cáo tự động và lý do không ghi được lịch | M192–M199 |
| Lỗi nghiệp vụ theo module | E01–E74 |

Mỗi mã M là một mẫu hoặc thành phần ghép. Liên kết bên cạnh dẫn đến dòng nguồn. Khi góp ý, có thể ghi mã M và câu thay thế. Các đoạn trong khung giữ thẻ HTML mà Telegram định dạng. Nút, thông báo nổi và chú thích tệp dùng văn bản thường.

- `{…}` là dữ liệu thay đổi. `mãNgắn` lấy 8 ký tự đầu của ID. Tiền dùng dạng `45.000 đ`. Ngày và tháng hiển thị thường là `DD/MM/YYYY` và `MM/YYYY`. Tên tệp dùng `YYYY-MM-DD` và `YYYY-MM`. `{parts[n]}` là trường thứ n + 1 trong lệnh phân cách bằng dấu |.

- `  /  ` giữa các lựa chọn và các dòng trong ngoặc vuông do tài liệu thêm để chỉ biến thể. Một dòng mẫu trong danh sách được lặp theo dữ liệu. Dòng tùy chọn chỉ xuất hiện khi có thông tin.

- `{sign}` là `+` khi thu, `-` khi chi, `⇄` khi chuyển. `{detail}` thường là `{danh mục} ({ví})` hoặc `{ví nguồn} → {ví đích}`. `{notePart}` là ` — {ghi chú}` nếu có. Một số dòng ghép được trình bày sát nhau để dễ so sánh.

<a id="menu"></a>

## 1. Menu và hướng dẫn

Menu gồm 26 mục khi đồng bộ từ [BOT_COMMANDS](../scripts/webhook.mjs#L31). Hai lệnh đồng nghĩa `/start` và `/wallets` cũng được xử lý.

| Lệnh | Mô tả trên menu |
|---|---|
| `/balance` | Xem số dư các ví và tổng tài sản |
| `/today` | Tổng kết thu chi hôm nay |
| `/day` | Tổng kết & chi tiết giao dịch 1 ngày (DD/MM hoặc YYYY-MM-DD) |
| `/month` | Tổng kết thu chi theo tháng (YYYY-MM) |
| `/year` | Tổng kết thu chi theo năm (YYYY) |
| `/report` | Báo cáo theo khoảng ngày (YYYY-MM-DD YYYY-MM-DD) |
| `/recent` | Xem các giao dịch gần nhất |
| `/search` | Tìm giao dịch theo ghi chú |
| `/edit` | Sửa giao dịch theo mã ngắn |
| `/delete` | Xóa mềm giao dịch theo mã ngắn |
| `/restore` | Khôi phục giao dịch đã xóa |
| `/budget` | Đặt hoặc cập nhật ngân sách tháng |
| `/budgets` | Xem tiến độ và trạng thái ngân sách |
| `/budget_delete` | Xóa mềm ngân sách |
| `/wallet` | Tạo ví mới |
| `/wallet_edit` | Sửa thông tin ví |
| `/wallet_archive` | Lưu trữ ví có số dư bằng 0 |
| `/categories` | Xem danh sách danh mục thu chi |
| `/cat_add` | Thêm danh mục mới |
| `/cat_archive` | Lưu trữ danh mục |
| `/export` | Xuất file CSV mở bằng Excel |
| `/recurring` | Quản lý giao dịch định kỳ hàng tháng |
| `/quick` | Mẫu giao dịch nhanh (ghi 1 chạm) |
| `/debt` | Theo dõi Vay / Cho vay / Ứng tiền nhóm |
| `/ask` | Hỏi AI phân tích chi tiêu từ sổ sách |
| `/help` | Xem hướng dẫn sử dụng chi tiết |

**M001 · /start và /help · toàn bộ hướng dẫn** · [commands.ts L69](../src/telegram/commands.ts#L69)

~~~text
<b>Sổ Thu Chi Cá Nhân — Hướng dẫn nhanh</b>

<b>1. Ghi 1 hoặc nhiều giao dịch tự nhiên (Workers AI):</b>
• <code>ăn phở sáng 45k</code>
• <code>nhận lương 20tr vào VCB</code>
• <code>chuyển 2tr từ VCB sang Tiền mặt</code>
• <code>sáng ăn phở 45k, trưa cơm 50k, chiều đổ xăng 60k</code>
• Hoặc gửi trực tiếp <b>ảnh hóa đơn / biên lai</b> hoặc <b>tin nhắn thoại (Voice)</b>
• Khi xem trước có thể bấm <b>Đổi ví / Đổi danh mục</b> hoặc <b>Reply</b> để sửa nhanh

<b>2. Quản lý ví:</b>
• <code>/wallet &lt;tên&gt; | &lt;CASH|BANK|EWALLET|OTHER&gt; [| &lt;số_dư&gt;]</code>
• <code>/wallets</code> hoặc <code>/balance</code> — Số dư ví &amp; tổng tài sản
• <code>/wallet_edit &lt;tên_cũ&gt; | &lt;tên_mới|-&gt; | &lt;loại|-&gt; | &lt;số_dư|-&gt;</code>
• <code>/wallet_archive &lt;tên_ví&gt;</code> — Lưu trữ ví (số dư phải = 0)

<b>3. Quản lý danh mục:</b>
• <code>/categories</code> — Xem danh mục thu/chi
• <code>/cat_add &lt;INCOME|EXPENSE&gt; | &lt;tên&gt;</code>
• <code>/cat_archive &lt;tên&gt; [| &lt;INCOME|EXPENSE&gt;]</code>

<b>4. Thống kê &amp; Ngân sách:</b>
• <code>/today</code> | <code>/day [DD/MM/YYYY|DD/MM|hôm qua]</code> — Chi tiết 1 ngày
• <code>/month [MM/YYYY|YYYY-MM|tháng trước]</code> | <code>/year [YYYY]</code>
• <code>/report &lt;ngày&gt; [| &lt;ngày&gt;]</code> — Tổng kết theo ngày/khoảng ngày
• <code>/budget &lt;số_tiền&gt; [| &lt;danh_mục&gt;] [| &lt;tháng&gt;]</code>
• <code>/budgets [tháng]</code> | <code>/budget_delete [&lt;danh_mục&gt;] [| &lt;tháng&gt;]</code>

<b>5. Tra cứu, sửa, xóa &amp; xuất/nhập CSV:</b>
• <code>/recent [số_lượng]</code> | <code>/search &lt;từ_khóa&gt;</code>
• <code>/edit &lt;mã_ngắn&gt; amount=... date=YYYY-MM-DD note=...</code>
• <code>/delete &lt;mã_ngắn&gt;</code> | <code>/restore &lt;mã_ngắn&gt;</code>
• <code>/export [YYYY-MM]</code> — Xuất tệp CSV (mở đẹp bằng Excel)
• Gửi tệp <code>.csv</code> vào chat để nhập lại giao dịch hàng loạt

<b>6. Giao dịch định kỳ (/recurring):</b>
• <code>/recurring</code> — Xem danh sách lịch định kỳ
• Tự nhiên: <code>/recurring add ngày 5 tiền thuê nhà 4tr VCB</code>
• Chi tiết: <code>/recurring add &lt;ngày&gt; | &lt;loại&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên&gt;</code>
• <code>/recurring pause|resume|delete &lt;mã&gt;</code> | <code>/recurring run</code>

<b>7. Mẫu nhanh (/quick), Vay/Nợ (/debt) &amp; Hỏi AI (/ask):</b>
• <code>/quick</code> — Mở nút bấm ghi nhanh 1 chạm
• Tự nhiên: <code>/quick add cà phê sáng 35k tiền mặt</code>
• Chi tiết: <code>/quick add &lt;loại&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên&gt;</code>
• <code>/quick delete &lt;mã&gt;</code>
• <code>/debt</code> — Sổ Vay / Cho vay (có nút Đã trả 1 chạm)
• <code>/debt add &lt;LENT|BORROWED&gt; | &lt;người&gt; | &lt;số_tiền&gt; | &lt;ví&gt; [| &lt;ghi_chú&gt;] [| &lt;hạn_trả&gt;]</code>
• <code>/ask &lt;câu hỏi&gt;</code> — Hỏi AI phân tích sổ thu chi
~~~

<a id="entry"></a>

## 2. Ghi sổ và chỉnh sửa bản nháp

### Nhập bằng chữ

**M002 · Chưa có ví, dùng chung cho chữ, ảnh và thoại** · [webhook.ts L1010](../src/telegram/webhook.ts#L1010)

~~~text
Bạn cần tạo ít nhất một ví trước khi ghi giao dịch.
Ví dụ: <code>/wallet Tiền mặt | CASH | 500k</code>
~~~

**M003 · Ngày cần làm rõ** · [webhook.ts L222](../src/telegram/webhook.ts#L222)

~~~text
Chưa xác định được ngày hợp lệ. Vui lòng gửi lại với ngày cụ thể (DD/MM/YYYY), không sau hôm nay.
~~~

**M004 · Chưa rõ số tiền · trích tối đa 100 ký tự** · [webhook.ts L226](../src/telegram/webhook.ts#L226)

~~~text
Chưa rõ số tiền cho “{phần chưa rõ}”. Chưa lưu khoản nào. Vui lòng gửi lại đầy đủ, ví dụ: <code>phở 45k, cà phê 25k</code>.
~~~

**M005 · Không xác nhận đủ các khoản** · [webhook.ts L229](../src/telegram/webhook.ts#L229)

~~~text
Chưa thể xác nhận đủ các khoản. Vui lòng tách thành từng tin nhắn, ví dụ: <code>ăn phở 45k</code>.
~~~

**M006 · Bản xem trước vượt 4.000 ký tự** · [webhook.ts L1079](../src/telegram/webhook.ts#L1079)

~~~text
Bản xem trước quá dài. Vui lòng chia thành các tin nhắn ngắn hơn.
~~~

**M007 · Reply · không hiểu yêu cầu sửa** · [webhook.ts L1038](../src/telegram/webhook.ts#L1038)

~~~text
Chưa hiểu yêu cầu chỉnh sửa. Bạn có thể nhắn ngắn gọn như: <code>55k</code>, <code>hôm qua</code>, <code>ví VCB</code>, hoặc <code>ghi chú ăn trưa</code>.
~~~

**M008 · Reply · cập nhật thẻ cũ rồi gửi tin này** · [webhook.ts L1055](../src/telegram/webhook.ts#L1055)

~~~text
Đã cập nhật bản nháp giao dịch ở trên.
~~~

### Thẻ xem trước dùng chung

**M009 · Một giao dịch · loại hiển thị lần lượt là THU NHẬP, CHUYỂN VÍ hoặc CHI TIÊU** · [webhook.ts L127](../src/telegram/webhook.ts#L127)

~~~text
<b>Xác nhận giao dịch ({typeLabel}):</b>

• Số tiền: <b>{draft.amount}</b>
• Ngày: <code>{draft.date}</code>
[Chuyển ví]
• Từ ví: <b>{draft.walletName}</b>
• Sang ví: <b>{draft.toWalletName}</b>
[Thu hoặc chi]
• Ví: <b>{draft.walletName}</b>
• Danh mục: <b>{draft.categoryName}</b>
[Nếu có ghi chú]
• Ghi chú: {draft.note}

<i>Mẹo: Reply tin nhắn này để sửa nhanh (VD: "55k", "hôm qua", "ghi chú ăn trưa").</i>
~~~

**M010 · Nhiều giao dịch · tổng cộng giá trị các khoản** · [webhook.ts L158](../src/telegram/webhook.ts#L158)

~~~text
<b>Xác nhận {drafts.length} giao dịch:</b>

{STT}. {d.date} | <b>{sign}{d.amount}</b> | {detail}{notePart}

Tổng giá trị: <b>{totalAmount}</b>

<i>Mẹo: Reply tin nhắn này để sửa nhanh (VD: "dòng 1 đổi thành 55k", "đổi tất cả sang ví VCB").</i>
~~~

**M011 · Nút dòng đầu · chọn một nhãn lưu, luôn có Hủy** · [webhook.ts L183](../src/telegram/webhook.ts#L183)

~~~text
Lưu tất cả ({drafts.length})  /  Lưu giao dịch
Hủy
~~~

**M012 · Nút dòng hai · chỉ một giao dịch chuyển ví** · [webhook.ts L195](../src/telegram/webhook.ts#L195)

~~~text
Đổi ví nguồn
Đổi ví đích
~~~

**M013 · Nút dòng hai · chỉ một giao dịch thu hoặc chi** · [webhook.ts L200](../src/telegram/webhook.ts#L200)

~~~text
Đổi ví
Đổi danh mục
~~~

### Tin thoại và tệp âm thanh

Khi nhận được ID tin trạng thái, bot sửa tin đó để hiển thị kết quả. Nếu không, bot gửi mới. Ảnh cũng theo quy tắc này.

**M014 · Quá dung lượng** · [webhook.ts L683](../src/telegram/webhook.ts#L683)

~~~text
Tin nhắn thoại quá lớn (tối đa 4MB).
~~~

**M015 · Quá thời lượng** · [webhook.ts L687](../src/telegram/webhook.ts#L687)

~~~text
Tin nhắn thoại quá dài (tối đa 2 phút).
~~~

**M016 · Đang xử lý** · [webhook.ts L706](../src/telegram/webhook.ts#L706)

~~~text
Đang nghe tin nhắn thoại...
~~~

**M017 · Tải thất bại** · [webhook.ts L724](../src/telegram/webhook.ts#L724)

~~~text
Không thể tải tin nhắn thoại từ Telegram. Vui lòng thử lại.
~~~

**M018 · Không có bản chép lời** · [webhook.ts L730](../src/telegram/webhook.ts#L730)

~~~text
Chưa nghe rõ nội dung trong tin nhắn thoại. Vui lòng thử lại hoặc nhập bằng chữ, ví dụ: phở 45k.
~~~

**M019 · Có bản chép lời nhưng cần hỏi lại · ghép với thông báo làm rõ ở trên** · [webhook.ts L743](../src/telegram/webhook.ts#L743)

~~~text
<i>Nghe được: "{transcript}"</i>

{một trong M003–M005}
~~~

**M020 · Có bản chép lời và bản nháp · ghép thẻ xem trước và nút** · [webhook.ts L761](../src/telegram/webhook.ts#L761)

~~~text
<i>Nghe được: "{transcript}"</i>

{M009 hoặc M010}
~~~

**M021 · Lỗi xử lý** · [webhook.ts L786](../src/telegram/webhook.ts#L786)

~~~text
Đã xảy ra lỗi khi xử lý tin nhắn thoại. Vui lòng thử lại sau.
~~~

### Ảnh hóa đơn, biên lai và tệp hình

**M022 · Tệp quá lớn** · [webhook.ts L879](../src/telegram/webhook.ts#L879)

~~~text
Ảnh quá lớn (tối đa 4MB). Vui lòng gửi ảnh trực tiếp (chế độ nén mặc định) trên Telegram.
~~~

**M023 · Không tìm thấy ảnh** · [webhook.ts L889](../src/telegram/webhook.ts#L889)

~~~text
Không tìm thấy tệp ảnh hợp lệ để đọc.
~~~

**M024 · Đang xử lý** · [webhook.ts L909](../src/telegram/webhook.ts#L909)

~~~text
Đang đọc thông tin từ ảnh hóa đơn...
~~~

**M025 · Tải ảnh thất bại** · [webhook.ts L929](../src/telegram/webhook.ts#L929)

~~~text
Không thể tải ảnh từ Telegram hoặc ảnh vượt quá giới hạn 4MB. Vui lòng thử gửi lại.
~~~

**M026 · Không đọc được giao dịch** · [webhook.ts L946](../src/telegram/webhook.ts#L946)

~~~text
Chưa nhận diện được giao dịch tài chính từ ảnh này. Bạn có thể chụp rõ hơn phần tổng tiền hoặc gửi kèm chú thích (ví dụ: <code>ăn trưa 50k</code>).
~~~

**M027 · Lỗi xử lý** · [webhook.ts L987](../src/telegram/webhook.ts#L987)

~~~text
Đã xảy ra lỗi khi đọc ảnh hóa đơn. Vui lòng thử lại sau.
~~~

Thành công dùng thẻ xem trước và các nút chung, kể cả khi giao dịch được nhận diện từ chú thích ảnh.

### Nhập tệp CSV

**M028 · Quá dung lượng** · [webhook.ts L796](../src/telegram/webhook.ts#L796)

~~~text
Tệp CSV quá lớn (tối đa 1MB). Vui lòng tách nhỏ tệp.
~~~

**M029 · Chưa có ví** · [webhook.ts L809](../src/telegram/webhook.ts#L809)

~~~text
Bạn cần tạo ít nhất một ví trước khi nhập CSV.
Ví dụ: <code>/wallet Tiền mặt | CASH | 500k</code>
~~~

**M030 · Không có tệp hợp lệ** · [webhook.ts L816](../src/telegram/webhook.ts#L816)

~~~text
Không thể tải tệp CSV từ Telegram. Vui lòng thử gửi lại.
~~~

**M031 · Không có dòng hợp lệ · tối đa 6 lỗi** · [webhook.ts L828](../src/telegram/webhook.ts#L828)

~~~text
<b>Không thể nhập tệp CSV:</b>

• {e}
~~~

**M032 · Có dòng hợp lệ · tối đa 5 giao dịch, số dòng còn lại và tối đa 5 lỗi nếu có** · [webhook.ts L839](../src/telegram/webhook.ts#L839)

~~~text
<b>Xác nhận nhập CSV ({parsed.drafts.length}/{parsed.totalRows} dòng hợp lệ):</b>

• Tổng giá trị: <b>{totalAmount}</b>
{STT}. {d.date} | <b>{sign}{d.amount}</b> | {d.walletName}{notePart}
<i>... và {parsed.drafts.length - 5} giao dịch khác.</i>

<b>Bỏ qua {parsed.errors.length} dòng lỗi:</b>
• {e}
~~~

**M033 · Nút nhập và hủy** · [webhook.ts L862](../src/telegram/webhook.ts#L862)

~~~text
Nhập {parsed.drafts.length} giao dịch
Hủy
~~~

<a id="actions"></a>

## 3. Nút tương tác và kết quả ghi sổ

Thông báo nổi là phản hồi ngắn qua `answerCallbackQuery`. Sửa thẻ dùng `editMessageText` và thay thế nội dung cũ. Một lần bấm có thể tạo cả hai.

**M034 · Thông báo nổi · thiếu mã thao tác** · [webhook.ts L295](../src/telegram/webhook.ts#L295)

~~~text
Yêu cầu không hợp lệ.
~~~

**M035 · Hủy · thông báo nổi** · [webhook.ts L301](../src/telegram/webhook.ts#L301)

~~~text
Đã hủy.
~~~

**M036 · Hủy · sửa thẻ** · [webhook.ts L302](../src/telegram/webhook.ts#L302)

~~~text
Đã hủy giao dịch.
~~~

**M037 · Đã trả · thông báo nổi** · [webhook.ts L311](../src/telegram/webhook.ts#L311)

~~~text
Đã tất toán với {debt.person}!
~~~

**M038 · Đã trả · gửi tin mới** · [webhook.ts L314](../src/telegram/webhook.ts#L314)

~~~text
<b>Đã tất toán khoản {cho vay / đi vay} với {debt.person}</b>
• Đã tự ghi giao dịch {transaction.type} <b>{transaction.amount}</b> (<code>{transaction.id.mãNgắn}</code>) vào ví <b>{debt.walletName}</b>.
~~~

**M039 · Đã trả · thông báo nổi khi không có lỗi nghiệp vụ cụ thể** · [webhook.ts L318](../src/telegram/webhook.ts#L318)

~~~text
Không thể tất toán khoản này.
~~~

**M040 · Mẫu nhanh · thông báo nổi khi mẫu đã mất** · [webhook.ts L327](../src/telegram/webhook.ts#L327)

~~~text
Mẫu nhanh không còn tồn tại.
~~~

**M041 · Mẫu nhanh · thông báo nổi rồi gửi thẻ xem trước** · [webhook.ts L357](../src/telegram/webhook.ts#L357)

~~~text
Đã chọn mẫu: {tpl.name}
~~~

**M042 · Hết hạn hoặc đã xử lý · thông báo nổi khi đổi, chọn hoặc lưu** · [webhook.ts L374](../src/telegram/webhook.ts#L374)

~~~text
Yêu cầu đã hết hạn hoặc đã xử lý.
~~~

**M043 · Hết hạn hoặc đã xử lý · sửa thẻ** · [webhook.ts L378](../src/telegram/webhook.ts#L378)

~~~text
Yêu cầu xác nhận đã hết hạn hoặc đã được xử lý trước đó.
~~~

**M044 · Sửa thẻ chọn ví · tiêu đề in đậm, mỗi ví một nút, dấu ✓ cho ví đang chọn** · [webhook.ts L404](../src/telegram/webhook.ts#L404)

~~~text
<b>Chọn ví đích mới:</b>  /  <b>Chọn ví mới:</b>
✓ {w.name}  /  {w.name}
← Quay lại
~~~

**M045 · Sửa thẻ chọn danh mục · dấu ✓ cho mục đang chọn** · [webhook.ts L426](../src/telegram/webhook.ts#L426)

~~~text
<b>Chọn danh mục mới:</b>
✓ {cat.name}  /  {cat.name}
← Quay lại
~~~

Nút quay lại khôi phục thẻ xem trước. Chọn thành công cũng cập nhật thẻ. Các mẫu sau là thông báo nổi.

**M046 · Chuyển ví** · [webhook.ts L417](../src/telegram/webhook.ts#L417)

~~~text
Giao dịch chuyển ví không có danh mục.
~~~

**M047 · Chỉ số lựa chọn sai** · [webhook.ts L453](../src/telegram/webhook.ts#L453)

~~~text
Lựa chọn không hợp lệ.
~~~

**M048 · Ví không tồn tại** · [webhook.ts L461](../src/telegram/webhook.ts#L461)

~~~text
Không tìm thấy ví.
~~~

**M049 · Đổi ví nguồn** · [webhook.ts L466](../src/telegram/webhook.ts#L466)

~~~text
Ví nguồn không được trùng ví đích.
~~~

**M050 · Đổi ví đích** · [webhook.ts L470](../src/telegram/webhook.ts#L470)

~~~text
Ví đích không được trùng ví nguồn.
~~~

**M051 · Đã chọn ví** · [webhook.ts L485](../src/telegram/webhook.ts#L485)

~~~text
Đã đổi sang ví {chosen.name}
~~~

**M052 · Danh mục không tồn tại** · [webhook.ts L500](../src/telegram/webhook.ts#L500)

~~~text
Không tìm thấy danh mục.
~~~

**M053 · Đã chọn danh mục** · [webhook.ts L509](../src/telegram/webhook.ts#L509)

~~~text
Đã đổi danh mục: {chosen.name}
~~~

### Xác nhận lưu, kể cả nhập CSV

**M054 · Thông báo nổi · lưu thành công** · [webhook.ts L629](../src/telegram/webhook.ts#L629)

~~~text
Đã lưu {saved.length} giao dịch!
~~~

**M055 · Sửa thẻ · lưu một giao dịch** · [webhook.ts L600](../src/telegram/webhook.ts#L600)

~~~text
<b>Đã lưu giao dịch</b> (<code>{saved[0].id.mãNgắn}</code>)
• {saved[0].date} | <b>{saved[0].amount}</b> ({saved[0].type})
[Chuyển ví]
• {drafts[0].walletName} → {drafts[0].toWalletName}
[Thu hoặc chi]
• {drafts[0].categoryName} — {drafts[0].walletName}
[Nếu có ghi chú]
• Ghi chú: {saved[0].note}
~~~

**M056 · Sửa thẻ · lưu nhiều giao dịch, tối đa 15 dòng chi tiết** · [webhook.ts L608](../src/telegram/webhook.ts#L608)

~~~text
<b>Đã lưu {saved.length} giao dịch:</b>
• <code>{tx.id.mãNgắn}</code> | {tx.date} | <b>{sign}{tx.amount}</b> | {label}
<i>... và {saved.length - 15} giao dịch khác.</i>
~~~

**M057 · Phần cuối thẻ · mỗi ví liên quan, thêm (Âm) khi số dư âm** · [webhook.ts L567](../src/telegram/webhook.ts#L567)

~~~text
• Số dư <b>{w.name}</b>: <code>{w.balance}</code>{negMark}
~~~

**M058 · Phần cuối thẻ · ngân sách chi liên quan đã đạt hoặc vượt hạn mức** · [webhook.ts L591](../src/telegram/webhook.ts#L591)

~~~text
• Cảnh báo ngân sách <b>{b.categoryName}</b> ({month}): {label} ({b.percentUsed}% — {b.spent}/{b.amount})
[Giá trị của label]
VƯỢT HẠN MỨC  /  ĐẠT HẠN MỨC
~~~

**M059 · Đã ghi nhưng lỗi khi phản hồi · tin mới** · [webhook.ts L634](../src/telegram/webhook.ts#L634)

~~~text
Đã ghi sổ. Không tải được chi tiết xác nhận. Bạn có thể kiểm tra bằng /day.
~~~

**M060 · Trùng giao dịch · thông báo nổi** · [webhook.ts L638](../src/telegram/webhook.ts#L638)

~~~text
Giao dịch đã được ghi trước đó.
~~~

**M061 · Trùng giao dịch · sửa thẻ** · [webhook.ts L642](../src/telegram/webhook.ts#L642)

~~~text
Giao dịch này đã được ghi nhận trước đó (chống trùng lặp).
~~~

**M062 · Lỗi lưu không xác định · thông báo nổi, giữ nút thử lại** · [webhook.ts L647](../src/telegram/webhook.ts#L647)

~~~text
Không thể lưu. Vui lòng thử lại.
~~~

**M063 · Lỗi sau khi tiếp nhận yêu cầu · tin mới** · [webhook.ts L271](../src/telegram/webhook.ts#L271)

~~~text
Không thể hoàn tất yêu cầu. Vui lòng kiểm tra sổ trước khi thử lại để tránh ghi trùng.
~~~

### Chi tiết lỗi CSV ghép vào thẻ nhập

**M064 · Cấu trúc hoặc kích thước tệp** · [csv.ts L95](../src/utils/csv.ts#L95)

~~~text
Tệp CSV cần có dòng tiêu đề và ít nhất 1 dòng dữ liệu.
~~~

**M065 · Cấu trúc hoặc kích thước tệp** · [csv.ts L117](../src/utils/csv.ts#L117)

~~~text
Thiếu cột bắt buộc. CSV cần có ít nhất các cột: date, type, amount, wallet (tùy chọn: toWallet, category, note, id).
~~~

**M066 · Cấu trúc hoặc kích thước tệp** · [csv.ts L128](../src/utils/csv.ts#L128)

~~~text
Tệp CSV có {dataRows.length} dòng, vượt quá giới hạn {maxRows} dòng mỗi lần nhập. Vui lòng tách nhỏ tệp.
~~~

**M067 · Lỗi tại dòng dữ liệu** · [csv.ts L150](../src/utils/csv.ts#L150)

~~~text
Dòng {lineNo}: ngày "{date}" không hợp lệ (cần YYYY-MM-DD).
~~~

**M068 · Lỗi tại dòng dữ liệu** · [csv.ts L154](../src/utils/csv.ts#L154)

~~~text
Dòng {lineNo}: ngày "{date}" nằm ở tương lai.
~~~

**M069 · Lỗi tại dòng dữ liệu** · [csv.ts L160](../src/utils/csv.ts#L160)

~~~text
Dòng {lineNo}: loại "{rawType}" không hợp lệ (INCOME/EXPENSE/TRANSFER).
~~~

**M070 · Lỗi tại dòng dữ liệu** · [csv.ts L168](../src/utils/csv.ts#L168)

~~~text
Dòng {lineNo}: số tiền "{rawAmount}" không hợp lệ.
~~~

**M071 · Lỗi tại dòng dữ liệu** · [csv.ts L175](../src/utils/csv.ts#L175)

~~~text
Dòng {lineNo}: không tìm thấy ví "{walletName}".
~~~

**M072 · Lỗi tại dòng dữ liệu** · [csv.ts L186](../src/utils/csv.ts#L186)

~~~text
Dòng {lineNo}: ví đích "{toWalletName}" không hợp lệ hoặc trùng ví nguồn.
~~~

**M073 · Lỗi tại dòng dữ liệu** · [csv.ts L197](../src/utils/csv.ts#L197)

~~~text
Dòng {lineNo}: không tìm thấy danh mục {type} "{catName}".
~~~

<a id="commands"></a>

## 4. Phản hồi theo lệnh

### Ví · /wallet, /wallet_edit, /wallet_archive, /wallets, /balance

**M074 · /wallet · hướng dẫn** · [commands.ts L194](../src/telegram/commands.ts#L194)

~~~text
Cú pháp: <code>/wallet &lt;tên ví&gt; | &lt;CASH|BANK|EWALLET|OTHER&gt; [| &lt;số dư ban đầu&gt;]</code>
Ví dụ: <code>/wallet Tiền mặt | CASH | 500k</code>
~~~

**M075 · Lỗi lệnh** · [commands.ts L202](../src/telegram/commands.ts#L202)

~~~text
<b>Lỗi:</b> Không hiểu số dư "{balanceToken}".
~~~

**M076 · /wallet · thành công** · [commands.ts L215](../src/telegram/commands.ts#L215)

~~~text
Đã tạo ví <b>{wallet.name}</b> ({wallet.type})
Số dư ban đầu: <b>{wallet.openingBalance}</b>
~~~

**M077 · /wallet_edit · hướng dẫn** · [commands.ts L226](../src/telegram/commands.ts#L226)

~~~text
Cú pháp: <code>/wallet_edit &lt;tên_cũ&gt; | &lt;tên_mới|-&gt; | &lt;loại|-&gt; | &lt;số_dư_ban_đầu|-&gt;</code>
~~~

**M078 · Lỗi lệnh** · [commands.ts L232](../src/telegram/commands.ts#L232)

~~~text
<b>Lỗi:</b> Không tìm thấy ví "{targetName}".
~~~

**M079 · Lỗi lệnh** · [commands.ts L241](../src/telegram/commands.ts#L241)

~~~text
<b>Lỗi:</b> Số dư ban đầu không hợp lệ: "{parts[3]}".
~~~

**M080 · /wallet_edit · thành công** · [commands.ts L253](../src/telegram/commands.ts#L253)

~~~text
Đã cập nhật ví <b>{updated.name}</b> ({updated.type})
Số dư ban đầu: <b>{updated.openingBalance}</b>
~~~

**M081 · /wallet_archive · hướng dẫn** · [commands.ts L260](../src/telegram/commands.ts#L260)

~~~text
Cú pháp: <code>/wallet_archive &lt;tên_ví&gt;</code>
~~~

**M082 · Lỗi lệnh** · [commands.ts L265](../src/telegram/commands.ts#L265)

~~~text
<b>Lỗi:</b> Không tìm thấy ví đang hoạt động "{argsText}".
~~~

**M083 · /wallet_archive · thành công** · [commands.ts L270](../src/telegram/commands.ts#L270)

~~~text
Đã lưu trữ ví <b>{archived.name}</b>.
~~~

**M084 · /wallets hoặc /balance · chưa có ví** · [commands.ts L284](../src/telegram/commands.ts#L284)

~~~text
Chưa có ví nào. Hãy tạo ví đầu tiên bằng lệnh:
<code>/wallet Tiền mặt | CASH | 0</code>
~~~

**M085 · /wallets hoặc /balance · mỗi ví một dòng** · [commands.ts L291](../src/telegram/commands.ts#L291)

~~~text
<b>Số dư các ví hiện tại:</b>

• <b>{w.name}</b> ({w.type}): <code>{w.balance}</code>{negTag}

<b>Tổng tài sản:</b> <code>{totalAssets}</code>
~~~

**M086 · Hậu tố của dòng ví âm và tổng tài sản có chênh lệch do ví lưu trữ** · [commands.ts L294](../src/telegram/commands.ts#L294)

~~~text
 <b>(Âm)</b>
 (đã gồm ví lưu trữ còn số dư)
~~~

### Danh mục · /categories, /cat_add, /cat_archive

**M087 · /categories · lặp tên theo từng nhóm** · [commands.ts L310](../src/telegram/commands.ts#L310)

~~~text
<b>Danh mục THU NHẬP:</b>
• {c.name}

<b>Danh mục CHI TIÊU:</b>
• {c.name}
~~~

**M088 · /cat_add · hướng dẫn** · [commands.ts L327](../src/telegram/commands.ts#L327)

~~~text
Cú pháp: <code>/cat_add &lt;INCOME|EXPENSE&gt; | &lt;tên danh mục&gt;</code>
Ví dụ: <code>/cat_add EXPENSE | Thú cưng</code>
~~~

**M089 · /cat_add · thành công** · [commands.ts L334](../src/telegram/commands.ts#L334)

~~~text
Đã thêm danh mục <b>{cat.name}</b> ({cat.type}).
~~~

**M090 · /cat_archive · hướng dẫn** · [commands.ts L345](../src/telegram/commands.ts#L345)

~~~text
Cú pháp: <code>/cat_archive &lt;tên danh mục&gt; [| &lt;INCOME|EXPENSE&gt;]</code>
~~~

**M091 · Lỗi lệnh** · [commands.ts L354](../src/telegram/commands.ts#L354)

~~~text
<b>Lỗi:</b> Loại danh mục phải là INCOME hoặc EXPENSE.
~~~

**M092 · Lỗi lệnh** · [commands.ts L358](../src/telegram/commands.ts#L358)

~~~text
<b>Lỗi:</b> Không tìm thấy danh mục đang hoạt động "{query}".
~~~

**M093 · /cat_archive · thành công** · [commands.ts L363](../src/telegram/commands.ts#L363)

~~~text
Đã lưu trữ danh mục <b>{archived.name}</b> ({archived.type}).
~~~

### Báo cáo · /today, /day, /month, /year, /report

**M094 · Khung tổng kết · hai nhóm cuối chỉ hiện khi có dữ liệu** · [commands.ts L1401](../src/telegram/commands.ts#L1401)

~~~text
<b>Tổng kết {title}:</b>

• Thu nhập: <code>+{summary.totalIncome}</code>
• Chi tiêu: <code>-{summary.totalExpense}</code>
• Chênh lệch: <code>{chênh lệch có dấu}</code>
• Số giao dịch: <b>{summary.count}</b>

<b>Chi tiêu theo danh mục:</b>
• {item.categoryName}: <code>{item.total}</code>

<b>Thu nhập theo danh mục:</b>
• {item.categoryName}: <code>+{item.total}</code>
~~~

**M095 · Giá trị title lần lượt cho /today, /day, /month, /year, /report một ngày và /report nhiều ngày** · [commands.ts L371](../src/telegram/commands.ts#L371)

~~~text
Hôm nay ({today})
ngày {targetDate}
Tháng {month}
Năm {year}
ngày {fromDate}
từ {fromDate} đến {toDate}
~~~

**M096 · /today và /day · khi có giao dịch, nối danh sách bên dưới, tối đa 50 dòng** · [commands.ts L1367](../src/telegram/commands.ts#L1367)

~~~text
Chi tiết giao dịch ngày {targetDate} ({txs.length}):
~~~

**M097 · Khung danh sách dùng chung cho chi tiết ngày, /recent và /search** · [commands.ts L1380](../src/telegram/commands.ts#L1380)

~~~text
<b>{title}</b>

• <code>{shortId}</code> | {t.date} | <b>{sign}{t.amount}</b>
  {detail}{notePart}
~~~

**M098 · /month · hướng dẫn** · [commands.ts L381](../src/telegram/commands.ts#L381)

~~~text
Cú pháp: <code>/month [MM/YYYY | YYYY-MM | tháng trước]</code>
Ví dụ: <code>/month 11/2026</code> hoặc <code>/month tháng trước</code>
~~~

**M099 · /day · hướng dẫn** · [commands.ts L405](../src/telegram/commands.ts#L405)

~~~text
Cú pháp: <code>/day [DD/MM/YYYY | DD/MM | YYYY-MM-DD | hôm qua]</code>
Ví dụ: <code>/day 10/12/2026</code> hoặc <code>/day 10/12</code>
~~~

**M100 · /report · hướng dẫn** · [commands.ts L423](../src/telegram/commands.ts#L423)

~~~text
Cú pháp: <code>/report &lt;DD/MM/YYYY&gt; [| &lt;DD/MM/YYYY&gt;]</code>
Ví dụ: <code>/report 10/12/2026</code> hoặc <code>/report 01/12/2026 | 12/12/2026</code>
~~~

### Ngân sách · /budget, /budgets, /budget_delete

**M101 · /budget · hướng dẫn** · [commands.ts L442](../src/telegram/commands.ts#L442)

~~~text
Cú pháp: <code>/budget &lt;số_tiền&gt; [| &lt;tên_danh_mục&gt;] [| &lt;MM/YYYY&gt;]</code>
Ví dụ: <code>/budget 10tr</code> hoặc <code>/budget 3tr | Ăn uống</code>
~~~

**M102 · Lỗi lệnh** · [commands.ts L448](../src/telegram/commands.ts#L448)

~~~text
<b>Lỗi:</b> Số tiền ngân sách không hợp lệ: "{amountToken}".
~~~

**M103 · Lỗi lệnh** · [commands.ts L468](../src/telegram/commands.ts#L468)

~~~text
<b>Lỗi:</b> Không tìm thấy danh mục chi tiêu "{categoryQuery}". Xem danh sách bằng /categories.
~~~

**M104 · /budget · tạo hoặc cập nhật, label là tên danh mục hoặc Tổng chi tiêu tháng** · [commands.ts L480](../src/telegram/commands.ts#L480)

~~~text
Đã lưu ngân sách <b>{label}</b> ({budget.month}):
Hạn mức: <b>{budget.amount}</b> (rev {budget.revision})
~~~

**M105 · /budgets · hướng dẫn** · [commands.ts L490](../src/telegram/commands.ts#L490)

~~~text
Cú pháp: <code>/budgets [MM/YYYY | YYYY-MM | tháng trước]</code>
~~~

**M106 · /budgets · chưa thiết lập** · [commands.ts L498](../src/telegram/commands.ts#L498)

~~~text
Chưa có ngân sách nào cho tháng <b>{month}</b>.
Đặt ngân sách bằng: <code>/budget 10tr</code> hoặc <code>/budget 3tr | Ăn uống</code>
~~~

**M107 · /budgets · lặp ba dòng cho từng ngân sách** · [commands.ts L503](../src/telegram/commands.ts#L503)

~~~text
<b>Ngân sách tháng {month}:</b>

• <b>{b.categoryName}</b> — <i>{statusText}</i> ({b.percentUsed}%)
  Đã chi: <code>{b.spent}</code> / <code>{b.amount}</code>
  {remLabel}: <code>{số tiền chênh lệch tuyệt đối}</code>
~~~

**M108 · Giá trị statusText và remLabel, tùy số tiền đã chi** · [commands.ts L508](../src/telegram/commands.ts#L508)

~~~text
VƯỢT HẠN MỨC
Đạt hạn mức
Trong hạn mức
Vượt  /  Còn
~~~

**M109 · Lỗi lệnh** · [commands.ts L547](../src/telegram/commands.ts#L547)

~~~text
<b>Lỗi:</b> Không tìm thấy ngân sách cần xóa trong tháng {month}.
~~~

**M110 · /budget_delete · thành công** · [commands.ts L552](../src/telegram/commands.ts#L552)

~~~text
Đã xóa ngân sách <b>{targetBudget.categoryName}</b> ({month}).
~~~

### Tra cứu · /recent, /search

**M111 · /recent · sổ trống** · [commands.ts L562](../src/telegram/commands.ts#L562)

~~~text
Chưa có giao dịch nào được ghi nhận.
~~~

**M112 · /recent · mặc định 10, tối đa 30, dùng khung danh sách** · [commands.ts L567](../src/telegram/commands.ts#L567)

~~~text
{txs.length} giao dịch gần nhất:
[Các dòng giao dịch]

Dùng <code>/edit &lt;mã_ngắn&gt; ...</code> hoặc <code>/delete &lt;mã_ngắn&gt;</code>.
~~~

**M113 · /search · thiếu từ khóa** · [commands.ts L575](../src/telegram/commands.ts#L575)

~~~text
Cú pháp: <code>/search &lt;từ khóa ghi chú&gt;</code>
~~~

**M114 · /search · không có kết quả** · [commands.ts L582](../src/telegram/commands.ts#L582)

~~~text
Không tìm thấy giao dịch nào khớp với "<b>{argsText}</b>".
~~~

**M115 · /search · tiêu đề của khung danh sách, tối đa 20 kết quả** · [commands.ts L589](../src/telegram/commands.ts#L589)

~~~text
Tìm thấy {txs.length} giao dịch cho "{argsText}":
~~~

### Sửa, xóa và khôi phục

**M116 · /edit · hướng dẫn** · [commands.ts L602](../src/telegram/commands.ts#L602)

~~~text
Cú pháp: <code>/edit &lt;mã_ngắn&gt; amount=... date=YYYY-MM-DD note=...</code>
Ví dụ: <code>/edit a1b2c3d4 amount=55k note=ăn trưa</code>
~~~

**M117 · Lỗi lệnh** · [commands.ts L136](../src/telegram/commands.ts#L136)

~~~text
<b>Lỗi:</b> Số tiền không hợp lệ: "{value}".
~~~

**M118 · Lỗi lệnh** · [commands.ts L142](../src/telegram/commands.ts#L142)

~~~text
<b>Lỗi:</b> Ngày không hợp lệ: "{value}" (dùng DD/MM/YYYY hoặc YYYY-MM-DD).
~~~

**M119 · Lỗi lệnh** · [commands.ts L608](../src/telegram/commands.ts#L608)

~~~text
<b>Lỗi:</b> Không tìm thấy giao dịch với mã "{prefix}".
~~~

**M120 · Lỗi lệnh** · [commands.ts L616](../src/telegram/commands.ts#L616)

~~~text
<b>Lỗi:</b> Cần cung cấp ít nhất một trường: amount=..., date=..., hoặc note=...
~~~

**M121 · /edit · thành công, dòng cuối tùy ghi chú** · [commands.ts L629](../src/telegram/commands.ts#L629)

~~~text
<b>Đã cập nhật giao dịch</b> (<code>{updated.id.mãNgắn}</code>, rev {updated.revision})
• {updated.date} | <b>{updated.amount}</b> ({updated.type})
• Ghi chú: {updated.note}
~~~

**M122 · /delete · hướng dẫn** · [commands.ts L641](../src/telegram/commands.ts#L641)

~~~text
Cú pháp: <code>/delete &lt;mã_ngắn&gt;</code> (lấy từ lệnh /recent)
~~~

**M123 · Lỗi lệnh** · [commands.ts L647](../src/telegram/commands.ts#L647)

~~~text
<b>Lỗi:</b> Không tìm thấy giao dịch với mã "{prefix}".
~~~

**M124 · /delete · thành công** · [commands.ts L652](../src/telegram/commands.ts#L652)

~~~text
Đã xóa mềm giao dịch <code>{tx.id.mãNgắn}</code> ({tx.date} — {tx.amount}).
Khôi phục bằng: <code>/restore {tx.id.mãNgắn}</code>
~~~

**M125 · /restore · hướng dẫn** · [commands.ts L660](../src/telegram/commands.ts#L660)

~~~text
Cú pháp: <code>/restore &lt;mã_ngắn&gt;</code>
~~~

**M126 · Lỗi lệnh** · [commands.ts L665](../src/telegram/commands.ts#L665)

~~~text
<b>Lỗi:</b> Không tìm thấy giao dịch với mã "{prefix}".
~~~

**M127 · /restore · thành công** · [commands.ts L670](../src/telegram/commands.ts#L670)

~~~text
Đã khôi phục giao dịch <code>{restored.id.mãNgắn}</code> ({restored.date} — {restored.amount}, rev {restored.revision}).
~~~

### Xuất tệp · /export

**M128 · Sai định dạng tháng** · [commands.ts L680](../src/telegram/commands.ts#L680)

~~~text
Cú pháp: <code>/export [MM/YYYY | YYYY-MM | tháng trước]</code>
~~~

**M129 · Tháng trống** · [commands.ts L689](../src/telegram/commands.ts#L689)

~~~text
Không có giao dịch nào trong tháng {month} để xuất.
~~~

**M130 · Sổ trống** · [commands.ts L690](../src/telegram/commands.ts#L690)

~~~text
Chưa có giao dịch nào để xuất.
~~~

**M131 · Hai tên tệp theo tháng hoặc toàn bộ sổ, kèm chú thích** · [commands.ts L721](../src/telegram/commands.ts#L721)

~~~text
finance-{month}.csv  /  finance-all-{today}.csv
Xuất {txs.length} giao dịch tháng {MM/YYYY} (UTF-8 BOM — mở trực tiếp bằng Excel).
Xuất {txs.length} giao dịch (UTF-8 BOM — mở trực tiếp bằng Excel).
~~~

### Lịch định kỳ · /recurring

**M132 · /recurring hoặc /recurring list · chưa có lịch** · [commands.ts L741](../src/telegram/commands.ts#L741)

~~~text
Chưa có lịch giao dịch định kỳ nào.

Thêm mới bằng cú pháp:
<code>/recurring add &lt;ngày 1-31&gt; | &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên_lịch&gt;</code>
Ví dụ: <code>/recurring add 5 | EXPENSE | 4tr | VCB | Nhà ở | Tiền thuê nhà</code>
~~~

**M133 · Danh sách · status là Đang bật hoặc Tạm dừng, lastRun chỉ có khi đã chạy** · [commands.ts L752](../src/telegram/commands.ts#L752)

~~~text
<b>Danh sách giao dịch định kỳ hàng tháng:</b>

• <code>{r.id.mãNgắn}</code> | Ngày {r.dayOfMonth} | <b>{sign}{r.amount}</b> | {r.name}
  {detail} [{status}{lastRun}]

<i>Lệnh: /recurring add ..., /recurring pause &lt;mã&gt;, /recurring resume &lt;mã&gt;, /recurring delete &lt;mã&gt;, /recurring run</i>
~~~

**M134 · Phần lastRun** · [commands.ts L762](../src/telegram/commands.ts#L762)

~~~text
 | Lần cuối: {r.lastRunMonth}
~~~

**M135 · /recurring add · hướng dẫn** · [commands.ts L778](../src/telegram/commands.ts#L778)

~~~text
<b>Cách thêm lịch định kỳ:</b>
• Tự nhiên: <code>/recurring add ngày 5 tiền thuê nhà 4tr VCB</code>
• Chi tiết: <code>/recurring add &lt;ngày 1-31&gt; | &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên&gt;</code>
~~~

**M136 · Sai cú pháp tự nhiên** · [commands.ts L798](../src/telegram/commands.ts#L798)

~~~text
Cú pháp tự nhiên: <code>/recurring add ngày &lt;1-31&gt; &lt;mô tả giao dịch&gt;</code>
Ví dụ: <code>/recurring add ngày 5 tiền thuê nhà 4tr VCB</code>
~~~

**M137 · Lỗi lệnh** · [commands.ts L808](../src/telegram/commands.ts#L808)

~~~text
<b>Lỗi:</b> Bạn cần tạo ít nhất một ví trước.
~~~

**M138 · Lỗi lệnh** · [commands.ts L813](../src/telegram/commands.ts#L813)

~~~text
<b>Lỗi:</b> Chưa nhận diện được số tiền giao dịch. Ví dụ: /recurring add ngày 5 tiền nhà 4tr VCB
~~~

**M139 · Tạo bằng lời tự nhiên · detail là ví nguồn → ví đích hoặc danh mục — ví** · [commands.ts L835](../src/telegram/commands.ts#L835)

~~~text
<b>Đã tạo lịch định kỳ</b> (<code>{created.id.mãNgắn}</code>)
• Ngày {created.dayOfMonth} hàng tháng | <b>{created.amount}</b> ({created.type})
• {created.name} ({detail})
~~~

**M140 · Thiếu trường khi nhập chi tiết** · [commands.ts L846](../src/telegram/commands.ts#L846)

~~~text
Cú pháp: <code>/recurring add &lt;ngày 1-31&gt; | &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên_lịch&gt;</code>
Ví dụ: <code>/recurring add 5 | EXPENSE | 4tr | VCB | Nhà ở | Tiền thuê nhà</code>
~~~

**M141 · Lỗi lệnh** · [commands.ts L855](../src/telegram/commands.ts#L855)

~~~text
<b>Lỗi:</b> Không hiểu số tiền "{parts[2]}".
~~~

**M142 · Lỗi lệnh** · [commands.ts L860](../src/telegram/commands.ts#L860)

~~~text
<b>Lỗi:</b> Không tìm thấy ví "{parts[3]}".
~~~

**M143 · Lỗi lệnh** · [commands.ts L868](../src/telegram/commands.ts#L868)

~~~text
<b>Lỗi:</b> Không tìm thấy ví đích "{parts[4]}".
~~~

**M144 · Lỗi lệnh** · [commands.ts L874](../src/telegram/commands.ts#L874)

~~~text
<b>Lỗi:</b> Không tìm thấy danh mục {type} "{parts[4]}".
~~~

**M145 · Lỗi lệnh** · [commands.ts L881](../src/telegram/commands.ts#L881)

~~~text
<b>Lỗi:</b> Loại phải là EXPENSE, INCOME hoặc TRANSFER.
~~~

**M146 · Tạo bằng cú pháp chi tiết** · [commands.ts L898](../src/telegram/commands.ts#L898)

~~~text
<b>Đã tạo lịch định kỳ</b> (<code>{created.id.mãNgắn}</code>)
• Ngày {created.dayOfMonth} hàng tháng | <b>{created.amount}</b> ({created.type})
• {created.name} — {created.walletName}
~~~

**M147 · /recurring pause, resume hoặc delete · thiếu mã** · [commands.ts L909](../src/telegram/commands.ts#L909)

~~~text
Cú pháp: <code>/recurring {sub} &lt;mã_ngắn&gt;</code>
~~~

**M148 · Lỗi lệnh** · [commands.ts L915](../src/telegram/commands.ts#L915)

~~~text
<b>Lỗi:</b> Không tìm thấy lịch định kỳ "{subArgs}".
~~~

**M149 · /recurring delete · thành công** · [commands.ts L919](../src/telegram/commands.ts#L919)

~~~text
Đã xóa lịch định kỳ <b>{rule.name}</b>.
~~~

**M150 · /recurring pause hoặc resume · thành công** · [commands.ts L925](../src/telegram/commands.ts#L925)

~~~text
Đã {bật lại / tạm dừng} lịch định kỳ <b>{rule.name}</b>.
~~~

**M151 · /recurring run · chưa đến hạn** · [commands.ts L936](../src/telegram/commands.ts#L936)

~~~text
Không có lịch định kỳ nào đến hạn tính tới {today}.
~~~

**M152 · /recurring run · nhóm thành công và nhóm lỗi xuất hiện độc lập** · [commands.ts L942](../src/telegram/commands.ts#L942)

~~~text
<b>Đã ghi {created.length} giao dịch định kỳ:</b>
• <code>{item.transaction.id.mãNgắn}</code> | {item.transaction.date} | <b>{item.transaction.amount}</b> | {item.rule.name}

<b>Chưa thể ghi:</b>
• {item.rule.name}: {item.reason}
~~~

**M153 · Lệnh con không hợp lệ** · [commands.ts L962](../src/telegram/commands.ts#L962)

~~~text
Lệnh con không hợp lệ. Dùng: <code>/recurring</code>, <code>/recurring add ...</code>, <code>/recurring pause|resume|delete &lt;mã&gt;</code>, hoặc <code>/recurring run</code>.
~~~

### Mẫu nhanh · /quick

**M154 · /quick hoặc /quick list · chưa có mẫu** · [commands.ts L977](../src/telegram/commands.ts#L977)

~~~text
Chưa có mẫu giao dịch nhanh nào.

Thêm mới bằng cú pháp:
<code>/quick add &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên_mẫu&gt;</code>
Ví dụ: <code>/quick add EXPENSE | 35k | Tiền mặt | Ăn uống | Cà phê sáng</code>
~~~

**M155 · Danh sách mẫu** · [commands.ts L988](../src/telegram/commands.ts#L988)

~~~text
<b>Mẫu giao dịch nhanh (bấm nút bên dưới để ghi):</b>

• <code>{t.id.mãNgắn}</code> | <b>{t.name}</b> — {sign}{t.amount} | {detail}

<i>Thêm: /quick add ... | Xóa: /quick delete &lt;mã&gt;</i>
~~~

**M156 · Nút cho mỗi mẫu** · [commands.ts L1003](../src/telegram/commands.ts#L1003)

~~~text
{t.name} ({t.amount})
~~~

**M157 · /quick add · hướng dẫn** · [commands.ts L1020](../src/telegram/commands.ts#L1020)

~~~text
<b>Cách thêm mẫu nhanh:</b>
• Tự nhiên: <code>/quick add cà phê sáng 35k tiền mặt</code>
• Chi tiết: <code>/quick add &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên&gt;</code>
~~~

**M158 · Lỗi lệnh** · [commands.ts L1034](../src/telegram/commands.ts#L1034)

~~~text
<b>Lỗi:</b> Bạn cần tạo ít nhất một ví trước.
~~~

**M159 · Lỗi lệnh** · [commands.ts L1039](../src/telegram/commands.ts#L1039)

~~~text
<b>Lỗi:</b> Chưa nhận diện được số tiền. Ví dụ: /quick add cà phê sáng 35k tiền mặt
~~~

**M160 · Tạo bằng lời tự nhiên · detail là ví nguồn → ví đích hoặc danh mục — ví** · [commands.ts L1060](../src/telegram/commands.ts#L1060)

~~~text
<b>Đã lưu mẫu nhanh</b> (<code>{created.id.mãNgắn}</code>)
• <b>{created.name}</b> | <b>{created.amount}</b> ({created.type})
• {detail}
• Gõ /quick để bấm ghi nhanh 1 chạm.
~~~

**M161 · Thiếu trường khi nhập chi tiết** · [commands.ts L1072](../src/telegram/commands.ts#L1072)

~~~text
Cú pháp: <code>/quick add &lt;EXPENSE|INCOME|TRANSFER&gt; | &lt;số_tiền&gt; | &lt;ví&gt; | &lt;danh_mục/ví_đích&gt; | &lt;tên_mẫu&gt;</code>
Ví dụ: <code>/quick add EXPENSE | 35k | Tiền mặt | Ăn uống | Cà phê sáng</code>
~~~

**M162 · Lỗi lệnh** · [commands.ts L1080](../src/telegram/commands.ts#L1080)

~~~text
<b>Lỗi:</b> Không hiểu số tiền "{parts[1]}".
~~~

**M163 · Lỗi lệnh** · [commands.ts L1085](../src/telegram/commands.ts#L1085)

~~~text
<b>Lỗi:</b> Không tìm thấy ví "{parts[2]}".
~~~

**M164 · Lỗi lệnh** · [commands.ts L1093](../src/telegram/commands.ts#L1093)

~~~text
<b>Lỗi:</b> Không tìm thấy ví đích "{parts[3]}".
~~~

**M165 · Lỗi lệnh** · [commands.ts L1099](../src/telegram/commands.ts#L1099)

~~~text
<b>Lỗi:</b> Không tìm thấy danh mục {type} "{parts[3]}".
~~~

**M166 · Lỗi lệnh** · [commands.ts L1106](../src/telegram/commands.ts#L1106)

~~~text
<b>Lỗi:</b> Loại phải là EXPENSE, INCOME hoặc TRANSFER.
~~~

**M167 · Tạo bằng cú pháp chi tiết** · [commands.ts L1122](../src/telegram/commands.ts#L1122)

~~~text
<b>Đã lưu mẫu nhanh</b> (<code>{created.id.mãNgắn}</code>)
• <b>{created.name}</b> | <b>{created.amount}</b> ({created.type})
• Gõ /quick để bấm ghi nhanh 1 chạm.
~~~

**M168 · /quick delete · thiếu mã** · [commands.ts L1131](../src/telegram/commands.ts#L1131)

~~~text
Cú pháp: <code>/quick delete &lt;mã_ngắn&gt;</code>
~~~

**M169 · Lỗi lệnh** · [commands.ts L1136](../src/telegram/commands.ts#L1136)

~~~text
<b>Lỗi:</b> Không tìm thấy mẫu nhanh "{subArgs}".
~~~

**M170 · /quick delete · thành công** · [commands.ts L1139](../src/telegram/commands.ts#L1139)

~~~text
Đã xóa mẫu nhanh <b>{tpl.name}</b>.
~~~

**M171 · Lệnh con không hợp lệ** · [commands.ts L1145](../src/telegram/commands.ts#L1145)

~~~text
Lệnh con không hợp lệ. Dùng: <code>/quick</code>, <code>/quick add ...</code>, hoặc <code>/quick delete &lt;mã&gt;</code>.
~~~

### Hỏi đáp · /ask

**M172 · Thiếu câu hỏi** · [commands.ts L1155](../src/telegram/commands.ts#L1155)

~~~text
Cú pháp: <code>/ask &lt;câu hỏi về sổ thu chi&gt;</code>
Ví dụ:
• <code>/ask tháng này ăn uống có tăng so với tháng trước không?</code>
• <code>/ask tuần này khoản nào tốn tiền nhất?</code>
~~~

Khi có câu trả lời, [bot gửi nguyên nội dung AI sau khi thoát ký tự HTML](../src/telegram/commands.ts#L1164), không có tiêu đề cố định. Nội dung phụ thuộc câu hỏi và dữ liệu sổ.

**M173 · AI không trả lời được** · [analyst.ts L125](../src/ai/analyst.ts#L125)

~~~text
Hiện chưa thể phân tích câu hỏi này bằng AI. Bạn có thể dùng /month, /day hoặc /budgets để xem số liệu trực tiếp.
~~~

### Vay và cho vay · /debt

**M174 · /debt all hoặc /debt và /debt list · chọn một câu đầu khi trống** · [commands.ts L1180](../src/telegram/commands.ts#L1180)

~~~text
Chưa có khoản vay/cho vay nào.
Hiện không có khoản vay/cho vay nào đang mở.

Thêm mới bằng cú pháp:
<code>/debt add &lt;LENT|BORROWED&gt; | &lt;tên_người&gt; | &lt;số_tiền&gt; | &lt;ví&gt; [| &lt;ghi_chú&gt;] [| &lt;hạn_trả&gt;]</code>
Ví dụ: <code>/debt add LENT | Minh | 500k | VCB | Ứng tiền ăn</code>
~~~

**M175 · Danh sách · chọn tiêu đề tương ứng, chỉ cộng các khoản đang mở và hiện tổng dương** · [commands.ts L1200](../src/telegram/commands.ts#L1200)

~~~text
<b>Toàn bộ sổ Vay / Cho vay:</b>
<b>Khoản Vay / Cho vay đang mở:</b>

• <code>{d.id.mãNgắn}</code> | <b>{dirLabel}</b> {d.person}: <b>{d.amount}</b> ({d.walletName}{duePart}){notePart}{statusTag}

• Tổng đang cho vay: <code>{totalLent}</code>
• Tổng đang đi vay: <code>{totalBorrowed}</code>

<i>Lệnh: /debt add ..., /debt settle &lt;mã&gt;, /debt delete &lt;mã&gt;, /debt all</i>
~~~

**M176 · Các biến thể dirLabel, statusTag, duePart và notePart** · [commands.ts L1204](../src/telegram/commands.ts#L1204)

~~~text
Cho vay  /  Đang vay
 [Đã tất toán]
 | Hạn: {d.dueDate}
 — {d.note}
~~~

Khi tất toán, [ghi chú giao dịch tự sinh](../src/db/debts.ts#L199) có thể xuất hiện lại trong báo cáo hoặc tra cứu. Phần trong ngoặc chỉ có khi khoản nợ có ghi chú.

~~~text
Thu hồi khoản cho {người vay} vay ({ghi chú})
Trả nợ {người cho vay} ({ghi chú})
~~~

**M177 · Nút cho tối đa 10 khoản đang mở** · [commands.ts L1225](../src/telegram/commands.ts#L1225)

~~~text
Đã trả: {d.person} ({d.amount})
~~~

**M178 · /debt add · hướng dẫn** · [commands.ts L1246](../src/telegram/commands.ts#L1246)

~~~text
Cú pháp: <code>/debt add &lt;LENT|BORROWED&gt; | &lt;tên_người&gt; | &lt;số_tiền&gt; | &lt;ví&gt; [| &lt;ghi_chú&gt;] [| &lt;hạn_trả&gt;]</code>
Ví dụ: <code>/debt add LENT | Minh | 500k | VCB | Ứng tiền ăn</code>
~~~

**M179 · Lỗi lệnh** · [commands.ts L1253](../src/telegram/commands.ts#L1253)

~~~text
<b>Lỗi:</b> Không hiểu số tiền "{parts[2]}".
~~~

**M180 · Lỗi lệnh** · [commands.ts L1258](../src/telegram/commands.ts#L1258)

~~~text
<b>Lỗi:</b> Không tìm thấy ví "{parts[3]}".
~~~

**M181 · /debt add · dirLabel là Cho vay / Ứng trước hoặc Đi vay, hạn và ghi chú tùy chọn** · [commands.ts L1285](../src/telegram/commands.ts#L1285)

~~~text
<b>Đã ghi sổ {dirLabel}</b> (<code>{created.id.mãNgắn}</code>)
• Đối tượng: <b>{created.person}</b>
• Số tiền: <b>{created.amount}</b> ({created.walletName})
• Hạn trả: <code>{created.dueDate}</code>
• Ghi chú: {created.note}
~~~

**M182 · /debt settle · hướng dẫn** · [commands.ts L1296](../src/telegram/commands.ts#L1296)

~~~text
Cú pháp: <code>/debt settle &lt;mã_ngắn&gt;</code>
~~~

**M183 · Lỗi lệnh** · [commands.ts L1301](../src/telegram/commands.ts#L1301)

~~~text
<b>Lỗi:</b> Không tìm thấy khoản vay/nợ "{subArgs}".
~~~

**M184 · /debt settle · thành công** · [commands.ts L1306](../src/telegram/commands.ts#L1306)

~~~text
<b>Đã tất toán khoản {cho vay / đi vay} với {debt.person}</b>
• Đã tự ghi giao dịch {transaction.type} <b>{transaction.amount}</b> (<code>{transaction.id.mãNgắn}</code>) vào ví <b>{debt.walletName}</b>.
~~~

**M185 · /debt delete · hướng dẫn** · [commands.ts L1314](../src/telegram/commands.ts#L1314)

~~~text
Cú pháp: <code>/debt delete &lt;mã_ngắn&gt;</code>
~~~

**M186 · Lỗi lệnh** · [commands.ts L1319](../src/telegram/commands.ts#L1319)

~~~text
<b>Lỗi:</b> Không tìm thấy khoản vay/nợ "{subArgs}".
~~~

**M187 · /debt delete · thành công** · [commands.ts L1324](../src/telegram/commands.ts#L1324)

~~~text
Đã xóa khoản vay/nợ với <b>{debt.person}</b> ({debt.amount}).
~~~

**M188 · Lệnh con không hợp lệ** · [commands.ts L1331](../src/telegram/commands.ts#L1331)

~~~text
Lệnh con không hợp lệ. Dùng: <code>/debt</code>, <code>/debt all</code>, <code>/debt add ...</code>, <code>/debt settle &lt;mã&gt;</code>, hoặc <code>/debt delete &lt;mã&gt;</code>.
~~~

### Lệnh lạ và thông báo lỗi

**M189 · Lệnh không hỗ trợ** · [commands.ts L1339](../src/telegram/commands.ts#L1339)

~~~text
Không nhận diện được lệnh <code>{cmd}</code>. Gõ /help để xem hướng dẫn.
~~~

**M190 · Khung lỗi · message lấy từ lỗi nghiệp vụ hoặc câu dự phòng bên dưới** · [commands.ts L1348](../src/telegram/commands.ts#L1348)

~~~text
<b>Lỗi:</b> {message}
~~~

**M191 · Lỗi không xác định** · [commands.ts L1347](../src/telegram/commands.ts#L1347)

~~~text
Đã có lỗi khi xử lý lệnh. Vui lòng thử lại.
~~~

<a id="cron"></a>

## 5. Tin tự động theo giờ Việt Nam

### 08:00 · lịch định kỳ và đầu tháng

**M192 · Có giao dịch tự động, cảnh báo liên quan hoặc lịch lỗi · từng phần có thể vắng, chia tin theo dòng khi quá dài** · [cron.ts L38](../src/cron.ts#L38)

~~~text
<b>Giao dịch định kỳ tự động ({today}):</b>
• <code>{transaction.id.mãNgắn}</code> | <b>{sign}{transaction.amount}</b> | {rule.name} — {detail}

• Cảnh báo ngân sách <b>{b.categoryName}</b> ({currentMonth}): {label} ({b.percentUsed}% — {b.spent}/{b.amount})
<b>Lịch định kỳ chưa thể ghi:</b>
• {rule.name}: {reason}
~~~

**M193 · Nhãn cảnh báo khi chạm hoặc vượt mức** · [cron.ts L67](../src/cron.ts#L67)

~~~text
VƯỢT HẠN MỨC  /  ĐẠT HẠN MỨC
~~~

**M194 · Ngày 1–3 · một lần cho tháng trước nếu có giao dịch, tối đa 8 danh mục chi** · [cron.ts L108](../src/cron.ts#L108)

~~~text
<b>Tổng kết &amp; Sao lưu tự động tháng {prevMonth}</b>

• Tổng thu: <b>{summary.totalIncome}</b>
• Tổng chi: <b>{summary.totalExpense}</b>
• Chênh lệch: <b>{summary.net}</b>
• Số giao dịch: <b>{txs.length}</b>

<b>Chi tiêu theo danh mục:</b>
• {item.categoryName}: <b>{item.total}</b>
~~~

**M195 · Tệp tháng trước và chú thích gửi kèm, tối đa 5.000 giao dịch** · [cron.ts L155](../src/cron.ts#L155)

~~~text
finance-backup-{prevMonth}.csv
Sao lưu tự động tháng {prevMonth} ({txs.length} giao dịch)
~~~

### 22:00 · nhắc ghi sổ và tổng kết Chủ nhật

**M196 · Trong ngày chưa có giao dịch** · [cron.ts L198](../src/cron.ts#L198)

~~~text
<b>Nhắc ghi sổ cuối ngày ({today}):</b>
Hôm nay chưa có giao dịch nào được ghi nhận. Nếu có phát sinh thu/chi, bạn có thể nhắn nhanh, gửi ảnh hóa đơn hoặc tin nhắn thoại nhé.
~~~

**M197 · Chủ nhật · tối đa 5 danh mục chi và các ngân sách từ 80% nếu có** · [cron.ts L227](../src/cron.ts#L227)

~~~text
<b>Tổng kết tuần ({weekStart} → {today})</b>

• Thu nhập: <code>+{thisWeek.totalIncome}</code>
• Chi tiêu: <code>-{thisWeek.totalExpense}</code> ({diffText})
• Chênh lệch: <code>{chênh lệch có dấu}</code>
• Số giao dịch: <b>{thisWeek.count}</b>

<b>Chi tiêu nhiều nhất tuần này:</b>
• {item.categoryName}: <code>{item.total}</code>

<b>Cảnh báo ngân sách tháng {currentMonth} (≥ 80%):</b>
• <b>{b.categoryName}</b>: {b.percentUsed}% ({b.spent}/{b.amount})
~~~

**M198 · Bốn cách so sánh chi tuần này với tuần trước · diffText** · [cron.ts L219](../src/cron.ts#L219)

~~~text
chưa có dữ liệu tuần trước
bằng đúng tuần trước
tăng {diff} so với tuần trước
giảm {mức giảm} so với tuần trước
~~~

<a id="errors"></a>

## 6. Lỗi và câu bổ sung từ tầng nghiệp vụ

Lỗi riêng từng lệnh đã nằm ở mục 4. Bảng sau liệt kê chuỗi AppError ở tầng dùng chung để đối chiếu khi chúng được chuyển tới Telegram. Một số nhánh chỉ dùng nội bộ hoặc bị chặn trước đó. Với lệnh, bot ghép tiền tố **Lỗi:**. Khi bấm lưu hoặc tất toán, bot có thể hiện trực tiếp nội dung trong thông báo nổi. Lịch tự động có thể ghép lý do sau tên lịch.

Biến `{field}` nhận tên trường theo nơi gọi, ví dụ `Số tiền`, `Hạn mức ngân sách`, `Số dư ban đầu`, `Revision`, `Tên ví`, `Tên danh mục`, `Tên lịch định kỳ`, `Tên mẫu nhanh`, `Tên người vay/cho vay`, `Ngày giao dịch`, `Ngày mở ví`, `Ngày hiện tại`, `Ngày lọc`, `Ngày thống kê`, `Từ ngày`, `Đến ngày`, `Tháng lọc`, `Tháng ngân sách`, `Tháng thống kê`.

### Kiểm tra đầu vào

| Mã | Nội dung | Nguồn |
|---|---|---|
| E01 | {field} phải là số nguyên hợp lệ. | [validation.ts L11](../src/utils/validation.ts#L11) |
| E02 | {field} phải lớn hơn 0. | [validation.ts L19](../src/utils/validation.ts#L19) |
| E03 | {field} không được để trống. | [validation.ts L26](../src/utils/validation.ts#L26) |
| E04 | Loại ví không hợp lệ (CASH, BANK, EWALLET, OTHER). | [validation.ts L33](../src/utils/validation.ts#L33), [validation.ts L37](../src/utils/validation.ts#L37) |
| E05 | Loại danh mục không hợp lệ (INCOME, EXPENSE). | [validation.ts L44](../src/utils/validation.ts#L44), [validation.ts L48](../src/utils/validation.ts#L48) |
| E06 | Loại giao dịch không hợp lệ (INCOME, EXPENSE, TRANSFER). | [validation.ts L55](../src/utils/validation.ts#L55), [validation.ts L59](../src/utils/validation.ts#L59) |
| E07 | {field} phải đúng định dạng YYYY-MM-DD. | [validation.ts L66](../src/utils/validation.ts#L66) |
| E08 | {field} phải đúng định dạng YYYY-MM. | [validation.ts L73](../src/utils/validation.ts#L73) |

### Ví

| Mã | Nội dung | Nguồn |
|---|---|---|
| E09 | Ví "{name}" đã tồn tại. | [wallets.ts L137](../src/db/wallets.ts#L137), [wallets.ts L197](../src/db/wallets.ts#L197) |
| E10 | Không tìm thấy ví. | [wallets.ts L176](../src/db/wallets.ts#L176), [wallets.ts L223](../src/db/wallets.ts#L223) |
| E11 | Không thể lưu trữ ví đang có số dư khác 0. | [wallets.ts L226](../src/db/wallets.ts#L226) |

### Danh mục

| Mã | Nội dung | Nguồn |
|---|---|---|
| E12 | Danh mục "{name}" ({type}) đã tồn tại. | [categories.ts L111](../src/db/categories.ts#L111) |
| E13 | Không tìm thấy danh mục. | [categories.ts L157](../src/db/categories.ts#L157), [categories.ts L224](../src/db/categories.ts#L224) |
| E14 | Không thể đổi loại danh mục đã có giao dịch hoặc ngân sách tham chiếu. | [categories.ts L179](../src/db/categories.ts#L179) |
| E15 | Danh mục "{targetName}" ({targetType}) đã tồn tại. | [categories.ts L197](../src/db/categories.ts#L197) |

### Giao dịch và báo cáo

| Mã | Nội dung | Nguồn |
|---|---|---|
| E16 | Không được nhập ngày giao dịch trong tương lai. | [transactions.ts L93](../src/db/transactions.ts#L93) |
| E17 | Ví nguồn không tồn tại hoặc đã lưu trữ. | [transactions.ts L105](../src/db/transactions.ts#L105) |
| E18 | Ngày giao dịch ({date}) không được trước ngày mở ví "{wallet.name}" ({wallet.openedOn}). | [transactions.ts L108](../src/db/transactions.ts#L108) |
| E19 | Giao dịch chuyển ví cần chọn ví đích. | [transactions.ts L119](../src/db/transactions.ts#L119) |
| E20 | Ví nguồn và ví đích không được trùng nhau. | [transactions.ts L122](../src/db/transactions.ts#L122) |
| E21 | Ví đích không tồn tại hoặc đã lưu trữ. | [transactions.ts L129](../src/db/transactions.ts#L129) |
| E22 | Ngày giao dịch ({date}) không được trước ngày mở ví "{toWallet.name}" ({toWallet.openedOn}). | [transactions.ts L132](../src/db/transactions.ts#L132) |
| E23 | Giao dịch thu/chi cần có danh mục. | [transactions.ts L140](../src/db/transactions.ts#L140) |
| E24 | Danh mục không tồn tại hoặc đã lưu trữ. | [transactions.ts L147](../src/db/transactions.ts#L147) |
| E25 | Loại danh mục không khớp với loại giao dịch. | [transactions.ts L150](../src/db/transactions.ts#L150) |
| E26 | Danh sách giao dịch không được trống. | [transactions.ts L200](../src/db/transactions.ts#L200) |
| E27 | Mỗi lần chỉ được lưu tối đa 100 giao dịch. | [transactions.ts L203](../src/db/transactions.ts#L203) |
| E28 | Phát hiện mã giao dịch trùng lặp trong cùng đợt. | [transactions.ts L221](../src/db/transactions.ts#L221) |
| E29 | Giao dịch này đã được ghi nhận trước đó. | [transactions.ts L238](../src/db/transactions.ts#L238) |
| E30 | Yêu cầu đã thay đổi hoặc đã được xử lý. | [transactions.ts L257](../src/db/transactions.ts#L257) |
| E31 | Giao dịch không tồn tại hoặc đã bị xóa. | [transactions.ts L297](../src/db/transactions.ts#L297) |
| E32 | Giao dịch vừa được cập nhật ở nơi khác, vui lòng tải lại. | [transactions.ts L301](../src/db/transactions.ts#L301) |
| E33 | Giao dịch vừa được cập nhật, vui lòng thử lại. | [transactions.ts L361](../src/db/transactions.ts#L361) |
| E34 | Không thể đọc lại giao dịch sau khi cập nhật. | [transactions.ts L366](../src/db/transactions.ts#L366) |
| E35 | Giao dịch không tồn tại hoặc chưa bị xóa. | [transactions.ts L386](../src/db/transactions.ts#L386) |
| E36 | Không thể đọc lại giao dịch sau khi khôi phục. | [transactions.ts L391](../src/db/transactions.ts#L391) |
| E37 | Từ ngày không được lớn hơn đến ngày. | [transactions.ts L441](../src/db/transactions.ts#L441), [transactions.ts L628](../src/db/transactions.ts#L628) |
| E38 | Mã giao dịch bị trùng, vui lòng nhập thêm ký tự. | [transactions.ts L546](../src/db/transactions.ts#L546) |
| E39 | Giao dịch không tồn tại, đã xóa hoặc đã được cập nhật trước đó. | [transactions.ts L578](../src/db/transactions.ts#L578) |
| E40 | Năm thống kê phải đúng định dạng YYYY. | [transactions.ts L612](../src/db/transactions.ts#L612) |

### Ngân sách

| Mã | Nội dung | Nguồn |
|---|---|---|
| E41 | Ngân sách vừa được cập nhật, vui lòng thử lại. | [budgets.ts L86](../src/db/budgets.ts#L86) |
| E42 | Danh mục không tồn tại hoặc đã lưu trữ. | [budgets.ts L100](../src/db/budgets.ts#L100) |
| E43 | Ngân sách chỉ áp dụng cho danh mục CHI TIÊU. | [budgets.ts L103](../src/db/budgets.ts#L103) |
| E44 | Ngân sách không tồn tại, đã xóa hoặc đã được cập nhật trước đó. | [budgets.ts L154](../src/db/budgets.ts#L154) |

### Định kỳ

| Mã | Nội dung | Nguồn |
|---|---|---|
| E45 | Ngày trong tháng phải là số nguyên từ 1 đến 31. | [recurring.ts L82](../src/db/recurring.ts#L82) |
| E46 | Ví nguồn không tồn tại hoặc đã lưu trữ. | [recurring.ts L87](../src/db/recurring.ts#L87) |
| E47 | Chuyển ví định kỳ cần có ví đích. | [recurring.ts L97](../src/db/recurring.ts#L97) |
| E48 | Ví nguồn và ví đích không được trùng nhau. | [recurring.ts L100](../src/db/recurring.ts#L100) |
| E49 | Ví đích không tồn tại hoặc đã lưu trữ. | [recurring.ts L104](../src/db/recurring.ts#L104) |
| E50 | Lịch định kỳ thu/chi cần có danh mục. | [recurring.ts L110](../src/db/recurring.ts#L110) |
| E51 | Danh mục không tồn tại hoặc đã lưu trữ. | [recurring.ts L114](../src/db/recurring.ts#L114) |
| E52 | Danh mục "{cat.name}" không khớp loại {type}. | [recurring.ts L117](../src/db/recurring.ts#L117) |
| E53 | Mã ngắn lịch định kỳ cần ít nhất 4 ký tự. | [recurring.ts L197](../src/db/recurring.ts#L197) |
| E54 | Mã ngắn khớp nhiều lịch định kỳ, vui lòng nhập dài hơn. | [recurring.ts L218](../src/db/recurring.ts#L218) |
| E55 | Không tìm thấy lịch định kỳ. | [recurring.ts L233](../src/db/recurring.ts#L233), [recurring.ts L243](../src/db/recurring.ts#L243) |
| E56 | Ngày không hợp lệ: {today} | [recurring.ts L261](../src/db/recurring.ts#L261) |

**M199 · Lý do khi không xác minh được kết quả ghi lô** · [recurring.ts L323](../src/db/recurring.ts#L323)

~~~text
Không thể xác minh kết quả ghi lịch. Vui lòng kiểm tra lại.
~~~

### Mẫu nhanh

| Mã | Nội dung | Nguồn |
|---|---|---|
| E57 | Ví nguồn không tồn tại hoặc đã lưu trữ. | [templates.ts L67](../src/db/templates.ts#L67) |
| E58 | Mẫu chuyển ví cần có ví đích. | [templates.ts L77](../src/db/templates.ts#L77) |
| E59 | Ví nguồn và ví đích không được trùng nhau. | [templates.ts L80](../src/db/templates.ts#L80) |
| E60 | Ví đích không tồn tại hoặc đã lưu trữ. | [templates.ts L84](../src/db/templates.ts#L84) |
| E61 | Mẫu thu/chi cần có danh mục. | [templates.ts L90](../src/db/templates.ts#L90) |
| E62 | Danh mục không tồn tại hoặc đã lưu trữ. | [templates.ts L94](../src/db/templates.ts#L94) |
| E63 | Danh mục "{cat.name}" không khớp loại {type}. | [templates.ts L97](../src/db/templates.ts#L97) |
| E64 | Mã ngắn mẫu nhanh cần ít nhất 4 ký tự. | [templates.ts L177](../src/db/templates.ts#L177) |
| E65 | Mã ngắn khớp nhiều mẫu, vui lòng nhập dài hơn. | [templates.ts L198](../src/db/templates.ts#L198) |
| E66 | Không tìm thấy mẫu nhanh. | [templates.ts L206](../src/db/templates.ts#L206) |

### Vay và cho vay

| Mã | Nội dung | Nguồn |
|---|---|---|
| E67 | Loại khoản nợ phải là LENT (cho vay/ứng) hoặc BORROWED (đi vay). | [debts.ts L53](../src/db/debts.ts#L53) |
| E68 | Ví không tồn tại hoặc đã lưu trữ. | [debts.ts L75](../src/db/debts.ts#L75) |
| E69 | Ngày hẹn trả không hợp lệ: "{d}". | [debts.ts L82](../src/db/debts.ts#L82) |
| E70 | Mã ngắn khoản vay/nợ cần ít nhất 4 ký tự. | [debts.ts L154](../src/db/debts.ts#L154) |
| E71 | Mã ngắn khớp nhiều khoản vay/nợ, vui lòng nhập dài hơn. | [debts.ts L170](../src/db/debts.ts#L170) |
| E72 | Không tìm thấy khoản vay/nợ. | [debts.ts L182](../src/db/debts.ts#L182), [debts.ts L242](../src/db/debts.ts#L242) |
| E73 | Khoản này đã được đánh dấu hoàn tất trước đó. | [debts.ts L185](../src/db/debts.ts#L185) |
| E74 | Không tìm thấy danh mục {txType} để ghi giao dịch tất toán. | [debts.ts L194](../src/db/debts.ts#L194) |

<a id="silent"></a>

## 7. Khi bot không gửi tin nhắn

- Sai secret webhook, thiếu cấu hình người dùng, sai người gửi hoặc chat, update trùng hay loại tin không được hỗ trợ đều không tạo phản hồi trong chat. Lỗi đăng ký update được trả cho Telegram qua HTTP 503 để thử lại.
- Một số nút chỉ cập nhật thẻ và xác nhận callback không kèm chữ. Bot không gửi tin riêng cho thao tác quay lại.
- Không có lịch đến hạn hoặc lỗi lịch thì không gửi bản tin chạy lịch. Tháng trước trống thì không gửi báo cáo và tệp tự động. Đã ghi sổ trong ngày thì bỏ qua nhắc cuối ngày. Chủ nhật vẫn có thể nhận tổng kết tuần.
- Lỗi vận chuyển chỉ được ghi log ở một số nhánh. HTTP, log, prompt AI, dữ liệu từng ô CSV và đầu ra CLI không thuộc danh mục câu chữ Telegram.

**Nguồn đối chiếu** · [Webhook](../src/telegram/webhook.ts) · [Lệnh](../src/telegram/commands.ts) · [Gửi tin](../src/telegram/client.ts) · [Cron](../src/cron.ts) · [CSV](../src/utils/csv.ts) · [Hỏi đáp](../src/ai/analyst.ts) · [HTTP](../src/index.ts)
