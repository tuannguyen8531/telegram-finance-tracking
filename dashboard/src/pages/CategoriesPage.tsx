import { useState } from 'react';
import { Tag } from 'lucide-react';
import type { CategoriesData, CategoryItem } from '../types';

interface CategoriesPageProps {
  categories: CategoriesData | null;
}

function CategoryGrid({
  title,
  items,
  accentVar,
}: {
  title: string;
  items: CategoryItem[];
  accentVar: string;
}) {
  return (
    <div className="space-y-3">
      <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: accentVar }}>
        {title} ({items.length})
      </h3>
      {items.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed py-8 px-6 text-center text-sm"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          Chưa có danh mục nào.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {items.map((c) => (
            <article
              key={c.id}
              className="rounded-2xl border p-4 flex items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-10 h-10 rounded-xl border flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor:
                      c.color && /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : 'var(--border-subtle)',
                    color: accentVar,
                  }}
                  aria-hidden="true"
                >
                  <Tag className="w-4 h-4" />
                </div>
                <span className="font-semibold text-sm truncate">{c.name}</span>
              </div>
              {c.isArchived && (
                <span
                  className="text-[11px] font-medium px-2 py-0.5 rounded-full border shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Đã lưu trữ
                </span>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function CategoriesPage({ categories }: CategoriesPageProps) {
  const [showArchived, setShowArchived] = useState(false);

  const allCategories = categories?.items ?? [];
  const archivedCount = allCategories.filter((c) => c.isArchived).length;
  const visible = allCategories.filter((c) => !c.isArchived || showArchived);
  const expenseCategories = visible.filter((c) => c.type === 'EXPENSE');
  const incomeCategories = visible.filter((c) => c.type === 'INCOME');

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Danh mục thu chi</h2>
        {archivedCount > 0 && (
          <label
            className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
            />
            <span>Hiện danh mục đã lưu trữ ({archivedCount})</span>
          </label>
        )}
      </div>

      <CategoryGrid title="Chi tiêu" items={expenseCategories} accentVar="var(--expense)" />
      <CategoryGrid title="Thu nhập" items={incomeCategories} accentVar="var(--income)" />
    </section>
  );
}
