import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { ChedrauiAdapter } from "../chedraui.ts";
import { ElektraAdapter } from "../elektra.ts";
import { GenericJsonLdAdapter } from "../genericJsonLd.ts";
import { LiverpoolAdapter } from "../liverpool.ts";
import { PalacioAdapter } from "../palacio.ts";
import { createDefaultScraperRegistry } from "../registry.ts";
import type { BrowserRenderer, HttpFetcher, HttpResponse } from "../types.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.join(__dirname, "fixtures");

function readFixture(name: string): string {
  return fs.readFileSync(path.join(fixturesDir, name), "utf8");
}

function createMockHttp(routes: Record<string, Partial<HttpResponse>>): HttpFetcher {
  return {
    async fetch(url: string): Promise<HttpResponse> {
      const match = routes[url];
      if (!match) {
        return { status: 404, url, body: "Not found", headers: {} };
      }
      return {
        status: match.status ?? 200,
        url: match.url ?? url,
        body: match.body ?? "",
        headers: match.headers ?? {},
      };
    },
  };
}

describe("Mexican Store Adapters", () => {
  it("ElektraAdapter extracts VTEX cash price, weekly Crédito Elektra, seller, and stock", async () => {
    const productUrl = "https://www.elektra.mx/consola-nintendo-switch-oled-1500459122/p";
    const apiUrl =
      "https://www.elektra.mx/api/catalog_system/pub/products/search/consola-nintendo-switch-oled-1500459122/p";

    const adapter = new ElektraAdapter({
      http: createMockHttp({
        [apiUrl]: { body: readFixture("elektra.vtex.json") },
      }),
    });

    assert.equal(adapter.canHandle(productUrl), true);
    assert.equal(adapter.canHandle("https://www.liverpool.com.mx/tienda/pdp/tv/123"), false);

    const product = await adapter.extractProduct(productUrl);
    assert.equal(product.storeSlug, "elektra");
    assert.equal(product.externalSku, "1500459122");
    assert.equal(product.title, "Consola Nintendo Switch Modelo OLED 64GB Blanco");
    assert.equal(product.brand, "Nintendo");
    assert.equal(product.currency, "MXN");
    assert.equal(product.listPriceCentavos, 749900);
    assert.equal(product.promoPriceCentavos, 599900);
    assert.equal(product.weeklyCredit?.weeklyPriceCentavos, 14500);
    assert.equal(product.weeklyCredit?.weeks, 78);
    assert.equal(product.sellerName, "Elektra");
    assert.equal(product.isMarketplace, false);
    assert.equal(product.stockStatus, "in_stock");

    // Category search using VTEX JSON list
    const categoryDeals = await adapter.searchCategoryDeals(apiUrl);
    assert.equal(categoryDeals.length, 1);
    assert.equal(categoryDeals[0]?.promoPriceCentavos, 599900);
  });

  it("ElektraAdapter falls back to HTML JSON-LD and distinguishes Marketplace seller + weekly credit", async () => {
    const productUrl = "https://www.elektra.mx/audifonos-sony-wh-1000xm5-1500881234/p";
    const adapter = new ElektraAdapter({
      http: createMockHttp({
        [productUrl]: { body: readFixture("elektra.marketplace.html") },
      }),
    });

    const product = await adapter.extractProduct(productUrl);
    assert.equal(product.externalSku, "1500881234");
    assert.equal(product.listPriceCentavos, 899900);
    assert.equal(product.promoPriceCentavos, 649900);
    assert.equal(product.sellerName, "TechStore MX Marketplace");
    assert.equal(product.isMarketplace, true);
    assert.equal(product.weeklyCredit?.weeklyPriceCentavos, 18900);
    assert.equal(product.weeklyCredit?.weeks, 52);
  });

  it("ChedrauiAdapter extracts VTEX regular/promo prices and branch/postal code pickup metadata", async () => {
    const productUrl = "https://www.chedraui.com.mx/pantalla-hisense-55-qled-3948120/p?cp=11560";
    const apiUrl =
      "https://www.chedraui.com.mx/api/catalog_system/pub/products/search/pantalla-hisense-55-qled-3948120/p";

    const adapter = new ChedrauiAdapter({
      http: createMockHttp({
        [apiUrl]: { body: readFixture("chedraui.vtex.json") },
      }),
    });

    assert.equal(adapter.canHandle(productUrl), true);

    const product = await adapter.extractProduct(productUrl);
    assert.equal(product.storeSlug, "chedraui");
    assert.equal(product.externalSku, "3948120");
    assert.equal(product.brand, "Hisense");
    assert.equal(product.listPriceCentavos, 1199900);
    assert.equal(product.promoPriceCentavos, 849900);
    assert.equal(product.promoLabel, "Bonificación Mi Chedraui");
    assert.equal(product.stockStatus, "in_stock");
    assert.equal(product.branchPickup?.available, true);
    assert.equal(product.branchPickup?.branchId, "CH-042");
    assert.equal(product.branchPickup?.branchName, "Chedraui Selecto Polanco");
    assert.equal(product.branchPickup?.postalCode, "11560");
    assert.equal(product.branchPickup?.estimatedPickup, "Recoge hoy en 3 horas");
  });

  it("LiverpoolAdapter extracts __NEXT_DATA__ prices and Click & Collect text, with Playwright fallback on 403", async () => {
    const productUrl = "https://www.liverpool.com.mx/tienda/pdp/pantalla-lg-oled-55-c4/1154829301";
    const htmlFixture = readFixture("liverpool.nextdata.html");

    let playwrightInvoked = false;
    const mockBrowser: BrowserRenderer = {
      async renderHtml(): Promise<string> {
        playwrightInvoked = true;
        return htmlFixture;
      },
    };

    const adapter = new LiverpoolAdapter({
      http: createMockHttp({
        [productUrl]: {
          status: 403,
          body: "<html><body>Access Denied - Akamai Edge</body></html>",
        },
      }),
      browser: mockBrowser,
    });

    assert.equal(adapter.canHandle(productUrl), true);
    assert.equal(adapter.canHandle("https://www.liverpool.mx/tienda/pdp/test/12345678"), true);
    assert.equal(
      adapter.normalizeUrl("https://www.liverpool.mx/tienda/pdp/test/12345678"),
      "https://www.liverpool.com.mx/tienda/pdp/test/12345678",
    );

    const product = await adapter.extractProduct(productUrl);
    assert.equal(playwrightInvoked, true);
    assert.equal(product.storeSlug, "liverpool");
    assert.equal(product.externalSku, "1154829301");
    assert.equal(product.brand, "LG");
    assert.equal(product.listPriceCentavos, 2999900);
    assert.equal(product.promoPriceCentavos, 1899900);
    assert.equal(product.stockStatus, "in_stock");
    assert.equal(product.branchPickup?.available, true);
    assert.equal(product.branchPickup?.branchName, "Liverpool Perisur");
    assert.match(product.branchPickup?.availabilityText ?? "", /Click & Collect disponible hoy/);
  });

  it("PalacioAdapter extracts title, SKU, brand, list price, final price, and stock status", async () => {
    const productUrl =
      "https://www.elpalaciodehierro.com/bose-audifonos-quietcomfort-ultra-44190231.html";
    const adapter = new PalacioAdapter({
      http: createMockHttp({
        [productUrl]: { body: readFixture("palacio.html") },
      }),
    });

    assert.equal(adapter.canHandle(productUrl), true);

    const product = await adapter.extractProduct(productUrl);
    assert.equal(product.storeSlug, "palacio-de-hierro");
    assert.equal(product.externalSku, "44190231");
    assert.equal(product.title, "Audífonos Over-Ear Bose QuietComfort Ultra Negro");
    assert.equal(product.brand, "Bose");
    assert.equal(product.listPriceCentavos, 999900);
    assert.equal(product.promoPriceCentavos, 749900);
    assert.equal(product.stockStatus, "in_stock");
    assert.equal(product.extractionMeta?.method, "json_ld");
    assert.equal(product.extractionMeta?.httpStatus, 200);
    assert.equal(product.extractionMeta?.usedPlaywright, false);
  });

  it("GenericJsonLdAdapter and ScraperRegistry handle Cyberpuerta OpenGraph fallback", async () => {
    const url = "https://www.cyberpuerta.mx/Computo-Hardware/Tarjetas-de-Video/MSI-RTX-4070-Super.html";
    const http = createMockHttp({
      [url]: { body: readFixture("generic.cyberpuerta.html") },
    });

    const registry = createDefaultScraperRegistry({ http });
    const resolved = registry.resolve(url);
    assert.equal(resolved instanceof GenericJsonLdAdapter, true);

    const product = await registry.extractProduct(url);
    assert.equal(product.storeSlug, "cyberpuerta");
    assert.equal(product.externalSku, "CP-RTX4070S-MSI");
    assert.equal(product.brand, "MSI");
    assert.equal(product.listPriceCentavos, 1499900);
    assert.equal(product.promoPriceCentavos, 1189900);
    assert.equal(product.stockStatus, "in_stock");
    assert.equal(product.extractionMeta?.method, "opengraph");
    assert.equal(product.extractionMeta?.httpStatus, 200);
  });
});
