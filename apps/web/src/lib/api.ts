import type {
  AlertChannel,
  AlertRuleItem,
  CategoryFilterDecision,
  CategoryRule,
  CategoryRuleMatchType,
  CategoryRuleMode,
  CategoryWatchItem,
  CheckNowResponse,
  DealFeedItem,
  DealSeverity,
  PriceHistoryPoint,
  RadarCategory,
  ScraperHealthResponse,
  TestAlertResponse,
  TrackedProductItem,
  WebStoreSlug,
} from "./types.ts";

const envMeta = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
export const API_BASE_URL = (envMeta?.["VITE_API_BASE_URL"] ?? "").replace(/\/+$/, "");

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { error?: string };
      if (errBody.error) message = errBody.error;
    } catch {
      // Keep HTTP status message
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export async function fetchProducts(): Promise<TrackedProductItem[]> {
  const data = await requestJson<{ products: TrackedProductItem[] }>("/api/products");
  return data.products;
}

export async function fetchDeals(limit = 50): Promise<DealFeedItem[]> {
  const data = await requestJson<{ deals: DealFeedItem[] }>(`/api/deals?limit=${limit}`);
  return data.deals;
}

export async function fetchProductHistory(productId: string): Promise<PriceHistoryPoint[]> {
  const data = await requestJson<{ history: PriceHistoryPoint[] }>(
    `/api/products/${encodeURIComponent(productId)}/history`,
  );
  return data.history;
}

export async function fetchAlertRules(): Promise<AlertRuleItem[]> {
  const data = await requestJson<{ alertRules: AlertRuleItem[] }>("/api/alert-rules");
  return data.alertRules;
}

export async function trackProductUrl(input: {
  url: string;
  targetPriceCentavos?: number;
  channels?: AlertChannel[];
}): Promise<{ product: TrackedProductItem; alertRuleId: string | null }> {
  return requestJson<{ product: TrackedProductItem; alertRuleId: string | null }>(
    "/api/products/track",
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
}

export async function createAlertRule(input: {
  productId: string | null;
  storeSlug: WebStoreSlug | null;
  name: string;
  targetPriceCentavos: number | null;
  minDropPercent?: number | null;
  channels: AlertChannel[];
}): Promise<{ id: string }> {
  return requestJson<{ id: string }>("/api/alert-rules", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function fetchScraperHealth(): Promise<ScraperHealthResponse> {
  return requestJson<ScraperHealthResponse>("/api/scraper/health");
}

export async function sendTestAlert(flag: DealSeverity): Promise<TestAlertResponse> {
  return requestJson<TestAlertResponse>("/api/alerts/test", {
    method: "POST",
    body: JSON.stringify({ flag }),
  });
}

export async function fetchCategoryWatches(): Promise<CategoryWatchItem[]> {
  const data = await requestJson<{ watches: CategoryWatchItem[] }>("/api/category-watches");
  return data.watches;
}

export async function createCategoryWatch(input: {
  storeSlug: WebStoreSlug;
  category: RadarCategory;
  label: string;
  url: string;
}): Promise<CategoryWatchItem> {
  const data = await requestJson<{ watch: CategoryWatchItem }>("/api/category-watches", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.watch;
}

export async function deleteCategoryWatch(id: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/category-watches/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function checkProductNow(productId: string): Promise<CheckNowResponse> {
  return requestJson<CheckNowResponse>(
    `/api/products/${encodeURIComponent(productId)}/check-now`,
    {
      method: "POST",
    },
  );
}

export async function fetchCategoryRules(): Promise<CategoryRule[]> {
  const data = await requestJson<{ rules: CategoryRule[] }>("/api/category-rules");
  return data.rules;
}

export async function createCategoryRule(input: {
  mode: CategoryRuleMode;
  matchType: CategoryRuleMatchType;
  pattern: string;
  enabled?: boolean;
}): Promise<CategoryRule> {
  const data = await requestJson<{ rule: CategoryRule }>("/api/category-rules", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return data.rule;
}

export async function updateCategoryRule(
  id: string,
  patch: {
    mode?: CategoryRuleMode;
    matchType?: CategoryRuleMatchType;
    pattern?: string;
    enabled?: boolean;
  },
): Promise<CategoryRule> {
  const data = await requestJson<{ rule: CategoryRule }>(
    `/api/category-rules/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch),
    },
  );
  return data.rule;
}

export async function deleteCategoryRule(id: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/category-rules/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function evaluateCategoryRulesApi(input: {
  title: string;
  category?: string | null;
  url?: string | null;
}): Promise<CategoryFilterDecision> {
  return requestJson<CategoryFilterDecision>("/api/category-rules/evaluate", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function resetCategoryRulesDefaults(): Promise<CategoryRule[]> {
  const data = await requestJson<{ ok: boolean; rules: CategoryRule[] }>(
    "/api/category-rules/reset-defaults",
    {
      method: "POST",
    },
  );
  return data.rules;
}

