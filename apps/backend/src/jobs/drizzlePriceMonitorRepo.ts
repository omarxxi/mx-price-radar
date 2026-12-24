import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { dealEvents, priceHistory, products } from "../db/schema.ts";
import type { ScraperStoreSlug } from "../scrapers/types.ts";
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
      }));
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

    async savePricePoint(productId, snapshot): Promise<string> {
      const id = crypto.randomUUID();
      await db.insert(priceHistory).values({
        id,
        productId,
        currency: snapshot.currency,
        listPriceCentavos: snapshot.listPriceCentavos,
        promoPriceCentavos: snapshot.promoPriceCentavos,
        promoLabel: snapshot.promoLabel,
        stockStatus: snapshot.stockStatus,
        branchPickupJson: snapshot.branchPickup ? JSON.stringify(snapshot.branchPickup) : null,
        capturedAt: snapshot.capturedAt,
      });
      return id;
    },

    async saveDealEvent(event): Promise<void> {
      await db.insert(dealEvents).values({
        id: event.id,
        productId: event.productId,
        pricePointId: event.pricePointId,
        alertRuleId: null,
        severity: event.severity,
        baselinePriceCentavos: event.baselinePriceCentavos,
        detectedPriceCentavos: event.detectedPriceCentavos,
        dropPercent: event.dropPercent,
        zScore: null,
        summary: event.summary,
        notifiedChannelsJson: JSON.stringify(event.notifiedChannels),
        readAt: null,
        createdAt: event.createdAt,
      });
    },
  };
}
