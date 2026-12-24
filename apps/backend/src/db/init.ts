import { databasePath, sqlite } from "./client.js";
import { configureSqlitePragmas, ensureMilestone2Schema } from "./pragmas.js";
import { ensureDefaultCategoryRulesSqlite } from "../services/categoryFilter.js";

const INITIAL_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY NOT NULL,
  store_slug TEXT NOT NULL,
  external_sku TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  brand TEXT,
  category TEXT,
  image_url TEXT,
  currency TEXT NOT NULL DEFAULT 'MXN',
  priority TEXT NOT NULL DEFAULT 'standard',
  is_active INTEGER NOT NULL DEFAULT 1,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  last_checked_at TEXT,
  last_price_change_at TEXT,
  last_seen_unchanged_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_store_sku
  ON products (store_slug, external_sku);
CREATE INDEX IF NOT EXISTS idx_products_active
  ON products (is_active);

CREATE TABLE IF NOT EXISTS price_history (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'MXN',
  list_price_centavos INTEGER NOT NULL,
  promo_price_centavos INTEGER,
  promo_label TEXT,
  stock_status TEXT NOT NULL,
  seller_name TEXT,
  weekly_credit_centavos INTEGER,
  branch_pickup_json TEXT,
  captured_at TEXT NOT NULL,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_price_history_product_captured
  ON price_history (product_id, captured_at);

CREATE TABLE IF NOT EXISTS alert_rules (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT,
  store_slug TEXT,
  name TEXT NOT NULL,
  target_price_centavos INTEGER,
  min_drop_percent REAL,
  include_promo_price INTEGER NOT NULL DEFAULT 1,
  require_in_stock INTEGER NOT NULL DEFAULT 1,
  require_branch_pickup INTEGER NOT NULL DEFAULT 0,
  channels_json TEXT NOT NULL,
  cooldown_minutes INTEGER NOT NULL DEFAULT 60,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_alert_rules_product
  ON alert_rules (product_id);
CREATE INDEX IF NOT EXISTS idx_alert_rules_active
  ON alert_rules (is_active);

CREATE TABLE IF NOT EXISTS deal_events (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL,
  price_point_id TEXT NOT NULL,
  alert_rule_id TEXT,
  severity TEXT NOT NULL,
  baseline_price_centavos INTEGER NOT NULL,
  detected_price_centavos INTEGER NOT NULL,
  drop_percent REAL NOT NULL,
  z_score REAL,
  summary TEXT NOT NULL,
  notified_channels_json TEXT NOT NULL DEFAULT '[]',
  read_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  FOREIGN KEY (price_point_id) REFERENCES price_history(id) ON DELETE CASCADE,
  FOREIGN KEY (alert_rule_id) REFERENCES alert_rules(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_deal_events_product_created
  ON deal_events (product_id, created_at);
CREATE INDEX IF NOT EXISTS idx_deal_events_severity
  ON deal_events (severity);
CREATE INDEX IF NOT EXISTS idx_deal_events_unread
  ON deal_events (read_at, created_at);

CREATE TABLE IF NOT EXISTS category_watches (
  id TEXT PRIMARY KEY NOT NULL,
  store_slug TEXT NOT NULL,
  category TEXT NOT NULL,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_scraped_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_category_watches_store
  ON category_watches (store_slug);
CREATE INDEX IF NOT EXISTS idx_category_watches_active
  ON category_watches (is_active);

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
`;

export function initializeDatabase(): void {
  configureSqlitePragmas(sqlite);
  sqlite.exec(INITIAL_SCHEMA_SQL);
  ensureMilestone2Schema(sqlite);
  ensureDefaultCategoryRulesSqlite(sqlite);
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("init.ts") || process.argv[1].endsWith("init.js"));

if (isDirectExecution) {
  initializeDatabase();
  const tables = sqlite
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as Array<{ name: string }>;

  console.log(`Initialized SQLite database at ${databasePath}`);
  console.log(`Tables: ${tables.map((t) => t.name).join(", ")}`);
  sqlite.close();
}
