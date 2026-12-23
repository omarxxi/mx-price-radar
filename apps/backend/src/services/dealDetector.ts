export type DealFlag = "electronics_hot_deal" | "potential_glitch";

export interface HistoricalPriceEntry {
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  capturedAt: string;
}

export interface RecentAlertEntry {
  productId: string;
  detectedPriceCentavos: number;
  createdAt: string;
}

export interface DealDetectorOptions {
  /** Discount threshold vs 30-day average for Electronics Hot Deal. Default: 25 (%) */
  hotDealThresholdPercent?: number;
  /** Discount threshold vs historical average for Potential Glitch / Bugazo. Default: 50 (%) */
  glitchThresholdPercent?: number;
  /** Deduplication cooldown window in hours. Default: 12 */
  dedupWindowHours?: number;
  /** Whether to evaluate promo/card price when lower than list price. Default: true */
  includePromoPrice?: boolean;
}

export interface DealDetectionInput {
  productId: string;
  productTitle: string;
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  history: ReadonlyArray<HistoricalPriceEntry>;
  recentAlerts?: ReadonlyArray<RecentAlertEntry>;
  now?: Date;
}

export interface DealDetectionResult {
  isDeal: boolean;
  shouldAlert: boolean;
  suppressedByDedup: boolean;
  flag: DealFlag | null;
  label: string | null;
  effectivePriceCentavos: number;
  avg30dCentavos: number | null;
  avg90dCentavos: number | null;
  historicalAvgCentavos: number | null;
  allTimeLowCentavos: number | null;
  isAllTimeLow: boolean;
  dropVs30dPercent: number;
  dropVsHistoricalPercent: number;
  baselinePriceCentavos: number;
  dropPercent: number;
  summary: string | null;
}

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function getEffectiveCentavos(
  entry: { listPriceCentavos: number; promoPriceCentavos: number | null },
  includePromoPrice: boolean,
): number {
  if (
    includePromoPrice &&
    entry.promoPriceCentavos !== null &&
    entry.promoPriceCentavos > 0 &&
    entry.promoPriceCentavos < entry.listPriceCentavos
  ) {
    return entry.promoPriceCentavos;
  }
  return entry.listPriceCentavos;
}

function averageCentavos(values: ReadonlyArray<number>): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((acc, v) => acc + v, 0);
  return Math.round(total / values.length);
}

function computeDropPercent(baseline: number | null, current: number): number {
  if (baseline === null || baseline <= 0) {
    return 0;
  }
  const pct = ((baseline - current) / baseline) * 100;
  return Number(pct.toFixed(2));
}

function formatMXN(centavos: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

export class DealDetectorService {
  private readonly hotDealThresholdPercent: number;
  private readonly glitchThresholdPercent: number;
  private readonly dedupWindowHours: number;
  private readonly includePromoPrice: boolean;

  public constructor(options: DealDetectorOptions = {}) {
    this.hotDealThresholdPercent = options.hotDealThresholdPercent ?? 25;
    this.glitchThresholdPercent = options.glitchThresholdPercent ?? 50;
    this.dedupWindowHours = options.dedupWindowHours ?? 12;
    this.includePromoPrice = options.includePromoPrice ?? true;
  }

  public evaluate(input: DealDetectionInput): DealDetectionResult {
    const now = input.now ?? new Date();
    const nowMs = now.getTime();
    const effectivePriceCentavos = getEffectiveCentavos(
      {
        listPriceCentavos: input.listPriceCentavos,
        promoPriceCentavos: input.promoPriceCentavos,
      },
      this.includePromoPrice,
    );

    if (input.history.length === 0) {
      return {
        isDeal: false,
        shouldAlert: false,
        suppressedByDedup: false,
        flag: null,
        label: null,
        effectivePriceCentavos,
        avg30dCentavos: null,
        avg90dCentavos: null,
        historicalAvgCentavos: null,
        allTimeLowCentavos: null,
        isAllTimeLow: false,
        dropVs30dPercent: 0,
        dropVsHistoricalPercent: 0,
        baselinePriceCentavos: effectivePriceCentavos,
        dropPercent: 0,
        summary: null,
      };
    }

    const cutoff30d = nowMs - 30 * MS_PER_DAY;
    const cutoff90d = nowMs - 90 * MS_PER_DAY;

    const allPrices: number[] = [];
    const prices30d: number[] = [];
    const prices90d: number[] = [];

    for (const point of input.history) {
      const price = getEffectiveCentavos(point, this.includePromoPrice);
      if (price <= 0) continue;

      allPrices.push(price);
      const ts = Date.parse(point.capturedAt);
      if (Number.isFinite(ts)) {
        if (ts >= cutoff30d && ts <= nowMs) {
          prices30d.push(price);
        }
        if (ts >= cutoff90d && ts <= nowMs) {
          prices90d.push(price);
        }
      }
    }

    const historicalAvgCentavos = averageCentavos(allPrices);
    const avg30dCentavos = averageCentavos(prices30d);
    const avg90dCentavos = averageCentavos(prices90d);
    const allTimeLowCentavos = allPrices.length > 0 ? Math.min(...allPrices) : null;
    const isAllTimeLow =
      allTimeLowCentavos !== null && effectivePriceCentavos < allTimeLowCentavos;

    const dropVs30dPercent = computeDropPercent(avg30dCentavos, effectivePriceCentavos);
    const dropVsHistoricalPercent = computeDropPercent(
      historicalAvgCentavos,
      effectivePriceCentavos,
    );

    let flag: DealFlag | null = null;
    let label: string | null = null;
    let baselinePriceCentavos = historicalAvgCentavos ?? effectivePriceCentavos;
    let dropPercent = dropVsHistoricalPercent;

    if (dropVsHistoricalPercent >= this.glitchThresholdPercent) {
      flag = "potential_glitch";
      label = "Potential Glitch / Bugazo";
      baselinePriceCentavos = historicalAvgCentavos ?? effectivePriceCentavos;
      dropPercent = dropVsHistoricalPercent;
    } else if (dropVs30dPercent >= this.hotDealThresholdPercent) {
      flag = "electronics_hot_deal";
      label = "Electronics Hot Deal";
      baselinePriceCentavos = avg30dCentavos ?? effectivePriceCentavos;
      dropPercent = dropVs30dPercent;
    }

    const isDeal = flag !== null;
    const suppressedByDedup = isDeal
      ? this.isSuppressedByRecentAlert(
          input.productId,
          effectivePriceCentavos,
          input.recentAlerts ?? [],
          nowMs,
        )
      : false;

    const shouldAlert = isDeal && !suppressedByDedup;
    const summary =
      isDeal && label !== null
        ? `[${label}] ${input.productTitle}: ${formatMXN(effectivePriceCentavos)} (-${dropPercent}% vs promedio ${formatMXN(baselinePriceCentavos)})${
            isAllTimeLow ? " · Mínimo histórico" : ""
          }`
        : null;

    return {
      isDeal,
      shouldAlert,
      suppressedByDedup,
      flag,
      label,
      effectivePriceCentavos,
      avg30dCentavos,
      avg90dCentavos,
      historicalAvgCentavos,
      allTimeLowCentavos,
      isAllTimeLow,
      dropVs30dPercent,
      dropVsHistoricalPercent,
      baselinePriceCentavos,
      dropPercent,
      summary,
    };
  }

  /**
   * Suppresses duplicate alerts for the same product within the 12-hour window
   * UNLESS the newly detected price is strictly lower than the lowest price alerted
   * during that window.
   */
  private isSuppressedByRecentAlert(
    productId: string,
    effectivePriceCentavos: number,
    recentAlerts: ReadonlyArray<RecentAlertEntry>,
    nowMs: number,
  ): boolean {
    const windowCutoff = nowMs - this.dedupWindowHours * MS_PER_HOUR;

    const matchingRecent = recentAlerts.filter((alert) => {
      if (alert.productId !== productId) return false;
      const alertMs = Date.parse(alert.createdAt);
      return Number.isFinite(alertMs) && alertMs >= windowCutoff && alertMs <= nowMs;
    });

    if (matchingRecent.length === 0) {
      return false;
    }

    const lowestAlertedPrice = Math.min(
      ...matchingRecent.map((alert) => alert.detectedPriceCentavos),
    );

    // Allow re-alerting if price dropped even further
    return effectivePriceCentavos >= lowestAlertedPrice;
  }
}
