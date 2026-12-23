import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DealDetectorService, type HistoricalPriceEntry } from "../dealDetector.ts";

function daysAgoIso(now: Date, days: number): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

function hoursAgoIso(now: Date, hours: number): string {
  return new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString();
}

describe("DealDetectorService", () => {
  const now = new Date("2026-12-19T18:00:00.000Z");

  const sampleHistory: HistoricalPriceEntry[] = [
    // Within 30 days: average = 2,000,000 centavos ($20,000 MXN)
    { listPriceCentavos: 2000000, promoPriceCentavos: null, capturedAt: daysAgoIso(now, 2) },
    { listPriceCentavos: 2000000, promoPriceCentavos: null, capturedAt: daysAgoIso(now, 10) },
    { listPriceCentavos: 2000000, promoPriceCentavos: null, capturedAt: daysAgoIso(now, 25) },
    // Between 31 and 90 days: slightly higher
    { listPriceCentavos: 2200000, promoPriceCentavos: null, capturedAt: daysAgoIso(now, 60) },
    // Older than 90 days: all-time low was 1,800,000 centavos ($18,000 MXN)
    { listPriceCentavos: 1800000, promoPriceCentavos: null, capturedAt: daysAgoIso(now, 120) },
  ];

  it("flags an Electronics Hot Deal when discount >= 25% off 30-day average", () => {
    const detector = new DealDetectorService();
    const result = detector.evaluate({
      productId: "prod-tv-1",
      productTitle: "LG OLED 55 C4",
      listPriceCentavos: 1999900,
      promoPriceCentavos: 1450000, // 27.5% below $20,000 30d avg
      history: sampleHistory,
      now,
    });

    assert.equal(result.isDeal, true);
    assert.equal(result.shouldAlert, true);
    assert.equal(result.suppressedByDedup, false);
    assert.equal(result.flag, "electronics_hot_deal");
    assert.equal(result.label, "Electronics Hot Deal");
    assert.equal(result.avg30dCentavos, 2000000);
    assert.equal(result.avg90dCentavos, 2050000);
    assert.equal(result.allTimeLowCentavos, 1800000);
    assert.equal(result.isAllTimeLow, true);
    assert.equal(result.dropVs30dPercent, 27.5);
  });

  it("flags a Potential Glitch / Bugazo when discount >= 50% off historical average", () => {
    const detector = new DealDetectorService();
    const result = detector.evaluate({
      productId: "prod-tv-1",
      productTitle: "LG OLED 55 C4",
      listPriceCentavos: 899900, // 55% below $20,000 historical avg
      promoPriceCentavos: null,
      history: sampleHistory,
      now,
    });

    assert.equal(result.isDeal, true);
    assert.equal(result.shouldAlert, true);
    assert.equal(result.flag, "potential_glitch");
    assert.equal(result.label, "Potential Glitch / Bugazo");
    assert.equal(result.dropVsHistoricalPercent, 55.01);
    assert.equal(result.isAllTimeLow, true);
  });

  it("deduplicates alerts within 12 hours unless price drops even further", () => {
    const detector = new DealDetectorService();

    // 1. Same price within 12h -> suppressed
    const suppressed = detector.evaluate({
      productId: "prod-tv-1",
      productTitle: "LG OLED 55 C4",
      listPriceCentavos: 1450000,
      promoPriceCentavos: null,
      history: sampleHistory,
      recentAlerts: [
        {
          productId: "prod-tv-1",
          detectedPriceCentavos: 1450000,
          createdAt: hoursAgoIso(now, 4),
        },
      ],
      now,
    });
    assert.equal(suppressed.isDeal, true);
    assert.equal(suppressed.suppressedByDedup, true);
    assert.equal(suppressed.shouldAlert, false);

    // 2. Deeper price drop within 12h -> allowed!
    const deeperDrop = detector.evaluate({
      productId: "prod-tv-1",
      productTitle: "LG OLED 55 C4",
      listPriceCentavos: 1399900,
      promoPriceCentavos: null,
      history: sampleHistory,
      recentAlerts: [
        {
          productId: "prod-tv-1",
          detectedPriceCentavos: 1450000,
          createdAt: hoursAgoIso(now, 4),
        },
      ],
      now,
    });
    assert.equal(deeperDrop.isDeal, true);
    assert.equal(deeperDrop.suppressedByDedup, false);
    assert.equal(deeperDrop.shouldAlert, true);

    // 3. Same price after 12h window expires -> allowed!
    const afterCooldown = detector.evaluate({
      productId: "prod-tv-1",
      productTitle: "LG OLED 55 C4",
      listPriceCentavos: 1450000,
      promoPriceCentavos: null,
      history: sampleHistory,
      recentAlerts: [
        {
          productId: "prod-tv-1",
          detectedPriceCentavos: 1450000,
          createdAt: hoursAgoIso(now, 13),
        },
      ],
      now,
    });
    assert.equal(afterCooldown.isDeal, true);
    assert.equal(afterCooldown.suppressedByDedup, false);
    assert.equal(afterCooldown.shouldAlert, true);
  });
});
