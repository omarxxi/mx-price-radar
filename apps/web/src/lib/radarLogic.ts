import type {
  BranchPickup,
  DealFeedItem,
  DealFilters,
  PriceHistoryPoint,
  RadarCategory,
  TimelineAnalysis,
  TimelineChartPoint,
  WebStoreSlug,
} from "./types.ts";

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export const STORE_DISPLAY_NAMES: Record<WebStoreSlug, string> = {
  liverpool: "Liverpool",
  "palacio-de-hierro": "Palacio de Hierro",
  elektra: "Elektra",
  chedraui: "Chedraui",
  "amazon-mx": "Amazon MX",
  "mercadolibre-mx": "Mercado Libre",
  cyberpuerta: "Cyberpuerta",
  ddtech: "DDTech",
  "walmart-mx": "Walmart MX",
  coppel: "Coppel",
  sanborns: "Sanborns",
  "sears-mx": "Sears MX",
  generic: "Tienda MX",
};

const URL_DOMAIN_MAP: ReadonlyArray<readonly [string, WebStoreSlug]> = [
  ["liverpool.com.mx", "liverpool"],
  ["liverpool.mx", "liverpool"],
  ["elpalaciodehierro.com", "palacio-de-hierro"],
  ["elektra.mx", "elektra"],
  ["chedraui.com.mx", "chedraui"],
  ["amazon.com.mx", "amazon-mx"],
  ["mercadolibre.com.mx", "mercadolibre-mx"],
  ["cyberpuerta.mx", "cyberpuerta"],
  ["ddtech.mx", "ddtech"],
  ["walmart.com.mx", "walmart-mx"],
  ["coppel.com", "coppel"],
  ["sanborns.com.mx", "sanborns"],
  ["sears.com.mx", "sears-mx"],
];

export function formatCentavosMXN(centavos: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

export function formatShortDateMX(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("es-MX", {
    month: "short",
    day: "numeric",
  });
}

export function formatRelativeTimeMX(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "Sin registros";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Fecha inválida";

  const diffMs = Math.max(0, now.getTime() - ts);
  const diffMin = Math.floor(diffMs / MS_PER_MINUTE);
  if (diffMin < 1) return "Hace unos segundos";
  if (diffMin < 60) return `Hace ${diffMin} min`;

  const diffHours = Math.floor(diffMs / MS_PER_HOUR);
  if (diffHours < 24) return `Hace ${diffHours} h`;

  const diffDays = Math.floor(diffMs / MS_PER_DAY);
  return `Hace ${diffDays} día${diffDays === 1 ? "" : "s"}`;
}

export function detectStoreFromUrl(rawUrl: string): WebStoreSlug | null {
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    for (const [domain, slug] of URL_DOMAIN_MAP) {
      if (host === domain || host.endsWith(`.${domain}`)) {
        return slug;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeHttpsUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function getStoreLabel(slug: WebStoreSlug): string {
  return STORE_DISPLAY_NAMES[slug] ?? slug;
}

export function normalizeRadarCategory(
  rawCategory: string | null | undefined,
  title: string,
): RadarCategory {
  const text = `${rawCategory ?? ""} ${title}`.toLowerCase();

  if (
    text.includes("consola") ||
    text.includes("videojuego") ||
    text.includes("playstation") ||
    text.includes("ps5") ||
    text.includes("xbox") ||
    text.includes("nintendo") ||
    text.includes("switch")
  ) {
    return "Consolas";
  }

  if (
    text.includes("pantalla") ||
    text.includes("televisor") ||
    text.includes("smart tv") ||
    text.includes("oled") ||
    text.includes("qled") ||
    /\btv\b/.test(text)
  ) {
    return "Pantallas";
  }

  if (
    text.includes("laptop") ||
    text.includes("macbook") ||
    text.includes("notebook") ||
    text.includes("portátil") ||
    text.includes("portatil") ||
    text.includes("ultrabook")
  ) {
    return "Laptops";
  }

  if (
    text.includes("celular") ||
    text.includes("smartphone") ||
    text.includes("iphone") ||
    text.includes("galaxy s") ||
    text.includes("pixel ") ||
    text.includes("xiaomi") ||
    text.includes("telefonía")
  ) {
    return "Celulares";
  }

  if (
    text.includes("audio") ||
    text.includes("audífono") ||
    text.includes("audifono") ||
    text.includes("headphone") ||
    text.includes("airpods") ||
    text.includes("bose") ||
    text.includes("bocina") ||
    text.includes("soundbar") ||
    text.includes("barra de sonido")
  ) {
    return "Audio";
  }

  return "Otros";
}

export function formatPickupLocation(pickup: BranchPickup | null | undefined): string {
  if (!pickup) return "Envío a domicilio";
  const parts: string[] = [];
  if (pickup.branchName) parts.push(pickup.branchName);
  if (pickup.postalCode) parts.push(`C.P. ${pickup.postalCode}`);
  if (pickup.city && !parts.some((p) => p.toLowerCase().includes(pickup.city?.toLowerCase() ?? ""))) {
    parts.push(pickup.city);
  }
  if (pickup.availabilityText) {
    parts.push(pickup.availabilityText);
  } else if (pickup.estimatedPickup) {
    parts.push(pickup.estimatedPickup);
  } else if (pickup.available) {
    parts.push("Recoge en tienda");
  } else {
    parts.push("Solo envío");
  }
  return parts.join(" · ");
}

export function getEffectiveCentavos(point: {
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

export function filterDeals(
  deals: ReadonlyArray<DealFeedItem>,
  filters: DealFilters,
): DealFeedItem[] {
  const query = filters.query.trim().toLowerCase();

  return deals.filter((deal) => {
    if (filters.store !== "all" && deal.storeSlug !== filters.store) {
      return false;
    }

    if (filters.category !== "all") {
      const cat = normalizeRadarCategory(deal.category, deal.productTitle);
      if (cat !== filters.category) {
        return false;
      }
    }

    if (filters.minDiscount > 0 && deal.dropPercent < filters.minDiscount) {
      return false;
    }

    if (filters.severity !== "all" && deal.severity !== filters.severity) {
      return false;
    }

    if (query.length > 0) {
      const haystack = `${deal.productTitle} ${deal.storeName} ${deal.category ?? ""} ${deal.summary}`.toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }

    return true;
  });
}

export function buildTimelineAnalysis(
  history: ReadonlyArray<PriceHistoryPoint>,
  rangeDays: 30 | 90 | "all",
  now: Date = new Date(),
): TimelineAnalysis {
  const nowMs = now.getTime();
  const sorted = [...history]
    .filter((pt) => !Number.isNaN(Date.parse(pt.capturedAt)))
    .sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt));

  if (sorted.length === 0) {
    return {
      points: [],
      currentCentavos: 0,
      avg30dCentavos: 0,
      allTimeLowCentavos: 0,
      allTimeLowPoint: null,
      maxCentavos: 0,
    };
  }

  const allMapped: TimelineChartPoint[] = sorted.map((pt) => {
    const effectiveCentavos = getEffectiveCentavos(pt);
    return {
      dateLabel: formatShortDateMX(pt.capturedAt),
      capturedAt: pt.capturedAt,
      listPriceMxn: Number((pt.listPriceCentavos / 100).toFixed(2)),
      promoPriceMxn:
        pt.promoPriceCentavos !== null
          ? Number((pt.promoPriceCentavos / 100).toFixed(2))
          : null,
      effectivePriceMxn: Number((effectiveCentavos / 100).toFixed(2)),
      effectiveCentavos,
      stockStatus: pt.stockStatus,
      branchPickup: pt.branchPickup,
    };
  });

  // Compute global all-time low and 30d avg across full history
  let allTimeLowPoint: TimelineChartPoint | null = allMapped[0] ?? null;
  let maxCentavos = allMapped[0]?.effectiveCentavos ?? 0;
  for (const pt of allMapped) {
    if (allTimeLowPoint === null || pt.effectiveCentavos < allTimeLowPoint.effectiveCentavos) {
      allTimeLowPoint = pt;
    }
    if (pt.effectiveCentavos > maxCentavos) {
      maxCentavos = pt.effectiveCentavos;
    }
  }

  const cutoff30d = nowMs - 30 * MS_PER_DAY;
  const recent30d = allMapped.filter((pt) => Date.parse(pt.capturedAt) >= cutoff30d);
  const avgSource = recent30d.length > 0 ? recent30d : allMapped;
  const avg30dCentavos = Math.round(
    avgSource.reduce((acc, pt) => acc + pt.effectiveCentavos, 0) / avgSource.length,
  );

  const visiblePoints =
    rangeDays === "all"
      ? allMapped
      : allMapped.filter((pt) => Date.parse(pt.capturedAt) >= nowMs - rangeDays * MS_PER_DAY);

  const finalPoints = visiblePoints.length > 0 ? visiblePoints : allMapped;
  const currentCentavos =
    allMapped[allMapped.length - 1]?.effectiveCentavos ?? 0;

  return {
    points: finalPoints,
    currentCentavos,
    avg30dCentavos,
    allTimeLowCentavos: allTimeLowPoint?.effectiveCentavos ?? 0,
    allTimeLowPoint,
    maxCentavos,
  };
}
