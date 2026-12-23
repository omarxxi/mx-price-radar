import type { DealSeverity, PricePoint } from "./types.js";

export interface AnomalyCalculationOptions {
  /** Whether to evaluate promo/card price when lower than list price. Default: true */
  includePromoPrice?: boolean;
  /** Minimum percentage drop from baseline to flag as a minor drop. Default: 10 */
  minorDropThresholdPercent?: number;
  /** Minimum percentage drop from baseline to flag as a notable deal. Default: 22 */
  notableDealThresholdPercent?: number;
  /** Minimum percentage drop from baseline to flag as a potential price error. Default: 45 */
  priceErrorThresholdPercent?: number;
  /** Minimum negative z-score magnitude to elevate a drop to price error candidate. Default: 2.5 */
  priceErrorZScoreThreshold?: number;
}

export interface DiscountAnomalyResult {
  isAnomaly: boolean;
  severity: DealSeverity | null;
  effectivePriceCentavos: number;
  baselineMeanCentavos: number;
  baselineMedianCentavos: number;
  historicalMinCentavos: number;
  dropPercent: number;
  savingsCentavos: number;
  zScore: number | null;
  isHistoricalLow: boolean;
  usedPromoPrice: boolean;
}

export function pesosToCentavos(pesos: number): number {
  if (!Number.isFinite(pesos) || pesos < 0) {
    throw new RangeError(`Invalid MXN peso amount: ${pesos}`);
  }
  return Math.round(pesos * 100);
}

export function formatCentavosMXN(centavos: number): string {
  const pesos = centavos / 100;
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(pesos);
}

export function getEffectivePriceCentavos(
  point: Pick<PricePoint, "listPriceCentavos" | "promoPriceCentavos">,
  includePromoPrice = true,
): { priceCentavos: number; usedPromoPrice: boolean } {
  if (
    includePromoPrice &&
    point.promoPriceCentavos !== null &&
    point.promoPriceCentavos < point.listPriceCentavos
  ) {
    return {
      priceCentavos: point.promoPriceCentavos,
      usedPromoPrice: true,
    };
  }

  return {
    priceCentavos: point.listPriceCentavos,
    usedPromoPrice: false,
  };
}

function computeMedian(sortedValues: ReadonlyArray<number>): number {
  const count = sortedValues.length;
  if (count === 0) {
    return 0;
  }
  const mid = Math.floor(count / 2);
  if (count % 2 === 1) {
    return sortedValues[mid] ?? 0;
  }
  const left = sortedValues[mid - 1] ?? 0;
  const right = sortedValues[mid] ?? 0;
  return Math.round((left + right) / 2);
}

export function calculateDiscountAnomaly(
  current: Pick<PricePoint, "listPriceCentavos" | "promoPriceCentavos">,
  history: ReadonlyArray<Pick<PricePoint, "listPriceCentavos" | "promoPriceCentavos">>,
  options: AnomalyCalculationOptions = {},
): DiscountAnomalyResult {
  const {
    includePromoPrice = true,
    minorDropThresholdPercent = 10,
    notableDealThresholdPercent = 22,
    priceErrorThresholdPercent = 45,
    priceErrorZScoreThreshold = 2.5,
  } = options;

  const { priceCentavos: effectivePriceCentavos, usedPromoPrice } =
    getEffectivePriceCentavos(current, includePromoPrice);

  if (history.length === 0) {
    return {
      isAnomaly: false,
      severity: null,
      effectivePriceCentavos,
      baselineMeanCentavos: effectivePriceCentavos,
      baselineMedianCentavos: effectivePriceCentavos,
      historicalMinCentavos: effectivePriceCentavos,
      dropPercent: 0,
      savingsCentavos: 0,
      zScore: null,
      isHistoricalLow: false,
      usedPromoPrice,
    };
  }

  const historicalPrices = history.map(
    (entry) => getEffectivePriceCentavos(entry, includePromoPrice).priceCentavos,
  );
  const sorted = [...historicalPrices].sort((a, b) => a - b);

  const sum = historicalPrices.reduce((acc, value) => acc + value, 0);
  const meanFloat = sum / historicalPrices.length;
  const baselineMeanCentavos = Math.round(meanFloat);
  const baselineMedianCentavos = computeMedian(sorted);
  const historicalMinCentavos = sorted[0] ?? effectivePriceCentavos;

  const variance =
    historicalPrices.reduce((acc, value) => acc + (value - meanFloat) ** 2, 0) /
    historicalPrices.length;
  const stdDev = Math.sqrt(variance);
  const zScore =
    stdDev > 0 ? Number(((effectivePriceCentavos - meanFloat) / stdDev).toFixed(2)) : null;

  const baselineReference = baselineMedianCentavos > 0 ? baselineMedianCentavos : baselineMeanCentavos;
  const savingsCentavos = Math.max(0, baselineReference - effectivePriceCentavos);
  const dropPercent =
    baselineReference > 0
      ? Number((((baselineReference - effectivePriceCentavos) / baselineReference) * 100).toFixed(2))
      : 0;

  const isHistoricalLow = effectivePriceCentavos < historicalMinCentavos;

  let severity: DealSeverity | null = null;
  if (
    dropPercent >= priceErrorThresholdPercent ||
    (dropPercent >= notableDealThresholdPercent &&
      zScore !== null &&
      zScore <= -priceErrorZScoreThreshold)
  ) {
    severity = "price_error_candidate";
  } else if (isHistoricalLow && dropPercent >= minorDropThresholdPercent) {
    severity = "historical_low";
  } else if (dropPercent >= notableDealThresholdPercent) {
    severity = "notable_deal";
  } else if (dropPercent >= minorDropThresholdPercent) {
    severity = "minor_drop";
  }

  return {
    isAnomaly: severity !== null,
    severity,
    effectivePriceCentavos,
    baselineMeanCentavos,
    baselineMedianCentavos,
    historicalMinCentavos,
    dropPercent,
    savingsCentavos,
    zScore,
    isHistoricalLow,
    usedPromoPrice,
  };
}
