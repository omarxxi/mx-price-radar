import { formatCentavosMXN, type PriceHistoryPoint } from "../lib/format.ts";
import { h } from "../lib/jsx.ts";
import { buildSvgChartGeometry, computePriceStats } from "./chartMath.ts";

export interface PriceChartSvgProps {
  currentCentavos: number;
  history: PriceHistoryPoint[];
}

export function PriceChartSvg(props: PriceChartSvgProps): Node {
  const stats = computePriceStats(props.currentCentavos, props.history);
  const geom = buildSvgChartGeometry(stats, 360, 120);

  return (
    <div className="mxr-chart-section">
      <div className="mxr-stats-grid">
        <div className="mxr-stat mxr-stat-current">
          <span className="mxr-stat-label">Actual</span>
          <span className="mxr-stat-value">{formatCentavosMXN(stats.currentCentavos)}</span>
        </div>
        <div className="mxr-stat mxr-stat-avg">
          <span className="mxr-stat-label">Prom. 30 días</span>
          <span className="mxr-stat-value">{formatCentavosMXN(stats.avg30dCentavos)}</span>
        </div>
        <div className="mxr-stat mxr-stat-low">
          <span className="mxr-stat-label">Mín. Histórico</span>
          <span className="mxr-stat-value">{formatCentavosMXN(stats.allTimeLowCentavos)}</span>
        </div>
      </div>

      <svg
        className="mxr-svg-chart"
        viewBox={`0 0 ${geom.width} ${geom.height}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="Historial de precios MXN"
      >
        <defs>
          <linearGradient id="mxr-area-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10b981" stop-opacity="0.32" />
            <stop offset="100%" stop-color="#10b981" stop-opacity="0.02" />
          </linearGradient>
        </defs>

        <line
          x1="12"
          y1={geom.avg30dY}
          x2={geom.width - 12}
          y2={geom.avg30dY}
          stroke="#f59e0b"
          stroke-width="1.25"
          stroke-dasharray="4 3"
        />
        <line
          x1="12"
          y1={geom.allTimeLowY}
          x2={geom.width - 12}
          y2={geom.allTimeLowY}
          stroke="#38bdf8"
          stroke-width="1.25"
          stroke-dasharray="2 3"
        />

        <path d={geom.areaPath} fill="url(#mxr-area-grad)" />
        <path
          d={geom.linePath}
          fill="none"
          stroke="#10b981"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />

        <circle
          cx={geom.currentPoint.x}
          cy={geom.currentPoint.y}
          r="4"
          fill="#10b981"
          stroke="#020617"
          stroke-width="2"
        />
      </svg>

      <div className="mxr-legend">
        <span className="mxr-legend-item">
          <span className="mxr-dot mxr-dot-green" /> Histórico
        </span>
        <span className="mxr-legend-item">
          <span className="mxr-dot mxr-dot-amber" /> Prom. 30d
        </span>
        <span className="mxr-legend-item">
          <span className="mxr-dot mxr-dot-sky" /> Mín. histórico
        </span>
      </div>
    </div>
  );
}
