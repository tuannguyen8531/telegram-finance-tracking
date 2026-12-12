import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadEnvVars() {
  const vars = { ...process.env };
  for (const filename of ['.env', '.dev.vars']) {
    const filePath = resolve(process.cwd(), filename);
    if (!existsSync(filePath)) continue;
    const content = readFileSync(filePath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key) {
        vars[key] = val;
      }
    }
  }
  return vars;
}

const BOT_COMMANDS = [
  { command: 'balance', description: 'Xem số dư các ví và tổng tài sản' },
  { command: 'today', description: 'Tổng kết thu chi hôm nay' },
  { command: 'day', description: 'Tổng kết & chi tiết giao dịch 1 ngày (DD/MM hoặc YYYY-MM-DD)' },
  { command: 'month', description: 'Tổng kết thu chi theo tháng (YYYY-MM)' },
  { command: 'year', description: 'Tổng kết thu chi theo năm (YYYY)' },
  { command: 'report', description: 'Báo cáo theo khoảng ngày (YYYY-MM-DD YYYY-MM-DD)' },
  { command: 'recent', description: 'Xem các giao dịch gần nhất' },
  { command: 'search', description: 'Tìm giao dịch theo ghi chú' },
  { command: 'edit', description: 'Sửa giao dịch theo mã ngắn' },
  { command: 'delete', description: 'Xóa mềm giao dịch theo mã ngắn' },
  { command: 'restore', description: 'Khôi phục giao dịch đã xóa' },
  { command: 'budget', description: 'Đặt hoặc cập nhật ngân sách tháng' },
  { command: 'budgets', description: 'Xem tiến độ và trạng thái ngân sách' },
  { command: 'budget_delete', description: 'Xóa mềm ngân sách' },
  { command: 'wallet', description: 'Tạo ví mới' },
  { command: 'wallet_edit', description: 'Sửa thông tin ví' },
  { command: 'wallet_archive', description: 'Lưu trữ ví có số dư bằng 0' },
  { command: 'categories', description: 'Xem danh sách danh mục thu chi' },
  { command: 'cat_add', description: 'Thêm danh mục mới' },
  { command: 'cat_archive', description: 'Lưu trữ danh mục' },
  { command: 'export', description: 'Xuất file CSV mở bằng Excel' },
  { command: 'recurring', description: 'Quản lý giao dịch định kỳ hàng tháng' },
  { command: 'quick', description: 'Mẫu giao dịch nhanh (ghi 1 chạm)' },
  { command: 'debt', description: 'Theo dõi Vay / Cho vay / Ứng tiền nhóm' },
  { command: 'ask', description: 'Hỏi AI phân tích chi tiêu từ sổ sách' },
  { command: 'help', description: 'Xem hướng dẫn sử dụng chi tiết' },
];

function printUsage() {
  console.log('Usage:');
  console.log('  npm run webhook:set -- <tunnel-or-worker-url>');
  console.log('  npm run webhook:info');
  console.log('  npm run webhook:delete');
  console.log('  npm run bot:commands');
}

async function main() {
  const arg = process.argv[2]?.trim();
  if (!arg || arg === '--help' || arg === '-h') {
    printUsage();
    process.exit(0);
  }

  const env = loadEnvVars();
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = env.TELEGRAM_WEBHOOK_SECRET?.trim();

  if (!token) {
    console.error('Error: TELEGRAM_BOT_TOKEN not found in .dev.vars or .env.');
    process.exit(1);
  }

  const baseApi = `https://api.telegram.org/bot${token}`;

  if (arg === '--info') {
    const res = await fetch(`${baseApi}/getWebhookInfo`);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      console.error('Failed to fetch webhook info (status:', res.status, ')');
      process.exit(1);
    }
    const info = data.result ?? {};
    console.log('Webhook URL:', info.url || '(not set)');
    console.log('Pending updates:', info.pending_update_count ?? 0);
    if (info.last_error_message) {
      console.log('Last error:', info.last_error_message);
    }
    return;
  }

  if (arg === '--delete') {
    const res = await fetch(`${baseApi}/deleteWebhook`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      console.error('Failed to delete webhook (status:', res.status, ')');
      process.exit(1);
    }
    console.log('Telegram webhook deleted successfully.');
    return;
  }

  if (arg === '--commands') {
    const res = await fetch(`${baseApi}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commands: BOT_COMMANDS }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      console.error('Failed to register bot commands (status:', res.status, data.description ?? '', ')');
      process.exit(1);
    }
    console.log(`Registered ${BOT_COMMANDS.length} Telegram bot commands successfully.`);
    return;
  }

  let normalizedUrl = arg.replace(/\/+$/, '');
  if (!normalizedUrl.startsWith('https://')) {
    console.error('Error: Telegram webhook URL must start with https://');
    process.exit(1);
  }
  if (!normalizedUrl.endsWith('/telegram/webhook')) {
    normalizedUrl = `${normalizedUrl}/telegram/webhook`;
  }

  const payload = { url: normalizedUrl };
  if (secret) {
    payload.secret_token = secret;
  }

  const res = await fetch(`${baseApi}/setWebhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    console.error('Failed to set webhook (status:', res.status, data.description ?? '', ')');
    process.exit(1);
  }

  console.log('Telegram webhook set successfully:', normalizedUrl);
  if (secret) {
    console.log('Webhook secret token configured.');
  }
}

main().catch((err) => {
  console.error('Telegram API request failed:', err instanceof Error ? err.name : 'UnknownError');
  process.exit(1);
});
