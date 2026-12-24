import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FALLBACK_DEALS, FALLBACK_HISTORIES } from "../data/mockProducts.ts";
import {
  buildTimelineAnalysis,
  detectStoreFromUrl,
  filterDeals,
  formatCentavosMXN,
  formatPickupLocation,
  normalizeRadarCategory,
  sanitizeHttpsUrl,
} from "../lib/radarLogic.ts";

describe("apps/web radarLogic", () => {
  it("detectStoreFromUrl recognizes Mexican retail domains", () => {
    assert.equal(
      detectStoreFromUrl("https://www.liverpool.mx/tienda/pdp/pantalla-lg-c4/1154829301"),
      "liverpool",
    );
    assert.equal(
      detectStoreFromUrl("https://www.liverpool.com.mx/tienda/pdp/pantalla-lg-c4/1154829301"),
      "liverpool",
    );
    assert.equal(
      detectStoreFromUrl("https://www.elpalaciodehierro.com/bose-44190231.html"),
      "palacio-de-hierro",
    );
    assert.equal(
      detectStoreFromUrl("https://www.elektra.mx/consola-ps5-1500912345/p"),
      "elektra",
    );
    assert.equal(
      detectStoreFromUrl("https://www.chedraui.com.mx/pantalla-hisense-55-3948120/p"),
      "chedraui",
    );
    assert.equal(detectStoreFromUrl("not-a-url"), null);
  });

  it("normalizeRadarCategory maps Spanish titles and categories to radar buckets", () => {
    assert.equal(normalizeRadarCategory("Televisores", "LG OLED evo 55"), "Pantallas");
    assert.equal(normalizeRadarCategory("Videojuegos", "Consola Nintendo Switch OLED"), "Consolas");
    assert.equal(normalizeRadarCategory(null, "Apple MacBook Air M3 13"), "Laptops");
    assert.equal(normalizeRadarCategory("Telefonía", "iPhone 16 128GB"), "Celulares");
    assert.equal(normalizeRadarCategory(null, "Audífonos Bose QuietComfort Ultra"), "Audio");
    assert.equal(normalizeRadarCategory("Hogar", "Cafetera Eléctrica"), "Otros");
  });

  it("filterDeals filters by store, category, minimum discount %, severity, and query", () => {
    const baseFilters = {
      store: "all" as const,
      category: "all" as const,
      minDiscount: 0,
      severity: "all" as const,
      query: "",
    };

    // Store filter
    const liverpoolOnly = filterDeals(FALLBACK_DEALS, { ...baseFilters, store: "liverpool" });
    assert.ok(liverpoolOnly.length >= 2);
    assert.ok(liverpoolOnly.every((d) => d.storeSlug === "liverpool"));

    // Category filter
    const pantallas = filterDeals(FALLBACK_DEALS, { ...baseFilters, category: "Pantallas" });
    assert.equal(pantallas.length, 2);

    // Minimum discount > 40%
    const over40 = filterDeals(FALLBACK_DEALS, { ...baseFilters, minDiscount: 40 });
    assert.ok(over40.length >= 3);
    assert.ok(over40.every((d) => d.dropPercent >= 40));

    // Potential glitches (>50%)
    const glitches = filterDeals(FALLBACK_DEALS, { ...baseFilters, minDiscount: 50 });
    assert.equal(glitches.length, 2);
    assert.ok(glitches.every((d) => d.severity === "potential_glitch"));

    // Search query
    const macbook = filterDeals(FALLBACK_DEALS, { ...baseFilters, query: "macbook" });
    assert.equal(macbook.length, 1);
    assert.equal(macbook[0]?.productId, "prod-macbook-air-m3");
  });

  it("buildTimelineAnalysis computes all-time low, 30d avg, and timeframe filtering", () => {
    const history = FALLBACK_HISTORIES["prod-lg-c4-55"] ?? [];
    const now = new Date("2026-12-23T03:00:00.000Z");

    const allAnalysis = buildTimelineAnalysis(history, "all", now);
    assert.equal(allAnalysis.points.length, 5);
    assert.equal(allAnalysis.currentCentavos, 1849900);
    assert.equal(allAnalysis.allTimeLowCentavos, 1849900);
    assert.equal(allAnalysis.allTimeLowPoint?.effectiveCentavos, 1849900);
    assert.ok(allAnalysis.avg30dCentavos > allAnalysis.currentCentavos);

    const last30 = buildTimelineAnalysis(history, 30, now);
    assert.equal(last30.points.length, 3);
    assert.equal(last30.allTimeLowCentavos, 1849900);
  });

  it("formatCentavosMXN and formatPickupLocation format MXN values cleanly", () => {
    assert.match(formatCentavosMXN(1849900), /18,499\.00/);
    assert.equal(
      formatPickupLocation({
        available: true,
        branchName: "Chedraui Selecto Polanco",
        postalCode: "11560",
        city: "CDMX",
        estimatedPickup: "Recoge hoy en 3 h",
      }),
      "Chedraui Selecto Polanco · C.P. 11560 · CDMX · Recoge hoy en 3 h",
    );
    assert.equal(formatPickupLocation(null), "Envío a domicilio");
  });

  it("sanitizeHttpsUrl allows only https:// URLs", () => {
    assert.equal(
      sanitizeHttpsUrl("https://www.liverpool.com.mx/tienda?s=oled"),
      "https://www.liverpool.com.mx/tienda?s=oled",
    );
    assert.equal(sanitizeHttpsUrl("http://www.liverpool.com.mx/tienda"), null);
    assert.equal(sanitizeHttpsUrl("javascript:alert(1)"), null);
    assert.equal(sanitizeHttpsUrl(""), null);
    assert.equal(sanitizeHttpsUrl(null), null);
  });
});
