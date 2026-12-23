import {
  formatShortDate,
  getEffectivePriceCentavos,
  type PriceHistoryPoint,
} from "../lib/format.ts";

export interface ChartDataPoint {
  priceCentavos: number;
  capturedAt: string;
  label: string;
}

export interface PriceChartStats {
  currentCentavos: number;
  avg30dCentavos: number;
  allTimeLowCentavos: number;
  minCentavos: number;
  maxCentavos: number;
  points: ChartDataPoint[];
}

export interface SvgPoint {
  x: number;
  y: number;
  priceCentavos: number;
  label: string;
}

export interface SvgChartGeometry {
  width: number;
  height: number;
  linePath: string;
  areaPath: string;
  avg30dY: number;
  allTimeLowY: number;
  currentPoint: SvgPoint;
  points: SvgPoint[];
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Computes Current, 30-day average, and All-Time Low in integer centavos
 * from backend history plus the live page price.
 */
export function computePriceStats(
  currentCentavos: number,
  history: ReadonlyArray<PriceHistoryPoint>,
  now: Date = new Date(),
): PriceChartStats {
  const nowMs = now.getTime();
  const cutoff30d = nowMs - 30 * MS_PER_DAY;

  const sortedHistory = [...history]
    .filter((pt) => !Number.isNaN(Date.parse(pt.capturedAt)))
    .sort((a, b) => Date.parse(a.capturedAt) - Date.parse(b.capturedAt));

  const points: ChartDataPoint[] = sortedHistory.map((pt) => ({
    priceCentavos: getEffectivePriceCentavos(pt),
    capturedAt: pt.capturedAt,
    label: formatShortDate(pt.capturedAt),
  }));

  // Ensure live price is represented as the latest point
  const lastPoint = points[points.length - 1];
  if (!lastPoint || lastPoint.priceCentavos !== currentCentavos) {
    points.push({
      priceCentavos: currentCentavos,
      capturedAt: now.toISOString(),
      label: "Hoy",
    });
  }

  const allValues = points.map((p) => p.priceCentavos).filter((v) => v > 0);
  const values30d = points
    .filter((p) => {
      const ts = Date.parse(p.capturedAt);
      return Number.isFinite(ts) && ts >= cutoff30d && ts <= nowMs + MS_PER_DAY;
    })
    .map((p) => p.priceCentavos)
    .filter((v) => v > 0);

  const avgSource = values30d.length > 0 ? values30d : allValues;
  const avg30dCentavos =
    avgSource.length > 0
      ? Math.round(avgSource.reduce((acc, v) => acc + v, 0) / avgSource.length)
      : currentCentavos;

  const allTimeLowCentavos =
    allValues.length > 0 ? Math.min(...allValues) : currentCentavos;
  const minCentavos = allTimeLowCentavos;
  const maxCentavos =
    allValues.length > 0 ? Math.max(...allValues) : currentCentavos;

  return {
    currentCentavos,
    avg30dCentavos,
    allTimeLowCentavos,
    minCentavos,
    maxCentavos,
    points,
  };
}

/**
 * Generates SVG path coordinates for the price line, area fill,
 * 30-day average reference line, and All-Time Low reference line.
 */
export function buildSvgChartGeometry(
  stats: PriceChartStats,
  width = 360,
  height = 120,
): SvgChartGeometry {
  const padX = 12;
  const padTop = 12;
  const padBottom = 18;
  const innerW = Math.max(width - padX * 2, 1);
  const innerH = Math.max(height - padTop - padBottom, 1);

  const domainMinRaw = Math.min(stats.minCentavos, stats.avg30dCentavos, stats.currentCentavos);
  const domainMaxRaw = Math.max(stats.maxCentavos, stats.avg30dCentavos, stats.currentCentavos);
  const spanRaw = domainMaxRaw - domainMinRaw;
  const padding = spanRaw > 0 ? Math.round(spanRaw * 0.12) : Math.max(Math.round(domainMaxRaw * 0.1), 100);
  const domainMin = Math.max(0, domainMinRaw - padding);
  const domainMax = domainMaxRaw + padding;
  const domainSpan = Math.max(domainMax - domainMin, 1);

  const toY = (centavos: number): number => {
    const ratio = (centavos - domainMin) / domainSpan;
    return Number((padTop + innerH * (1 - ratio)).toFixed(2));
  };

  const count = stats.points.length;
  const svgPoints: SvgPoint[] =
    count === 1
      ? [
          {
            x: padX,
            y: toY(stats.points[0]?.priceCentavos ?? stats.currentCentavos),
            priceCentavos: stats.points[0]?.priceCentavos ?? stats.currentCentavos,
            label: stats.points[0]?.label ?? "Hoy",
          },
          {
            x: Number((width - padX).toFixed(2)),
            y: toY(stats.currentCentavos),
            priceCentavos: stats.currentCentavos,
            label: "Hoy",
          },
        ]
      : stats.points.map((pt, idx) => ({
          x: Number((padX + (innerW * idx) / Math.max(count - 1, 1)).toFixed(2)),
          y: toY(pt.priceCentavos),
          priceCentavos: pt.priceCentavos,
          label: pt.label,
        }));

  const linePath = svgPoints
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
    .join(" ");

  const baselineY = Number((padTop + innerH).toFixed(2));
  const firstPt = svgPoints[0] ?? { x: padX, y: baselineY, priceCentavos: stats.currentCentavos, label: "" };
  const lastPt = svgPoints[svgPoints.length - 1] ?? firstPt;

  const areaPath = `${linePath} L ${lastPt.x} ${baselineY} L ${firstPt.x} ${baselineY} Z`;

  return {
    width,
    height,
    linePath,
    areaPath,
    avg30dY: toY(stats.avg30dCentavos),
    allTimeLowY: toY(stats.allTimeLowCentavos),
    currentPoint: lastPt,
    points: svgPoints,
  };
}
