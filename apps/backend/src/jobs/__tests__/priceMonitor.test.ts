import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScrapedProduct } from "../../scrapers/types.ts";
import { NotifierService, type FetchLike } from "../../services/notifier.ts";
import { buildDefaultCategoryRules } from "../../services/categoryFilter.ts";
import {
  CDMX_TIMEZONE,
  MAX_JITTER_MS,
  MIN_JITTER_MS,
  computeRandomJitterMs,
  getCdmxScheduleSummary,
  isHighPriorityElectronics,
  normalizeProductPriority,
  runPriceMonitorBatch,
  type MonitoredProductRecord,
  type PriceMonitorRepository,
} from "../priceMonitor.ts";

describe("priceMonitor dual-tier cron job", () => {
  it("computeRandomJitterMs stays strictly within 2,000–8,000 ms bounds", () => {
    assert.equal(computeRandomJitterMs(MIN_JITTER_MS, MAX_JITTER_MS, () => 0), 2000);
    assert.equal(computeRandomJitterMs(MIN_JITTER_MS, MAX_JITTER_MS, () => 0.999999), 8000);
    for (let i = 0; i < 50; i += 1) {
      const value = computeRandomJitterMs();
      assert.ok(value >= 2000 && value <= 8000, `Jitter ${value} out of [2000, 8000]`);
    }
  });

  it("separates high-priority electronics from standard items, applies 2-8s jitter, and dispatches alerts", async () => {
    const products: MonitoredProductRecord[] = [
      {
        id: "prod-tv-1",
        storeSlug: "liverpool",
        url: "https://www.liverpool.com.mx/tienda/pdp/tv/111",
        title: "Pantalla LG OLED 55 C4",
        category: "Televisores",
        imageUrl: "https://ss628.liverpool.com.mx/xl/111.jpg",
        priority: "high",
      },
      {
        id: "prod-console-2",
        storeSlug: "elektra",
        url: "https://www.elektra.mx/consola-switch-oled-222/p",
        title: "Consola Nintendo Switch OLED",
        category: "Videojuegos",
        imageUrl: null,
        priority: "standard", // auto-promoted by electronics category
      },
      {
        id: "prod-coffee-3",
        storeSlug: "chedraui",
        url: "https://www.chedraui.com.mx/cafe-en-grano-333/p",
        title: "Café en Grano 1kg",
        category: "Despensa",
        imageUrl: null,
        priority: "standard",
      },
    ];

    assert.equal(isHighPriorityElectronics(products[0]!), true);
    assert.equal(isHighPriorityElectronics(products[1]!), true);
    assert.equal(isHighPriorityElectronics(products[2]!), false);

    const savedDealEvents: unknown[] = [];
    const sleptMs: number[] = [];

    const repository: PriceMonitorRepository = {
      async listActiveProducts() {
        return products;
      },
      async getPriceHistory(productId) {
        if (productId === "prod-tv-1") {
          return [
            {
              listPriceCentavos: 2800000,
              promoPriceCentavos: null,
              capturedAt: new Date(Date.now() - 5 * 86_400_000).toISOString(),
            },
          ];
        }
        return [
          {
            listPriceCentavos: 700000,
            promoPriceCentavos: null,
            capturedAt: new Date(Date.now() - 5 * 86_400_000).toISOString(),
          },
        ];
      },
      async getRecentAlerts() {
        return [];
      },
      async savePricePoint(productId) {
        return {
          written: true,
          reason: "delta" as const,
          pricePointId: `pp-${productId}`,
          checkedAt: new Date().toISOString(),
        };
      },
      async saveDealEvent(event) {
        savedDealEvents.push(event);
      },
    };

    const scraper = {
      async extractProduct(url: string): Promise<ScrapedProduct> {
        if (url.includes("liverpool")) {
          return {
            storeSlug: "liverpool",
            externalSku: "111",
            url,
            title: "Pantalla LG OLED 55 C4",
            brand: "LG",
            category: "Televisores",
            imageUrl: "https://ss628.liverpool.com.mx/xl/111.jpg",
            currency: "MXN",
            listPriceCentavos: 2800000,
            promoPriceCentavos: 1800000, // ~35.7% drop -> Electronics Hot Deal
            promoLabel: "Tarjeta Liverpool",
            stockStatus: "in_stock",
            branchPickup: {
              available: true,
              branchName: "Liverpool Perisur",
            },
            capturedAt: new Date().toISOString(),
          };
        }
        return {
          storeSlug: "elektra",
          externalSku: "222",
          url,
          title: "Consola Nintendo Switch OLED",
          brand: "Nintendo",
          category: "Videojuegos",
          imageUrl: null,
          currency: "MXN",
          listPriceCentavos: 699900,
          promoPriceCentavos: null, // normal price, no deal
          promoLabel: null,
          stockStatus: "in_stock",
          branchPickup: null,
          capturedAt: new Date().toISOString(),
        };
      },
    };

    const mockFetch: FetchLike = async () => ({
      ok: true,
      status: 200,
      text: async () => '{"ok":true}',
    });

    const notifier = new NotifierService(
      {
        telegramBotToken: "123456:TEST",
        telegramChatId: "111222",
        whatsappProvider: "callmebot",
        whatsappToken: "key-123",
        whatsappPhoneId: "5215512345678",
      },
      mockFetch,
    );

    const highResult = await runPriceMonitorBatch({
      tier: "high",
      repository,
      scraper,
      notifier,
      sleep: async (ms) => {
        sleptMs.push(ms);
      },
      random: () => 0.5,
    });

    assert.equal(highResult.tier, "high");
    assert.equal(highResult.totalMatched, 2);
    assert.equal(highResult.checked, 2);
    assert.equal(highResult.dealsDetected, 1);
    assert.equal(highResult.alertsSent, 1);
    assert.equal(savedDealEvents.length, 1);
    assert.equal(sleptMs.length, 1);
    assert.ok((sleptMs[0] ?? 0) >= 2000 && (sleptMs[0] ?? 0) <= 8000);
  });

  it("getCdmxScheduleSummary computes exact CDMX windows with noOverlap=true", () => {
    // 2026-12-23T06:05:00Z = 00:05 CDMX (UTC-6) -> next run 00:15 midnight
    const midnight = getCdmxScheduleSummary(new Date("2026-12-23T06:05:00.000Z"));
    assert.equal(midnight.timezone, CDMX_TIMEZONE);
    assert.equal(midnight.noOverlap, true);
    assert.equal(midnight.activeWindow, "midnight");
    assert.equal(midnight.nextRun.windowId, "midnight");
    assert.equal(midnight.nextRun.cronExpression, "*/15 0-2 * * *");
    assert.equal(midnight.nextRun.inMinutes, 10);

    // 2026-12-23T10:10:00Z = 04:10 CDMX (quiet hours) -> next run 05:00 early morning
    const quiet = getCdmxScheduleSummary(new Date("2026-12-23T10:10:00.000Z"));
    assert.equal(quiet.activeWindow, "quiet_hours");
    assert.equal(quiet.nextRun.windowId, "early_morning");
    assert.equal(quiet.nextRun.cronExpression, "*/20 5-7 * * *");
    assert.equal(quiet.nextRun.inMinutes, 50);

    // 2026-12-23T17:15:00Z = 11:15 CDMX (daytime) -> next run 12:00 hourly
    const daytime = getCdmxScheduleSummary(new Date("2026-12-23T17:15:00.000Z"));
    assert.equal(daytime.activeWindow, "daytime");
    assert.equal(daytime.nextRun.windowId, "daytime");
    assert.equal(daytime.nextRun.cronExpression, "0 8-23 * * *");
    assert.equal(daytime.nextRun.tier, "all");
    assert.equal(daytime.nextRun.inMinutes, 45);
  });

  it("normalizeProductPriority narrows 'all' and unknown values to 'standard'", () => {
    assert.equal(normalizeProductPriority("high"), "high");
    assert.equal(normalizeProductPriority("standard"), "standard");
    assert.equal(normalizeProductPriority("all"), "standard");
    assert.equal(normalizeProductPriority("urgent"), "standard");
    assert.equal(normalizeProductPriority(null), "standard");
    assert.equal(normalizeProductPriority(undefined), "standard");
  });

  it("skips avoided non-pinned products and skips duplicate deal events on unchanged snapshots", async () => {
    const logged: string[] = [];
    const alerts: unknown[] = [];
    const repo: PriceMonitorRepository = {
      async listActiveProducts() {
        return [
          {
            id: "prod-bread",
            storeSlug: "chedraui",
            url: "https://www.chedraui.com.mx/pan-blanco/p",
            title: "Pan Blanco Grande",
            category: "Panadería",
            imageUrl: null,
            priority: "high",
            isPinned: false,
          },
          {
            id: "prod-tv-unchanged",
            storeSlug: "liverpool",
            url: "https://www.liverpool.com.mx/tienda/pdp/tv/999",
            title: "Pantalla Samsung 55",
            category: "Pantallas",
            imageUrl: null,
            priority: "high",
            isPinned: true,
          },
        ];
      },
      async getPriceHistory() {
        return [
          {
            listPriceCentavos: 2000000,
            promoPriceCentavos: null,
            capturedAt: new Date(Date.now() - 86_400_000).toISOString(),
          },
        ];
      },
      async getRecentAlerts() {
        return [];
      },
      async savePricePoint(productId) {
        return {
          written: false,
          reason: "unchanged",
          pricePointId: `pp-${productId}`,
          checkedAt: new Date().toISOString(),
        };
      },
      async saveDealEvent(event) {
        alerts.push(event);
      },
    };

    const scraper = {
      async extractProduct(url: string): Promise<ScrapedProduct> {
        return {
          storeSlug: "liverpool",
          externalSku: "999",
          url,
          title: "Pantalla Samsung 55",
          brand: "Samsung",
          category: "Pantallas",
          imageUrl: null,
          currency: "MXN",
          listPriceCentavos: 2000000,
          promoPriceCentavos: 1200000,
          promoLabel: null,
          stockStatus: "in_stock",
          branchPickup: null,
          capturedAt: new Date().toISOString(),
        };
      },
    };

    const notifier = new NotifierService({}, async () => ({
      ok: true,
      status: 200,
      text: async () => '{"ok":true}',
    }));

    const result = await runPriceMonitorBatch({
      tier: "all",
      repository: repo,
      scraper,
      notifier,
      categoryRules: buildDefaultCategoryRules("2026-12-24T00:00:00.000Z"),
      logger: (msg) => logged.push(msg),
      sleep: async () => {},
    });

    assert.equal(result.skippedFiltered, 1);
    assert.equal(result.checked, 1);
    assert.equal(result.skippedUnchanged, 1);
    assert.equal(result.dealsDetected, 0);
    assert.equal(result.alertsSent, 0);
    assert.equal(alerts.length, 0);
    assert.ok(logged.some((m) => m.includes("Pan Blanco Grande")));
  });
});
