import { groupHelp } from './management';

const topics = [
  ['Ghi giao dịch', 'Nhắn số tiền và nội dung, gửi ảnh hóa đơn hoặc tin nhắn thoại.\nDùng /add để yêu cầu ghi giao dịch.\n/add Tiền ăn 40k',
    'Ăn tối 40k\nNhận lương 20m vào VCB\nChuyển 2tr từ VCB sang Tiền mặt\nPhở 45k, cà phê 25k',
    'Kiểm tra ngày, số tiền và ví. Trả lời tin nhắn để sửa rồi chọn Lưu giao dịch.'],
  ['Ví', groupHelp('/wallet'), 'Xem nhanh bằng /balance.',
    'CASH: Tiền mặt\nBANK: Bank\nEWALLET: Ví điện tử\nOTHER: Khác',
    'Dùng dấu - để giữ nguyên trường khi sửa. Chỉ lưu trữ ví có số dư bằng 0.'],
  ['Danh mục', groupHelp('/category'),
    'INCOME: Thu nhập\nEXPENSE: Chi tiêu'],
  ['Ngân sách', groupHelp('/budget'),
    'Ví dụ: /budget set 3tr | Ăn uống | 12/2026'],
  ['Báo cáo', '/today\n/day [ngày]\n/month [tháng]\n/year [năm]\n/report <từ ngày> [| <đến ngày>]',
    'Ví dụ: /report 01/12/2026 | 13/12/2026\nChọn Xem giao dịch để xem chi tiết theo trang.'],
  ['Tra cứu và sửa', '/recent [số lượng]\n/search <từ khóa ghi chú>\n/edit <mã> amount=55k date=12/12/2026 note=Ăn tối\n/delete <mã>\n/restore <mã>',
    'Mỗi trang có tối đa 10 giao dịch. Lấy mã ở cuối dòng đầu tiên. Chỉ nhập trường cần sửa.'],
  ['Giao dịch định kỳ', '/recurring\n/recurring add ngày 5 tiền thuê nhà 4tr VCB\n/recurring add <ngày> | <loại> | <số tiền> | <ví> | <danh mục hoặc ví đích> | <tên>',
    '/recurring pause <mã>\n/recurring resume <mã>\n/recurring delete <mã>\n/recurring run',
    'Loại: EXPENSE, INCOME hoặc TRANSFER (chuyển ví).'],
  ['Mẫu nhanh', '/quick\n/quick add cà phê sáng 35k tiền mặt\n/quick add <loại> | <số tiền> | <ví> | <danh mục hoặc ví đích> | <tên>\n/quick delete <mã>',
    'Loại: EXPENSE, INCOME hoặc TRANSFER (chuyển ví).'],
  ['Vay và cho vay', '/debt\n/debt all\n/debt add <loại> | <người> | <số tiền> | <ví> [| <ghi chú>] [| <hạn trả>]\n/debt settle <mã>\n/debt delete <mã>',
    'LENT: Cho vay\nBORROWED: Đi vay\nTất toán sẽ tự ghi giao dịch vào ví.'],
  ['Nhập và xuất CSV', '/export [tháng]', 'Gửi tệp CSV để nhập tối đa 100 dòng mỗi lần. Kiểm tra bản nháp trước khi lưu.'],
  ['Hỏi về sổ', 'Nhắn câu hỏi trực tiếp hoặc dùng /ask để yêu cầu phân tích. Bot chỉ đọc dữ liệu sổ.\n/ask <câu hỏi>', '/ask Tháng này chi cho ăn uống bao nhiêu?\n/ask Từ đầu năm đến nay uống cà phê hết bao nhiêu?\n/ask Khoản chi lớn nhất tháng trước là gì?',
    'Kiểm tra thời gian và bộ lọc trong kết quả. Khi tìm theo ghi chú, bot chỉ tính các khoản có chứa từ khóa.'],
] as const;

export function helpPage(key: string) {
  const topic = topics.find((_, i) => key === String(i));
  if (topic) return {
    text: topic.join('\n\n'),
    inlineKeyboard: [[{ text: 'Quay lại hướng dẫn', callback_data: 'help:all' }]],
  };
  const start = key === 'start';
  const buttons = topics.map(([text], i) => ({ text, callback_data: `help:${i}` }));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return {
    text: start
      ? 'Sổ thu chi cá nhân\n\nNếu chưa có ví, hãy tạo ví đầu tiên:\n/wallet add Tiền mặt | CASH | 0\n\nThử nhắn “Ăn tối 40k” hoặc hỏi “Tháng này chi bao nhiêu?”. Kiểm tra bản nháp trước khi lưu.\n\n/add Tiền ăn 40k\n/ask Hôm nay chi bao nhiêu?'
      : 'Hướng dẫn sử dụng\n\nChọn nội dung bạn muốn xem.',
    inlineKeyboard: start ? [rows[0]!, [{ text: 'Tất cả hướng dẫn', callback_data: 'help:all' }]] : rows,
  };
}
