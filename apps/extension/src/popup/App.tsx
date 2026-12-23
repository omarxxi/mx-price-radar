import { getChromeApi } from "../lib/chromeTypes.ts";
import {
  formatCentavosMXN,
  type DealSummaryItem,
  type PopupSummaryResponse,
} from "../lib/format.ts";
import { clearAndAppend, h } from "../lib/jsx.ts";

const DEFAULT_API_BASE = "http://localhost:3001";
const DEFAULT_WEB_DASHBOARD = "http://localhost:5173";

function openInNewTab(url: string): void {
  const chromeApi = getChromeApi();
  if (chromeApi?.tabs?.create) {
    void chromeApi.tabs.create({ url });
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

async function fetchPopupSummary(): Promise<PopupSummaryResponse> {
  const chromeApi = getChromeApi();
  if (chromeApi?.runtime?.sendMessage) {
    const response = await new Promise<PopupSummaryResponse | null>((resolve) => {
      try {
        const maybePromise = chromeApi.runtime.sendMessage<PopupSummaryResponse>(
          { type: "GET_POPUP_SUMMARY" },
          (res) => {
            if (chromeApi.runtime.lastError) {
              resolve(null);
              return;
            }
            resolve(res ?? null);
          },
        );
        if (
          maybePromise &&
          typeof (maybePromise as Promise<PopupSummaryResponse>).then === "function"
        ) {
          (maybePromise as Promise<PopupSummaryResponse>)
            .then(resolve)
            .catch(() => resolve(null));
        }
      } catch {
        resolve(null);
      }
    });

    if (response) {
      return response;
    }
  }

  // Fallback direct fetch when popup runs outside extension context
  try {
    const [dealsRes, productsRes] = await Promise.all([
      fetch(`${DEFAULT_API_BASE}/api/deals?limit=5`),
      fetch(`${DEFAULT_API_BASE}/api/products`),
    ]);
    if (!dealsRes.ok || !productsRes.ok) {
      return {
        ok: false,
        online: false,
        activeTrackedCount: 0,
        deals: [],
        webDashboardUrl: DEFAULT_WEB_DASHBOARD,
        error: "No se pudo conectar con el backend.",
      };
    }
    const dealsData = (await dealsRes.json()) as { deals?: DealSummaryItem[] };
    const productsData = (await productsRes.json()) as {
      products?: Array<{ isActive?: boolean }>;
    };

    return {
      ok: true,
      online: true,
      activeTrackedCount: (productsData.products ?? []).filter((p) => p.isActive !== false).length,
      deals: (dealsData.deals ?? []).slice(0, 5),
      webDashboardUrl: DEFAULT_WEB_DASHBOARD,
    };
  } catch {
    return {
      ok: false,
      online: false,
      activeTrackedCount: 0,
      deals: [],
      webDashboardUrl: DEFAULT_WEB_DASHBOARD,
      error: "Inicia el backend en http://localhost:3001",
    };
  }
}

export function renderPopupApp(container: Element): void {
  const renderView = (state: {
    loading: boolean;
    summary: PopupSummaryResponse;
  }): void => {
    const { loading, summary } = state;

    const dealItems = summary.deals.slice(0, 5).map((deal) => {
      const isGlitch = deal.severity === "potential_glitch";
      const badge =
        deal.badge ?? (isGlitch ? "🚨 POSIBLE BUGAZO" : "🔥 OFERTA ELECTRÓNICA");
      const priceText =
        deal.formattedNewPrice ?? formatCentavosMXN(deal.detectedPriceCentavos);
      const titleText = deal.productTitle ?? deal.summary;
      const storeText = deal.storeName ?? deal.storeSlug ?? "Tienda MX";

      return (
        <button
          type="button"
          className="deal-card"
          onClick={() => {
            if (deal.productUrl) {
              openInNewTab(deal.productUrl);
            } else {
              openInNewTab(summary.webDashboardUrl);
            }
          }}
        >
          <div className="deal-top">
            <span className={`deal-badge${isGlitch ? " glitch" : ""}`}>{badge}</span>
            <span className="deal-drop">{`-${deal.dropPercent.toFixed(1)}%`}</span>
          </div>
          <p className="deal-title">{titleText}</p>
          <div className="deal-meta">
            <span className="deal-store">{storeText}</span>
            <span className="deal-price">{priceText}</span>
          </div>
        </button>
      );
    });

    const node = (
      <div className="popup-shell">
        <header className="popup-header">
          <div>
            <h1 className="popup-title">MX Price Radar</h1>
            <p className="popup-subtitle">Monitor Keepa MXN &amp; Alertas</p>
          </div>
          <span className={`status-pill${summary.online ? " online" : ""}`}>
            {loading ? "..." : summary.online ? "En línea" : "Offline"}
          </span>
        </header>

        <section className="stats-bar">
          <div className="tracked-card">
            <span className="tracked-label">Productos activos</span>
            <span className="tracked-count">
              {loading ? "—" : String(summary.activeTrackedCount)}
            </span>
          </div>
          <button
            type="button"
            className="dashboard-btn"
            onClick={() => openInNewTab(summary.webDashboardUrl)}
          >
            Abrir Dashboard Web
          </button>
        </section>

        <section className="deals-section">
          <div className="section-head">
            <h2 className="section-title">Últimas 5 ofertas de electrónica</h2>
            <button
              type="button"
              className="refresh-btn"
              onClick={() => {
                renderView({ loading: true, summary });
                void fetchPopupSummary().then((next) =>
                  renderView({ loading: false, summary: next }),
                );
              }}
            >
              Actualizar
            </button>
          </div>

          {loading ? (
            <div className="empty-state">Cargando ofertas recientes...</div>
          ) : !summary.online ? (
            <div className="empty-state">
              Backend desconectado. {summary.error ?? "Verifica http://localhost:3001."}
            </div>
          ) : dealItems.length === 0 ? (
            <div className="empty-state">
              Aún no hay ofertas detectadas. Navega en Elektra, Chedraui, Liverpool o Palacio para
              registrar precios.
            </div>
          ) : (
            <div className="deals-list">{dealItems}</div>
          )}
        </section>
      </div>
    );

    clearAndAppend(container, node);
  };

  renderView({
    loading: true,
    summary: {
      ok: false,
      online: false,
      activeTrackedCount: 0,
      deals: [],
      webDashboardUrl: DEFAULT_WEB_DASHBOARD,
    },
  });

  void fetchPopupSummary().then((summary) => {
    renderView({ loading: false, summary });
  });
}

export function App(): Node {
  const wrapper = document.createElement("div");
  renderPopupApp(wrapper);
  return wrapper;
}
