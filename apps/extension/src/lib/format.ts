export type ExtensionStoreSlug =
  | "elektra"
  | "chedraui"
  | "liverpool"
  | "palacio-de-hierro";

export type ExtensionStockStatus =
  | "in_stock"
  | "low_stock"
  | "out_of_stock"
  | "preorder"
  | "unknown";

export type ExtensionAlertChannel = "telegram" | "whatsapp" | "browser";

export interface BranchPickupInfo {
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

export interface ExtractedPageProduct {
  storeSlug: ExtensionStoreSlug;
  externalSku: string;
  url: string;
  title: string;
  brand: string | null;
  category: string | null;
  imageUrl: string | null;
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  promoLabel: string | null;
  stockStatus: ExtensionStockStatus;
  branchPickup: BranchPickupInfo | null;
  capturedAt: string;
}

export interface PriceHistoryPoint {
  id: string;
  productId: string;
  currency: string;
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  promoLabel: string | null;
  stockStatus: string;
  branchPickup: BranchPickupInfo | null;
  capturedAt: string;
}

export interface DealSummaryItem {
  id: string;
  productId: string;
  severity: string;
  baselinePriceCentavos: number;
  detectedPriceCentavos: number;
  dropPercent: number;
  summary: string;
  createdAt: string;
  productTitle?: string;
  productUrl?: string;
  storeSlug?: string;
  storeName?: string;
  imageUrl?: string | null;
  badge?: string;
  formattedNewPrice?: string;
}

export interface IngestProductResponse {
  ok: boolean;
  productId?: string;
  pricePointId?: string;
  dealEventId?: string | null;
  history: PriceHistoryPoint[];
  error?: string;
}

export interface CreateAlertRulePayload {
  productId: string | null;
  storeSlug: ExtensionStoreSlug;
  name: string;
  targetPriceCentavos: number;
  minDropPercent?: number | null;
  includePromoPrice?: boolean;
  requireInStock?: boolean;
  channels: ExtensionAlertChannel[];
}

export interface CreateAlertRuleResponse {
  ok: boolean;
  id?: string;
  error?: string;
}

export interface PopupSummaryResponse {
  ok: boolean;
  online: boolean;
  activeTrackedCount: number;
  deals: DealSummaryItem[];
  webDashboardUrl: string;
  error?: string;
}

const STORE_LABELS: Record<ExtensionStoreSlug, string> = {
  elektra: "Elektra México",
  chedraui: "Chedraui México",
  liverpool: "Liverpool México",
  "palacio-de-hierro": "El Palacio de Hierro",
};

export function getStoreDisplayName(slug: ExtensionStoreSlug): string {
  return STORE_LABELS[slug] ?? slug;
}

export function formatCentavosMXN(centavos: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

export function parsePriceToCentavos(raw: unknown): number | null {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw * 100);
  }
  if (typeof raw !== "string") return null;

  const cleaned = raw
    .replace(/MXN|MN|USD|\$/gi, "")
    .replace(/\s+/g, "")
    .trim();
  if (!cleaned) return null;

  const normalized = cleaned.replace(/,/g, "");
  const match = normalized.match(/\d+(?:\.\d{1,2})?/);
  if (!match) return null;

  const parsed = Number.parseFloat(match[0]);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

export function getEffectivePriceCentavos(point: {
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
}): number {
  if (
    point.promoPriceCentavos !== null &&
    point.promoPriceCentavos > 0 &&
    point.promoPriceCentavos < point.listPriceCentavos
  ) {
    return point.promoPriceCentavos;
  }
  return point.listPriceCentavos;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("es-MX", { month: "short", day: "numeric" });
}
