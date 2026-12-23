import crypto from "node:crypto";
import { desc, eq } from "drizzle-orm";
import cron, { type ScheduledTask } from "node-cron";
import { db } from "../db/client.ts";
import { dealEvents, priceHistory, products } from "../db/schema.ts";
import type { NotificationDispatcher } from "../notifications/dispatcher.ts";
import type { ScraperRegistry } from "../scrapers/registry.ts";
import { DealDetectorService } from "../services/dealDetector.ts";

export interface PriceCheckDependencies {
  scraperRegistry: ScraperRegistry;
  notifier: NotificationDispatcher;
  dealDetector?: DealDetectorService;
  cronExpression: string;
}

export async function runPriceCheckCycle(
  scraperRegistry: ScraperRegistry,
  notifier: NotificationDispatcher,
  dealDetector: DealDetectorService = new DealDetectorService(),
): Promise<{ checked: number; dealsDetected: number }> {
  const activeProducts = await db
    .select()
    .from(products)
    .where(eq(products.isActive, true));

  let checked = 0;
  let dealsDetected = 0;

  for (const product of activeProducts) {
    try {
      const snapshot = await scraperRegistry.extractProduct(product.url);
      checked += 1;

      const priorHistory = await db
        .select({
          listPriceCentavos: priceHistory.listPriceCentavos,
          promoPriceCentavos: priceHistory.promoPriceCentavos,
          capturedAt: priceHistory.capturedAt,
        })
        .from(priceHistory)
        .where(eq(priceHistory.productId, product.id))
        .orderBy(desc(priceHistory.capturedAt));

      const recentAlerts = await db
        .select({
          productId: dealEvents.productId,
          detectedPriceCentavos: dealEvents.detectedPriceCentavos,
          createdAt: dealEvents.createdAt,
        })
        .from(dealEvents)
        .where(eq(dealEvents.productId, product.id))
        .orderBy(desc(dealEvents.createdAt))
        .limit(20);

      const pricePointId = crypto.randomUUID();
      await db.insert(priceHistory).values({
        id: pricePointId,
        productId: product.id,
        currency: snapshot.currency,
        listPriceCentavos: snapshot.listPriceCentavos,
        promoPriceCentavos: snapshot.promoPriceCentavos,
        promoLabel: snapshot.promoLabel,
        stockStatus: snapshot.stockStatus,
        branchPickupJson: snapshot.branchPickup
          ? JSON.stringify(snapshot.branchPickup)
          : null,
        capturedAt: snapshot.capturedAt,
      });

      const detection = dealDetector.evaluate({
        productId: product.id,
        productTitle: product.title,
        listPriceCentavos: snapshot.listPriceCentavos,
        promoPriceCentavos: snapshot.promoPriceCentavos,
        history: priorHistory,
        recentAlerts,
      });

      if (detection.shouldAlert && detection.flag !== null && detection.summary !== null) {
        dealsDetected += 1;
        const notifiedChannels = await notifier.send(["telegram", "whatsapp"], {
          title: detection.label ?? detection.flag,
          body: detection.summary,
          productUrl: product.url,
        });

        await db.insert(dealEvents).values({
          id: crypto.randomUUID(),
          productId: product.id,
          pricePointId,
          alertRuleId: null,
          severity: detection.flag,
          baselinePriceCentavos: detection.baselinePriceCentavos,
          detectedPriceCentavos: detection.effectivePriceCentavos,
          dropPercent: detection.dropPercent,
          zScore: null,
          summary: detection.summary,
          notifiedChannelsJson: JSON.stringify(notifiedChannels),
          createdAt: new Date().toISOString(),
        });
      }
    } catch {
      // Individual adapter failures must not halt the scheduled sweep.
    }
  }

  return { checked, dealsDetected };
}

export function startPriceCheckScheduler(deps: PriceCheckDependencies): ScheduledTask {
  const detector = deps.dealDetector ?? new DealDetectorService();
  return cron.schedule(deps.cronExpression, () => {
    void runPriceCheckCycle(deps.scraperRegistry, deps.notifier, detector);
  });
}
