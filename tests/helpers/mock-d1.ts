import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

function toSqlParams(values: unknown[]): SQLInputValue[] {
  return values.map((v) => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return v;
    if (v instanceof Uint8Array) return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return String(v);
  });
}

function makeMeta(changes: number, lastRowId: number): D1Meta & Record<string, unknown> {
  return {
    duration: 0,
    size_after: 0,
    rows_read: 0,
    rows_written: changes,
    last_row_id: lastRowId,
    changed_db: changes > 0,
    changes,
  };
}

class MockD1PreparedStatement implements D1PreparedStatement {
  private readonly sqlite: DatabaseSync;
  private readonly query: string;
  private readonly params: SQLInputValue[];

  constructor(sqlite: DatabaseSync, query: string, params: SQLInputValue[] = []) {
    this.sqlite = sqlite;
    this.query = query;
    this.params = params;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new MockD1PreparedStatement(this.sqlite, this.query, toSqlParams(values));
  }

  async first<T = unknown>(colName: string): Promise<T | null>;
  async first<T = Record<string, unknown>>(): Promise<T | null>;
  async first<T = unknown>(colName?: string): Promise<T | null> {
    const stmt = this.sqlite.prepare(this.query);
    const row = stmt.get(...this.params);
    if (!row) return null;
    if (colName !== undefined) {
      return (row[colName] as T | undefined) ?? null;
    }
    return row as T;
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.sqlite.prepare(this.query);
    const info = stmt.run(...this.params);
    return {
      results: [] as T[],
      success: true,
      meta: makeMeta(Number(info.changes), Number(info.lastInsertRowid)),
    };
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.sqlite.prepare(this.query);
    const rows = stmt.all(...this.params);
    return {
      results: rows as T[],
      success: true,
      meta: makeMeta(0, 0),
    };
  }

  async raw<T = unknown[]>(options: { columnNames: true }): Promise<[string[], ...T[]]>;
  async raw<T = unknown[]>(options?: { columnNames?: false }): Promise<T[]>;
  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[] | [string[], ...T[]]> {
    const stmt = this.sqlite.prepare(this.query);
    const rows = stmt.all(...this.params);
    if (rows.length === 0) {
      return options?.columnNames ? ([[]] as [string[], ...T[]]) : ([] as T[]);
    }
    const cols = Object.keys(rows[0]!);
    const values = rows.map((r) => cols.map((c) => r[c]) as T);
    if (options?.columnNames) {
      return [cols, ...values] as [string[], ...T[]];
    }
    return values;
  }

  executeSync(): D1Result {
    const stmt = this.sqlite.prepare(this.query);
    const trimmed = this.query.trim().toUpperCase();
    if (trimmed.startsWith('SELECT')) {
      const rows = stmt.all(...this.params);
      return {
        results: rows,
        success: true,
        meta: makeMeta(0, 0),
      };
    }
    const info = stmt.run(...this.params);
    return {
      results: [],
      success: true,
      meta: makeMeta(Number(info.changes), Number(info.lastInsertRowid)),
    };
  }
}

export class MockD1Database implements D1Database {
  readonly sqlite: DatabaseSync;

  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec('PRAGMA foreign_keys = ON;');
  }

  prepare(query: string): D1PreparedStatement {
    return new MockD1PreparedStatement(this.sqlite, query);
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    this.sqlite.exec('BEGIN;');
    try {
      const results: D1Result<T>[] = [];
      for (const stmt of statements) {
        if (stmt instanceof MockD1PreparedStatement) {
          results.push(stmt.executeSync() as D1Result<T>);
        } else {
          results.push(await stmt.run<T>());
        }
      }
      this.sqlite.exec('COMMIT;');
      return results;
    } catch (err) {
      this.sqlite.exec('ROLLBACK;');
      throw err;
    }
  }

  async exec(query: string): Promise<D1ExecResult> {
    this.sqlite.exec(query);
    return { count: 1, duration: 0 };
  }

  withSession(): D1DatabaseSession {
    throw new Error('withSession not implemented in MockD1Database');
  }

  async dump(): Promise<ArrayBuffer> {
    return new ArrayBuffer(0);
  }

  close(): void {
    this.sqlite.close();
  }
}

export function createTestDb(): MockD1Database {
  const db = new MockD1Database();
  const migrationFiles = [
    '0001_initial_schema.sql',
    '0002_seed_defaults.sql',
    '0003_idempotency.sql',
    '0004_recurring_rules.sql',
    '0005_quick_templates.sql',
    '0006_debts.sql',
  ];
  for (const file of migrationFiles) {
    const sql = readFileSync(resolve(process.cwd(), 'migrations', file), 'utf8');
    db.sqlite.exec(sql);
  }
  return db;
}
