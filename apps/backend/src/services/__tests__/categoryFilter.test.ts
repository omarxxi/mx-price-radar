import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  configureSqlitePragmas,
  ensureMilestone2Schema,
  type SqliteLikeDb,
} from "../../db/pragmas.ts";
import {
  DEFAULT_ALLOWLIST_PATTERNS,
  DEFAULT_AVOIDLIST_PATTERNS,
  buildDefaultCategoryRules,
  createCategoryRuleSqlite,
  deleteCategoryRuleSqlite,
  ensureDefaultCategoryRulesSqlite,
  evaluateCategoryRules,
  listCategoryRulesSqlite,
  normalizeSpanishText,
  resetDefaultCategoryRulesSqlite,
  updateCategoryRuleSqlite,
  type CategoryRule,
} from "../categoryFilter.ts";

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

describe("Category Allowlist / Avoid-List Engine", () => {
  const defaults = buildDefaultCategoryRules("2026-12-24T00:00:00.000Z");

  it("normalizes Spanish diacritics and case", () => {
    assert.equal(normalizeSpanishText("Electrónica y Cómputo"), "electronica y computo");
    assert.equal(normalizeSpanishText("Panadería  Artesanal"), "panaderia artesanal");
    assert.equal(normalizeSpanishText("LÁCTEOS & Bebídas"), "lacteos & bebidas");
  });

  it("allows electronics and does not false-match avoid token 'pan' on 'pantalla'", () => {
    const tv = evaluateCategoryRules(
      {
        title: "Pantalla LG OLED evo 55 pulgadas 4K",
        category: "Electrónica",
        url: "https://www.liverpool.com.mx/tienda/pdp/pantalla-lg/123",
      },
      defaults,
    );
    assert.equal(tv.allowed, true);
    assert.match(tv.reason, /allow rule/i);

    const headphones = evaluateCategoryRules(
      { title: "Audífonos Sony WH-1000XM5", category: "Audio" },
      defaults,
    );
    assert.equal(headphones.allowed, true);
  });

  it("drops groceries, panadería, and lácteos with accent normalization", () => {
    const bread = evaluateCategoryRules(
      { title: "Pan Integral Bimbo 680g", category: "Panadería" },
      defaults,
    );
    assert.equal(bread.allowed, false);
    assert.match(bread.reason, /avoid rule/i);

    const milk = evaluateCategoryRules(
      { title: "Leche Entera 1L", category: "Lácteos" },
      defaults,
    );
    assert.equal(milk.allowed, false);
    assert.equal(milk.matchedRule?.pattern, "lacteos");
  });

  it("applies avoid-over-allow precedence", () => {
    const mixed = evaluateCategoryRules(
      {
        title: "Audio promocional gratis en despensa de supermercado",
        category: "Electrónica",
      },
      defaults,
    );
    assert.equal(mixed.allowed, false);
    assert.equal(mixed.matchedRule?.mode, "avoid");
  });

  it("falls back to allowing non-avoided items when all allowlist rules are disabled", () => {
    const noAllowRules: CategoryRule[] = defaults.map((r) =>
      r.mode === "allow" ? { ...r, enabled: false } : r,
    );
    const misc = evaluateCategoryRules(
      { title: "Silla Ergonómica de Oficina", category: "Muebles" },
      noAllowRules,
    );
    assert.equal(misc.allowed, true);

    const groceries = evaluateCategoryRules(
      { title: "Refresco 2L", category: "Bebidas" },
      noAllowRules,
    );
    assert.equal(groceries.allowed, false);
  });

  it("bypasses auto-dropping for manually pinned products unless explicitTest=true", () => {
    const bypassed = evaluateCategoryRules(
      { title: "Pan de Caja", category: "Panadería", isPinned: true },
      defaults,
    );
    assert.equal(bypassed.allowed, true);
    assert.match(bypassed.reason, /pinned/i);

    const explicit = evaluateCategoryRules(
      { title: "Pan de Caja", category: "Panadería", isPinned: true },
      defaults,
      { explicitTest: true },
    );
    assert.equal(explicit.allowed, false);
  });

  it("supports url_pattern wildcard rules and SQLite idempotent seed, CRUD, and reset", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mx-rules-test-"));
    const dbPath = path.join(tmpDir, "rules.sqlite");
    const db = await openTestSqlite(dbPath);
    try {
      configureSqlitePragmas(db);
      ensureMilestone2Schema(db);

      const firstSeed = ensureDefaultCategoryRulesSqlite(db);
      assert.equal(
        firstSeed,
        DEFAULT_ALLOWLIST_PATTERNS.length + DEFAULT_AVOIDLIST_PATTERNS.length,
      );

      // Idempotent second seed inserts 0 rows
      const secondSeed = ensureDefaultCategoryRulesSqlite(db);
      assert.equal(secondSeed, 0);

      // Create custom url_pattern avoid rule
      const created = createCategoryRuleSqlite(db, {
        mode: "avoid",
        matchType: "url_pattern",
        pattern: "*/licores/*",
      });
      assert.equal(created.enabled, true);

      const evalBlocked = evaluateCategoryRules(
        {
          title: "Botella edición especial",
          url: "https://www.chedraui.com.mx/licores/tequila-123/p",
        },
        listCategoryRulesSqlite(db),
      );
      assert.equal(evalBlocked.allowed, false);
      assert.equal(evalBlocked.matchedRuleId, created.id);

      // Toggle off
      const updated = updateCategoryRuleSqlite(db, created.id, { enabled: false });
      assert.equal(updated?.enabled, false);

      // Delete
      assert.equal(deleteCategoryRuleSqlite(db, created.id), true);
      assert.equal(deleteCategoryRuleSqlite(db, "non-existent"), false);

      // Reset defaults
      const reset = resetDefaultCategoryRulesSqlite(db);
      assert.equal(
        reset.length,
        DEFAULT_ALLOWLIST_PATTERNS.length + DEFAULT_AVOIDLIST_PATTERNS.length,
      );
    } finally {
      db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
