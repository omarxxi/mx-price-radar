import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  configureSqlitePragmas,
  ensureMilestone2Schema,
  type SqliteLikeDb,
} from "../pragmas.ts";
import { writeDeltaPriceSnapshotSqlite } from "../../services/deltaPriceWriter.ts";

interface ClosableSqliteDb extends SqliteLikeDb {
  close(): void;
}

async function openTestSqlite(filePath: string): Promise<ClosableSqliteDb> {
  if (typeof globalThis === "object" && "Bun" in globalThis) {
    const modName = "bun:sqlite";
    const mod = (await import(modName)) as {
      Database: new (path: string) => ClosableSqliteDb;
    };
    return new mod.Database(filePath);
  }
  const modName = "node:sqlite";
  const mod = (await import(modName)) as {
    DatabaseSync: new (path: string) => ClosableSqliteDb;
  };
  return new mod.DatabaseSync(filePath);
}

describe("SQLite WAL mode & delta-only price writes", () => {
  it("configures journal_mode=WAL, synchronous=NORMAL, busy_timeout=5000, foreign_keys=ON", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mx-wal-test-"));
    const dbPath = path.join(tmpDir, "wal.sqlite");
    const db = await openTestSqlite(dbPath);
    try {
      const status = configureSqlitePragmas(db);
      assert.equal(status.journalMode, "wal");
      assert.equal(status.synchronous, 1); // NORMAL
      assert.equal(status.busyTimeout, 5000);
      assert.equal(status.foreignKeys, 1);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("writes initial snapshot, skips identical unchanged snapshot, and writes on price/stock/seller delta", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mx-delta-test-"));
    const dbPath = path.join(tmpDir, "delta.sqlite");
    const db = await openTestSqlite(dbPath);
    try {
      configureSqlitePragmas(db);
      db.exec(`
        CREATE TABLE products (
          id TEXT PRIMARY KEY NOT NULL,
          store_slug TEXT NOT NULL,
          external_sku TEXT NOT NULL,
          url TEXT NOT NULL,
          title TEXT NOT NULL,
          currency TEXT NOT NULL DEFAULT 'MXN',
          priority TEXT NOT NULL DEFAULT 'standard',
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE price_history (
          id TEXT PRIMARY KEY NOT NULL,
          product_id TEXT NOT NULL,
          currency TEXT NOT NULL DEFAULT 'MXN',
          list_price_centavos INTEGER NOT NULL,
          promo_price_centavos INTEGER,
          promo_label TEXT,
          stock_status TEXT NOT NULL,
          branch_pickup_json TEXT,
          captured_at TEXT NOT NULL,
          FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
        );
      `);
      ensureMilestone2Schema(db);

      const t0 = "2026-12-24T00:00:00.000Z";
      const t1 = "2026-12-24T00:15:00.000Z";
      const t2 = "2026-12-24T00:30:00.000Z";
      const t3 = "2026-12-24T00:45:00.000Z";
      const t4 = "2026-12-24T01:00:00.000Z";

      db.prepare(
        `INSERT INTO products (id, store_slug, external_sku, url, title, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run("p1", "elektra", "SKU-1", "https://www.elektra.mx/tv/p", "Pantalla LG 55", t0, t0);

      // 1. First write -> initial insert
      const res1 = writeDeltaPriceSnapshotSqlite(db, {
        productId: "p1",
        listPriceCentavos: 1999900,
        promoPriceCentavos: 1599900,
        promoLabel: "Contado",
        stockStatus: "in_stock",
        sellerName: "Elektra",
        weeklyCreditCentavos: 24900,
        branchPickup: null,
        capturedAt: t0,
        checkedAt: t0,
      });
      assert.equal(res1.written, true);
      assert.equal(res1.reason, "initial");

      // 2. Identical snapshot -> skip insert, update last_checked_at & last_seen_unchanged_at
      const res2 = writeDeltaPriceSnapshotSqlite(db, {
        productId: "p1",
        listPriceCentavos: 1999900,
        promoPriceCentavos: 1599900,
        promoLabel: "Contado",
        stockStatus: "in_stock",
        sellerName: "Elektra",
        weeklyCreditCentavos: 24900,
        branchPickup: null,
        capturedAt: t1,
        checkedAt: t1,
      });
      assert.equal(res2.written, false);
      assert.equal(res2.reason, "unchanged");
      assert.equal(res2.pricePointId, res1.pricePointId);

      const countAfterUnchanged = db
        .prepare("SELECT COUNT(*) AS cnt FROM price_history WHERE product_id = ?")
        .get("p1") as { cnt: number };
      assert.equal(Number(countAfterUnchanged.cnt), 1);

      const prodAfterUnchanged = db
        .prepare(
          "SELECT last_checked_at, last_price_change_at, last_seen_unchanged_at FROM products WHERE id = ?",
        )
        .get("p1") as {
        last_checked_at: string | null;
        last_price_change_at: string | null;
        last_seen_unchanged_at: string | null;
      };
      assert.equal(prodAfterUnchanged.last_checked_at, t1);
      assert.equal(prodAfterUnchanged.last_seen_unchanged_at, t1);
      assert.equal(prodAfterUnchanged.last_price_change_at, t0);

      // 3. Price change -> delta insert
      const res3 = writeDeltaPriceSnapshotSqlite(db, {
        productId: "p1",
        listPriceCentavos: 1999900,
        promoPriceCentavos: 1399900,
        promoLabel: "Contado",
        stockStatus: "in_stock",
        sellerName: "Elektra",
        weeklyCreditCentavos: 24900,
        branchPickup: null,
        capturedAt: t2,
        checkedAt: t2,
      });
      assert.equal(res3.written, true);
      assert.equal(res3.reason, "delta");

      // 4. Stock change -> delta insert
      const res4 = writeDeltaPriceSnapshotSqlite(db, {
        productId: "p1",
        listPriceCentavos: 1999900,
        promoPriceCentavos: 1399900,
        promoLabel: "Contado",
        stockStatus: "out_of_stock",
        sellerName: "Elektra",
        weeklyCreditCentavos: 24900,
        branchPickup: null,
        capturedAt: t3,
        checkedAt: t3,
      });
      assert.equal(res4.written, true);
      assert.equal(res4.reason, "delta");

      // 5. Seller change -> delta insert
      const res5 = writeDeltaPriceSnapshotSqlite(db, {
        productId: "p1",
        listPriceCentavos: 1999900,
        promoPriceCentavos: 1399900,
        promoLabel: "Contado",
        stockStatus: "out_of_stock",
        sellerName: "Marketplace Tech MX",
        weeklyCreditCentavos: 24900,
        branchPickup: null,
        capturedAt: t4,
        checkedAt: t4,
      });
      assert.equal(res5.written, true);
      assert.equal(res5.reason, "delta");

      const finalCount = db
        .prepare("SELECT COUNT(*) AS cnt FROM price_history WHERE product_id = ?")
        .get("p1") as { cnt: number };
      assert.equal(Number(finalCount.cnt), 4);

      const finalProd = db
        .prepare("SELECT last_checked_at, last_price_change_at FROM products WHERE id = ?")
        .get("p1") as { last_checked_at: string | null; last_price_change_at: string | null };
      assert.equal(finalProd.last_checked_at, t4);
      assert.equal(finalProd.last_price_change_at, t4);
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
