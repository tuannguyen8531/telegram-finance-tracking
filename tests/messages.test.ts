import { afterEach, expect, it, vi } from 'vitest';
import { codeEntities, messageEntities, TelegramClient } from '../src/telegram/client';
import { helpPage } from '../src/telegram/help';
import { transactionList, preview, budgetText, warnBudget, summaryText, walletTypes } from '../src/telegram/messages';
import type { ParsedTransactionDraft } from '../src/types';

const dinner: ParsedTransactionDraft = {
  date: '2026-12-12', amount: 40000, note: 'Ăn tối', type: 'EXPENSE', source: 'fallback',
  walletName: 'Ngân hàng', walletId: 'w', categoryName: 'Ăn uống', categoryId: 'c',
  toWalletName: '', toWalletId: '',
};
const saved = {
  ...dinner, id: '966729a4-1234', createdAt: '', updatedAt: '', deletedAt: '', revision: 1,
};

it('groups consecutive dates on compact single lines without blank gaps', () => {
  expect(preview([dinner])).toContain('Ngày 12/12/2026\n• -40.000 đ | Ăn tối (Ăn uống)\n• Ví: Ngân hàng');
  expect(transactionList([saved, { ...saved, id: '241ecb02', note: 'Ăn trưa', amount: 45000 }]))
    .toBe(
      'Ngày 12/12/2026\n' +
        '• 966729a4 | -40.000 đ | Ăn tối (Ăn uống)\n' +
        '• 241ecb02 | -45.000 đ | Ăn trưa (Ăn uống)',
    );
});

it('shows a category once without notes and names both transfer wallets', () => {
  const text = transactionList([
    { ...dinner, note: '', categoryName: 'Lương', type: 'INCOME' },
    { ...dinner, note: '', date: '2026-12-11', type: 'TRANSFER', toWalletName: 'Tiền mặt' },
  ], true);
  expect(text).toContain('1. +40.000 đ | Lương\n\nNgày 11/12/2026');
  expect(text).toContain('2. 40.000 đ | Chuyển ví (Ngân hàng → Tiền mặt)');
  expect(text).not.toContain('Danh mục');
});

it('separates transfers and does not show a signed zero', () => {
  const text = summaryText('tháng 12/2026', {
    totalIncome: 0, totalExpense: 0, net: 0, count: 0, transferCount: 1, byCategory: [],
  });
  expect(text).toContain('• Giao dịch thu chi: 0\n• Chuyển ví: 1');
  expect(text).not.toMatch(/[+-]0 đ/);
});

it.each([
  [7999, 'Trong hạn mức', false], [8000, 'Sắp đạt hạn mức', true],
  [9999, 'Sắp đạt hạn mức', true], [10000, 'Đã đạt hạn mức', true], [10001, 'Vượt hạn mức', true],
] as const)('uses actual spending for budget alerts at %d', (spent, label, alert) => {
  const b = { ...saved, month: '2026-12', spent, amount: 10000, remaining: 10000 - spent,
    percentUsed: Math.round(spent / 100), status: 'WITHIN' as const };
  expect(warnBudget(b)).toBe(alert);
  expect(budgetText(b)).toContain(label);
});

it('links the short start page to all help topics and back', () => {
  expect(helpPage('start').text).not.toEqual(helpPage('help').text);
  for (const b of helpPage('help').inlineKeyboard.flat()) {
    const page = helpPage(b.callback_data.slice(5));
    expect(page.text.startsWith(b.text)).toBe(true);
    expect(page.inlineKeyboard.flat()[0]?.callback_data).toBe('help:all');
  }
});

afterEach(() => vi.unstubAllGlobals());

it('sends plain text in complete blocks with the keyboard only at the end', async () => {
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return Response.json({ ok: true, result: { message_id: bodies.length } });
  });
  const client = new TelegramClient('test');
  const first = 'a'.repeat(4090);
  const second = '<Bánh & trà> 𠮷 | Mã: 966729a4\nMục: Ăn uống | Ví: Ngân hàng';
  const id = await client.sendMessage(1, first + '\n\n' + second, { inlineKeyboard: [[{ text: 'Hủy', callback_data: 'cancel:x' }]] });
  expect(id).toBe(2);
  expect(bodies.map(b => b.text)).toEqual([first, second]);
  expect(bodies[0]).not.toHaveProperty('reply_markup');
  expect(bodies[1]).toHaveProperty('reply_markup');
  await client.editMessageText(1, 2, second);
  expect(bodies[2]?.text).toBe(second);
  expect(bodies[0]).not.toHaveProperty('entities');
  for (const page of bodies.slice(1)) {
    expect(page.entities).toEqual([{ type: 'code', offset: second.indexOf('966729a4'), length: 8 }]);
  }
  for (const b of bodies) expect(b).not.toHaveProperty('parse_mode');
});

it('keeps mixed batch totals separate and preserves the month in recurring codes', () => {
  const text = preview([dinner, { ...dinner, type: 'INCOME', amount: 100000 },
    { ...dinner, type: 'TRANSFER', amount: 200000, toWalletName: 'Tiền mặt' }]);
  expect(text).toContain('• Thu nhập: +100.000 đ\n• Chi tiêu: -40.000 đ\n• Chuyển ví: 200.000 đ');
  const id = 'rec-abcdef123456-2026-12';
  expect(transactionList([{ ...saved, id }])).toContain(`• ${id} | `);
});

function targets(text: string) {
  return codeEntities(text)?.map(e => text.slice(e.offset, e.offset + e.length)) ?? [];
}

it('marks amounts without "đ" and IDs separately, including both sides of a budget', () => {
  expect(targets(transactionList([saved]))).toEqual(['966729a4', '-40.000']);
  expect(targets('Thu nhập: +10.000.000 đ\nĐã chi: 0 đ / 500.000 đ'))
    .toEqual(['+10.000.000', '0', '500.000']);
});

it('keeps command arguments together and bare commands runnable', () => {
  expect(targets(helpPage('4').text)).toEqual([
    '/day [ngày]', '/month [tháng]', '/year [năm]', '/report <từ ngày> [| <đến ngày>]',
    '/report 01/12/2026 | 13/12/2026',
  ]);
  expect(targets('/balance hoặc /wallet\nDùng /quick để chọn mẫu.')).toEqual([]);
  expect(targets('Ví dụ: /budget set 10tr hoặc /budget set 3tr | Ăn uống')).toEqual(['/budget set 10tr', '/budget set 3tr | Ăn uống']);
  expect(targets('Khôi phục bằng /restore 966729a4')).toEqual(['/restore 966729a4']);
  expect(targets('Ví dụ: /ask Khoản 40.000 đ là gì?')).toEqual(['/ask Khoản 40.000 đ là gì?']);
});

it('bolds titles and date headers via Telegram entities and uses short Bank label', () => {
  expect(walletTypes.BANK).toBe('Bank');
  const text = preview([dinner]);
  const entities = messageEntities(text) ?? [];
  const bolds = entities.filter(e => e.type === 'bold').map(e => text.slice(e.offset, e.offset + e.length));
  expect(bolds).toEqual(['Xác nhận giao dịch', 'Ngày 12/12/2026']);
});

it('shows wallet inline only when different from the default wallet', () => {
  const other = { ...saved, id: '241ecb02', walletId: 'w-vcb', walletName: 'VCB', note: 'Cà phê' };
  const noNoteOther = { ...saved, id: '331ecb03', walletId: 'w-vcb', walletName: 'VCB', note: '' };
  const text = transactionList([saved, other, noNoteOther], false, 'w');
  expect(text).toBe(
    'Ngày 12/12/2026\n' +
      '• 966729a4 | -40.000 đ | Ăn tối (Ăn uống)\n' +
      '• 241ecb02 | -40.000 đ | Cà phê (Ăn uống · VCB)\n' +
      '• 331ecb03 | -40.000 đ | Ăn uống (VCB)',
  );
});
