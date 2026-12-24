/** @jsx h */
/** @jsxFrag Fragment */
import {
  API_BASE_URL,
  checkProductNow,
  createAlertRule,
  createCategoryWatch,
  deleteCategoryWatch,
  fetchAlertRules,
  fetchCategoryWatches,
  fetchDeals,
  fetchProductHistory,
  fetchProducts,
  fetchScraperHealth,
  sendTestAlert,
  trackProductUrl,
} from "../src/lib/api.ts";
import {
  buildTimelineAnalysis,
  detectStoreFromUrl,
  filterDeals,
  formatCentavosMXN,
  formatPickupLocation,
  formatRelativeTimeMX,
  getEffectiveCentavos,
  getStoreLabel,
  normalizeRadarCategory,
  sanitizeHttpsUrl,
} from "../src/lib/radarLogic.ts";
import type {
  AlertChannel,
  AlertRuleItem,
  CategoryWatchItem,
  CheckNowResponse,
  DealFeedItem,
  DealFilters,
  DealSeverity,
  PriceHistoryPoint,
  RadarCategory,
  ScraperHealthResponse,
  TestAlertResponse,
  TrackedProductItem,
  WebStoreSlug,
} from "../src/lib/types.ts";
import { Fragment, clearAndAppend, h } from "./domJsx.ts";

interface AppState {
  tab: "radar" | "settings";
  online: boolean;
  loading: boolean;
  products: TrackedProductItem[];
  deals: DealFeedItem[];
  alertRules: AlertRuleItem[];
  health: ScraperHealthResponse | null;
  watches: CategoryWatchItem[];
  filters: DealFilters;
  quickUrl: string;
  quickTargetMxn: string;
  quickFeedback: { kind: "ok" | "err"; text: string; productId?: string } | null;
  selectedProductId: string | null;
  selectedHistory: PriceHistoryPoint[];
  loadingHistory: boolean;
  checkingNow: boolean;
  checkResult: CheckNowResponse | null;
  modalRange: 30 | 90 | "all";
  modalTargetMxn: string;
  modalMinDrop: number | null;
  modalChannels: Record<AlertChannel, boolean>;
  modalFeedback: { kind: "ok" | "err"; text: string } | null;
  testResult: TestAlertResponse | null;
  testingFlag: DealSeverity | null;
  watchStore: WebStoreSlug;
  watchCategory: RadarCategory;
  watchLabel: string;
  watchUrl: string;
  watchError: string | null;
}

const state: AppState = {
  tab: "radar",
  online: false,
  loading: true,
  products: [],
  deals: [],
  alertRules: [],
  health: null,
  watches: [],
  filters: { store: "all", category: "all", minDiscount: 0, severity: "all", query: "" },
  quickUrl: "",
  quickTargetMxn: "",
  quickFeedback: null,
  selectedProductId: null,
  selectedHistory: [],
  loadingHistory: false,
  checkingNow: false,
  checkResult: null,
  modalRange: "all",
  modalTargetMxn: "",
  modalMinDrop: null,
  modalChannels: { telegram: true, whatsapp: false, browser: true },
  modalFeedback: null,
  testResult: null,
  testingFlag: null,
  watchStore: "liverpool",
  watchCategory: "Pantallas",
  watchLabel: "",
  watchUrl: "",
  watchError: null,
};

const rootEl = document.getElementById("root")!;

async function loadAll(): Promise<void> {
  state.loading = true;
  render();
  try {
    const [products, deals, alertRules, health, watches] = await Promise.all([
      fetchProducts(),
      fetchDeals(60),
      fetchAlertRules(),
      fetchScraperHealth(),
      fetchCategoryWatches(),
    ]);
    state.online = true;
    state.products = products;
    state.deals = deals;
    state.alertRules = alertRules;
    state.health = health;
    state.watches = watches;
  } catch {
    state.online = false;
  } finally {
    state.loading = false;
    render();
  }
}

async function openProductModal(productId: string): Promise<void> {
  state.selectedProductId = productId;
  state.loadingHistory = true;
  state.checkingNow = false;
  state.checkResult = null;
  state.modalFeedback = null;
  state.modalRange = "all";

  const existing = state.alertRules.find((r) => r.productId === productId && r.isActive) ?? null;
  const prod = state.products.find((p) => p.id === productId);
  const currentCents = prod?.latestPrice ? getEffectiveCentavos(prod.latestPrice) : 0;

  state.modalTargetMxn = existing?.targetPriceCentavos
    ? String(Math.round(existing.targetPriceCentavos / 100))
    : currentCents > 0
      ? String(Math.round((currentCents * 0.8) / 100))
      : "";
  state.modalMinDrop = existing?.minDropPercent ?? null;
  state.modalChannels = {
    telegram: existing ? existing.channels.includes("telegram") : true,
    whatsapp: existing ? existing.channels.includes("whatsapp") : false,
    browser: existing ? existing.channels.includes("browser") : true,
  };

  render();

  try {
    state.selectedHistory = await fetchProductHistory(productId);
  } catch {
    state.selectedHistory = [];
  } finally {
    state.loadingHistory = false;
    render();
  }
}

function renderHistorySvg(history: PriceHistoryPoint[], range: 30 | 90 | "all", liveTargetMxn: number | null): Node {
  const analysis = buildTimelineAnalysis(history, range);
  if (analysis.points.length === 0) {
    return <div className="empty">Aún no hay puntos históricos registrados para este producto.</div>;
  }

  const width = 820;
  const height = 280;
  const padL = 72;
  const padR = 24;
  const padT = 22;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const vals: number[] = [];
  for (const pt of analysis.points) {
    vals.push(pt.listPriceMxn);
    if (pt.promoPriceMxn !== null) vals.push(pt.promoPriceMxn);
  }
  if (liveTargetMxn !== null) vals.push(liveTargetMxn);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const pad = Math.max((rawMax - rawMin) * 0.12, 500);
  const minVal = Math.max(0, Math.floor((rawMin - pad) / 100) * 100);
  const maxVal = Math.ceil((rawMax + pad) / 100) * 100;
  const span = Math.max(maxVal - minVal, 100);

  const xOf = (idx: number): number =>
    Number((padL + (innerW * idx) / Math.max(analysis.points.length - 1, 1)).toFixed(2));
  const yOf = (mxn: number): number =>
    Number((padT + innerH * (1 - (mxn - minVal) / span)).toFixed(2));

  const gridLines: Node[] = [];
  for (let i = 0; i <= 4; i += 1) {
    const val = minVal + (span * i) / 4;
    const y = yOf(val);
    gridLines.push(
      <g>
        <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#1e293b" stroke-dasharray="3 3" />
        <text x={padL - 8} y={y + 4} fill="#94a3b8" font-size="11" text-anchor="end">
          {`$${Math.round(val).toLocaleString("es-MX")}`}
        </text>
      </g>,
    );
  }

  const listPath = analysis.points
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${xOf(i)} ${yOf(pt.listPriceMxn)}`)
    .join(" ");
  const baselineY = padT + innerH;
  const listArea = `${listPath} L ${xOf(analysis.points.length - 1)} ${baselineY} L ${xOf(0)} ${baselineY} Z`;

  const promoCoords = analysis.points
    .map((pt, i) => (pt.promoPriceMxn !== null ? { x: xOf(i), y: yOf(pt.promoPriceMxn) } : null))
    .filter((pt): pt is { x: number; y: number } => pt !== null);

  const promoPath = promoCoords
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
    .join(" ");
  const promoArea =
    promoCoords.length > 1
      ? `${promoPath} L ${promoCoords[promoCoords.length - 1]!.x} ${baselineY} L ${promoCoords[0]!.x} ${baselineY} Z`
      : "";

  const atlMxn = analysis.allTimeLowCentavos / 100;
  const atlY = yOf(atlMxn);
  const atlIdx = analysis.points.findIndex((p) => p.capturedAt === analysis.allTimeLowPoint?.capturedAt);
  const atlX = atlIdx >= 0 ? xOf(atlIdx) : xOf(analysis.points.length - 1);

  const targetY = liveTargetMxn !== null ? yOf(liveTargetMxn) : null;

  const xLabels = analysis.points.map((pt, i) => (
    <text x={xOf(i)} y={height - 10} fill="#94a3b8" font-size="11" text-anchor="middle">
      {pt.dateLabel}
    </text>
  ));

  const promoDots = analysis.points.map((pt, i) => {
    const val = pt.promoPriceMxn ?? pt.listPriceMxn;
    return (
      <circle
        cx={xOf(i)}
        cy={yOf(val)}
        r="4"
        fill="#f59e0b"
        stroke="#020617"
        stroke-width="1.5"
      >
        <title>{`${pt.dateLabel}: $${val.toLocaleString("es-MX", { minimumFractionDigits: 2 })} MXN`}</title>
      </circle>
    );
  });

  return (
    <div>
      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Historial de precios Keepa en MXN"
      >
        <defs>
          <linearGradient id="listGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#10b981" stop-opacity="0.30" />
            <stop offset="100%" stop-color="#10b981" stop-opacity="0.02" />
          </linearGradient>
          <linearGradient id="promoGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.28" />
            <stop offset="100%" stop-color="#f59e0b" stop-opacity="0.02" />
          </linearGradient>
        </defs>

        {gridLines}

        <path d={listArea} fill="url(#listGrad)" />
        <path d={listPath} fill="none" stroke="#10b981" stroke-width="2.5" stroke-linejoin="round" />

        {promoArea ? <path d={promoArea} fill="url(#promoGrad)" /> : null}
        {promoPath ? (
          <path d={promoPath} fill="none" stroke="#f59e0b" stroke-width="2.5" stroke-linejoin="round" />
        ) : null}

        <line x1={padL} y1={atlY} x2={width - padR} y2={atlY} stroke="#38bdf8" stroke-dasharray="5 4" stroke-width="1.5" />
        <text x={padL + 8} y={Math.max(atlY - 6, 14)} fill="#38bdf8" font-size="11" font-weight="700">
          {`Mín. histórico $${atlMxn.toLocaleString("es-MX")}`}
        </text>

        {targetY !== null ? (
          <g>
            <line x1={padL} y1={targetY} x2={width - padR} y2={targetY} stroke="#fb7185" stroke-dasharray="6 3" stroke-width="2" />
            <text x={width - padR - 6} y={Math.max(targetY - 6, 14)} fill="#fda4af" font-size="11" font-weight="700" text-anchor="end">
              {`Objetivo $${liveTargetMxn!.toLocaleString("es-MX")}`}
            </text>
          </g>
        ) : null}

        {promoDots}
        <circle cx={atlX} cy={atlY} r="6.5" fill="#38bdf8" stroke="#020617" stroke-width="2" />

        {xLabels}
      </svg>

      <div className="chart-legend">
        <span><span className="dot" style={{ background: "#10b981" }} /> Precio lista</span>
        <span><span className="dot" style={{ background: "#f59e0b" }} /> Precio tarjeta / promo</span>
        <span><span className="dot" style={{ background: "#38bdf8" }} /> Mínimo histórico</span>
        <span><span className="dot" style={{ background: "#fb7185" }} /> Precio objetivo</span>
      </div>
    </div>
  );
}

function storeBadgeClass(slug: WebStoreSlug): string {
  if (slug === "liverpool") return "store-badge store-liverpool";
  if (slug === "elektra") return "store-badge store-elektra";
  if (slug === "palacio-de-hierro") return "store-badge store-palacio-de-hierro";
  if (slug === "chedraui") return "store-badge store-chedraui";
  return "store-badge";
}

function render(): void {
  const detectedStore = state.quickUrl.trim().length > 6 ? detectStoreFromUrl(state.quickUrl) : null;
  const filteredDeals = filterDeals(state.deals, state.filters);
  const glitchCount = state.deals.filter((d) => d.severity === "potential_glitch").length;
  const selectedProduct = state.selectedProductId
    ? state.products.find((p) => p.id === state.selectedProductId) ?? null
    : null;

  const liveTargetMxn =
    Number.isFinite(Number.parseFloat(state.modalTargetMxn)) && Number.parseFloat(state.modalTargetMxn) > 0
      ? Number.parseFloat(state.modalTargetMxn)
      : null;

  const app = (
    <div>
      {/* Header */}
      <header className="topbar">
        <div className="container topbar-inner">
          <div className="brand">
            <div className="brand-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="5" />
                <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                <line x1="12" y1="12" x2="18.5" y2="5.5" />
              </svg>
            </div>
            <div>
              <h1>MX Price Radar</h1>
              <p>Keepa Mexicano · Ofertas y Bugazos en MXN</p>
            </div>
          </div>

          <nav className="nav">
            <button
              type="button"
              className={`tab-btn${state.tab === "radar" ? " active" : ""}`}
              onClick={() => {
                state.tab = "radar";
                render();
              }}
            >
              Deal Radar <span className="count-pill">{String(state.deals.length)}</span>
            </button>
            <button
              type="button"
              className={`tab-btn${state.tab === "settings" ? " active-sky" : ""}`}
              onClick={() => {
                state.tab = "settings";
                render();
              }}
            >
              Notificaciones &amp; Salud
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => void loadAll()}
            >
              ↻ Actualizar
            </button>
            <span className={`status-pill${state.online ? " online" : ""}`}>
              <span className="dot" />
              {state.online ? "API conectada" : "Backend offline"}
            </span>
          </nav>
        </div>
      </header>

      {/* Top Quick-Add Bar */}
      <section className="quickadd">
        <div className="container">
          <form
            className="quickadd-form"
            onSubmit={async (e: Event) => {
              e.preventDefault();
              const trimmed = state.quickUrl.trim();
              if (!trimmed) {
                state.quickFeedback = { kind: "err", text: "Pega la URL de un producto para rastrear." };
                render();
                return;
              }
              const tNum = Number.parseFloat(state.quickTargetMxn);
              const targetPriceCentavos =
                Number.isFinite(tNum) && tNum > 0 ? Math.round(tNum * 100) : undefined;
              try {
                const res = await trackProductUrl({
                  url: trimmed,
                  ...(targetPriceCentavos !== undefined ? { targetPriceCentavos } : {}),
                  channels: ["telegram", "browser"],
                });
                state.quickUrl = "";
                state.quickTargetMxn = "";
                state.quickFeedback = {
                  kind: "ok",
                  text: `Rastreando "${res.product.title}"`,
                  productId: res.product.id,
                };
                await loadAll();
              } catch (err) {
                state.quickFeedback = {
                  kind: "err",
                  text: err instanceof Error ? err.message : `Error conectando con ${API_BASE_URL}`,
                };
                render();
              }
            }}
          >
            <div className="url-wrap">
              <input
                type="url"
                className="input"
                value={state.quickUrl}
                placeholder="Pega URL de Elektra, Chedraui, Liverpool, Palacio de Hierro, Amazon MX..."
                onInput={(e: Event) => {
                  state.quickUrl = (e.target as HTMLInputElement).value;
                }}
              />
              {detectedStore ? <span className="detected-badge">{getStoreLabel(detectedStore)}</span> : null}
            </div>
            <input
              type="number"
              className="input target-input tabular"
              min="1"
              step="1"
              value={state.quickTargetMxn}
              placeholder="$ MXN objetivo (opc.)"
              onInput={(e: Event) => {
                state.quickTargetMxn = (e.target as HTMLInputElement).value;
              }}
            />
            <button type="submit" className="btn-primary">+ Rastrear ahora</button>
          </form>
          {state.quickFeedback ? (
            <div className={`banner${state.quickFeedback.kind === "err" ? " err" : ""}`}>
              <span>{state.quickFeedback.text}</span>
              {state.quickFeedback.productId ? (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void openProductModal(state.quickFeedback!.productId!)}
                >
                  Ver Historial →
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {/* Main Content */}
      <main className="container main">
        {state.tab === "radar" ? (
          <div className="stack">
            {/* Filter Toolbar */}
            <section className="card">
              <div className="filter-head">
                <div className="filter-title">
                  <span>🔥 Electronics Deal Radar</span>
                  <span className="chip-count">{`${filteredDeals.length} resultados`}</span>
                  {glitchCount > 0 ? (
                    <span className="chip-glitch">{`🚨 ${glitchCount} posible bugazo`}</span>
                  ) : null}
                </div>
                <input
                  type="search"
                  className="input search-input"
                  value={state.filters.query}
                  placeholder="Buscar modelo, marca..."
                  onInput={(e: Event) => {
                    state.filters = { ...state.filters, query: (e.target as HTMLInputElement).value };
                    render();
                  }}
                />
              </div>

              <div className="filter-grid">
                <div>
                  <p className="filter-label">Tienda</p>
                  <div className="pill-row">
                    {(
                      [
                        { v: "all", l: "Todas" },
                        { v: "liverpool", l: "Liverpool" },
                        { v: "palacio-de-hierro", l: "Palacio" },
                        { v: "elektra", l: "Elektra" },
                        { v: "chedraui", l: "Chedraui" },
                      ] as const
                    ).map((opt) => (
                      <button
                        type="button"
                        className={`pill${state.filters.store === opt.v ? " active-green" : ""}`}
                        onClick={() => {
                          state.filters = { ...state.filters, store: opt.v };
                          render();
                        }}
                      >
                        {opt.l}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="filter-label">Categoría</p>
                  <div className="pill-row">
                    {(["all", "Pantallas", "Consolas", "Laptops", "Celulares", "Audio"] as const).map(
                      (cat) => (
                        <button
                          type="button"
                          className={`pill${state.filters.category === cat ? " active-sky" : ""}`}
                          onClick={() => {
                            state.filters = { ...state.filters, category: cat };
                            render();
                          }}
                        >
                          {cat === "all" ? "Todas" : cat}
                        </button>
                      ),
                    )}
                  </div>
                </div>

                <div>
                  <p className="filter-label">Descuento mínimo</p>
                  <div className="pill-row">
                    {[
                      { v: 0, l: "Todos" },
                      { v: 20, l: ">20%" },
                      { v: 30, l: ">30%" },
                      { v: 40, l: ">40%" },
                      { v: 50, l: ">50% Bugazos" },
                    ].map((opt) => (
                      <button
                        type="button"
                        className={`pill${state.filters.minDiscount === opt.v ? " active-amber" : ""}`}
                        onClick={() => {
                          state.filters = { ...state.filters, minDiscount: opt.v };
                          render();
                        }}
                      >
                        {opt.l}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* Deal Cards Grid */}
            {filteredDeals.length === 0 ? (
              <div className="empty">No hay ofertas que coincidan con los filtros actuales.</div>
            ) : (
              <section className="deals-grid">
                {filteredDeals.map((deal) => {
                  const isGlitch = deal.severity === "potential_glitch";
                  const category = normalizeRadarCategory(deal.category, deal.productTitle);
                  return (
                    <article className={`deal-card${isGlitch ? " glitch" : ""}`}>
                      <div>
                        <div className="deal-top">
                          <span className={storeBadgeClass(deal.storeSlug)}>
                            {getStoreLabel(deal.storeSlug)}
                          </span>
                          <span className={`drop-pill tabular${isGlitch ? " glitch" : ""}`}>
                            {`-${deal.dropPercent.toFixed(1)}%`}
                          </span>
                        </div>

                        <div className="badge-row">
                          <span className={isGlitch ? "severity-glitch" : "severity-hot"}>
                            {deal.badge}
                          </span>
                          <span style={{ color: "#475569" }}>·</span>
                          <span style={{ color: "#94a3b8" }}>{category}</span>
                        </div>

                        <button
                          type="button"
                          className="deal-title-btn"
                          onClick={() => void openProductModal(deal.productId)}
                        >
                          {deal.productTitle}
                        </button>

                        <div className="pickup-line">{`📍 ${formatPickupLocation(deal.branchPickup)}`}</div>
                      </div>

                      <div>
                        <div className="deal-pricing">
                          <div>
                            <p className="old-price tabular">
                              {formatCentavosMXN(deal.baselinePriceCentavos)}
                            </p>
                            <p className="new-price tabular">
                              {formatCentavosMXN(deal.detectedPriceCentavos)}
                            </p>
                          </div>
                          <div>
                            {deal.promoLabel ? (
                              <span className="promo-tag">{deal.promoLabel}</span>
                            ) : null}
                            <p className="timestamp">{formatRelativeTimeMX(deal.createdAt)}</p>
                          </div>
                        </div>

                        <div className="card-actions">
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => void openProductModal(deal.productId)}
                          >
                            Ver Historial
                          </button>
                          {(() => {
                            const safeUrl = sanitizeHttpsUrl(deal.productUrl);
                            return safeUrl ? (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-primary"
                              >
                                Buy Now ↗
                              </a>
                            ) : (
                              <span className="btn-secondary">URL inválida</span>
                            );
                          })()}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}

            {/* Tracked Products Table */}
            <section className="card">
              <div className="filter-head">
                <span className="filter-title">{`Productos rastreados (${state.products.length})`}</span>
                <span style={{ fontSize: "12px", color: "#94a3b8" }}>
                  Haz clic en cualquier artículo para ver su línea de tiempo Keepa
                </span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Producto</th>
                      <th>Tienda</th>
                      <th>Precio actual</th>
                      <th>Recolección / Envío</th>
                      <th>Último chequeo</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.products.map((product) => {
                      const eff = product.latestPrice
                        ? getEffectiveCentavos(product.latestPrice)
                        : null;
                      const safeUrl = sanitizeHttpsUrl(product.url);
                      return (
                        <tr
                          className="clickable"
                          onClick={() => void openProductModal(product.id)}
                        >
                          <td>
                            <div style={{ fontWeight: "700", color: "#f8fafc" }}>{product.title}</div>
                            <div style={{ fontSize: "11px", color: "#64748b" }}>
                              {`${normalizeRadarCategory(product.category, product.title)} · SKU ${product.externalSku}`}
                            </div>
                          </td>
                          <td>
                            <span className={storeBadgeClass(product.storeSlug)}>
                              {getStoreLabel(product.storeSlug)}
                            </span>
                          </td>
                          <td className="tabular" style={{ fontWeight: "800", color: "#34d399" }}>
                            {eff !== null ? formatCentavosMXN(eff) : "Pendiente"}
                          </td>
                          <td style={{ color: "#94a3b8" }}>
                            {formatPickupLocation(product.latestPrice?.branchPickup)}
                          </td>
                          <td style={{ color: "#94a3b8" }}>
                            {formatRelativeTimeMX(product.latestPrice?.capturedAt ?? product.updatedAt)}
                          </td>
                          <td>
                            {safeUrl ? (
                              <a
                                href={safeUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-secondary"
                                style={{ padding: "5px 10px", fontSize: "11px" }}
                                onClick={(e: Event) => {
                                  e.stopPropagation();
                                }}
                              >
                                Buy Now ↗
                              </a>
                            ) : (
                              <span style={{ fontSize: "11px", color: "#64748b" }}>N/A</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : (
          /* Settings Tab */
          <div className="stack">
            <section className="card">
              <div className="filter-head">
                <div>
                  <h2 style={{ margin: 0, fontSize: "16px", color: "#fff" }}>
                    Pruebas de Notificaciones (Telegram &amp; WhatsApp)
                  </h2>
                  <p style={{ margin: "4px 0 0", fontSize: "12px", color: "#94a3b8" }}>
                    Envía una alerta de prueba en un clic a los canales configurados en apps/backend/.env.
                  </p>
                </div>
                <div className="pill-row">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={state.testingFlag !== null}
                    onClick={async () => {
                      state.testingFlag = "electronics_hot_deal";
                      state.testResult = null;
                      render();
                      try {
                        state.testResult = await sendTestAlert("electronics_hot_deal");
                      } catch (err) {
                        state.testResult = {
                          ok: false,
                          error: err instanceof Error ? err.message : "Error de conexión",
                        };
                      } finally {
                        state.testingFlag = null;
                        render();
                      }
                    }}
                  >
                    Probar Alerta (Oferta)
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={state.testingFlag !== null}
                    onClick={async () => {
                      state.testingFlag = "potential_glitch";
                      state.testResult = null;
                      render();
                      try {
                        state.testResult = await sendTestAlert("potential_glitch");
                      } catch (err) {
                        state.testResult = {
                          ok: false,
                          error: err instanceof Error ? err.message : "Error de conexión",
                        };
                      } finally {
                        state.testingFlag = null;
                        render();
                      }
                    }}
                  >
                    Probar Bugazo (-55%)
                  </button>
                </div>
              </div>

              <div className="settings-grid-3">
                <div className="mini-card">
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: "700" }}>
                    <span style={{ color: "#7dd3fc" }}>Telegram Bot</span>
                    <span className={state.health?.channels.telegramConfigured ? "badge-healthy" : "badge-idle"}>
                      {state.health?.channels.telegramConfigured ? "Configurado" : "Pendiente"}
                    </span>
                  </div>
                  <p style={{ margin: "6px 0 0", fontSize: "11px", color: "#94a3b8" }}>
                    sendPhoto con fallback automático a sendMessage.
                  </p>
                </div>
                <div className="mini-card">
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: "700" }}>
                    <span style={{ color: "#6ee7b7" }}>
                      {`WhatsApp (${state.health?.channels.whatsappProvider ?? "cloud_api"})`}
                    </span>
                    <span className={state.health?.channels.whatsappConfigured ? "badge-healthy" : "badge-idle"}>
                      {state.health?.channels.whatsappConfigured ? "Configurado" : "Pendiente"}
                    </span>
                  </div>
                  <p style={{ margin: "6px 0 0", fontSize: "11px", color: "#94a3b8" }}>
                    Drivers soportados: cloud_api y callmebot.
                  </p>
                </div>
                <div className="mini-card">
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: "700" }}>
                    <span style={{ color: "#fcd34d" }}>Chrome Extension</span>
                    <span className="badge-healthy">Polling 2 min</span>
                  </div>
                  <p style={{ margin: "6px 0 0", fontSize: "11px", color: "#94a3b8" }}>
                    Consulta GET /api/alerts/unread con notificaciones nativas.
                  </p>
                </div>
              </div>

              {state.testResult ? (
                <div className={`banner${state.testResult.ok ? "" : " err"}`} style={{ marginTop: "12px", marginBottom: "0" }}>
                  <span>
                    {state.testResult.delivery
                      ? `Telegram: ${state.testResult.delivery.telegram.sent ? "Enviado" : state.testResult.delivery.telegram.error ?? "No configurado"} · WhatsApp: ${state.testResult.delivery.whatsapp.sent ? "Enviado" : state.testResult.delivery.whatsapp.error ?? "No configurado"}`
                      : state.testResult.error ?? "Sin respuesta"}
                  </span>
                </div>
              ) : null}
            </section>

            {/* Scraper Health */}
            <section className="card">
              <div className="filter-head">
                <div>
                  <h2 style={{ margin: 0, fontSize: "16px", color: "#fff" }}>
                    Salud de Scrapers y Últimos Chequeos
                  </h2>
                  <p style={{ margin: "4px 0 0", fontSize: "12px", color: "#94a3b8" }}>
                    {`Zona horaria: ${state.health?.schedule?.timezone ?? "America/Mexico_City"} · noOverlap: true`}
                  </p>
                </div>
                <span className="chip-count">
                  {`Último scrape: ${formatRelativeTimeMX(state.health?.lastScrapeAt ?? null)}`}
                </span>
              </div>

              {state.health?.schedule ? (
                <div
                  style={{
                    marginBottom: "16px",
                    padding: "14px",
                    borderRadius: "12px",
                    border: "1px solid rgba(56, 189, 248, 0.35)",
                    background: "rgba(12, 74, 110, 0.18)",
                  }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "8px", fontSize: "12px" }}>
                    <div>
                      <div style={{ fontWeight: "700", color: "#7dd3fc" }}>
                        {`Próxima ejecución programada: ${state.health.schedule.nextRun.windowLabel}`}
                      </div>
                      <div style={{ marginTop: "3px", color: "#cbd5e1" }}>
                        {`${state.health.schedule.nextRun.scheduledAtCdmx} (en ${state.health.schedule.nextRun.inMinutes} min) · cron ${state.health.schedule.nextRun.cronExpression}`}
                      </div>
                    </div>
                    <span className="chip-count" style={{ color: "#bae6fd", borderColor: "rgba(56,189,248,0.4)" }}>
                      {`Hora CDMX: ${state.health.schedule.currentCdmxTime}`}
                    </span>
                  </div>
                  <div className="settings-grid-3" style={{ marginTop: "10px" }}>
                    {state.health.schedule.windows.map((win) => (
                      <div className="mini-card" style={{ padding: "10px 12px" }}>
                        <div style={{ fontSize: "11px", fontWeight: "700", color: "#f8fafc" }}>{win.label}</div>
                        <div style={{ fontSize: "11px", color: "#34d399", marginTop: "2px" }}>{win.timeRange}</div>
                        <div style={{ fontSize: "10px", color: "#94a3b8", marginTop: "3px" }}>
                          {`${win.crons.join(" | ")} · jitter ${win.jitterRange}`}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Adaptador</th>
                      <th>Productos</th>
                      <th>Snapshots MXN</th>
                      <th>Último scrape</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(state.health?.adapters ?? []).map((a) => (
                      <tr>
                        <td style={{ fontWeight: "700", color: "#f8fafc" }}>{a.displayName}</td>
                        <td className="tabular">{String(a.trackedCount)}</td>
                        <td className="tabular">{String(a.snapshotCount)}</td>
                        <td style={{ color: "#94a3b8" }}>{formatRelativeTimeMX(a.lastScrapeAt)}</td>
                        <td>
                          <span className={a.status === "healthy" ? "badge-healthy" : "badge-idle"}>
                            {a.status === "healthy" ? "Activo" : "En espera"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Category Watch URLs */}
            <section className="card">
              <h2 style={{ margin: "0 0 12px", fontSize: "16px", color: "#fff" }}>
                URLs de Categorías Vigiladas
              </h2>
              <form
                className="watch-form"
                onSubmit={async (e: Event) => {
                  e.preventDefault();
                  if (!state.watchLabel.trim() || !state.watchUrl.trim()) {
                    state.watchError = "Completa nombre y URL.";
                    render();
                    return;
                  }
                  try {
                    const created = await createCategoryWatch({
                      storeSlug: state.watchStore,
                      category: state.watchCategory,
                      label: state.watchLabel.trim(),
                      url: state.watchUrl.trim(),
                    });
                    state.watches = [created, ...state.watches];
                    state.watchLabel = "";
                    state.watchUrl = "";
                    state.watchError = null;
                  } catch (err) {
                    state.watchError = err instanceof Error ? err.message : "Error guardando watch";
                  }
                  render();
                }}
              >
                <select
                  className="input"
                  onChange={(e: Event) => {
                    state.watchStore = (e.target as HTMLSelectElement).value as WebStoreSlug;
                  }}
                >
                  {(["liverpool", "palacio-de-hierro", "elektra", "chedraui"] as const).map((s) => (
                    <option value={s} selected={state.watchStore === s}>{getStoreLabel(s)}</option>
                  ))}
                </select>
                <select
                  className="input"
                  onChange={(e: Event) => {
                    state.watchCategory = (e.target as HTMLSelectElement).value as RadarCategory;
                  }}
                >
                  {(["Pantallas", "Consolas", "Laptops", "Celulares", "Audio"] as const).map((c) => (
                    <option value={c} selected={state.watchCategory === c}>{c}</option>
                  ))}
                </select>
                <input
                  type="text"
                  className="input"
                  placeholder="Nombre (ej. Liverpool OLED)"
                  value={state.watchLabel}
                  onInput={(e: Event) => {
                    state.watchLabel = (e.target as HTMLInputElement).value;
                  }}
                />
                <input
                  type="url"
                  className="input"
                  placeholder="https://www.liverpool.com.mx/..."
                  value={state.watchUrl}
                  onInput={(e: Event) => {
                    state.watchUrl = (e.target as HTMLInputElement).value;
                  }}
                />
                <button type="submit" className="btn-primary">+ Agregar</button>
              </form>
              {state.watchError ? <p style={{ color: "#fda4af", fontSize: "12px" }}>{state.watchError}</p> : null}

              {state.watches.map((w) => (
                <div className="watch-item">
                  <div>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12px" }}>
                      <span className={storeBadgeClass(w.storeSlug)}>{getStoreLabel(w.storeSlug)}</span>
                      <span className="chip-count">{w.category}</span>
                      <strong style={{ color: "#f8fafc" }}>{w.label}</strong>
                    </div>
                    <a href={w.url} target="_blank" rel="noopener noreferrer" className="watch-link">
                      {w.url}
                    </a>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "11px", color: "#64748b" }}>
                      {formatRelativeTimeMX(w.lastScrapedAt)}
                    </span>
                    <button
                      type="button"
                      className="btn-danger"
                      onClick={async () => {
                        await deleteCategoryWatch(w.id);
                        state.watches = state.watches.filter((x) => x.id !== w.id);
                        render();
                      }}
                    >
                      Eliminar
                    </button>
                  </div>
                </div>
              ))}
            </section>
          </div>
        )}
      </main>

      {/* Interactive Product Detail Modal */}
      {selectedProduct ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e: Event) => {
            if (e.target === e.currentTarget) {
              state.selectedProductId = null;
              render();
            }
          }}
        >
          <div className="modal">
            <div className="modal-header">
              <div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center", fontSize: "12px" }}>
                  <span className={storeBadgeClass(selectedProduct.storeSlug)}>
                    {getStoreLabel(selectedProduct.storeSlug)}
                  </span>
                  <span style={{ color: "#94a3b8" }}>{`SKU ${selectedProduct.externalSku}`}</span>
                  <span style={{ color: "#cbd5e1" }}>
                    {`📍 ${formatPickupLocation(selectedProduct.latestPrice?.branchPickup)}`}
                  </span>
                </div>
                <h2>{selectedProduct.title}</h2>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={state.checkingNow}
                  style={{ borderColor: "rgba(56, 189, 248, 0.45)", color: "#bae6fd" }}
                  onClick={async () => {
                    state.checkingNow = true;
                    state.checkResult = null;
                    render();
                    try {
                      const res = await checkProductNow(selectedProduct.id);
                      state.checkResult = res;
                      if (res.ok) {
                        state.selectedHistory = await fetchProductHistory(selectedProduct.id);
                        await loadAll();
                      }
                    } catch (err) {
                      state.checkResult = {
                        ok: false,
                        status: "error",
                        productId: selectedProduct.id,
                        adapter: selectedProduct.storeSlug,
                        adapterName: getStoreLabel(selectedProduct.storeSlug),
                        method: "none",
                        httpStatus: null,
                        usedPlaywright: false,
                        blocked: false,
                        durationMs: 0,
                        error: err instanceof Error ? err.message : "Error de conexión",
                      };
                    } finally {
                      state.checkingNow = false;
                      render();
                    }
                  }}
                >
                  {state.checkingNow ? "Checando..." : "↻ Re-checar ahora"}
                </button>
                {(() => {
                  const safeUrl = sanitizeHttpsUrl(selectedProduct.url);
                  return safeUrl ? (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary"
                    >
                      Buy Now ↗
                    </a>
                  ) : null;
                })()}
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Cerrar modal"
                  onClick={() => {
                    state.selectedProductId = null;
                    render();
                  }}
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="modal-body">
              {state.checkResult ? (
                <div
                  className={`banner${state.checkResult.status === "success" ? "" : " err"}`}
                  style={{ marginBottom: "0" }}
                >
                  <span>
                    {state.checkResult.status === "success"
                      ? `Extracción exitosa: ${state.checkResult.adapterName} · ${state.checkResult.method} · HTTP ${state.checkResult.httpStatus ?? 200} · ${state.checkResult.durationMs}ms`
                      : state.checkResult.status === "blocked"
                        ? `Bloqueado por WAF/Anti-bot (${state.checkResult.adapterName} · HTTP ${state.checkResult.httpStatus ?? "N/A"} · ${state.checkResult.durationMs}ms) — ${state.checkResult.error ?? ""}`
                        : `No se pudo extraer en vivo (${state.checkResult.adapterName} · ${state.checkResult.durationMs}ms) — ${state.checkResult.error ?? ""}`}
                  </span>
                </div>
              ) : null}
              {(() => {
                const stats = buildTimelineAnalysis(state.selectedHistory, state.modalRange);
                return (
                  <div className="kpi-grid">
                    <div className="kpi">
                      <p className="kpi-label">Precio Actual</p>
                      <p className="kpi-value tabular" style={{ color: "#34d399" }}>
                        {stats.currentCentavos > 0 ? formatCentavosMXN(stats.currentCentavos) : "N/A"}
                      </p>
                    </div>
                    <div className="kpi">
                      <p className="kpi-label">Prom. 30 días</p>
                      <p className="kpi-value tabular" style={{ color: "#fcd34d" }}>
                        {stats.avg30dCentavos > 0 ? formatCentavosMXN(stats.avg30dCentavos) : "N/A"}
                      </p>
                    </div>
                    <div className="kpi">
                      <p className="kpi-label">Mínimo Histórico</p>
                      <p className="kpi-value tabular" style={{ color: "#38bdf8" }}>
                        {stats.allTimeLowCentavos > 0 ? formatCentavosMXN(stats.allTimeLowCentavos) : "N/A"}
                      </p>
                    </div>
                    <div className="kpi">
                      <p className="kpi-label">Precio Objetivo</p>
                      <p className="kpi-value tabular" style={{ color: "#fda4af" }}>
                        {liveTargetMxn !== null
                          ? formatCentavosMXN(Math.round(liveTargetMxn * 100))
                          : "Sin definir"}
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="chart-box">
                <div className="chart-head">
                  <strong style={{ fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.04em", color: "#cbd5e1" }}>
                    Línea de tiempo Keepa (MXN)
                  </strong>
                  <div className="pill-row">
                    {([30, 90, "all"] as const).map((r) => (
                      <button
                        type="button"
                        className={`pill${state.modalRange === r ? " active-green" : ""}`}
                        onClick={() => {
                          state.modalRange = r;
                          render();
                        }}
                      >
                        {r === "all" ? "Todo" : `${r}D`}
                      </button>
                    ))}
                  </div>
                </div>
                {state.loadingHistory ? (
                  <div className="empty">Cargando historial de precios...</div>
                ) : (
                  renderHistorySvg(state.selectedHistory, state.modalRange, liveTargetMxn)
                )}
              </div>

              <form
                className="alert-bar"
                onSubmit={async (e: Event) => {
                  e.preventDefault();
                  if (liveTargetMxn === null) {
                    state.modalFeedback = { kind: "err", text: "Ingresa un precio objetivo válido." };
                    render();
                    return;
                  }
                  const channels: AlertChannel[] = [];
                  if (state.modalChannels.telegram) channels.push("telegram");
                  if (state.modalChannels.whatsapp) channels.push("whatsapp");
                  if (state.modalChannels.browser) channels.push("browser");
                  if (channels.length === 0) {
                    state.modalFeedback = { kind: "err", text: "Activa al menos un canal." };
                    render();
                    return;
                  }
                  try {
                    await createAlertRule({
                      productId: selectedProduct.id,
                      storeSlug: selectedProduct.storeSlug,
                      name: `Alerta ${selectedProduct.title.slice(0, 60)}`,
                      targetPriceCentavos: Math.round(liveTargetMxn * 100),
                      minDropPercent: state.modalMinDrop,
                      channels,
                    });
                    state.alertRules = await fetchAlertRules();
                    state.modalFeedback = {
                      kind: "ok",
                      text: `Alerta guardada (${formatCentavosMXN(Math.round(liveTargetMxn * 100))}) en ${channels.join(", ")}.`,
                    };
                  } catch (err) {
                    state.modalFeedback = {
                      kind: "err",
                      text: err instanceof Error ? err.message : "Error guardando alerta",
                    };
                  }
                  render();
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <strong style={{ fontSize: "13px", color: "#fff" }}>Configurar alertas de precio</strong>
                  <div className="pill-row">
                    {[20, 30].map((pct) => (
                      <button
                        type="button"
                        className="pill"
                        onClick={() => {
                          const eff = selectedProduct.latestPrice
                            ? getEffectiveCentavos(selectedProduct.latestPrice)
                            : 0;
                          if (eff > 0) {
                            state.modalTargetMxn = String(Math.round((eff * (100 - pct)) / 10000));
                            state.modalMinDrop = pct;
                            render();
                          }
                        }}
                      >
                        {`-${pct}%`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="alert-row">
                  <input
                    type="number"
                    className="input target-input tabular"
                    min="1"
                    step="1"
                    value={state.modalTargetMxn}
                    placeholder="$ MXN objetivo"
                    onInput={(e: Event) => {
                      state.modalTargetMxn = (e.target as HTMLInputElement).value;
                      state.modalMinDrop = null;
                    }}
                  />
                  <button
                    type="button"
                    className={`channel-toggle${state.modalChannels.telegram ? " on-sky" : ""}`}
                    onClick={() => {
                      state.modalChannels.telegram = !state.modalChannels.telegram;
                      render();
                    }}
                  >
                    Telegram
                  </button>
                  <button
                    type="button"
                    className={`channel-toggle${state.modalChannels.whatsapp ? " on-green" : ""}`}
                    onClick={() => {
                      state.modalChannels.whatsapp = !state.modalChannels.whatsapp;
                      render();
                    }}
                  >
                    WhatsApp
                  </button>
                  <button
                    type="button"
                    className={`channel-toggle${state.modalChannels.browser ? " on-amber" : ""}`}
                    onClick={() => {
                      state.modalChannels.browser = !state.modalChannels.browser;
                      render();
                    }}
                  >
                    Browser
                  </button>
                  <button type="submit" className="btn-primary">Guardar Alerta</button>
                </div>

                {state.modalFeedback ? (
                  <div
                    className={`banner${state.modalFeedback.kind === "err" ? " err" : ""}`}
                    style={{ marginTop: "10px", marginBottom: "0" }}
                  >
                    <span>{state.modalFeedback.text}</span>
                  </div>
                ) : null}
              </form>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );

  clearAndAppend(rootEl, app);
}

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.selectedProductId !== null) {
    state.selectedProductId = null;
    render();
  }
});

void loadAll();
