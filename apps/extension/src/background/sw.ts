import { getChromeApi } from "../lib/chromeTypes.ts";
import type {
  CreateAlertRulePayload,
  CreateAlertRuleResponse,
  DealSummaryItem,
  ExtractedPageProduct,
  IngestProductResponse,
  PopupSummaryResponse,
  PriceHistoryPoint,
} from "../lib/format.ts";

const POLL_ALARM_NAME = "mx-price-radar-poll-unread";
const POLL_INTERVAL_MINUTES = 2;
const DEFAULT_API_BASE = "http://localhost:3001";
const DEFAULT_WEB_DASHBOARD = "http://localhost:5173";
const STORAGE_KEY_NOTIFICATION_URLS = "notificationUrls";

interface UnreadAlertItem {
  id: string;
  badge: string;
  storeName: string;
  productTitle: string;
  productUrl: string;
  imageUrl?: string | null;
  formattedNewPrice: string;
  discountPercent: number;
}

interface UnreadAlertsResponse {
  unreadCount: number;
  alerts: UnreadAlertItem[];
}

const memoryNotificationUrls = new Map<string, string>();

async function getConfigUrls(): Promise<{ apiBase: string; webDashboardUrl: string }> {
  const chromeApi = getChromeApi();
  if (!chromeApi?.storage?.local) {
    return { apiBase: DEFAULT_API_BASE, webDashboardUrl: DEFAULT_WEB_DASHBOARD };
  }
  const stored = await chromeApi.storage.local.get(["apiBaseUrl", "webDashboardUrl"]);
  const apiBase =
    typeof stored["apiBaseUrl"] === "string" && stored["apiBaseUrl"].trim().length > 0
      ? stored["apiBaseUrl"].trim().replace(/\/+$/, "")
      : DEFAULT_API_BASE;
  const webDashboardUrl =
    typeof stored["webDashboardUrl"] === "string" && stored["webDashboardUrl"].trim().length > 0
      ? stored["webDashboardUrl"].trim().replace(/\/+$/, "")
      : DEFAULT_WEB_DASHBOARD;

  return { apiBase, webDashboardUrl };
}

async function persistNotificationUrl(notificationId: string, url: string): Promise<void> {
  memoryNotificationUrls.set(notificationId, url);
  const chromeApi = getChromeApi();
  if (!chromeApi?.storage?.local) return;

  const existing = await chromeApi.storage.local.get(STORAGE_KEY_NOTIFICATION_URLS);
  const currentMap =
    existing[STORAGE_KEY_NOTIFICATION_URLS] &&
    typeof existing[STORAGE_KEY_NOTIFICATION_URLS] === "object"
      ? (existing[STORAGE_KEY_NOTIFICATION_URLS] as Record<string, string>)
      : {};

  // Keep storage bounded to the latest 100 notification URLs
  const entries = Object.entries({ ...currentMap, [notificationId]: url }).slice(-100);
  await chromeApi.storage.local.set({
    [STORAGE_KEY_NOTIFICATION_URLS]: Object.fromEntries(entries),
  });
}

async function consumeNotificationUrl(notificationId: string): Promise<string | null> {
  const fromMemory = memoryNotificationUrls.get(notificationId);
  memoryNotificationUrls.delete(notificationId);

  const chromeApi = getChromeApi();
  if (!chromeApi?.storage?.local) {
    return fromMemory ?? null;
  }

  const existing = await chromeApi.storage.local.get(STORAGE_KEY_NOTIFICATION_URLS);
  const currentMap =
    existing[STORAGE_KEY_NOTIFICATION_URLS] &&
    typeof existing[STORAGE_KEY_NOTIFICATION_URLS] === "object"
      ? ({ ...(existing[STORAGE_KEY_NOTIFICATION_URLS] as Record<string, string>) })
      : {};

  const resolvedUrl = fromMemory ?? currentMap[notificationId] ?? null;
  if (notificationId in currentMap) {
    delete currentMap[notificationId];
    await chromeApi.storage.local.set({
      [STORAGE_KEY_NOTIFICATION_URLS]: currentMap,
    });
  }

  return resolvedUrl;
}

function getFallbackIconUrl(): string {
  const chromeApi = getChromeApi();
  return chromeApi?.runtime?.getURL
    ? chromeApi.runtime.getURL("icons/icon-128.png")
    : "icons/icon-128.png";
}

function createNativeDealNotification(alert: UnreadAlertItem): void {
  const chromeApi = getChromeApi();
  if (!chromeApi?.notifications) return;

  const notificationId = `mx-deal-${alert.id}`;
  const fallbackIcon = getFallbackIconUrl();
  const baseOptions = {
    type: "basic" as const,
    title: `${alert.badge} · ${alert.storeName}`,
    message: `${alert.productTitle}\n${alert.formattedNewPrice} (-${alert.discountPercent.toFixed(1)}%)`,
    priority: 2,
  };

  void persistNotificationUrl(notificationId, alert.productUrl);

  const preferredIcon = alert.imageUrl && alert.imageUrl.startsWith("https://")
    ? alert.imageUrl
    : fallbackIcon;

  chromeApi.notifications.create(
    notificationId,
    { ...baseOptions, iconUrl: preferredIcon },
    () => {
      // Retry with bundled extension icon if remote thumbnail failed to load
      if (chromeApi.runtime.lastError && preferredIcon !== fallbackIcon) {
        chromeApi.notifications.create(notificationId, {
          ...baseOptions,
          iconUrl: fallbackIcon,
        });
      }
    },
  );
}

async function pollUnreadAlerts(): Promise<void> {
  try {
    const { apiBase } = await getConfigUrls();
    const response = await fetch(`${apiBase}/api/alerts/unread?markAsRead=true`);
    if (!response.ok) return;

    const payload = (await response.json()) as UnreadAlertsResponse;
    for (const alert of payload.alerts ?? []) {
      createNativeDealNotification(alert);
    }
  } catch {
    // Backend may be offline while browsing; next alarm tick retries automatically.
  }
}

async function handleIngestProduct(
  product: ExtractedPageProduct,
): Promise<IngestProductResponse> {
  try {
    const { apiBase } = await getConfigUrls();
    const ingestRes = await fetch(`${apiBase}/api/products/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: product.url,
        storeSlug: product.storeSlug,
        externalSku: product.externalSku,
        title: product.title,
        brand: product.brand,
        category: product.category,
        imageUrl: product.imageUrl,
        listPriceCentavos: product.listPriceCentavos,
        promoPriceCentavos: product.promoPriceCentavos,
        promoLabel: product.promoLabel,
        stockStatus: product.stockStatus,
        branchPickup: product.branchPickup,
        capturedAt: product.capturedAt,
      }),
    });

    if (!ingestRes.ok) {
      return { ok: false, history: [], error: `Ingest HTTP ${ingestRes.status}` };
    }

    const ingestData = (await ingestRes.json()) as {
      productId: string;
      pricePointId: string;
      dealEventId?: string | null;
    };

    let history: PriceHistoryPoint[] = [];
    const historyRes = await fetch(
      `${apiBase}/api/products/${encodeURIComponent(ingestData.productId)}/history`,
    );
    if (historyRes.ok) {
      const historyData = (await historyRes.json()) as { history?: PriceHistoryPoint[] };
      history = historyData.history ?? [];
    }

    return {
      ok: true,
      productId: ingestData.productId,
      pricePointId: ingestData.pricePointId,
      dealEventId: ingestData.dealEventId ?? null,
      history,
    };
  } catch (error) {
    return {
      ok: false,
      history: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function handleCreateAlertRule(
  payload: CreateAlertRulePayload,
): Promise<CreateAlertRuleResponse> {
  try {
    const { apiBase } = await getConfigUrls();
    const response = await fetch(`${apiBase}/api/alert-rules`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId: payload.productId,
        storeSlug: payload.storeSlug,
        name: payload.name,
        targetPriceCentavos: payload.targetPriceCentavos,
        minDropPercent: payload.minDropPercent ?? null,
        includePromoPrice: payload.includePromoPrice ?? true,
        requireInStock: payload.requireInStock ?? true,
        channels: payload.channels,
      }),
    });

    if (!response.ok) {
      return { ok: false, error: `Error HTTP ${response.status} al guardar la alerta` };
    }

    const data = (await response.json()) as { id: string };
    return { ok: true, id: data.id };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function handleGetPopupSummary(): Promise<PopupSummaryResponse> {
  const { apiBase, webDashboardUrl } = await getConfigUrls();
  try {
    const [dealsRes, productsRes] = await Promise.all([
      fetch(`${apiBase}/api/deals?limit=5`),
      fetch(`${apiBase}/api/products`),
    ]);

    if (!dealsRes.ok || !productsRes.ok) {
      return {
        ok: false,
        online: false,
        activeTrackedCount: 0,
        deals: [],
        webDashboardUrl,
        error: `Backend respondió HTTP ${dealsRes.status}/${productsRes.status}`,
      };
    }

    const dealsData = (await dealsRes.json()) as { deals?: DealSummaryItem[] };
    const productsData = (await productsRes.json()) as {
      products?: Array<{ isActive?: boolean }>;
    };

    const activeTrackedCount = (productsData.products ?? []).filter(
      (p) => p.isActive !== false,
    ).length;

    return {
      ok: true,
      online: true,
      activeTrackedCount,
      deals: (dealsData.deals ?? []).slice(0, 5),
      webDashboardUrl,
    };
  } catch (error) {
    return {
      ok: false,
      online: false,
      activeTrackedCount: 0,
      deals: [],
      webDashboardUrl,
      error: error instanceof Error ? error.message : "Backend offline",
    };
  }
}

function ensurePollingAlarm(): void {
  const chromeApi = getChromeApi();
  chromeApi?.alarms?.create(POLL_ALARM_NAME, {
    delayInMinutes: 0.1,
    periodInMinutes: POLL_INTERVAL_MINUTES,
  });
}

const chromeApi = getChromeApi();

if (chromeApi) {
  chromeApi.runtime.onInstalled.addListener(() => {
    ensurePollingAlarm();
    void pollUnreadAlerts();
  });

  chromeApi.runtime.onStartup.addListener(() => {
    ensurePollingAlarm();
    void pollUnreadAlerts();
  });

  chromeApi.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === POLL_ALARM_NAME) {
      void pollUnreadAlerts();
    }
  });

  chromeApi.notifications.onClicked.addListener((notificationId) => {
    void consumeNotificationUrl(notificationId).then((url) => {
      if (url) {
        void chromeApi.tabs.create({ url });
      }
      chromeApi.notifications.clear(notificationId);
    });
  });

  chromeApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (typeof message !== "object" || message === null || !("type" in message)) {
      return false;
    }

    const msg = message as { type: string; payload?: unknown };

    if (msg.type === "MX_PRICE_RADAR_PING") {
      sendResponse({ ok: true, service: "mx-price-radar-sw" });
      return false;
    }

    if (msg.type === "INGEST_PRODUCT" && msg.payload) {
      void handleIngestProduct(msg.payload as ExtractedPageProduct).then(sendResponse);
      return true;
    }

    if (msg.type === "CREATE_ALERT_RULE" && msg.payload) {
      void handleCreateAlertRule(msg.payload as CreateAlertRulePayload).then(sendResponse);
      return true;
    }

    if (msg.type === "GET_POPUP_SUMMARY") {
      void handleGetPopupSummary().then(sendResponse);
      return true;
    }

    return false;
  });
}
