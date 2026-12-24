export interface SqliteStatementLike {
  run(...params: unknown[]): unknown;
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}

export interface SqliteLikeDb {
  exec(sql: string): unknown;
  prepare(sql: string): SqliteStatementLike;
}

export interface SqlitePragmaStatus {
  journalMode: string;
  synchronous: number;
  busyTimeout: number;
  foreignKeys: number;
}

/**
 * Configures required SQLite concurrency and durability pragmas on every connection:
 * - journal_mode = WAL
 * - synchronous = NORMAL
 * - busy_timeout = 5000
 * - foreign_keys = ON
 */
export function configureSqlitePragmas(db: SqliteLikeDb): SqlitePragmaStatus {
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");

  const journalRow = db.prepare("PRAGMA journal_mode;").get() as
    | { journal_mode?: string }
    | undefined;
  const syncRow = db.prepare("PRAGMA synchronous;").get() as
    | { synchronous?: number }
    | undefined;
  const timeoutRow = db.prepare("PRAGMA busy_timeout;").get() as
    | { timeout?: number; busy_timeout?: number }
    | undefined;
  const fkRow = db.prepare("PRAGMA foreign_keys;").get() as
    | { foreign_keys?: number }
    | undefined;

  return {
    journalMode: String(journalRow?.journal_mode ?? "").toLowerCase(),
    synchronous: Number(syncRow?.synchronous ?? -1),
    busyTimeout: Number(timeoutRow?.timeout ?? timeoutRow?.busy_timeout ?? -1),
    foreignKeys: Number(fkRow?.foreign_keys ?? -1),
  };
}

/**
 * Runs a callback inside an immediate SQLite transaction, rolling back on error.
 */
export function runInSqliteTransaction<T>(db: SqliteLikeDb, work: () => T): T {
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = work();
    db.exec("COMMIT;");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignore rollback failure when transaction is already aborted
    }
    throw error;
  }
}

function getTableColumns(db: SqliteLikeDb, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName});`).all() as Array<{ name?: string }>;
  const names = new Set<string>();
  for (const row of rows) {
    if (typeof row.name === "string") {
      names.add(row.name);
    }
  }
  return names;
}

/**
 * Idempotently applies Milestone 2 schema additions (category_rules table,
 * product pin/check timestamps, and price_history seller/weekly credit columns)
 * to both new and existing SQLite databases.
 */
export function ensureMilestone2Schema(db: SqliteLikeDb): void {
  const productColumns = getTableColumns(db, "products");
  if (productColumns.size > 0) {
    if (!productColumns.has("is_pinned")) {
      db.exec("ALTER TABLE products ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;");
    }
    if (!productColumns.has("last_checked_at")) {
      db.exec("ALTER TABLE products ADD COLUMN last_checked_at TEXT;");
    }
    if (!productColumns.has("last_price_change_at")) {
      db.exec("ALTER TABLE products ADD COLUMN last_price_change_at TEXT;");
    }
    if (!productColumns.has("last_seen_unchanged_at")) {
      db.exec("ALTER TABLE products ADD COLUMN last_seen_unchanged_at TEXT;");
    }
  }

  const priceHistoryColumns = getTableColumns(db, "price_history");
  if (priceHistoryColumns.size > 0) {
    if (!priceHistoryColumns.has("seller_name")) {
      db.exec("ALTER TABLE price_history ADD COLUMN seller_name TEXT;");
    }
    if (!priceHistoryColumns.has("weekly_credit_centavos")) {
      db.exec("ALTER TABLE price_history ADD COLUMN weekly_credit_centavos INTEGER;");
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS category_rules (
      id TEXT PRIMARY KEY NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('allow', 'avoid')),
      match_type TEXT NOT NULL CHECK (match_type IN ('category', 'keyword', 'url_pattern')),
      pattern TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_category_rules_mode_enabled
      ON category_rules (mode, enabled);
  `);
}
