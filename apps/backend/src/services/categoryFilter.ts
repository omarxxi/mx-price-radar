import crypto from "node:crypto";
import { runInSqliteTransaction, type SqliteLikeDb } from "../db/pragmas.ts";

export type CategoryRuleMode = "allow" | "avoid";
export type CategoryRuleMatchType = "category" | "keyword" | "url_pattern";

export interface CategoryRule {
  id: string;
  mode: CategoryRuleMode;
  matchType: CategoryRuleMatchType;
  pattern: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCategoryRuleInput {
  mode: CategoryRuleMode;
  matchType: CategoryRuleMatchType;
  pattern: string;
  enabled?: boolean;
}

export interface UpdateCategoryRuleInput {
  mode?: CategoryRuleMode;
  matchType?: CategoryRuleMatchType;
  pattern?: string;
  enabled?: boolean;
}

export interface CategoryFilterInput {
  title: string;
  category?: string | null;
  url?: string | null;
  isPinned?: boolean;
}

export interface CategoryFilterDecision {
  allowed: boolean;
  matchedRuleId?: string;
  matchedRule?: CategoryRule;
  reason: string;
}

export const DEFAULT_ALLOWLIST_PATTERNS: ReadonlyArray<string> = [
  "electronica",
  "computo",
  "computacion",
  "laptops",
  "componentes",
  "audio",
  "audifonos",
  "bocinas",
  "celulares",
  "smartphones",
  "telefonia",
  "pantallas",
  "tv",
  "televisores",
  "monitores",
  "videojuegos",
  "consolas",
  "gaming",
  "tablets",
  "smartwatch",
];

export const DEFAULT_AVOIDLIST_PATTERNS: ReadonlyArray<string> = [
  "abarrotes",
  "alimentos",
  "comida",
  "panaderia",
  "pan",
  "lacteos",
  "frutas",
  "verduras",
  "carnes",
  "bebidas",
  "despensa",
  "supermercado",
  "farmacia",
  "limpieza",
  "mascotas",
  "higiene",
];

export function normalizeSpanishText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesTokenBoundary(haystack: string, pattern: string): boolean {
  const normalizedHaystack = normalizeSpanishText(haystack);
  const normalizedPattern = normalizeSpanishText(pattern);
  if (!normalizedHaystack || !normalizedPattern) {
    return false;
  }
  const regex = new RegExp(`(^|[^a-z0-9])${escapeRegExp(normalizedPattern)}($|[^a-z0-9])`, "i");
  return regex.test(normalizedHaystack);
}

function extractUrlSearchText(rawUrl: string | null | undefined): string {
  if (!rawUrl) return "";
  try {
    const parsed = new URL(rawUrl);
    return `${decodeURIComponent(parsed.pathname)} ${decodeURIComponent(parsed.search)}`;
  } catch {
    return rawUrl;
  }
}

export function buildDefaultCategoryRules(nowIso: string = new Date().toISOString()): CategoryRule[] {
  const allowRules: CategoryRule[] = DEFAULT_ALLOWLIST_PATTERNS.map((pattern) => ({
    id: `default-allow-${pattern}`,
    mode: "allow",
    matchType: "keyword",
    pattern,
    enabled: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  const avoidRules: CategoryRule[] = DEFAULT_AVOIDLIST_PATTERNS.map((pattern) => ({
    id: `default-avoid-${pattern}`,
    mode: "avoid",
    matchType: "keyword",
    pattern,
    enabled: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  return [...allowRules, ...avoidRules];
}

export function matchesCategoryRule(
  rule: CategoryRule,
  candidate: CategoryFilterInput,
): boolean {
  const normalizedPattern = normalizeSpanishText(rule.pattern);
  if (!normalizedPattern) return false;

  if (rule.matchType === "category") {
    return matchesTokenBoundary(candidate.category ?? "", normalizedPattern);
  }

  if (rule.matchType === "url_pattern") {
    const rawUrl = candidate.url ?? "";
    const normalizedUrl = normalizeSpanishText(rawUrl);
    if (!normalizedUrl) return false;
    if (normalizedPattern.includes("*")) {
      const wildcardRegex = new RegExp(
        normalizedPattern.split("*").map(escapeRegExp).join(".*"),
        "i",
      );
      return wildcardRegex.test(normalizedUrl);
    }
    return normalizedUrl.includes(normalizedPattern);
  }

  const combined = [
    candidate.category ?? "",
    candidate.title,
    extractUrlSearchText(candidate.url),
  ].join(" ");
  return matchesTokenBoundary(combined, normalizedPattern);
}

/**
 * Evaluates a candidate product against allowlist / avoid-list rules:
 * 1. Manually pinned/tracked products bypass auto-dropping unless explicitTest is true.
 * 2. Enabled avoid-list rules take precedence over allowlist rules.
 * 3. If >= 1 allowlist rule is enabled, candidate must match >= 1 allowlist rule.
 *    If 0 allowlist rules are enabled, anything not avoided passes.
 */
export function evaluateCategoryRules(
  candidate: CategoryFilterInput,
  rules: ReadonlyArray<CategoryRule>,
  options?: { explicitTest?: boolean },
): CategoryFilterDecision {
  if (candidate.isPinned === true && options?.explicitTest !== true) {
    return {
      allowed: true,
      reason: "Bypassed category filter: manually pinned/tracked product",
    };
  }

  const enabledRules = rules.filter((rule) => rule.enabled);
  const avoidRules = enabledRules.filter((rule) => rule.mode === "avoid");
  const allowRules = enabledRules.filter((rule) => rule.mode === "allow");

  for (const rule of avoidRules) {
    if (matchesCategoryRule(rule, candidate)) {
      return {
        allowed: false,
        matchedRuleId: rule.id,
        matchedRule: rule,
        reason: `Matched avoid rule (${rule.matchType}: "${rule.pattern}")`,
      };
    }
  }

  if (allowRules.length === 0) {
    return {
      allowed: true,
      reason: "Allowed: no avoid rule matched and no allowlist rules are enabled",
    };
  }

  for (const rule of allowRules) {
    if (matchesCategoryRule(rule, candidate)) {
      return {
        allowed: true,
        matchedRuleId: rule.id,
        matchedRule: rule,
        reason: `Matched allow rule (${rule.matchType}: "${rule.pattern}")`,
      };
    }
  }

  return {
    allowed: false,
    reason: "Dropped: did not match any enabled allowlist rule",
  };
}

interface CategoryRuleRow {
  id: string;
  mode: string;
  match_type: string;
  pattern: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

function mapCategoryRuleRow(row: CategoryRuleRow): CategoryRule {
  return {
    id: row.id,
    mode: row.mode === "avoid" ? "avoid" : "allow",
    matchType:
      row.match_type === "category" || row.match_type === "url_pattern"
        ? row.match_type
        : "keyword",
    pattern: row.pattern,
    enabled: row.enabled !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Idempotently seeds the default electronics/grocery category rules ONLY when
 * the category_rules table is currently empty.
 */
export function ensureDefaultCategoryRulesSqlite(
  db: SqliteLikeDb,
  nowIso: string = new Date().toISOString(),
): number {
  const countRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM category_rules")
    .get() as { cnt?: number } | undefined | null;
  if (Number(countRow?.cnt ?? 0) > 0) {
    return 0;
  }

  return runInSqliteTransaction(db, () => {
    const defaults = buildDefaultCategoryRules(nowIso);
    const insertStmt = db.prepare(
      `INSERT OR IGNORE INTO category_rules (id, mode, match_type, pattern, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const rule of defaults) {
      insertStmt.run(
        rule.id,
        rule.mode,
        rule.matchType,
        rule.pattern,
        rule.enabled ? 1 : 0,
        rule.createdAt,
        rule.updatedAt,
      );
    }
    return defaults.length;
  });
}

export function listCategoryRulesSqlite(db: SqliteLikeDb): CategoryRule[] {
  const rows = db
    .prepare(
      "SELECT id, mode, match_type, pattern, enabled, created_at, updated_at FROM category_rules ORDER BY mode ASC, pattern ASC",
    )
    .all() as CategoryRuleRow[];
  return rows.map(mapCategoryRuleRow);
}

export function getCategoryRuleByIdSqlite(db: SqliteLikeDb, id: string): CategoryRule | null {
  const row = db
    .prepare(
      "SELECT id, mode, match_type, pattern, enabled, created_at, updated_at FROM category_rules WHERE id = ?",
    )
    .get(id) as CategoryRuleRow | undefined | null;
  return row ? mapCategoryRuleRow(row) : null;
}

export function createCategoryRuleSqlite(
  db: SqliteLikeDb,
  input: CreateCategoryRuleInput,
  nowIso: string = new Date().toISOString(),
): CategoryRule {
  const pattern = input.pattern.trim();
  if (!pattern) {
    throw new Error("Category rule pattern must not be empty");
  }
  const id = crypto.randomUUID();
  const enabled = input.enabled ?? true;
  db.prepare(
    `INSERT INTO category_rules (id, mode, match_type, pattern, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, input.mode, input.matchType, pattern, enabled ? 1 : 0, nowIso, nowIso);

  return {
    id,
    mode: input.mode,
    matchType: input.matchType,
    pattern,
    enabled,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function updateCategoryRuleSqlite(
  db: SqliteLikeDb,
  id: string,
  patch: UpdateCategoryRuleInput,
  nowIso: string = new Date().toISOString(),
): CategoryRule | null {
  const existing = getCategoryRuleByIdSqlite(db, id);
  if (!existing) {
    return null;
  }

  const nextMode = patch.mode ?? existing.mode;
  const nextMatchType = patch.matchType ?? existing.matchType;
  const nextPattern = patch.pattern !== undefined ? patch.pattern.trim() : existing.pattern;
  if (!nextPattern) {
    throw new Error("Category rule pattern must not be empty");
  }
  const nextEnabled = patch.enabled ?? existing.enabled;

  db.prepare(
    `UPDATE category_rules
     SET mode = ?, match_type = ?, pattern = ?, enabled = ?, updated_at = ?
     WHERE id = ?`,
  ).run(nextMode, nextMatchType, nextPattern, nextEnabled ? 1 : 0, nowIso, id);

  return {
    id: existing.id,
    mode: nextMode,
    matchType: nextMatchType,
    pattern: nextPattern,
    enabled: nextEnabled,
    createdAt: existing.createdAt,
    updatedAt: nowIso,
  };
}

export function deleteCategoryRuleSqlite(db: SqliteLikeDb, id: string): boolean {
  const existing = getCategoryRuleByIdSqlite(db, id);
  if (!existing) {
    return false;
  }
  db.prepare("DELETE FROM category_rules WHERE id = ?").run(id);
  return true;
}

export function resetDefaultCategoryRulesSqlite(
  db: SqliteLikeDb,
  nowIso: string = new Date().toISOString(),
): CategoryRule[] {
  return runInSqliteTransaction(db, () => {
    db.exec("DELETE FROM category_rules;");
    const defaults = buildDefaultCategoryRules(nowIso);
    const insertStmt = db.prepare(
      `INSERT INTO category_rules (id, mode, match_type, pattern, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const rule of defaults) {
      insertStmt.run(
        rule.id,
        rule.mode,
        rule.matchType,
        rule.pattern,
        rule.enabled ? 1 : 0,
        rule.createdAt,
        rule.updatedAt,
      );
    }
    return defaults;
  });
}
