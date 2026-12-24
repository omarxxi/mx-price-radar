import { Database } from "bun:sqlite";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { configureSqlitePragmas, ensureMilestone2Schema } from "./db/pragmas.ts";
import {
  CDMX_TIMEZONE,
  DAYTIME_CRON_DEFAULT,
  HIGH_PRIORITY_CRON_DEFAULT,
  getCdmxScheduleSummary,
  isHighPriorityElectronics,
} from "./jobs/priceMonitor.ts";
import { createDefaultScraperRegistry } from "./scrapers/registry.ts";
import type { BranchPickupMetadata, ScraperStoreSlug } from "./scrapers/types.ts";
import {
  createCategoryRuleSqlite,
  deleteCategoryRuleSqlite,
  ensureDefaultCategoryRulesSqlite,
  evaluateCategoryRules,
  listCategoryRulesSqlite,
  resetDefaultCategoryRulesSqlite,
  updateCategoryRuleSqlite,
  type CategoryRuleMatchType,
  type CategoryRuleMode,
} from "./services/categoryFilter.ts";
import { DealDetectorService, type DealFlag } from "./services/dealDetector.ts";
import { writeDeltaPriceSnapshotSqlite } from "./services/deltaPriceWriter.ts";
import {
  NotifierService,
  formatMxnFromCentavos,
  getDealBadge,
  getStoreDisplayName,
  type DealAlertPayload,
  type WhatsAppProvider,
} from "./services/notifier.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, "..");
const dbPath = path.resolve(
  backendRoot,
  process.env["DATABASE_PATH"] ?? "./data/mx-price-radar.sqlite",
);
const schemaSqlPath = path.join(__dirname, "db", "schema.sql");

fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
configureSqlitePragmas(db);
db.exec(fs.readFileSync(schemaSqlPath, "utf8"));
ensureMilestone2Schema(db);
ensureDefaultCategoryRulesSqlite(db);

const isConfigured = (val: string | undefined): boolean =>
  typeof val === "string" && val.trim().length > 0 && !val.trim().startsWith("your_");

const whatsappProvider: WhatsAppProvider =
  process.env["WHATSAPP_PROVIDER"] === "callmebot" ? "callmebot" : "cloud_api";

const scraperRegistry = createDefaultScraperRegistry();
const dealDetector = new DealDetectorService();
const notifier = new NotifierService({
  ...(process.env["TELEGRAM_BOT_TOKEN"]
    ? { telegramBotToken: process.env["TELEGRAM_BOT_TOKEN"] }
    : {}),
  ...(process.env["TELEGRAM_CHAT_ID"]
    ? { telegramChatId: process.env["TELEGRAM_CHAT_ID"] }
    : {}),
  whatsappProvider,
  ...(process.env["WHATSAPP_TOKEN"] ? { whatsappToken: process.env["WHATSAPP_TOKEN"] } : {}),
  ...(process.env["WHATSAPP_PHONE_ID"]
    ? { whatsappPhoneId: process.env["WHATSAPP_PHONE_ID"] }
    : {}),
  ...(process.env["WHATSAPP_RECIPIENT_PHONE"]
    ? { whatsappRecipientPhone: process.env["WHATSAPP_RECIPIENT_PHONE"] }
    : {}),
});

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface ProductRow {
  id: string;
  store_slug: string;
  external_sku: string;
  url: string;
  title: string;
  brand: string | null;
  category: string | null;
  image_url: string | null;
  currency: string;
  priority: string;
  is_active: number;
  is_pinned?: number;
  last_checked_at?: string | null;
  last_price_change_at?: string | null;
  last_seen_unchanged_at?: string | null;
  created_at: string;
  updated_at: string;
}

interface PriceHistoryRow {
  id: string;
  product_id: string;
  currency: string;
  list_price_centavos: number;
  promo_price_centavos: number | null;
  promo_label: string | null;
  stock_status: string;
  seller_name?: string | null;
  weekly_credit_centavos?: number | null;
  branch_pickup_json: string | null;
  captured_at: string;
}

interface AlertRuleRow {
  id: string;
  product_id: string | null;
  store_slug: string | null;
  name: string;
  target_price_centavos: number | null;
  min_drop_percent: number | null;
  include_promo_price: number;
  require_in_stock: number;
  require_branch_pickup: number;
  channels_json: string;
  cooldown_minutes: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

interface DealJoinedRow {
  id: string;
  product_id: string;
  price_point_id: string;
  alert_rule_id: string | null;
  severity: string;
  baseline_price_centavos: number;
  detected_price_centavos: number;
  drop_percent: number;
  z_score: number | null;
  summary: string;
  notified_channels_json: string;
  read_at: string | null;
  created_at: string;
  product_title: string;
  product_url: string;
  store_slug: string;
  category: string | null;
  image_url: string | null;
  promo_label: string | null;
  stock_status: string | null;
  branch_pickup_json: string | null;
}

interface CategoryWatchRow {
  id: string;
  store_slug: string;
  category: string;
  label: string;
  url: string;
  is_active: number;
  last_scraped_at: string | null;
  created_at: string;
}

function mapProduct(row: ProductRow) {
  return {
    id: row.id,
    storeSlug: row.store_slug as ScraperStoreSlug,
    externalSku: row.external_sku,
    url: row.url,
    title: row.title,
    brand: row.brand,
    category: row.category,
    imageUrl: row.image_url,
    currency: row.currency,
    priority: row.priority === "high" ? "high" : "standard",
    isActive: row.is_active !== 0,
    isPinned: (row.is_pinned ?? 0) !== 0,
    lastCheckedAt: row.last_checked_at ?? null,
    lastPriceChangeAt: row.last_price_change_at ?? null,
    lastSeenUnchangedAt: row.last_seen_unchanged_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPricePoint(row: PriceHistoryRow) {
  return {
    id: row.id,
    productId: row.product_id,
    currency: row.currency,
    listPriceCentavos: row.list_price_centavos,
    promoPriceCentavos: row.promo_price_centavos,
    promoLabel: row.promo_label,
    stockStatus: row.stock_status,
    branchPickup: parseJsonSafe<BranchPickupMetadata | null>(row.branch_pickup_json, null),
    capturedAt: row.captured_at,
  };
}

function mapDeal(row: DealJoinedRow) {
  const flag: DealFlag =
    row.severity === "potential_glitch" ? "potential_glitch" : "electronics_hot_deal";
  const storeSlug = row.store_slug as ScraperStoreSlug;
  return {
    id: row.id,
    productId: row.product_id,
    pricePointId: row.price_point_id,
    alertRuleId: row.alert_rule_id,
    severity: row.severity,
    baselinePriceCentavos: row.baseline_price_centavos,
    detectedPriceCentavos: row.detected_price_centavos,
    dropPercent: row.drop_percent,
    zScore: row.z_score,
    summary: row.summary,
    notifiedChannels: parseJsonSafe<string[]>(row.notified_channels_json, []),
    readAt: row.read_at,
    createdAt: row.created_at,
    productTitle: row.product_title,
    productUrl: row.product_url,
    storeSlug,
    storeName: getStoreDisplayName(storeSlug),
    category: row.category,
    imageUrl: row.image_url,
    promoLabel: row.promo_label,
    stockStatus: row.stock_status ?? "unknown",
    branchPickup: parseJsonSafe<BranchPickupMetadata | null>(row.branch_pickup_json, null),
    badge: getDealBadge(flag),
    formattedNewPrice: formatMxnFromCentavos(row.detected_price_centavos),
  };
}

function mapAlertRule(row: AlertRuleRow) {
  return {
    id: row.id,
    productId: row.product_id,
    storeSlug: row.store_slug,
    name: row.name,
    targetPriceCentavos: row.target_price_centavos,
    minDropPercent: row.min_drop_percent,
    includePromoPrice: row.include_promo_price !== 0,
    requireInStock: row.require_in_stock !== 0,
    requireBranchPickup: row.require_branch_pickup !== 0,
    channels: parseJsonSafe<string[]>(row.channels_json, []),
    cooldownMinutes: row.cooldown_minutes,
    isActive: row.is_active !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCategoryWatch(row: CategoryWatchRow) {
  return {
    id: row.id,
    storeSlug: row.store_slug,
    category: row.category,
    label: row.label,
    url: row.url,
    isActive: row.is_active !== 0,
    lastScrapedAt: row.last_scraped_at,
    createdAt: row.created_at,
  };
}

async function recordPriceAndEvaluateDeal(params: {
  productId: string;
  storeSlug: ScraperStoreSlug;
  productTitle: string;
  productUrl: string;
  imageUrl: string | null;
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  promoLabel: string | null;
  stockStatus: string;
  sellerName?: string | null;
  weeklyCreditCentavos?: number | null;
  branchPickup: BranchPickupMetadata | null;
  capturedAt: string;
}) {
  const historyRows = db
    .query(
      "SELECT list_price_centavos, promo_price_centavos, captured_at FROM price_history WHERE product_id = ? ORDER BY captured_at DESC",
    )
    .all(params.productId) as Array<{
    list_price_centavos: number;
    promo_price_centavos: number | null;
    captured_at: string;
  }>;

  const recentAlerts = db
    .query(
      "SELECT product_id, detected_price_centavos, created_at FROM deal_events WHERE product_id = ? ORDER BY created_at DESC LIMIT 20",
    )
    .all(params.productId) as Array<{
    product_id: string;
    detected_price_centavos: number;
    created_at: string;
  }>;

  const writeResult = writeDeltaPriceSnapshotSqlite(db, {
    id: crypto.randomUUID(),
    productId: params.productId,
    currency: "MXN",
    listPriceCentavos: params.listPriceCentavos,
    promoPriceCentavos: params.promoPriceCentavos,
    promoLabel: params.promoLabel,
    stockStatus: params.stockStatus,
    sellerName: params.sellerName ?? null,
    weeklyCreditCentavos: params.weeklyCreditCentavos ?? null,
    branchPickup: params.branchPickup,
    capturedAt: params.capturedAt,
  });

  if (!writeResult.written) {
    return {
      pricePointId: writeResult.pricePointId,
      written: false,
      reason: writeResult.reason,
      deal: null,
      dealEventId: null,
    };
  }

  const deal = dealDetector.evaluate({
    productId: params.productId,
    productTitle: params.productTitle,
    listPriceCentavos: params.listPriceCentavos,
    promoPriceCentavos: params.promoPriceCentavos,
    history: historyRows.map((h) => ({
      listPriceCentavos: h.list_price_centavos,
      promoPriceCentavos: h.promo_price_centavos,
      capturedAt: h.captured_at,
    })),
    recentAlerts: recentAlerts.map((a) => ({
      productId: a.product_id,
      detectedPriceCentavos: a.detected_price_centavos,
      createdAt: a.created_at,
    })),
  });

  let dealEventId: string | null = null;
  if (deal.shouldAlert && deal.flag !== null && deal.summary !== null) {
    const alertPayload: DealAlertPayload = {
      productId: params.productId,
      storeSlug: params.storeSlug,
      storeName: getStoreDisplayName(params.storeSlug),
      productTitle: params.productTitle,
      productUrl: params.productUrl,
      imageUrl: params.imageUrl,
      flag: deal.flag,
      previousAvgCentavos: deal.baselinePriceCentavos,
      newPriceCentavos: deal.effectivePriceCentavos,
      discountPercent: deal.dropPercent,
      isAllTimeLow: deal.isAllTimeLow,
      promoLabel: params.promoLabel,
      branchPickup: params.branchPickup,
      createdAt: new Date().toISOString(),
    };

    const delivery = await notifier.sendAll(alertPayload);
    dealEventId = crypto.randomUUID();
    db.query(
      `INSERT INTO deal_events
        (id, product_id, price_point_id, alert_rule_id, severity, baseline_price_centavos, detected_price_centavos, drop_percent, z_score, summary, notified_channels_json, read_at, created_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?, NULL, ?, ?, NULL, ?)`,
    ).run(
      dealEventId,
      params.productId,
      writeResult.pricePointId,
      deal.flag,
      deal.baselinePriceCentavos,
      deal.effectivePriceCentavos,
      deal.dropPercent,
      deal.summary,
      JSON.stringify(delivery.deliveredChannels),
      new Date().toISOString(),
    );
  }

  return {
    pricePointId: writeResult.pricePointId,
    written: true,
    reason: writeResult.reason,
    deal,
    dealEventId,
  };
}

const port = Number(process.env["PORT"] ?? 3001);

const server = Bun.serve({
  port,
  hostname: "0.0.0.0",
  async fetch(req: Request): Promise<Response> {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(req.url);
    const pathname = url.pathname;

    try {
      if (req.method === "GET" && pathname === "/health") {
        return jsonResponse({
          status: "ok",
          service: "mx-price-radar-backend",
          runtime: "bun-standalone-sqlite",
          currency: "MXN",
          timestamp: new Date().toISOString(),
        });
      }

      if (req.method === "GET" && pathname === "/api/stores") {
        return jsonResponse({
          stores: scraperRegistry.listAdapters().map((a) => ({
            slug: a.slug,
            displayName: a.displayName,
          })),
        });
      }

      if (req.method === "GET" && pathname === "/api/products") {
        const productRows = db
          .query("SELECT * FROM products ORDER BY updated_at DESC")
          .all() as ProductRow[];
        const historyRows = db
          .query("SELECT * FROM price_history ORDER BY captured_at DESC")
          .all() as PriceHistoryRow[];

        const latestByProduct = new Map<string, ReturnType<typeof mapPricePoint>>();
        for (const h of historyRows) {
          if (!latestByProduct.has(h.product_id)) {
            latestByProduct.set(h.product_id, mapPricePoint(h));
          }
        }

        return jsonResponse({
          products: productRows.map((row) => ({
            ...mapProduct(row),
            latestPrice: latestByProduct.get(row.id) ?? null,
          })),
        });
      }

      const historyMatch = pathname.match(/^\/api\/products\/([^/]+)\/history$/);
      if (req.method === "GET" && historyMatch?.[1]) {
        const productId = decodeURIComponent(historyMatch[1]);
        const rows = db
          .query(
            "SELECT * FROM price_history WHERE product_id = ? ORDER BY captured_at DESC LIMIT 365",
          )
          .all(productId) as PriceHistoryRow[];
        return jsonResponse({
          productId,
          history: rows.map(mapPricePoint),
        });
      }

      const checkNowMatch = pathname.match(/^\/api\/products\/([^/]+)\/check-now$/);
      if (req.method === "POST" && checkNowMatch?.[1]) {
        const productId = decodeURIComponent(checkNowMatch[1]);
        const product = db
          .query("SELECT * FROM products WHERE id = ?")
          .get(productId) as ProductRow | null;
        if (!product) {
          return jsonResponse({ ok: false, status: "error", error: "Product not found" }, 404);
        }

        const adapter = scraperRegistry.resolve(product.url);
        const startedAt = Date.now();
        try {
          const scraped = await adapter.extractProduct(product.url);
          const durationMs = Date.now() - startedAt;
          const now = new Date().toISOString();

          db.query("UPDATE products SET updated_at = ? WHERE id = ?").run(now, product.id);
          const recorded = await recordPriceAndEvaluateDeal({
            productId: product.id,
            storeSlug: scraped.storeSlug,
            productTitle: scraped.title || product.title,
            productUrl: scraped.url || product.url,
            imageUrl: scraped.imageUrl ?? product.image_url,
            listPriceCentavos: scraped.listPriceCentavos,
            promoPriceCentavos: scraped.promoPriceCentavos,
            promoLabel: scraped.promoLabel,
            stockStatus: scraped.stockStatus,
            sellerName: scraped.sellerName ?? null,
            weeklyCreditCentavos: scraped.weeklyCredit?.weeklyPriceCentavos ?? null,
            branchPickup: scraped.branchPickup,
            capturedAt: scraped.capturedAt,
          });

          return jsonResponse({
            ok: true,
            status: "success",
            productId: product.id,
            adapter: adapter.slug,
            adapterName: adapter.displayName,
            method: scraped.extractionMeta?.method ?? "unknown",
            httpStatus: scraped.extractionMeta?.httpStatus ?? 200,
            usedPlaywright: scraped.extractionMeta?.usedPlaywright ?? false,
            blocked: false,
            durationMs,
            scraped,
            pricePointId: recorded.pricePointId,
            written: recorded.written,
            reason: recorded.reason,
            deal: recorded.deal,
          });
        } catch (error) {
          const durationMs = Date.now() - startedAt;
          const message = error instanceof Error ? error.message : String(error);
          const lower = message.toLowerCase();
          const statusMatch = message.match(/HTTP\s+(\d{3})/i);
          const httpStatus = statusMatch?.[1] ? Number.parseInt(statusMatch[1], 10) : null;
          const blocked =
            lower.includes("blocked") ||
            httpStatus === 403 ||
            httpStatus === 429 ||
            httpStatus === 503 ||
            lower.includes("akamai") ||
            lower.includes("captcha");

          return jsonResponse({
            ok: false,
            status: blocked ? "blocked" : "error",
            productId: product.id,
            adapter: adapter.slug,
            adapterName: adapter.displayName,
            method: "none",
            httpStatus,
            usedPlaywright: false,
            blocked,
            durationMs,
            error: message,
          });
        }
      }

      if (req.method === "POST" && pathname === "/api/products/track") {
        const body = (await req.json()) as {
          url?: string;
          targetPrice?: number;
          targetPriceCentavos?: number;
          priority?: "high" | "standard";
          channels?: string[];
        };
        if (!body.url) {
          return jsonResponse({ error: "Missing product url" }, 400);
        }

        const scraped = await scraperRegistry.extractProduct(body.url);
        const now = new Date().toISOString();
        const priority =
          body.priority ??
          (isHighPriorityElectronics({
            priority: "standard",
            category: scraped.category,
            title: scraped.title,
          })
            ? "high"
            : "standard");

        const existing = db
          .query("SELECT * FROM products WHERE store_slug = ? AND external_sku = ?")
          .get(scraped.storeSlug, scraped.externalSku) as ProductRow | null;

        let productId: string;
        if (existing) {
          productId = existing.id;
          db.query(
            "UPDATE products SET title = ?, brand = ?, category = ?, image_url = ?, url = ?, priority = ?, is_active = 1, is_pinned = 1, updated_at = ? WHERE id = ?",
          ).run(
            scraped.title,
            scraped.brand,
            scraped.category,
            scraped.imageUrl,
            scraped.url,
            priority,
            now,
            productId,
          );
        } else {
          productId = crypto.randomUUID();
          db.query(
            `INSERT INTO products (id, store_slug, external_sku, url, title, brand, category, image_url, currency, priority, is_active, is_pinned, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'MXN', ?, 1, 1, ?, ?)`,
          ).run(
            productId,
            scraped.storeSlug,
            scraped.externalSku,
            scraped.url,
            scraped.title,
            scraped.brand,
            scraped.category,
            scraped.imageUrl,
            priority,
            now,
            now,
          );
        }

        const recorded = await recordPriceAndEvaluateDeal({
          productId,
          storeSlug: scraped.storeSlug,
          productTitle: scraped.title,
          productUrl: scraped.url,
          imageUrl: scraped.imageUrl,
          listPriceCentavos: scraped.listPriceCentavos,
          promoPriceCentavos: scraped.promoPriceCentavos,
          promoLabel: scraped.promoLabel,
          stockStatus: scraped.stockStatus,
          sellerName: scraped.sellerName ?? null,
          weeklyCreditCentavos: scraped.weeklyCredit?.weeklyPriceCentavos ?? null,
          branchPickup: scraped.branchPickup,
          capturedAt: scraped.capturedAt,
        });

        const targetPriceCentavos = body.targetPriceCentavos ?? body.targetPrice ?? null;
        let alertRuleId: string | null = null;
        if (targetPriceCentavos !== null) {
          alertRuleId = crypto.randomUUID();
          db.query(
            `INSERT INTO alert_rules (id, product_id, store_slug, name, target_price_centavos, min_drop_percent, include_promo_price, require_in_stock, require_branch_pickup, channels_json, cooldown_minutes, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, NULL, 1, 1, 0, ?, 720, 1, ?, ?)`,
          ).run(
            alertRuleId,
            productId,
            scraped.storeSlug,
            `Objetivo ${scraped.title}`,
            targetPriceCentavos,
            JSON.stringify(body.channels ?? ["telegram", "browser"]),
            now,
            now,
          );
        }

        const savedProduct = db
          .query("SELECT * FROM products WHERE id = ?")
          .get(productId) as ProductRow;
        return jsonResponse(
          {
            product: mapProduct(savedProduct),
            initialPricePointId: recorded.pricePointId,
            written: recorded.written,
            reason: recorded.reason,
            scraped,
            alertRuleId,
            deal: recorded.deal,
          },
          201,
        );
      }

      if (req.method === "POST" && pathname === "/api/products/ingest") {
        const body = (await req.json()) as {
          url: string;
          storeSlug: ScraperStoreSlug;
          externalSku: string;
          title: string;
          brand?: string | null;
          category?: string | null;
          imageUrl?: string | null;
          listPriceCentavos: number;
          promoPriceCentavos?: number | null;
          promoLabel?: string | null;
          sellerName?: string | null;
          weeklyCreditCentavos?: number | null;
          stockStatus?: string;
          branchPickup?: BranchPickupMetadata | null;
          capturedAt?: string;
        };
        if (!body.url || !body.storeSlug || !body.externalSku || !body.title) {
          return jsonResponse({ error: "Invalid ingest payload" }, 400);
        }

        const now = new Date().toISOString();
        const existing = db
          .query("SELECT * FROM products WHERE store_slug = ? AND external_sku = ?")
          .get(body.storeSlug, body.externalSku) as ProductRow | null;

        let productId: string;
        if (existing) {
          productId = existing.id;
          db.query(
            "UPDATE products SET title = ?, brand = ?, category = ?, image_url = ?, url = ?, updated_at = ? WHERE id = ?",
          ).run(
            body.title,
            body.brand ?? existing.brand,
            body.category ?? existing.category,
            body.imageUrl ?? existing.image_url,
            body.url,
            now,
            productId,
          );
        } else {
          const rules = listCategoryRulesSqlite(db);
          const decision = evaluateCategoryRules(
            {
              title: body.title,
              category: body.category ?? null,
              url: body.url,
              isPinned: false,
            },
            rules,
          );
          if (!decision.allowed) {
            console.log(`[categoryFilter] Dropped ingested "${body.title}": ${decision.reason}`);
            return jsonResponse({
              dropped: true,
              written: false,
              reason: decision.reason,
              decision,
            });
          }

          productId = crypto.randomUUID();
          const priority = isHighPriorityElectronics({
            priority: "standard",
            category: body.category ?? null,
            title: body.title,
          })
            ? "high"
            : "standard";
          db.query(
            `INSERT INTO products (id, store_slug, external_sku, url, title, brand, category, image_url, currency, priority, is_active, is_pinned, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'MXN', ?, 1, 0, ?, ?)`,
          ).run(
            productId,
            body.storeSlug,
            body.externalSku,
            body.url,
            body.title,
            body.brand ?? null,
            body.category ?? null,
            body.imageUrl ?? null,
            priority,
            now,
            now,
          );
        }

        const recorded = await recordPriceAndEvaluateDeal({
          productId,
          storeSlug: body.storeSlug,
          productTitle: body.title,
          productUrl: body.url,
          imageUrl: body.imageUrl ?? null,
          listPriceCentavos: body.listPriceCentavos,
          promoPriceCentavos: body.promoPriceCentavos ?? null,
          promoLabel: body.promoLabel ?? null,
          stockStatus: body.stockStatus ?? "unknown",
          sellerName: body.sellerName ?? null,
          weeklyCreditCentavos: body.weeklyCreditCentavos ?? null,
          branchPickup: body.branchPickup ?? null,
          capturedAt: body.capturedAt ?? now,
        });

        return jsonResponse(
          {
            productId,
            pricePointId: recorded.pricePointId,
            written: recorded.written,
            reason: recorded.reason,
            dealEventId: recorded.dealEventId,
            deal: recorded.deal,
          },
          recorded.written ? 201 : 200,
        );
      }

      if (req.method === "GET" && pathname === "/api/deals") {
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50) || 50, 1), 200);
        const severity = url.searchParams.get("severity");
        const baseSql = `
          SELECT
            d.*,
            p.title AS product_title,
            p.url AS product_url,
            p.store_slug AS store_slug,
            p.category AS category,
            p.image_url AS image_url,
            ph.promo_label AS promo_label,
            ph.stock_status AS stock_status,
            ph.branch_pickup_json AS branch_pickup_json
          FROM deal_events d
          INNER JOIN products p ON d.product_id = p.id
          LEFT JOIN price_history ph ON d.price_point_id = ph.id
        `;

        const rows = severity
          ? (db
              .query(`${baseSql} WHERE d.severity = ? ORDER BY d.created_at DESC LIMIT ?`)
              .all(severity, limit) as DealJoinedRow[])
          : (db
              .query(`${baseSql} ORDER BY d.created_at DESC LIMIT ?`)
              .all(limit) as DealJoinedRow[]);

        return jsonResponse({ deals: rows.map(mapDeal) });
      }

      if (req.method === "GET" && pathname === "/api/alert-rules") {
        const rows = db
          .query("SELECT * FROM alert_rules ORDER BY created_at DESC")
          .all() as AlertRuleRow[];
        return jsonResponse({ alertRules: rows.map(mapAlertRule) });
      }

      if (req.method === "POST" && pathname === "/api/alert-rules") {
        const body = (await req.json()) as {
          productId?: string | null;
          storeSlug?: string | null;
          name?: string;
          targetPriceCentavos?: number | null;
          minDropPercent?: number | null;
          includePromoPrice?: boolean;
          requireInStock?: boolean;
          requireBranchPickup?: boolean;
          channels?: string[];
          cooldownMinutes?: number;
        };
        if (!body.name || !Array.isArray(body.channels) || body.channels.length === 0) {
          return jsonResponse({ error: "Invalid alert rule payload" }, 400);
        }

        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        db.query(
          `INSERT INTO alert_rules (id, product_id, store_slug, name, target_price_centavos, min_drop_percent, include_promo_price, require_in_stock, require_branch_pickup, channels_json, cooldown_minutes, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        ).run(
          id,
          body.productId ?? null,
          body.storeSlug ?? null,
          body.name,
          body.targetPriceCentavos ?? null,
          body.minDropPercent ?? null,
          body.includePromoPrice === false ? 0 : 1,
          body.requireInStock === false ? 0 : 1,
          body.requireBranchPickup ? 1 : 0,
          JSON.stringify(body.channels),
          body.cooldownMinutes ?? 720,
          now,
          now,
        );
        return jsonResponse({ id }, 201);
      }

      if (req.method === "GET" && pathname === "/api/alerts/unread") {
        const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 20) || 20, 1), 100);
        const markAsRead = url.searchParams.get("markAsRead") === "true";

        const rows = db
          .query(
            `SELECT d.*, p.title AS product_title, p.url AS product_url, p.store_slug AS store_slug, p.category AS category, p.image_url AS image_url, NULL AS promo_label, NULL AS stock_status, NULL AS branch_pickup_json
             FROM deal_events d
             INNER JOIN products p ON d.product_id = p.id
             WHERE d.read_at IS NULL
             ORDER BY d.created_at DESC
             LIMIT ?`,
          )
          .all(limit) as DealJoinedRow[];

        if (markAsRead && rows.length > 0) {
          const readAt = new Date().toISOString();
          const updateStmt = db.query("UPDATE deal_events SET read_at = ? WHERE id = ?");
          for (const row of rows) {
            updateStmt.run(readAt, row.id);
          }
        }

        return jsonResponse({
          unreadCount: rows.length,
          alerts: rows.map((row) => {
            const flag: DealFlag =
              row.severity === "potential_glitch" ? "potential_glitch" : "electronics_hot_deal";
            const storeSlug = row.store_slug as ScraperStoreSlug;
            return {
              id: row.id,
              productId: row.product_id,
              flag,
              badge: getDealBadge(flag),
              storeSlug,
              storeName: getStoreDisplayName(storeSlug),
              productTitle: row.product_title,
              productUrl: row.product_url,
              imageUrl: row.image_url,
              previousAvgCentavos: row.baseline_price_centavos,
              newPriceCentavos: row.detected_price_centavos,
              formattedNewPrice: formatMxnFromCentavos(row.detected_price_centavos),
              discountPercent: row.drop_percent,
              summary: row.summary,
              createdAt: row.created_at,
            };
          }),
        });
      }

      const readMatch = pathname.match(/^\/api\/alerts\/([^/]+)\/read$/);
      if (req.method === "POST" && readMatch?.[1]) {
        const id = decodeURIComponent(readMatch[1]);
        const readAt = new Date().toISOString();
        db.query("UPDATE deal_events SET read_at = ? WHERE id = ?").run(readAt, id);
        return jsonResponse({ ok: true, id, readAt });
      }

      if (req.method === "POST" && pathname === "/api/alerts/test") {
        let overrides: {
          flag?: DealFlag;
          storeSlug?: ScraperStoreSlug;
          productTitle?: string;
          productUrl?: string;
          imageUrl?: string | null;
          previousAvgCentavos?: number;
          newPriceCentavos?: number;
        } = {};
        try {
          overrides = (await req.json()) as typeof overrides;
        } catch {
          overrides = {};
        }

        const storeSlug = overrides.storeSlug ?? "liverpool";
        const previousAvgCentavos = overrides.previousAvgCentavos ?? 2999900;
        const newPriceCentavos = overrides.newPriceCentavos ?? 1899900;
        const discountPercent = Number(
          (((previousAvgCentavos - newPriceCentavos) / previousAvgCentavos) * 100).toFixed(2),
        );

        const sampleAlert: DealAlertPayload = {
          alertId: `test-${crypto.randomUUID()}`,
          productId: "test-sample-electronics",
          storeSlug,
          storeName: getStoreDisplayName(storeSlug),
          productTitle:
            overrides.productTitle ?? 'Pantalla LG OLED evo 55" 4K Smart TV C4 (Alerta de Prueba)',
          productUrl:
            overrides.productUrl ??
            "https://www.liverpool.com.mx/tienda/pdp/pantalla-lg-oled-55-c4/1154829301",
          imageUrl: overrides.imageUrl !== undefined ? overrides.imageUrl : null,
          flag: overrides.flag ?? "electronics_hot_deal",
          previousAvgCentavos,
          newPriceCentavos,
          discountPercent,
          isAllTimeLow: true,
          promoLabel: "Tarjeta Liverpool",
          branchPickup: {
            available: true,
            branchName: "Liverpool Perisur",
            city: "CDMX",
            availabilityText: "Click & Collect disponible hoy en 2 horas",
          },
          createdAt: new Date().toISOString(),
        };

        const delivery = await notifier.sendAll(sampleAlert);
        return jsonResponse({
          ok: delivery.deliveredChannels.length > 0,
          alert: sampleAlert,
          delivery,
        });
      }

      if (req.method === "GET" && pathname === "/api/scraper/health") {
        const productRows = db.query("SELECT * FROM products").all() as ProductRow[];
        const historyRows = db
          .query("SELECT product_id, captured_at FROM price_history ORDER BY captured_at DESC")
          .all() as Array<{ product_id: string; captured_at: string }>;

        const productStoreMap = new Map<string, string>();
        const trackedByStore = new Map<string, number>();
        for (const p of productRows) {
          productStoreMap.set(p.id, p.store_slug);
          trackedByStore.set(p.store_slug, (trackedByStore.get(p.store_slug) ?? 0) + 1);
        }

        const snapshotsByStore = new Map<string, number>();
        const lastScrapeByStore = new Map<string, string>();
        let globalLastScrapeAt: string | null = null;

        for (const h of historyRows) {
          if (!globalLastScrapeAt || h.captured_at > globalLastScrapeAt) {
            globalLastScrapeAt = h.captured_at;
          }
          const slug = productStoreMap.get(h.product_id);
          if (!slug) continue;
          snapshotsByStore.set(slug, (snapshotsByStore.get(slug) ?? 0) + 1);
          const prev = lastScrapeByStore.get(slug);
          if (!prev || h.captured_at > prev) {
            lastScrapeByStore.set(slug, h.captured_at);
          }
        }

        const adapters = scraperRegistry.listAdapters().map((adapter) => {
          const lastScrapeAt = lastScrapeByStore.get(adapter.slug) ?? null;
          return {
            slug: adapter.slug,
            displayName: adapter.displayName,
            trackedCount: trackedByStore.get(adapter.slug) ?? 0,
            snapshotCount: snapshotsByStore.get(adapter.slug) ?? 0,
            lastScrapeAt,
            status: lastScrapeAt ? "healthy" : "idle",
          };
        });

        return jsonResponse({
          status: "ok",
          checkedAt: new Date().toISOString(),
          lastScrapeAt: globalLastScrapeAt,
          totalTrackedProducts: productRows.filter((p) => p.is_active !== 0).length,
          totalSnapshots: historyRows.length,
          highPriorityCron: HIGH_PRIORITY_CRON_DEFAULT,
          standardPriorityCron: DAYTIME_CRON_DEFAULT,
          schedule: getCdmxScheduleSummary(),
          channels: {
            telegramConfigured:
              isConfigured(process.env["TELEGRAM_BOT_TOKEN"]) &&
              isConfigured(process.env["TELEGRAM_CHAT_ID"]),
            whatsappConfigured:
              isConfigured(process.env["WHATSAPP_TOKEN"]) &&
              isConfigured(process.env["WHATSAPP_PHONE_ID"]),
            whatsappProvider,
            browserPollingEndpoint: "/api/alerts/unread",
          },
          adapters,
        });
      }

      if (req.method === "GET" && pathname === "/api/category-watches") {
        const rows = db
          .query("SELECT * FROM category_watches ORDER BY created_at DESC")
          .all() as CategoryWatchRow[];
        return jsonResponse({ watches: rows.map(mapCategoryWatch) });
      }

      if (req.method === "POST" && pathname === "/api/category-watches") {
        const body = (await req.json()) as {
          storeSlug?: string;
          category?: string;
          label?: string;
          url?: string;
        };
        if (!body.storeSlug || !body.category || !body.label || !body.url) {
          return jsonResponse({ error: "Invalid category watch payload" }, 400);
        }

        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        db.query(
          `INSERT INTO category_watches (id, store_slug, category, label, url, is_active, last_scraped_at, created_at)
           VALUES (?, ?, ?, ?, ?, 1, NULL, ?)`,
        ).run(id, body.storeSlug, body.category, body.label, body.url, now);
        const created = db
          .query("SELECT * FROM category_watches WHERE id = ?")
          .get(id) as CategoryWatchRow;
        return jsonResponse({ watch: mapCategoryWatch(created) }, 201);
      }

      const watchDeleteMatch = pathname.match(/^\/api\/category-watches\/([^/]+)$/);
      if (req.method === "DELETE" && watchDeleteMatch?.[1]) {
        const id = decodeURIComponent(watchDeleteMatch[1]);
        db.query("DELETE FROM category_watches WHERE id = ?").run(id);
        return jsonResponse({ ok: true, id });
      }

      if (req.method === "GET" && pathname === "/api/category-rules") {
        return jsonResponse({ rules: listCategoryRulesSqlite(db) });
      }

      if (req.method === "POST" && pathname === "/api/category-rules") {
        const body = (await req.json()) as {
          mode?: string;
          matchType?: string;
          pattern?: string;
          enabled?: boolean;
        };
        const validMode = body.mode === "allow" || body.mode === "avoid";
        const validMatchType =
          body.matchType === "category" ||
          body.matchType === "keyword" ||
          body.matchType === "url_pattern";
        if (!validMode || !validMatchType || !body.pattern?.trim()) {
          return jsonResponse({ error: "Invalid category rule payload" }, 400);
        }
        const rule = createCategoryRuleSqlite(db, {
          mode: body.mode as CategoryRuleMode,
          matchType: body.matchType as CategoryRuleMatchType,
          pattern: body.pattern.trim(),
          ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
        });
        return jsonResponse({ rule }, 201);
      }

      if (req.method === "POST" && pathname === "/api/category-rules/evaluate") {
        const body = (await req.json()) as {
          title?: string;
          category?: string | null;
          url?: string | null;
          isPinned?: boolean;
        };
        if (!body.title?.trim()) {
          return jsonResponse({ error: "Missing title for evaluation" }, 400);
        }
        const rules = listCategoryRulesSqlite(db);
        const decision = evaluateCategoryRules(
          {
            title: body.title,
            ...(body.category !== undefined ? { category: body.category } : {}),
            ...(body.url !== undefined ? { url: body.url } : {}),
            ...(body.isPinned !== undefined ? { isPinned: body.isPinned } : {}),
          },
          rules,
          { explicitTest: true },
        );
        return jsonResponse(decision);
      }

      if (req.method === "POST" && pathname === "/api/category-rules/reset-defaults") {
        const rules = resetDefaultCategoryRulesSqlite(db);
        return jsonResponse({ ok: true, rules });
      }

      const ruleIdMatch = pathname.match(/^\/api\/category-rules\/([^/]+)$/);
      if (ruleIdMatch?.[1]) {
        const id = decodeURIComponent(ruleIdMatch[1]);
        if (req.method === "PATCH") {
          const body = (await req.json()) as {
            mode?: string;
            matchType?: string;
            pattern?: string;
            enabled?: boolean;
          };
          const patch: {
            mode?: CategoryRuleMode;
            matchType?: CategoryRuleMatchType;
            pattern?: string;
            enabled?: boolean;
          } = {};
          if (body.mode === "allow" || body.mode === "avoid") patch.mode = body.mode;
          if (
            body.matchType === "category" ||
            body.matchType === "keyword" ||
            body.matchType === "url_pattern"
          ) {
            patch.matchType = body.matchType;
          }
          if (typeof body.pattern === "string" && body.pattern.trim().length > 0) {
            patch.pattern = body.pattern.trim();
          }
          if (typeof body.enabled === "boolean") {
            patch.enabled = body.enabled;
          }
          const updated = updateCategoryRuleSqlite(db, id, patch);
          if (!updated) {
            return jsonResponse({ error: "Category rule not found" }, 404);
          }
          return jsonResponse({ rule: updated });
        }

        if (req.method === "DELETE") {
          const deleted = deleteCategoryRuleSqlite(db, id);
          if (!deleted) {
            return jsonResponse({ error: "Category rule not found" }, 404);
          }
          return jsonResponse({ ok: true, id });
        }
      }

      return jsonResponse({ error: `Route not found: ${req.method} ${pathname}` }, 404);
    } catch (error) {
      return jsonResponse(
        { error: error instanceof Error ? error.message : "Internal server error" },
        500,
      );
    }
  },
});

const startupSchedule = getCdmxScheduleSummary();
console.log(`MX Price Radar Backend (SQLite + Bun) listening on http://localhost:${server.port}`);
console.log(
  `[priceMonitor] Next CDMX window (${CDMX_TIMEZONE}, noOverlap=true): ${startupSchedule.nextRun.windowLabel} at ${startupSchedule.nextRun.scheduledAtCdmx} (in ${startupSchedule.nextRun.inMinutes} min, cron: "${startupSchedule.nextRun.cronExpression}")`,
);
