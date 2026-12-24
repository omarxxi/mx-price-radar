import type {
  CategoryFilterDecision,
  CategoryRule,
  CategoryRuleMatchType,
  CategoryRuleMode,
} from "./types.ts";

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
  candidate: { title: string; category?: string | null; url?: string | null },
): boolean {
  const normalizedPattern = normalizeSpanishText(rule.pattern);
  if (!normalizedPattern) return false;

  if (rule.matchType === "category") {
    return matchesTokenBoundary(candidate.category ?? "", normalizedPattern);
  }

  if (rule.matchType === "url_pattern") {
    const normalizedUrl = normalizeSpanishText(candidate.url ?? "");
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

export function evaluateCategoryRules(
  candidate: { title: string; category?: string | null; url?: string | null; isPinned?: boolean },
  rules: ReadonlyArray<CategoryRule>,
  options?: { explicitTest?: boolean },
): CategoryFilterDecision {
  if (candidate.isPinned === true && options?.explicitTest !== true) {
    return {
      allowed: true,
      reason: "Bypassed category filter: manually pinned/tracked product",
    };
  }

  const enabledRules = rules.filter((r) => r.enabled);
  const avoidRules = enabledRules.filter((r) => r.mode === "avoid");
  const allowRules = enabledRules.filter((r) => r.mode === "allow");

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

export function addCategoryRuleItem(
  rules: ReadonlyArray<CategoryRule>,
  input: { mode: CategoryRuleMode; matchType: CategoryRuleMatchType; pattern: string },
  id: string = `local-rule-${Date.now()}`,
  nowIso: string = new Date().toISOString(),
): CategoryRule[] {
  const pattern = input.pattern.trim();
  if (!pattern) return [...rules];
  const created: CategoryRule = {
    id,
    mode: input.mode,
    matchType: input.matchType,
    pattern,
    enabled: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return [created, ...rules];
}

export function toggleCategoryRuleItem(
  rules: ReadonlyArray<CategoryRule>,
  id: string,
  enabled: boolean,
  nowIso: string = new Date().toISOString(),
): CategoryRule[] {
  return rules.map((rule) => (rule.id === id ? { ...rule, enabled, updatedAt: nowIso } : rule));
}

export function removeCategoryRuleItem(
  rules: ReadonlyArray<CategoryRule>,
  id: string,
): CategoryRule[] {
  return rules.filter((rule) => rule.id !== id);
}
