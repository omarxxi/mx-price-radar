export type ScraperStoreSlug =
  | "amazon-mx"
  | "mercadolibre-mx"
  | "liverpool"
  | "elektra"
  | "chedraui"
  | "palacio-de-hierro"
  | "coppel"
  | "walmart-mx"
  | "cyberpuerta"
  | "ddtech"
  | "sanborns"
  | "sears-mx"
  | "generic";

export type ScraperStockStatus =
  | "in_stock"
  | "low_stock"
  | "out_of_stock"
  | "preorder"
  | "unknown";

export interface BranchPickupMetadata {
  available: boolean;
  branchId?: string;
  branchName?: string;
  postalCode?: string;
  city?: string;
  state?: string;
  estimatedPickup?: string;
  availabilityText?: string;
  stockCount?: number;
}

export interface WeeklyCreditInfo {
  weeklyPriceCentavos: number;
  weeks?: number;
  label: string;
}

export type ExtractionMethod =
  | "vtex_json"
  | "next_data"
  | "json_ld"
  | "dom_fallback"
  | "opengraph"
  | "playwright_fallback";

export interface ExtractionMeta {
  method: ExtractionMethod;
  httpStatus: number | null;
  usedPlaywright: boolean;
  blocked: boolean;
}

/**
 * Normalized product extraction result across all Mexican store adapters.
 * All monetary amounts are strictly integer centavos in MXN.
 */
export interface ScrapedProduct {
  storeSlug: ScraperStoreSlug;
  externalSku: string;
  url: string;
  title: string;
  brand: string | null;
  category: string | null;
  imageUrl: string | null;
  currency: "MXN";
  /** Regular / list price in integer centavos */
  listPriceCentavos: number;
  /** Discounted / cash / card promo price in integer centavos (null if no discount) */
  promoPriceCentavos: number | null;
  promoLabel: string | null;
  /** Optional weekly credit pricing (e.g., Crédito Elektra) */
  weeklyCredit?: WeeklyCreditInfo | null;
  /** Seller name (e.g., "Elektra" vs third-party marketplace seller) */
  sellerName?: string | null;
  isMarketplace?: boolean;
  stockStatus: ScraperStockStatus;
  branchPickup: BranchPickupMetadata | null;
  capturedAt: string;
  extractionMeta?: ExtractionMeta;
}

export interface HttpResponse {
  status: number;
  url: string;
  body: string;
  headers: Record<string, string>;
}

export interface HttpFetcher {
  fetch(url: string, headers?: Record<string, string>): Promise<HttpResponse>;
}

export interface BrowserRenderResult {
  html: string;
  status: number | null;
}

export interface BrowserRenderer {
  renderHtml(url: string, headers?: Record<string, string>): Promise<string>;
  renderWithStatus?(url: string, headers?: Record<string, string>): Promise<BrowserRenderResult>;
}

export interface ScraperContext {
  http: HttpFetcher;
  browser?: BrowserRenderer;
}

/**
 * Base modular StoreAdapter interface for Mexican retailers.
 */
export interface StoreAdapter {
  readonly slug: ScraperStoreSlug;
  readonly displayName: string;
  canHandle(url: string): boolean;
  extractProduct(url: string): Promise<ScrapedProduct>;
  searchCategoryDeals(categoryUrl: string): Promise<ScrapedProduct[]>;
}
