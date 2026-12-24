import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSvgChartGeometry, computePriceStats } from "../content/chartMath.ts";
import {
  detectSupportedStore,
  extractProductFromHtml,
  isProductDetailPage,
} from "../content/extractor.ts";
import type { PriceHistoryPoint } from "../lib/format.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extRoot = path.resolve(__dirname, "../..");
const distDir = path.join(extRoot, "dist");

describe("Extension PDP extractor (4 Mexican stores)", () => {
  it("detectSupportedStore recognizes all 4 target stores", () => {
    assert.equal(detectSupportedStore("https://www.elektra.mx/tv-123456/p"), "elektra");
    assert.equal(detectSupportedStore("https://www.chedraui.com.mx/pantalla-987654/p"), "chedraui");
    assert.equal(detectSupportedStore("https://www.liverpool.mx/tienda/pdp/tv/1154829301"), "liverpool");
    assert.equal(detectSupportedStore("https://www.liverpool.com.mx/tienda/pdp/tv/1154829301"), "liverpool");
    assert.equal(
      detectSupportedStore("https://www.elpalaciodehierro.com/bose-44190231.html"),
      "palacio-de-hierro",
    );
    assert.equal(detectSupportedStore("https://example.com/product"), null);
  });

  it("extracts Elektra JSON-LD product, price in centavos, image, and pickup text", () => {
    const url = "https://www.elektra.mx/consola-nintendo-switch-oled-1500459122/p";
    const html = `
      <html><head>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "Consola Nintendo Switch OLED 64GB",
            "sku": "1500459122",
            "brand": { "@type": "Brand", "name": "Nintendo" },
            "image": "https://elektra.vtexassets.com/switch.jpg",
            "offers": {
              "@type": "Offer",
              "highPrice": "7499.00",
              "price": "5999.00",
              "availability": "https://schema.org/InStock"
            }
          }
        </script>
      </head><body>
        <div>Recoge en tienda Elektra Insurgentes hoy</div>
      </body></html>
    `;

    assert.equal(isProductDetailPage(url, html), true);
    const product = extractProductFromHtml(url, html);
    assert.ok(product);
    assert.equal(product.storeSlug, "elektra");
    assert.equal(product.externalSku, "1500459122");
    assert.equal(product.title, "Consola Nintendo Switch OLED 64GB");
    assert.equal(product.imageUrl, "https://elektra.vtexassets.com/switch.jpg");
    assert.equal(product.listPriceCentavos, 749900);
    assert.equal(product.promoPriceCentavos, 599900);
    assert.equal(product.stockStatus, "in_stock");
    assert.equal(product.branchPickup?.available, true);
    assert.match(product.branchPickup?.availabilityText ?? "", /Recoge en tienda/);
  });

  it("extracts Chedraui JSON-LD product with branch and postal code pickup metadata", () => {
    const url = "https://www.chedraui.com.mx/pantalla-hisense-55-3948120/p";
    const html = `
      <html><head>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "Pantalla Hisense 55 QLED",
            "sku": "3948120",
            "brand": "Hisense",
            "image": ["https://chedraui.vtexassets.com/hisense.jpg"],
            "offers": {
              "@type": "Offer",
              "highPrice": "11999.00",
              "price": "8499.00",
              "availability": "https://schema.org/InStock"
            }
          }
        </script>
      </head><body>
        <p>Sucursal: Chedraui Selecto Polanco C.P. 11560</p>
      </body></html>
    `;

    assert.equal(isProductDetailPage(url, html), true);
    const product = extractProductFromHtml(url, html);
    assert.ok(product);
    assert.equal(product.storeSlug, "chedraui");
    assert.equal(product.externalSku, "3948120");
    assert.equal(product.listPriceCentavos, 1199900);
    assert.equal(product.promoPriceCentavos, 849900);
    assert.equal(product.branchPickup?.postalCode, "11560");
    assert.match(product.branchPickup?.branchName ?? "", /Chedraui Selecto Polanco/);
  });

  it("extracts Liverpool __NEXT_DATA__ prices and Click & Collect text", () => {
    const url = "https://www.liverpool.com.mx/tienda/pdp/pantalla-lg-oled-55-c4/1154829301";
    const html = `
      <html><head>
        <script id="__NEXT_DATA__" type="application/json">
          {
            "props": {
              "pageProps": {
                "productInfo": {
                  "skuId": "1154829301",
                  "productDisplayName": "Pantalla LG OLED evo 55 C4",
                  "brand": "LG",
                  "lgImage": "https://ss628.liverpool.com.mx/xl/1154829301.jpg",
                  "listPrice": 29999,
                  "promoPrice": 18999,
                  "inStock": true,
                  "clickAndCollectAvailable": true,
                  "clickAndCollectStore": "Liverpool Perisur",
                  "clickAndCollectText": "Click & Collect hoy en 2 horas"
                }
              }
            }
          }
        </script>
      </head><body></body></html>
    `;

    assert.equal(isProductDetailPage(url, html), true);
    const product = extractProductFromHtml(url, html);
    assert.ok(product);
    assert.equal(product.storeSlug, "liverpool");
    assert.equal(product.externalSku, "1154829301");
    assert.equal(product.listPriceCentavos, 2999900);
    assert.equal(product.promoPriceCentavos, 1899900);
    assert.equal(product.branchPickup?.branchName, "Liverpool Perisur");
    assert.equal(product.branchPickup?.availabilityText, "Click & Collect hoy en 2 horas");
  });

  it("extracts El Palacio de Hierro JSON-LD + DOM list/final price and availability", () => {
    const url = "https://www.elpalaciodehierro.com/bose-quietcomfort-ultra-44190231.html";
    const html = `
      <html><head>
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@type": "Product",
            "name": "Bose QuietComfort Ultra Negro",
            "sku": "44190231",
            "brand": { "@type": "Brand", "name": "Bose" },
            "image": "https://www.elpalaciodehierro.com/44190231.jpg",
            "offers": {
              "@type": "Offer",
              "price": "7499.00",
              "availability": "https://schema.org/InStock"
            }
          }
        </script>
      </head><body>
        <span class="b-product_price-old">$9,999.00</span>
        <span class="b-product_price-sales">$7,499.00</span>
        <div class="b-product_availability">Disponible en Palacio Polanco</div>
      </body></html>
    `;

    assert.equal(isProductDetailPage(url, html), true);
    const product = extractProductFromHtml(url, html);
    assert.ok(product);
    assert.equal(product.storeSlug, "palacio-de-hierro");
    assert.equal(product.externalSku, "44190231");
    assert.equal(product.brand, "Bose");
    assert.equal(product.listPriceCentavos, 999900);
    assert.equal(product.promoPriceCentavos, 749900);
    assert.equal(product.branchPickup?.available, true);
    assert.match(product.branchPickup?.availabilityText ?? "", /Palacio Polanco/);
  });
});

describe("PriceChartSvg math", () => {
  it("computes Current, 30-day Avg, All-Time Low, and valid SVG paths", () => {
    const now = new Date("2026-12-22T12:00:00.000Z");
    const history: PriceHistoryPoint[] = [
      {
        id: "h1",
        productId: "p1",
        currency: "MXN",
        listPriceCentavos: 2400000,
        promoPriceCentavos: null,
        promoLabel: null,
        stockStatus: "in_stock",
        branchPickup: null,
        capturedAt: "2026-10-01T12:00:00.000Z", // >30d ago
      },
      {
        id: "h2",
        productId: "p1",
        currency: "MXN",
        listPriceCentavos: 2000000,
        promoPriceCentavos: null,
        promoLabel: null,
        stockStatus: "in_stock",
        branchPickup: null,
        capturedAt: "2026-12-05T12:00:00.000Z",
      },
      {
        id: "h3",
        productId: "p1",
        currency: "MXN",
        listPriceCentavos: 2200000,
        promoPriceCentavos: 1800000,
        promoLabel: "Promo",
        stockStatus: "in_stock",
        branchPickup: null,
        capturedAt: "2026-12-15T12:00:00.000Z",
      },
    ];

    const stats = computePriceStats(1900000, history, now);
    assert.equal(stats.currentCentavos, 1900000);
    // 30d points: 2000000, 1800000, 1900000 -> avg 1900000
    assert.equal(stats.avg30dCentavos, 1900000);
    assert.equal(stats.allTimeLowCentavos, 1800000);
    assert.equal(stats.maxCentavos, 2400000);

    const geom = buildSvgChartGeometry(stats, 360, 120);
    assert.ok(geom.linePath.startsWith("M "));
    assert.ok(geom.areaPath.endsWith(" Z"));
    assert.equal(geom.points.length, 4);
    assert.ok(Number.isFinite(geom.avg30dY));
    assert.ok(Number.isFinite(geom.allTimeLowY));
  });
});

describe("MV3 dist bundle & CSP verification", () => {
  it("manifest.json has MV3 version, permissions, host permissions, and existing output files", () => {
    const manifestPath = path.join(distDir, "manifest.json");
    assert.equal(fs.existsSync(manifestPath), true, "dist/manifest.json missing");

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      manifest_version: number;
      permissions: string[];
      host_permissions: string[];
      background: { service_worker: string; type?: string };
      action: { default_popup: string };
      icons: Record<string, string>;
      content_scripts: Array<{ js: string[]; matches: string[] }>;
      content_security_policy?: { extension_pages?: string };
    };

    assert.equal(manifest.manifest_version, 3);
    for (const perm of ["storage", "alarms", "notifications"]) {
      assert.ok(manifest.permissions.includes(perm), `Missing permission: ${perm}`);
    }
    for (const host of [
      "*://*.elektra.mx/*",
      "*://*.chedraui.com.mx/*",
      "*://*.liverpool.com.mx/*",
      "*://*.liverpool.mx/*",
      "*://*.elpalaciodehierro.com/*",
      "http://localhost:3001/*",
    ]) {
      assert.ok(manifest.host_permissions.includes(host), `Missing host permission: ${host}`);
    }

    assert.equal(fs.existsSync(path.join(distDir, manifest.background.service_worker)), true);
    assert.equal(fs.existsSync(path.join(distDir, manifest.action.default_popup)), true);
    for (const iconPath of Object.values(manifest.icons)) {
      assert.equal(fs.existsSync(path.join(distDir, iconPath)), true, `Missing icon: ${iconPath}`);
    }
    for (const cs of manifest.content_scripts) {
      for (const jsFile of cs.js) {
        assert.equal(fs.existsSync(path.join(distDir, jsFile)), true, `Missing content script: ${jsFile}`);
      }
    }

    const csp = manifest.content_security_policy?.extension_pages ?? "";
    assert.ok(csp.includes("script-src 'self'"));
    assert.ok(!csp.includes("unsafe-eval"));
    assert.ok(!csp.includes("unsafe-inline"));
  });

  it("popup.html and JS bundles have zero MV3 CSP violations", () => {
    const popupHtml = fs.readFileSync(path.join(distDir, "popup.html"), "utf8");
    // No inline <script> bodies
    const scriptTags = popupHtml.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
    assert.ok(scriptTags.length >= 1);
    for (const tag of scriptTags) {
      assert.ok(/\ssrc=/i.test(tag), `Inline script forbidden by MV3 CSP: ${tag}`);
      assert.ok(/>[\s]*<\/script>$/i.test(tag), `Script tag must have empty body: ${tag}`);
    }
    assert.equal(/\son[a-z]+\s*=/i.test(popupHtml), false, "Inline event handler forbidden");
    assert.equal(/\sstyle\s*=/i.test(popupHtml), false, "Inline style attribute forbidden");

    for (const jsFile of ["content.js", "sw.js", "popup.js"]) {
      const code = fs.readFileSync(path.join(distDir, jsFile), "utf8");
      assert.equal(/\beval\s*\(/.test(code), false, `${jsFile} contains eval()`);
      assert.equal(/\bnew\s+Function\s*\(/.test(code), false, `${jsFile} contains new Function()`);
    }

    // content.js MUST NOT contain top-level ESM import/export (MV3 classic content script)
    const contentJs = fs.readFileSync(path.join(distDir, "content.js"), "utf8");
    assert.equal(/^\s*import\s+/m.test(contentJs), false, "content.js must be IIFE, not ESM");
    assert.equal(/^\s*export\s+/m.test(contentJs), false, "content.js must be IIFE, not ESM");
  });
});
