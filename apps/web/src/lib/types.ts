export type WebStoreSlug =
  | "liverpool"
  | "palacio-de-hierro"
  | "elektra"
  | "chedraui"
  | "amazon-mx"
  | "mercadolibre-mx"
  | "cyberpuerta"
  | "ddtech"
  | "walmart-mx"
  | "coppel"
  | "sanborns"
  | "sears-mx"
  | "generic";

export type RadarCategory =
  | "Pantallas"
  | "Consolas"
  | "Laptops"
  | "Celulares"
  | "Audio"
  | "Otros";

export type AlertChannel = "telegram" | "whatsapp" | "browser";

export type StockStatus =
  | "in_stock"
  | "low_stock"
  | "out_of_stock"
  | "preorder"
  | "unknown";

export type DealSeverity = "electronics_hot_deal" | "potential_glitch";

export interface BranchPickup {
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

export interface PriceHistoryPoint {
  id: string;
  productId: string;
  currency: string;
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  promoLabel: string | null;
  stockStatus: StockStatus;
  branchPickup: BranchPickup | null;
  capturedAt: string;
}

export interface LatestPriceSnapshot {
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  promoLabel: string | null;
  stockStatus: StockStatus;
  branchPickup: BranchPickup | null;
  capturedAt: string;
}

export interface TrackedProductItem {
  id: string;
  storeSlug: WebStoreSlug;
  externalSku: string;
  url: string;
  title: string;
  brand: string | null;
  category: string | null;
  imageUrl: string | null;
  currency: string;
  priority: "high" | "standard";
  isActive: boolean;
  isPinned?: boolean;
  lastCheckedAt?: string | null;
  lastPriceChangeAt?: string | null;
  lastSeenUnchangedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  latestPrice: LatestPriceSnapshot | null;
}

export interface DealFeedItem {
  id: string;
  productId: string;
  pricePointId: string;
  severity: DealSeverity;
  baselinePriceCentavos: number;
  detectedPriceCentavos: number;
  dropPercent: number;
  summary: string;
  notifiedChannels: string[];
  createdAt: string;
  productTitle: string;
  productUrl: string;
  storeSlug: WebStoreSlug;
  storeName: string;
  category: string | null;
  imageUrl: string | null;
  promoLabel: string | null;
  stockStatus: StockStatus;
  branchPickup: BranchPickup | null;
  badge: string;
  formattedNewPrice: string;
}

export interface AlertRuleItem {
  id: string;
  productId: string | null;
  storeSlug: WebStoreSlug | null;
  name: string;
  targetPriceCentavos: number | null;
  minDropPercent: number | null;
  includePromoPrice: boolean;
  requireInStock: boolean;
  requireBranchPickup: boolean;
  channels: AlertChannel[];
  cooldownMinutes: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ScraperAdapterHealth {
  slug: WebStoreSlug;
  displayName: string;
  trackedCount: number;
  snapshotCount: number;
  lastScrapeAt: string | null;
  status: "healthy" | "idle";
}

export interface CdmxWindowDescriptor {
  id: "midnight" | "early_morning" | "daytime";
  label: string;
  timeRange: string;
  crons: string[];
  tier: "high" | "standard" | "all";
  jitterRange: string;
}

export interface CdmxScheduleSummary {
  timezone: "America/Mexico_City";
  noOverlap: true;
  currentCdmxTime: string;
  activeWindow: "midnight" | "early_morning" | "daytime" | "quiet_hours";
  nextRun: {
    windowId: "midnight" | "early_morning" | "daytime";
    windowLabel: string;
    cronExpression: string;
    tier: "high" | "standard" | "all";
    scheduledAtCdmx: string;
    scheduledAtIso: string;
    inMinutes: number;
  };
  windows: CdmxWindowDescriptor[];
}

export interface CheckNowResponse {
  ok: boolean;
  status: "success" | "blocked" | "error";
  productId: string;
  adapter: string;
  adapterName: string;
  method: string;
  httpStatus: number | null;
  usedPlaywright: boolean;
  blocked: boolean;
  durationMs: number;
  error?: string;
}

export interface ScraperHealthResponse {
  status: string;
  checkedAt: string;
  lastScrapeAt: string | null;
  totalTrackedProducts: number;
  totalSnapshots: number;
  highPriorityCron: string;
  standardPriorityCron: string;
  schedule?: CdmxScheduleSummary;
  channels: {
    telegramConfigured: boolean;
    whatsappConfigured: boolean;
    whatsappProvider: "cloud_api" | "callmebot";
    browserPollingEndpoint: string;
  };
  adapters: ScraperAdapterHealth[];
}

export interface CategoryWatchItem {
  id: string;
  storeSlug: WebStoreSlug;
  category: RadarCategory;
  label: string;
  url: string;
  isActive: boolean;
  lastScrapedAt: string | null;
  createdAt: string;
}

export interface ChannelDeliveryResult {
  channel: "telegram" | "whatsapp";
  sent: boolean;
  method?: string;
  statusCode?: number;
  error?: string;
}

export interface TestAlertResponse {
  ok: boolean;
  alert?: {
    flag: DealSeverity;
    productTitle: string;
    storeName: string;
    newPriceCentavos: number;
    discountPercent: number;
  };
  delivery?: {
    telegram: ChannelDeliveryResult;
    whatsapp: ChannelDeliveryResult;
    deliveredChannels: Array<"telegram" | "whatsapp">;
  };
  error?: string;
}

export interface DealFilters {
  store: "all" | "liverpool" | "palacio-de-hierro" | "elektra" | "chedraui";
  category: "all" | RadarCategory;
  minDiscount: number;
  severity: "all" | DealSeverity;
  query: string;
}

export interface TimelineChartPoint {
  dateLabel: string;
  capturedAt: string;
  listPriceMxn: number;
  promoPriceMxn: number | null;
  effectivePriceMxn: number;
  effectiveCentavos: number;
  stockStatus: StockStatus;
  branchPickup: BranchPickup | null;
}

export interface TimelineAnalysis {
  points: TimelineChartPoint[];
  currentCentavos: number;
  avg30dCentavos: number;
  allTimeLowCentavos: number;
  allTimeLowPoint: TimelineChartPoint | null;
  maxCentavos: number;
}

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

export interface CategoryFilterDecision {
  allowed: boolean;
  matchedRuleId?: string;
  matchedRule?: CategoryRule;
  reason: string;
}

