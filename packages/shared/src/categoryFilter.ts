import type {
  CategoryFilterDecision,
  CategoryFilterInput,
  CategoryRule,
} from "./types.js";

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

/**
 * Normalizes Spanish text for case- and diacritic-insensitive rule matching
 * (e.g., "Electrónica" -> "electronica", "Panadería" -> "panaderia").
 */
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
