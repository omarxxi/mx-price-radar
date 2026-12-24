import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_ALLOWLIST_PATTERNS,
  DEFAULT_AVOIDLIST_PATTERNS,
  addCategoryRuleItem,
  buildDefaultCategoryRules,
  evaluateCategoryRules,
  removeCategoryRuleItem,
  toggleCategoryRuleItem,
} from "../lib/categoryRules.ts";

describe("apps/web categoryRules", () => {
  it("builds default electronics allowlist (20) and grocery avoid-list (16)", () => {
    const defaults = buildDefaultCategoryRules("2026-12-24T00:00:00.000Z");
    assert.equal(defaults.filter((r) => r.mode === "allow").length, 20);
    assert.equal(defaults.filter((r) => r.mode === "avoid").length, 16);
    assert.equal(
      defaults.length,
      DEFAULT_ALLOWLIST_PATTERNS.length + DEFAULT_AVOIDLIST_PATTERNS.length,
    );
  });

  it("supports rule add, toggle, remove, and dry-run evaluation with accent normalization", () => {
    let rules = buildDefaultCategoryRules("2026-12-24T00:00:00.000Z");

    assert.equal(
      evaluateCategoryRules({ title: "Audífonos Bluetooth", category: "Electrónica" }, rules)
        .allowed,
      true,
    );
    assert.equal(
      evaluateCategoryRules({ title: "Conchas Dulces", category: "Panadería" }, rules).allowed,
      false,
    );

    rules = addCategoryRuleItem(
      rules,
      { mode: "avoid", matchType: "keyword", pattern: "jugueteria" },
      "rule-toys",
      "2026-12-24T00:01:00.000Z",
    );
    assert.equal(
      evaluateCategoryRules({ title: "Set Lego", category: "Juguetería" }, rules).allowed,
      false,
    );

    rules = toggleCategoryRuleItem(rules, "rule-toys", false);
    const toysRule = rules.find((r) => r.id === "rule-toys");
    assert.equal(toysRule?.enabled, false);

    rules = removeCategoryRuleItem(rules, "rule-toys");
    assert.equal(
      rules.some((r) => r.id === "rule-toys"),
      false,
    );
  });
});
