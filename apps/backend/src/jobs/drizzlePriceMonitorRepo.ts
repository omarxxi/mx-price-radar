import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db, sqlite } from "../db/client.ts";
import { runInSqliteTransaction } from "../db/pragmas.ts";
import { dealEvents, priceHistory, products } from "../db/schema.ts";
import type { ScraperStoreSlug } from "../scrapers/types.ts";
import {
  listCategoryRulesSqlite,
  type CategoryRule,
} from "../services/categoryFilter.ts";
import {
  writeDeltaPriceSnapshotSqlite,
  type DeltaPriceWriteResult,
} from "../services/deltaPriceWriter.ts";
import {
  normalizeProductPriority,
  type MonitoredProductRecord,
  type PriceMonitorRepository,
} from "./priceMonitor.ts";

export function createDrizzlePriceMonitorRepository(): PriceMonitorRepository {
  return {
    async listActiveProducts(): Promise<MonitoredProductRecord[]> {
      const rows = await db
        .select()
        .from(products)
        .where(eq(products.isActive, true));

      return rows.map((row): MonitoredProductRecord => ({
        id: row.id,
        storeSlug: row.storeSlug as ScraperStoreSlug,
        url: row.url,
        title: row.title,
        category: row.category,
        imageUrl: row.imageUrl,
        priority: normalizeProductPriority(row.priority),
        isPinned: row.isPinned,
      }));
    },

    async getCategoryRules(): Promise<CategoryRule[]> {
      return listCategoryRulesSqlite(sqlite);
    },

    async getPriceHistory(productId: string) {
      return db
        .select({
          listPriceCentavos: priceHistory.listPriceCentavos,
          promoPriceCentavos: priceHistory.promoPriceCentavos,
          capturedAt: priceHistory.capturedAt,
        })
        .from(priceHistory)
        .where(eq(priceHistory.productId, productId))
        .orderBy(desc(priceHistory.capturedAt));
    },

    async getRecentAlerts(productId: string) {
      return db
        .select({
          productId: dealEvents.productId,
          detectedPriceCentavos: dealEvents.detectedPriceCentavos,
          createdAt: dealEvents.createdAt,
        })
        .from(dealEvents)
        .where(eq(dealEvents.productId, productId))
        .orderBy(desc(dealEvents.createdAt))
        .limit(20);
    },

    async savePricePoint(productId, snapshot): Promise<DeltaPriceWriteResult> {
      return writeDeltaPriceSnapshotSqlite(sqlite, {
        id: crypto.randomUUID(),
        productId,
        currency: snapshot.currency,
        listPriceCentavos: snapshot.listPriceCentavos,
        promoPriceCentavos: snapshot.promoPriceCentavos,
        promoLabel: snapshot.promoLabel,
        stockStatus: snapshot.stockStatus,
        sellerName: snapshot.sellerName ?? null,
        weeklyCreditCentavos: snapshot.weeklyCredit?.weeklyPriceCentavos ?? null,
        branchPickup: snapshot.branchPickup,
        capturedAt: snapshot.capturedAt,
      });
    },

    async saveDealEvent(event): Promise<void> {
      runInSqliteTransaction(sqlite, () => {
        sqlite
          .prepare(
            `INSERT INTO deal_events
              (id, product_id, price_point_id, alert_rule_id, severity, baseline_price_centavos, detected_price_centavos, drop_percent, z_score, summary, notified_channels_json, read_at, created_at)
             VALUES (?, ?, ?, NULL, ?, ?, ?, ?, NULL, ?, ?, NULL, ?)`,
          )
          .run(
            event.id,
            event.productId,
            event.pricePointId,
            event.severity,
            event.baselinePriceCentavos,
            event.detectedPriceCentavos,
            event.dropPercent,
            event.summary,
            JSON.stringify(event.notifiedChannels),
            event.createdAt,
          );
      });
    },
  };
}
