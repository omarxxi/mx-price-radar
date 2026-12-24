import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    storeSlug: text("store_slug").notNull(),
    externalSku: text("external_sku").notNull(),
    url: text("url").notNull(),
    title: text("title").notNull(),
    brand: text("brand"),
    category: text("category"),
    imageUrl: text("image_url"),
    currency: text("currency").notNull().default("MXN"),
    priority: text("priority").notNull().default("standard"),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    isPinned: integer("is_pinned", { mode: "boolean" }).notNull().default(false),
    lastCheckedAt: text("last_checked_at"),
    lastPriceChangeAt: text("last_price_change_at"),
    lastSeenUnchangedAt: text("last_seen_unchanged_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("idx_products_store_sku").on(table.storeSlug, table.externalSku),
    index("idx_products_active").on(table.isActive),
  ],
);

export const priceHistory = sqliteTable(
  "price_history",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    currency: text("currency").notNull().default("MXN"),
    /** Regular list/cash price in integer centavos (MXN) */
    listPriceCentavos: integer("list_price_centavos").notNull(),
    /** Optional store-card or promo price in integer centavos (e.g., Tarjeta Liverpool / Crédito Elektra) */
    promoPriceCentavos: integer("promo_price_centavos"),
    promoLabel: text("promo_label"),
    stockStatus: text("stock_status").notNull(),
    sellerName: text("seller_name"),
    weeklyCreditCentavos: integer("weekly_credit_centavos"),
    /** JSON-serialized BranchPickupAvailability when exposed by store */
    branchPickupJson: text("branch_pickup_json"),
    capturedAt: text("captured_at").notNull(),
  },
  (table) => [
    index("idx_price_history_product_captured").on(table.productId, table.capturedAt),
  ],
);

export const alertRules = sqliteTable(
  "alert_rules",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").references(() => products.id, { onDelete: "cascade" }),
    storeSlug: text("store_slug"),
    name: text("name").notNull(),
    targetPriceCentavos: integer("target_price_centavos"),
    minDropPercent: real("min_drop_percent"),
    includePromoPrice: integer("include_promo_price", { mode: "boolean" }).notNull().default(true),
    requireInStock: integer("require_in_stock", { mode: "boolean" }).notNull().default(true),
    requireBranchPickup: integer("require_branch_pickup", { mode: "boolean" })
      .notNull()
      .default(false),
    /** JSON array of AlertChannel values ("telegram" | "whatsapp" | "browser") */
    channelsJson: text("channels_json").notNull(),
    cooldownMinutes: integer("cooldown_minutes").notNull().default(60),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("idx_alert_rules_product").on(table.productId),
    index("idx_alert_rules_active").on(table.isActive),
  ],
);

export const dealEvents = sqliteTable(
  "deal_events",
  {
    id: text("id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    pricePointId: text("price_point_id")
      .notNull()
      .references(() => priceHistory.id, { onDelete: "cascade" }),
    alertRuleId: text("alert_rule_id").references(() => alertRules.id, {
      onDelete: "set null",
    }),
    severity: text("severity").notNull(),
    baselinePriceCentavos: integer("baseline_price_centavos").notNull(),
    detectedPriceCentavos: integer("detected_price_centavos").notNull(),
    dropPercent: real("drop_percent").notNull(),
    zScore: real("z_score"),
    summary: text("summary").notNull(),
    notifiedChannelsJson: text("notified_channels_json").notNull().default("[]"),
    readAt: text("read_at"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("idx_deal_events_product_created").on(table.productId, table.createdAt),
    index("idx_deal_events_severity").on(table.severity),
    index("idx_deal_events_unread").on(table.readAt, table.createdAt),
  ],
);

export const categoryWatches = sqliteTable(
  "category_watches",
  {
    id: text("id").primaryKey(),
    storeSlug: text("store_slug").notNull(),
    category: text("category").notNull(),
    label: text("label").notNull(),
    url: text("url").notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
    lastScrapedAt: text("last_scraped_at"),
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    index("idx_category_watches_store").on(table.storeSlug),
    index("idx_category_watches_active").on(table.isActive),
  ],
);

export const categoryRules = sqliteTable(
  "category_rules",
  {
    id: text("id").primaryKey(),
    mode: text("mode").notNull(),
    matchType: text("match_type").notNull(),
    pattern: text("pattern").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("idx_category_rules_mode_enabled").on(table.mode, table.enabled),
  ],
);

