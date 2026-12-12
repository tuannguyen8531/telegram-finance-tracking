import { describe, expect, it, vi } from 'vitest';
import {
  applyDraftEdit,
  bytesToDataUrl,
  fallbackParseTransaction,
  fallbackParseTransactions,
  parseTransactionImage,
  transcribeVietnameseAudio,
} from '../src/ai/parser';
import { buildPreviewKeyboard, pickBestPhotoFileId } from '../src/telegram/webhook';
import type { Category, ParsedTransactionDraft, Wallet } from '../src/types';

const WALLETS: Wallet[] = [
  {
    id: 'w-cash',
    name: 'Tiền mặt',
    type: 'CASH',
    openingBalance: 500_000,
    openedOn: '2026-01-01',
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'w-vcb',
    name: 'VCB',
    type: 'BANK',
    openingBalance: 10_000_000,
    openedOn: '2026-01-01',
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const CATEGORIES: Category[] = [
  {
    id: 'c-salary',
    name: 'Lương',
    type: 'INCOME',
    icon: 'wallet',
    color: '#16A34A',
    sortOrder: 1,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'c-food',
    name: 'Ăn uống',
    type: 'EXPENSE',
    icon: 'utensils',
    color: '#F97316',
    sortOrder: 5,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'c-other',
    name: 'Chi tiêu khác',
    type: 'EXPENSE',
    icon: 'ellipsis',
    color: '#64748B',
    sortOrder: 13,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

describe('fallbackParseTransaction', () => {
  it('parses Vietnamese expense messages with food category and relative date', () => {
    const draft = fallbackParseTransaction('hôm qua ăn phở sáng 45k', WALLETS, CATEGORIES, '2026-12-11');
    expect(draft).not.toBeNull();
    expect(draft?.type).toBe('EXPENSE');
    expect(draft?.amount).toBe(45_000);
    expect(draft?.date).toBe('2026-12-10');
    expect(draft?.categoryId).toBe('c-food');
    expect(draft?.walletId).toBe('w-cash');
  });

  it('parses income messages with matched wallet', () => {
    const draft = fallbackParseTransaction('nhận lương 20tr vào VCB', WALLETS, CATEGORIES, '2026-12-11');
    expect(draft).not.toBeNull();
    expect(draft?.type).toBe('INCOME');
    expect(draft?.amount).toBe(20_000_000);
    expect(draft?.categoryId).toBe('c-salary');
    expect(draft?.walletId).toBe('w-vcb');
  });

  it('returns null when no amount is present', () => {
    const draft = fallbackParseTransaction('xin chào bot', WALLETS, CATEGORIES, '2026-12-11');
    expect(draft).toBeNull();
  });

  it('handles trailing sentence punctuation like "Mua truyện 60k."', () => {
    const draft = fallbackParseTransaction('Mua truyện 60k.', WALLETS, CATEGORIES, '2026-12-11');
    expect(draft).not.toBeNull();
    expect(draft?.type).toBe('EXPENSE');
    expect(draft?.amount).toBe(60_000);
    expect(draft?.note).toBe('Mua truyện');
  });
});

describe('fallbackParseTransactions', () => {
  it('parses multiple Vietnamese transactions in a single message', () => {
    const drafts = fallbackParseTransactions(
      'hôm qua ăn phở 45k, trưa cơm 50k; nhận lương 1,5tr vào VCB',
      WALLETS,
      CATEGORIES,
      '2026-12-11',
    );
    expect(drafts).toHaveLength(3);
    expect(drafts[0]?.amount).toBe(45_000);
    expect(drafts[0]?.date).toBe('2026-12-10');
    expect(drafts[1]?.amount).toBe(50_000);
    expect(drafts[1]?.date).toBe('2026-12-10');
    expect(drafts[2]?.amount).toBe(1_500_000);
    expect(drafts[2]?.type).toBe('INCOME');
    expect(drafts[2]?.walletId).toBe('w-vcb');
  });
});

describe('bytesToDataUrl', () => {
  it('encodes binary bytes into a base64 data URI', () => {
    const bytes = new Uint8Array([72, 101, 108, 108, 111]); // "Hello"
    expect(bytesToDataUrl(bytes, 'image/png')).toBe('data:image/png;base64,SGVsbG8=');
  });
});

describe('parseTransactionImage', () => {
  it('extracts a receipt transaction from Workers AI Vision response', async () => {
    const run = vi.fn().mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify([
              {
                type: 'EXPENSE',
                amount: 125000,
                date: '2026-12-11',
                walletName: 'VCB',
                toWalletName: '',
                categoryName: 'Ăn uống',
                note: 'Highlands Coffee',
              },
            ]),
          },
        },
      ],
    });
    const mockAi = { run } as unknown as Ai;

    const drafts = await parseTransactionImage(
      mockAi,
      'data:image/jpeg;base64,AAAA',
      'uống cà phê bằng VCB',
      WALLETS,
      CATEGORIES,
      '2026-12-11',
    );

    expect(run).toHaveBeenCalledTimes(1);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      type: 'EXPENSE',
      amount: 125_000,
      date: '2026-12-11',
      walletId: 'w-vcb',
      categoryId: 'c-food',
      note: 'Highlands Coffee',
      source: 'ai',
    });
  });

  it('clamps future dates misread by OCR back to today', async () => {
    const mockAi = {
      run: vi.fn().mockResolvedValue({
        choices: [
          {
            message: {
              content:
                '[{"type":"EXPENSE","amount":80000,"date":"2027-01-15","walletName":"Tiền mặt","toWalletName":"","categoryName":"Ăn uống","note":"Bún bò"}]',
            },
          },
        ],
      }),
    } as unknown as Ai;

    const drafts = await parseTransactionImage(
      mockAi,
      'data:image/jpeg;base64,AAAA',
      '',
      WALLETS,
      CATEGORIES,
      '2026-12-11',
    );

    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.date).toBe('2026-12-11');
  });

  it('falls back to caption parser if Vision returns empty array', async () => {
    const mockAi = {
      run: vi.fn().mockResolvedValue({
        choices: [{ message: { content: '[]' } }],
      }),
    } as unknown as Ai;

    const drafts = await parseTransactionImage(
      mockAi,
      'data:image/jpeg;base64,AAAA',
      'ăn trưa 55k',
      WALLETS,
      CATEGORIES,
      '2026-12-11',
    );

    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      type: 'EXPENSE',
      amount: 55_000,
      source: 'fallback',
    });
  });

  it('returns empty array when Vision returns empty and there is no caption', async () => {
    const mockAi = {
      run: vi.fn().mockResolvedValue({
        choices: [{ message: { content: '[]' } }],
      }),
    } as unknown as Ai;

    const drafts = await parseTransactionImage(
      mockAi,
      'data:image/jpeg;base64,AAAA',
      '',
      WALLETS,
      CATEGORIES,
      '2026-12-11',
    );

    expect(drafts).toEqual([]);
  });
});

describe('pickBestPhotoFileId', () => {
  it('selects the largest variant within 1280px and 2.5MB bounds', () => {
    const fileId = pickBestPhotoFileId([
      { file_id: 'small', width: 320, height: 240, file_size: 15_000 },
      { file_id: 'medium', width: 800, height: 600, file_size: 95_000 },
      { file_id: 'large', width: 1280, height: 960, file_size: 210_000 },
      { file_id: 'huge', width: 2560, height: 1920, file_size: 1_800_000 },
    ]);
    expect(fileId).toBe('large');
  });

  it('falls back to smallest photo when all variants exceed bounds', () => {
    const fileId = pickBestPhotoFileId([
      { file_id: 'big1', width: 2000, height: 1500, file_size: 3_000_000 },
      { file_id: 'big2', width: 4000, height: 3000, file_size: 6_000_000 },
    ]);
    expect(fileId).toBe('big1');
  });
});

describe('applyDraftEdit', () => {
  const baseDraft: ParsedTransactionDraft = {
    type: 'EXPENSE',
    amount: 45_000,
    date: '2026-12-11',
    walletId: 'w-cash',
    walletName: 'Tiền mặt',
    toWalletId: '',
    toWalletName: '',
    categoryId: 'c-food',
    categoryName: 'Ăn uống',
    note: 'Ăn phở',
    source: 'ai',
  };

  it('applies AI edit while preserving untouched fields', async () => {
    const mockAi = {
      run: vi.fn().mockResolvedValue({
        choices: [
          {
            message: {
              content: JSON.stringify([
                {
                  type: 'EXPENSE',
                  amount: 55000,
                  date: '2026-12-10',
                  walletName: 'VCB',
                  toWalletName: '',
                  categoryName: 'Ăn uống',
                  note: 'Ăn phở',
                },
              ]),
            },
          },
        ],
      }),
    } as unknown as Ai;

    const edited = await applyDraftEdit(
      mockAi,
      [baseDraft],
      'đổi thành 55k hôm qua ví VCB',
      WALLETS,
      CATEGORIES,
      '2026-12-11',
    );

    expect(edited).toHaveLength(1);
    expect(edited[0]).toMatchObject({
      amount: 55_000,
      date: '2026-12-10',
      walletId: 'w-vcb',
      categoryId: 'c-food',
      note: 'Ăn phở',
    });
  });

  it('falls back to deterministic edit when Workers AI fails', async () => {
    const mockAi = {
      run: vi.fn().mockRejectedValue(new Error('AI unavailable')),
    } as unknown as Ai;

    const edited = await applyDraftEdit(
      mockAi,
      [baseDraft],
      '65k hôm qua VCB ghi chú: Bún bò Huế',
      WALLETS,
      CATEGORIES,
      '2026-12-11',
    );

    expect(edited).toHaveLength(1);
    expect(edited[0]).toMatchObject({
      amount: 65_000,
      date: '2026-12-10',
      walletId: 'w-vcb',
      note: 'Bún bò Huế',
      source: 'fallback',
    });
  });
});

describe('buildPreviewKeyboard', () => {
  it('shows quick edit wallet & category buttons for single expense draft', () => {
    const rows = buildPreviewKeyboard('tok123', [
      {
        type: 'EXPENSE',
        amount: 50_000,
        date: '2026-12-11',
        walletId: 'w-cash',
        walletName: 'Tiền mặt',
        toWalletId: '',
        toWalletName: '',
        categoryId: 'c-food',
        categoryName: 'Ăn uống',
        note: 'Cơm trưa',
        source: 'ai',
      },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.[0]?.callback_data).toBe('confirm:tok123');
    expect(rows[1]?.[0]?.callback_data).toBe('ew:tok123');
    expect(rows[1]?.[1]?.callback_data).toBe('ec:tok123');
  });
});

describe('transcribeVietnameseAudio', () => {
  it('calls Whisper Large v3 Turbo with base64 audio and returns transcript', async () => {
    const run = vi.fn().mockResolvedValue({ text: '  vừa đổ xăng 70k tiền mặt  ' });
    const mockAi = { run } as unknown as Ai;

    const transcript = await transcribeVietnameseAudio(mockAi, new Uint8Array([1, 2, 3, 4]));
    expect(run).toHaveBeenCalledTimes(1);
    expect(transcript).toBe('vừa đổ xăng 70k tiền mặt');
  });
});
