-- Seed default settings and 13 default categories per docs/database.md
-- Uses INSERT OR IGNORE so re-running never overwrites user edits.

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('schemaVersion', '1'),
  ('currency', 'VND'),
  ('timezone', 'Asia/Ho_Chi_Minh'),
  ('appName', 'Personal Finance Tracker');

-- 13 default categories (INCOME 1-4, EXPENSE 5-13) with deterministic UUIDv4-formatted seed IDs
INSERT OR IGNORE INTO categories (id, name, type, icon, color, sort_order, is_archived, created_at, updated_at) VALUES
  ('10000000-0000-4000-8000-000000000001', 'Lương',         'INCOME',  'wallet',          '#16A34A', 1,  0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000002', 'Thưởng',        'INCOME',  'gift',            '#22C55E', 2,  0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000003', 'Đầu tư',        'INCOME',  'trending-up',     '#0EA5E9', 3,  0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000004', 'Thu nhập khác', 'INCOME',  'plus-circle',     '#14B8A6', 4,  0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000005', 'Ăn uống',       'EXPENSE', 'utensils',        '#F97316', 5,  0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000006', 'Di chuyển',     'EXPENSE', 'car',             '#3B82F6', 6,  0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000007', 'Mua sắm',       'EXPENSE', 'shopping-bag',    '#EC4899', 7,  0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000008', 'Nhà ở',         'EXPENSE', 'home',            '#8B5CF6', 8,  0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000009', 'Hóa đơn',       'EXPENSE', 'receipt',         '#EAB308', 9,  0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000010', 'Giải trí',      'EXPENSE', 'gamepad-2',       '#A855F7', 10, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000011', 'Sức khỏe',      'EXPENSE', 'heart-pulse',     '#EF4444', 11, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000012', 'Giáo dục',      'EXPENSE', 'graduation-cap',  '#06B6D4', 12, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'),
  ('10000000-0000-4000-8000-000000000013', 'Chi tiêu khác', 'EXPENSE', 'ellipsis',        '#64748B', 13, 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
