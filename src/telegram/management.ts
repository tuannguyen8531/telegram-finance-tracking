import { formatDisplayMonth, isValidMonth, parseFlexibleMonth } from '../utils/datetime';

const actions = [
  { command: '/wallet add', label: 'Thêm ví', syntax: '<tên> | <CASH|BANK|EWALLET|OTHER> [| <số dư>]', example: 'Tiền mặt | CASH | 500k' },
  { command: '/wallet edit', label: 'Sửa ví', syntax: '<tên cũ> | <tên mới> | <loại> | <số dư>', example: 'Tiền mặt | Ví chính | - | -' },
  { command: '/wallet archive', label: 'Lưu trữ ví', syntax: '<tên ví>', example: 'Tiền mặt' },
  { command: '/wallet default', label: 'Ví mặc định', syntax: '<tên ví>', example: 'VCB' },
  { command: '/category add', label: 'Thêm danh mục', syntax: '<INCOME|EXPENSE> | <tên>', example: 'EXPENSE | Thú cưng' },
  { command: '/category archive', label: 'Lưu trữ danh mục', syntax: '<tên> [| <INCOME|EXPENSE>]', example: 'Thú cưng | EXPENSE' },
  { command: '/budget set', label: 'Đặt ngân sách', syntax: '<số tiền> [| <danh mục>] [| <MM/YYYY>]', example: '3tr | Ăn uống' },
  { command: '/budget delete', label: 'Xóa ngân sách', syntax: '<danh mục> [| <MM/YYYY>] hoặc /budget delete <MM/YYYY>', example: 'Ăn uống' },
];

type Group = '/wallet' | '/category' | '/budget';

export function groupHelp(group: Group): string {
  const list = group === '/budget' ? '/budget [MM/YYYY]' : group;
  return [list, ...actions.filter(a => a.command.startsWith(group + ' ')).map(a => a.command + ' ' + a.syntax)].join('\n');
}

export function actionHelp(command: string): string {
  const action = actions.find(a => a.command === command)!;
  return `Cú pháp: ${command} ${action.syntax}\nVí dụ: ${command} ${action.example}`;
}

export function managementButtons(group: Group, empty = false, month = '') {
  const buttons = actions.filter(a => a.command.startsWith(group + ' ') &&
    (!empty || / (add|set)$/.test(a.command))).map(a => ({
    text: a.label,
    callback_data: `manage:${a.command}${month ? ':' + month : ''}`,
  }));
  const rows = [];
  const step = buttons.length > 3 ? 2 : buttons.length || 1;
  for (let i = 0; i < buttons.length; i += step) rows.push(buttons.slice(i, i + step));
  return { inlineKeyboard: rows };
}

export function managementPrompt(command: string, month = '') {
  const action = actions.find(a => a.command === command);
  if (!action || (command.startsWith('/budget ') ? !isValidMonth(month) : Boolean(month))) return;
  const suffix = month ? ' | ' + formatDisplayMonth(month) : '';
  const hint = command === '/wallet edit' ? '\nDùng dấu - để giữ nguyên trường.' :
    command === '/budget delete' ? '\nĐể xóa ngân sách tổng, nhập tháng cần xóa.' : '';
  return {
    text: `${action.label}${month ? ' tháng ' + formatDisplayMonth(month) : ''}\n\n` +
      `Trả lời tin nhắn này bằng phần sau tên lệnh.${hint}\n${command} ${action.example}${suffix}`,
    placeholder: action.example,
  };
}

export function walletEditPrompt(walletName: string) {
  return {
    text:
      `Sửa ví: ${walletName}\n\n` +
      `Trả lời tin nhắn này bằng: <tên mới> | <loại> | <số dư ban đầu>\n` +
      `Dùng dấu - để giữ nguyên trường.\n` +
      `/wallet edit ${walletName} | Ví chính | - | -`,
    placeholder: 'Ví chính | - | -',
  };
}

// Only interpret a reply to an exact prompt from this bot. No conversational state in D1.
export function managementReply(
  reply: { text?: string; from?: { id: number } } | undefined, token: string, input: string,
): string | undefined {
  if (!reply?.text || !reply.from || String(reply.from.id) !== token.split(':')[0] || !input) return;
  const walletMatch = /^Sửa ví: ([^\n]+)\n/.exec(reply.text);
  if (walletMatch) {
    const walletName = walletMatch[1]!;
    if (walletEditPrompt(walletName).text !== reply.text) return;
    return `/wallet edit ${walletName} | ${input}`;
  }
  const match = /\n(\/(?:wallet|category|budget) [a-z]+) [^\n]+$/.exec(reply.text);
  if (!match) return;
  const command = match[1]!;
  const month = / tháng (\d{2})\/(\d{4})\n/.exec(reply.text);
  const key = month ? `${month[2]}-${month[1]}` : '';
  if (managementPrompt(command, key)?.text !== reply.text) return;
  const suffix = key && !parseFlexibleMonth(input.split('|').at(-1)!, key) ? ' | ' + formatDisplayMonth(key) : '';
  return `${command} ${input}${suffix}`;
}
