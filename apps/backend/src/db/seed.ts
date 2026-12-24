import { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DealDetectorService } from "../services/dealDetector.ts";
import { configureSqlitePragmas, ensureMilestone2Schema } from "./pragmas.ts";
import { ensureDefaultCategoryRulesSqlite } from "../services/categoryFilter.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, "../..");
const dbPath = path.resolve(
  backendRoot,
  process.env["DATABASE_PATH"] ?? "./data/mx-price-radar.sqlite",
);
const schemaSqlPath = path.join(__dirname, "schema.sql");

fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
configureSqlitePragmas(db);
db.exec(fs.readFileSync(schemaSqlPath, "utf8"));
ensureMilestone2Schema(db);
const seededRulesCount = ensureDefaultCategoryRulesSqlite(db);

const now = new Date();
const daysAgoIso = (days: number): string =>
  new Date(now.getTime() - days * 86_400_000).toISOString();
const minutesAgoIso = (minutes: number): string =>
  new Date(now.getTime() - minutes * 60_000).toISOString();

interface SeedProductSpec {
  id: string;
  storeSlug: string;
  externalSku: string;
  url: string;
  title: string;
  brand: string;
  category: string;
  points: Array<{
    id: string;
    listPriceCentavos: number;
    promoPriceCentavos: number | null;
    promoLabel: string | null;
    stockStatus: string;
    branchPickup: Record<string, unknown> | null;
    capturedAt: string;
  }>;
}

const seedProducts: SeedProductSpec[] = [
  {
    id: "prod-lg-c4-55",
    storeSlug: "liverpool",
    externalSku: "1154829301",
    url: "https://www.liverpool.com.mx/tienda?s=pantalla+lg+oled+55+c4",
    title: 'Pantalla LG OLED evo 55" 4K Smart TV C4 120Hz',
    brand: "LG",
    category: "Pantallas",
    points: [
      {
        id: "seed-lg-1",
        listPriceCentavos: 2999900,
        promoPriceCentavos: 2799900,
        promoLabel: "Tarjeta Liverpool",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Liverpool Perisur", city: "CDMX", availabilityText: "Click & Collect hoy en 2 h" },
        capturedAt: daysAgoIso(52),
      },
      {
        id: "seed-lg-2",
        listPriceCentavos: 2899900,
        promoPriceCentavos: 2649900,
        promoLabel: "Tarjeta Liverpool",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Liverpool Perisur", city: "CDMX", availabilityText: "Click & Collect hoy en 2 h" },
        capturedAt: daysAgoIso(34),
      },
      {
        id: "seed-lg-3",
        listPriceCentavos: 2799900,
        promoPriceCentavos: 2599900,
        promoLabel: "Tarjeta Liverpool",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Liverpool Perisur", city: "CDMX", availabilityText: "Click & Collect hoy en 2 h" },
        capturedAt: daysAgoIso(20),
      },
      {
        id: "seed-lg-4",
        listPriceCentavos: 2699900,
        promoPriceCentavos: 2499900,
        promoLabel: "Tarjeta Liverpool",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Liverpool Perisur", city: "CDMX", availabilityText: "Click & Collect hoy en 2 h" },
        capturedAt: daysAgoIso(7),
      },
      {
        id: "seed-lg-5",
        listPriceCentavos: 2499900,
        promoPriceCentavos: 1849900,
        promoLabel: "Tarjeta Liverpool",
        stockStatus: "low_stock",
        branchPickup: { available: true, branchName: "Liverpool Perisur", city: "CDMX", availabilityText: "Click & Collect hoy en 2 h" },
        capturedAt: minutesAgoIso(18),
      },
    ],
  },
  {
    id: "prod-ps5-slim",
    storeSlug: "elektra",
    externalSku: "1500912345",
    url: "https://www.elektra.mx/playstation-5-slim?_q=playstation+5+slim&map=ft",
    title: "Consola PlayStation 5 Slim Edición Digital 1TB",
    brand: "Sony",
    category: "Consolas",
    points: [
      {
        id: "seed-ps5-1",
        listPriceCentavos: 1099900,
        promoPriceCentavos: 1049900,
        promoLabel: "Precio de contado",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Elektra Insurgentes Sur", city: "CDMX", estimatedPickup: "Recoge hoy" },
        capturedAt: daysAgoIso(48),
      },
      {
        id: "seed-ps5-2",
        listPriceCentavos: 1049900,
        promoPriceCentavos: 999900,
        promoLabel: "Precio de contado",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Elektra Insurgentes Sur", city: "CDMX", estimatedPickup: "Recoge hoy" },
        capturedAt: daysAgoIso(24),
      },
      {
        id: "seed-ps5-3",
        listPriceCentavos: 999900,
        promoPriceCentavos: 979900,
        promoLabel: "Precio de contado",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Elektra Insurgentes Sur", city: "CDMX", estimatedPickup: "Recoge hoy" },
        capturedAt: daysAgoIso(9),
      },
      {
        id: "seed-ps5-4",
        listPriceCentavos: 999900,
        promoPriceCentavos: 479900,
        promoLabel: "Contado + Cupón",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Elektra Insurgentes Sur", city: "CDMX", estimatedPickup: "Recoge hoy" },
        capturedAt: minutesAgoIso(32),
      },
    ],
  },
  {
    id: "prod-bose-qc-ultra",
    storeSlug: "palacio-de-hierro",
    externalSku: "44190231",
    url: "https://www.elpalaciodehierro.com/buscar?q=bose+quietcomfort+ultra",
    title: "Audífonos Over-Ear Bose QuietComfort Ultra Negro",
    brand: "Bose",
    category: "Audio",
    points: [
      {
        id: "seed-bose-1",
        listPriceCentavos: 999900,
        promoPriceCentavos: 949900,
        promoLabel: "Regular Palacio",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Palacio Mitikah", city: "CDMX", availabilityText: "Recoge en tienda disponible" },
        capturedAt: daysAgoIso(45),
      },
      {
        id: "seed-bose-2",
        listPriceCentavos: 999900,
        promoPriceCentavos: 929900,
        promoLabel: "Regular Palacio",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Palacio Mitikah", city: "CDMX", availabilityText: "Recoge en tienda disponible" },
        capturedAt: daysAgoIso(22),
      },
      {
        id: "seed-bose-3",
        listPriceCentavos: 949900,
        promoPriceCentavos: 899900,
        promoLabel: "Precio Final Palacio",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Palacio Mitikah", city: "CDMX", availabilityText: "Recoge en tienda disponible" },
        capturedAt: daysAgoIso(6),
      },
      {
        id: "seed-bose-4",
        listPriceCentavos: 999900,
        promoPriceCentavos: 649900,
        promoLabel: "Precio Final Palacio",
        stockStatus: "low_stock",
        branchPickup: { available: true, branchName: "Palacio Mitikah", city: "CDMX", availabilityText: "Últimas 2 piezas en tienda" },
        capturedAt: minutesAgoIso(45),
      },
    ],
  },
  {
    id: "prod-hisense-55u6n",
    storeSlug: "chedraui",
    externalSku: "3948120",
    url: "https://www.chedraui.com.mx/pantalla-hisense-55?_q=pantalla+hisense+55&map=ft",
    title: 'Pantalla Hisense 55" 4K QLED Google TV 55U6N',
    brand: "Hisense",
    category: "Pantallas",
    points: [
      {
        id: "seed-hi-1",
        listPriceCentavos: 1199900,
        promoPriceCentavos: 1149900,
        promoLabel: "Mi Chedraui",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Chedraui Selecto Polanco", postalCode: "11560", city: "CDMX", estimatedPickup: "Recoge hoy en 3 h" },
        capturedAt: daysAgoIso(38),
      },
      {
        id: "seed-hi-2",
        listPriceCentavos: 1199900,
        promoPriceCentavos: 1099900,
        promoLabel: "Mi Chedraui",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Chedraui Selecto Polanco", postalCode: "11560", city: "CDMX", estimatedPickup: "Recoge hoy en 3 h" },
        capturedAt: daysAgoIso(14),
      },
      {
        id: "seed-hi-3",
        listPriceCentavos: 1199900,
        promoPriceCentavos: 689900,
        promoLabel: "Bonificación Mi Chedraui",
        stockStatus: "in_stock",
        branchPickup: { available: true, branchName: "Chedraui Selecto Polanco", postalCode: "11560", city: "CDMX", estimatedPickup: "Recoge hoy en 3 h" },
        capturedAt: minutesAgoIso(25),
      },
    ],
  },
];

const detector = new DealDetectorService();

const deleteProductStmt = db.query("DELETE FROM products WHERE id = ?");
const insertProductStmt = db.query(
  `INSERT INTO products (id, store_slug, external_sku, url, title, brand, category, image_url, currency, priority, is_active, is_pinned, last_checked_at, last_price_change_at, created_at, updated_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'MXN', 'high', 1, 1, ?, ?, ?, ?)`,
);
const insertHistoryStmt = db.query(
  `INSERT INTO price_history (id, product_id, currency, list_price_centavos, promo_price_centavos, promo_label, stock_status, branch_pickup_json, captured_at)
   VALUES (?, ?, 'MXN', ?, ?, ?, ?, ?, ?)`,
);
const insertDealStmt = db.query(
  `INSERT INTO deal_events (id, product_id, price_point_id, alert_rule_id, severity, baseline_price_centavos, detected_price_centavos, drop_percent, z_score, summary, notified_channels_json, read_at, created_at)
   VALUES (?, ?, ?, NULL, ?, ?, ?, ?, NULL, ?, ?, NULL, ?)`,
);

let seededHistoryCount = 0;
let seededDealsCount = 0;

for (const spec of seedProducts) {
  deleteProductStmt.run(spec.id);
  const firstPoint = spec.points[0]!;
  const lastPoint = spec.points[spec.points.length - 1]!;

  insertProductStmt.run(
    spec.id,
    spec.storeSlug,
    spec.externalSku,
    spec.url,
    spec.title,
    spec.brand,
    spec.category,
    lastPoint.capturedAt,
    lastPoint.capturedAt,
    firstPoint.capturedAt,
    lastPoint.capturedAt,
  );

  for (const pt of spec.points) {
    insertHistoryStmt.run(
      pt.id,
      spec.id,
      pt.listPriceCentavos,
      pt.promoPriceCentavos,
      pt.promoLabel,
      pt.stockStatus,
      pt.branchPickup ? JSON.stringify(pt.branchPickup) : null,
      pt.capturedAt,
    );
    seededHistoryCount += 1;
  }

  const priorHistory = spec.points.slice(0, -1).map((pt) => ({
    listPriceCentavos: pt.listPriceCentavos,
    promoPriceCentavos: pt.promoPriceCentavos,
    capturedAt: pt.capturedAt,
  }));

  const evaluation = detector.evaluate({
    productId: spec.id,
    productTitle: spec.title,
    listPriceCentavos: lastPoint.listPriceCentavos,
    promoPriceCentavos: lastPoint.promoPriceCentavos,
    history: priorHistory,
    now,
  });

  if (evaluation.isDeal && evaluation.flag && evaluation.summary) {
    const notifiedChannels =
      evaluation.flag === "potential_glitch"
        ? ["telegram", "whatsapp", "browser"]
        : ["telegram", "browser"];

    insertDealStmt.run(
      `deal-${spec.id}`,
      spec.id,
      lastPoint.id,
      evaluation.flag,
      evaluation.baselinePriceCentavos,
      evaluation.effectivePriceCentavos,
      evaluation.dropPercent,
      evaluation.summary,
      JSON.stringify(notifiedChannels),
      lastPoint.capturedAt,
    );
    seededDealsCount += 1;
  }
}

// Refresh default category watches with real https:// search/category URLs
db.exec("DELETE FROM category_watches WHERE id IN ('watch-liv-tv', 'watch-ekt-consoles', 'watch-ph-audio', 'watch-chd-tv');");
const insertWatch = db.query(
  `INSERT INTO category_watches (id, store_slug, category, label, url, is_active, last_scraped_at, created_at)
   VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
);
insertWatch.run(
  "watch-liv-tv",
  "liverpool",
  "Pantallas",
  "Liverpool Pantallas OLED / QLED",
  "https://www.liverpool.com.mx/tienda?s=pantallas+oled",
  minutesAgoIso(18),
  daysAgoIso(20),
);
insertWatch.run(
  "watch-ekt-consoles",
  "elektra",
  "Consolas",
  "Elektra Consolas y Videojuegos",
  "https://www.elektra.mx/videojuegos/consolas",
  minutesAgoIso(32),
  daysAgoIso(15),
);
insertWatch.run(
  "watch-ph-audio",
  "palacio-de-hierro",
  "Audio",
  "Palacio Audio Hi-Fi & Audífonos",
  "https://www.elpalaciodehierro.com/buscar?q=audifonos",
  minutesAgoIso(45),
  daysAgoIso(10),
);
insertWatch.run(
  "watch-chd-tv",
  "chedraui",
  "Pantallas",
  "Chedraui Pantallas 4K",
  "https://www.chedraui.com.mx/pantalla-4k?_q=pantalla+4k&map=ft",
  minutesAgoIso(25),
  daysAgoIso(12),
);

console.log(
  `Seeded SQLite at ${dbPath}: ${seedProducts.length} products, ${seededHistoryCount} price_history rows, ${seededDealsCount} deal_events rows, 4 category_watches, ${seededRulesCount} new category_rules.`,
);
const finalDeals = db
  .query("SELECT id, severity, drop_percent, detected_price_centavos FROM deal_events")
  .all();
console.log("Deals:", JSON.stringify(finalDeals));
db.close();
