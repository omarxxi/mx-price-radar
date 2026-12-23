import { getChromeApi } from "../lib/chromeTypes.ts";
import {
  formatCentavosMXN,
  getEffectivePriceCentavos,
  getStoreDisplayName,
  type CreateAlertRulePayload,
  type CreateAlertRuleResponse,
  type ExtensionAlertChannel,
  type ExtractedPageProduct,
  type IngestProductResponse,
  type PriceHistoryPoint,
} from "../lib/format.ts";
import { clearAndAppend, h } from "../lib/jsx.ts";
import { PriceChartSvg } from "./PriceChartSvg.tsx";
import {
  extractProductFromHtml,
  findPriceBlockAnchor,
  isProductDetailPage,
} from "./extractor.ts";

const HOST_ELEMENT_ID = "mx-price-radar-host";

const SHADOW_STYLES = `
  :host {
    all: initial;
    display: block;
    margin: 14px 0;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    color: #f1f5f9;
  }
  * {
    box-sizing: border-box;
  }
  .mxr-card {
    background: #0f172a;
    border: 1px solid #1e293b;
    border-radius: 12px;
    overflow: hidden;
    box-shadow: 0 10px 25px rgba(2, 6, 23, 0.4);
    max-width: 440px;
  }
  .mxr-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px;
    background: #020617;
    border-bottom: 1px solid #1e293b;
  }
  .mxr-brand {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .mxr-badge-dot {
    width: 8px;
    height: 8px;
    border-radius: 9999px;
    background: #10b981;
  }
  .mxr-title {
    font-size: 13px;
    font-weight: 700;
    color: #f8fafc;
    margin: 0;
  }
  .mxr-store {
    font-size: 11px;
    color: #94a3b8;
  }
  .mxr-toggle-btn {
    background: #1e293b;
    color: #e2e8f0;
    border: 1px solid #334155;
    border-radius: 6px;
    padding: 4px 10px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }
  .mxr-toggle-btn:hover {
    background: #334155;
  }
  .mxr-body {
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .mxr-body.collapsed {
    display: none;
  }
  .mxr-pickup {
    font-size: 11px;
    color: #6ee7b7;
    background: rgba(16, 185, 129, 0.12);
    border: 1px solid rgba(16, 185, 129, 0.25);
    padding: 6px 10px;
    border-radius: 8px;
  }
  .mxr-stats-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
    margin-bottom: 8px;
  }
  .mxr-stat {
    background: #020617;
    border: 1px solid #1e293b;
    border-radius: 8px;
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .mxr-stat-label {
    font-size: 10px;
    color: #94a3b8;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .mxr-stat-value {
    font-size: 12px;
    font-weight: 700;
    color: #f8fafc;
  }
  .mxr-stat-current .mxr-stat-value { color: #34d399; }
  .mxr-stat-avg .mxr-stat-value { color: #fbbf24; }
  .mxr-stat-low .mxr-stat-value { color: #38bdf8; }
  .mxr-svg-chart {
    width: 100%;
    height: 112px;
    display: block;
    background: #020617;
    border: 1px solid #1e293b;
    border-radius: 8px;
  }
  .mxr-legend {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 6px;
    font-size: 10px;
    color: #94a3b8;
  }
  .mxr-legend-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .mxr-dot {
    width: 7px;
    height: 7px;
    border-radius: 9999px;
    display: inline-block;
  }
  .mxr-dot-green { background: #10b981; }
  .mxr-dot-amber { background: #f59e0b; }
  .mxr-dot-sky { background: #38bdf8; }
  .mxr-form {
    border-top: 1px solid #1e293b;
    padding-top: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .mxr-form-title {
    font-size: 12px;
    font-weight: 700;
    color: #f8fafc;
  }
  .mxr-input-row {
    display: flex;
    gap: 6px;
  }
  .mxr-input {
    flex: 1;
    background: #020617;
    border: 1px solid #334155;
    border-radius: 8px;
    padding: 7px 10px;
    color: #f8fafc;
    font-size: 12px;
  }
  .mxr-quick-btn {
    background: rgba(245, 158, 11, 0.16);
    border: 1px solid rgba(245, 158, 11, 0.4);
    color: #fcd34d;
    border-radius: 8px;
    padding: 0 10px;
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
  }
  .mxr-channels {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .mxr-channel-label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    color: #cbd5e1;
    background: #020617;
    border: 1px solid #334155;
    padding: 4px 8px;
    border-radius: 6px;
    cursor: pointer;
  }
  .mxr-submit-btn {
    background: #10b981;
    color: #020617;
    border: none;
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .mxr-submit-btn:hover { background: #34d399; }
  .mxr-submit-btn:disabled { opacity: 0.6; cursor: wait; }
  .mxr-feedback {
    font-size: 11px;
    padding: 6px 8px;
    border-radius: 6px;
  }
  .mxr-feedback-ok {
    background: rgba(16, 185, 129, 0.15);
    color: #6ee7b7;
    border: 1px solid rgba(16, 185, 129, 0.35);
  }
  .mxr-feedback-err {
    background: rgba(239, 68, 68, 0.15);
    color: #fca5a5;
    border: 1px solid rgba(239, 68, 68, 0.35);
  }
  .mxr-telemetry {
    font-size: 10px;
    color: #64748b;
  }
`;

interface WidgetState {
  collapsed: boolean;
  productId: string | null;
  history: PriceHistoryPoint[];
  telemetryStatus: string;
  targetPriceMxn: string;
  minDropPercent: number | null;
  channels: {
    telegram: boolean;
    whatsapp: boolean;
    browser: boolean;
  };
  submitting: boolean;
  feedback: { kind: "ok" | "err"; text: string } | null;
}

function sendRuntimeMessage<T>(message: unknown): Promise<T | null> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.runtime?.sendMessage) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const maybePromise = chromeApi.runtime.sendMessage<T>(message, (response) => {
        if (chromeApi.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response ?? null);
      });
      if (maybePromise && typeof (maybePromise as Promise<T>).then === "function") {
        (maybePromise as Promise<T>).then(resolve).catch(() => resolve(null));
      }
    } catch {
      resolve(null);
    }
  });
}

function mountWidget(product: ExtractedPageProduct): void {
  const existingHost = document.getElementById(HOST_ELEMENT_ID);
  if (existingHost) {
    existingHost.remove();
  }

  const anchor = findPriceBlockAnchor(document, product.storeSlug);
  const host = document.createElement("div");
  host.id = HOST_ELEMENT_ID;
  if (anchor && anchor.parentElement) {
    anchor.parentElement.insertBefore(host, anchor.nextSibling);
  } else {
    document.body.prepend(host);
  }

  const shadowRoot = host.attachShadow({ mode: "open" });
  const effectiveCentavos = getEffectivePriceCentavos(product);
  const defaultTargetMxn = Math.round((effectiveCentavos * 0.8) / 100);

  const state: WidgetState = {
    collapsed: false,
    productId: null,
    history: [],
    telemetryStatus: "Sincronizando telemetría con MX Price Radar...",
    targetPriceMxn: String(defaultTargetMxn),
    minDropPercent: 20,
    channels: {
      telegram: true,
      whatsapp: false,
      browser: true,
    },
    submitting: false,
    feedback: null,
  };

  const render = (): void => {
    const pickupText = product.branchPickup
      ? [
          product.branchPickup.branchName,
          product.branchPickup.postalCode ? `C.P. ${product.branchPickup.postalCode}` : null,
          product.branchPickup.availabilityText ??
            (product.branchPickup.available
              ? "Recoge en tienda disponible"
              : "Solo envío"),
        ]
          .filter(Boolean)
          .join(" · ")
      : null;

    const handleSubmit = async (event: Event): Promise<void> => {
      event.preventDefault();
      const numericMxn = Number.parseFloat(state.targetPriceMxn);
      if (!Number.isFinite(numericMxn) || numericMxn <= 0) {
        state.feedback = { kind: "err", text: "Ingresa un precio objetivo válido en MXN." };
        render();
        return;
      }

      const selectedChannels: ExtensionAlertChannel[] = [];
      if (state.channels.telegram) selectedChannels.push("telegram");
      if (state.channels.whatsapp) selectedChannels.push("whatsapp");
      if (state.channels.browser) selectedChannels.push("browser");

      if (selectedChannels.length === 0) {
        state.feedback = { kind: "err", text: "Activa al menos un canal de alerta." };
        render();
        return;
      }

      state.submitting = true;
      state.feedback = null;
      render();

      const payload: CreateAlertRulePayload = {
        productId: state.productId,
        storeSlug: product.storeSlug,
        name: `Alerta ${product.title.slice(0, 60)}`,
        targetPriceCentavos: Math.round(numericMxn * 100),
        minDropPercent: state.minDropPercent,
        includePromoPrice: true,
        requireInStock: true,
        channels: selectedChannels,
      };

      const response = await sendRuntimeMessage<CreateAlertRuleResponse>({
        type: "CREATE_ALERT_RULE",
        payload,
      });

      state.submitting = false;
      if (response?.ok) {
        state.feedback = {
          kind: "ok",
          text: `Alerta guardada (${formatCentavosMXN(payload.targetPriceCentavos)}) en ${selectedChannels.join(", ")}.`,
        };
      } else {
        state.feedback = {
          kind: "err",
          text: response?.error ?? "Backend no disponible en http://localhost:3001.",
        };
      }
      render();
    };

    const styleNode = document.createElement("style");
    styleNode.textContent = SHADOW_STYLES;

    const widgetTree = (
      <div className="mxr-card">
        <div className="mxr-header">
          <div className="mxr-brand">
            <span className="mxr-badge-dot" />
            <div>
              <p className="mxr-title">MX Price Radar</p>
              <span className="mxr-store">
                {getStoreDisplayName(product.storeSlug)} · SKU {product.externalSku}
              </span>
            </div>
          </div>
          <button
            type="button"
            className="mxr-toggle-btn"
            onClick={() => {
              state.collapsed = !state.collapsed;
              render();
            }}
          >
            {state.collapsed ? "Mostrar" : "Ocultar"}
          </button>
        </div>

        <div className={`mxr-body${state.collapsed ? " collapsed" : ""}`}>
          {pickupText ? <div className="mxr-pickup">{`📍 ${pickupText}`}</div> : null}

          <PriceChartSvg
            currentCentavos={effectiveCentavos}
            history={state.history}
          />

          <form className="mxr-form" onSubmit={(e: Event) => void handleSubmit(e)}>
            <span className="mxr-form-title">Track &amp; Alert Me</span>
            <div className="mxr-input-row">
              <input
                type="number"
                min="1"
                step="1"
                className="mxr-input"
                placeholder="Precio objetivo MXN"
                value={state.targetPriceMxn}
                onInput={(e: Event) => {
                  const target = e.target as HTMLInputElement;
                  state.targetPriceMxn = target.value;
                  state.minDropPercent = null;
                }}
              />
              <button
                type="button"
                className="mxr-quick-btn"
                onClick={() => {
                  state.targetPriceMxn = String(Math.round((effectiveCentavos * 0.8) / 100));
                  state.minDropPercent = 20;
                  render();
                }}
              >
                -20% drop
              </button>
            </div>

            <div className="mxr-channels">
              <label className="mxr-channel-label">
                <input
                  type="checkbox"
                  checked={state.channels.telegram}
                  onChange={(e: Event) => {
                    state.channels.telegram = (e.target as HTMLInputElement).checked;
                  }}
                />
                Telegram
              </label>
              <label className="mxr-channel-label">
                <input
                  type="checkbox"
                  checked={state.channels.whatsapp}
                  onChange={(e: Event) => {
                    state.channels.whatsapp = (e.target as HTMLInputElement).checked;
                  }}
                />
                WhatsApp
              </label>
              <label className="mxr-channel-label">
                <input
                  type="checkbox"
                  checked={state.channels.browser}
                  onChange={(e: Event) => {
                    state.channels.browser = (e.target as HTMLInputElement).checked;
                  }}
                />
                Browser
              </label>
            </div>

            <button
              type="submit"
              className="mxr-submit-btn"
              disabled={state.submitting}
            >
              {state.submitting ? "Guardando alerta..." : "Activar alerta de precio"}
            </button>

            {state.feedback ? (
              <div
                className={`mxr-feedback ${
                  state.feedback.kind === "ok" ? "mxr-feedback-ok" : "mxr-feedback-err"
                }`}
              >
                {state.feedback.text}
              </div>
            ) : null}
          </form>

          <div className="mxr-telemetry">{state.telemetryStatus}</div>
        </div>
      </div>
    );

    const container = document.createDocumentFragment();
    container.appendChild(styleNode);
    container.appendChild(widgetTree);
    clearAndAppend(shadowRoot, container);
  };

  render();

  // Send passive telemetry in background via service worker (avoids Mixed Content on HTTPS retail sites)
  void sendRuntimeMessage<IngestProductResponse>({
    type: "INGEST_PRODUCT",
    payload: product,
  }).then((res) => {
    if (res?.ok) {
      state.productId = res.productId ?? null;
      state.history = res.history ?? [];
      state.telemetryStatus = `Historial sincronizado (${state.history.length} puntos en MXN).`;
    } else {
      state.telemetryStatus =
        "Modo local: inicia el backend (localhost:3001) para sincronizar historial.";
    }
    render();
  });
}

let lastProcessedUrl = "";

function inspectCurrentPage(): void {
  const currentUrl = window.location.href;
  if (currentUrl === lastProcessedUrl && document.getElementById(HOST_ELEMENT_ID)) {
    return;
  }

  const html = document.documentElement.outerHTML;
  if (!isProductDetailPage(currentUrl, html)) {
    return;
  }

  const product = extractProductFromHtml(currentUrl, html);
  if (!product) {
    return;
  }

  lastProcessedUrl = currentUrl;
  mountWidget(product);
}

inspectCurrentPage();

window.addEventListener("popstate", () => {
  setTimeout(inspectCurrentPage, 400);
});

// Handle client-side SPA route transitions on VTEX / Next.js retail sites
let observedUrl = window.location.href;
window.setInterval(() => {
  if (window.location.href !== observedUrl) {
    observedUrl = window.location.href;
    setTimeout(inspectCurrentPage, 600);
  }
}, 1500);
