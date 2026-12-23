import type { BranchPickupMetadata, ScraperStoreSlug } from "../scrapers/types.ts";
import type { DealFlag } from "./dealDetector.ts";

export type WhatsAppProvider = "cloud_api" | "callmebot";

export interface NotifierConfig {
  telegramBotToken?: string;
  telegramChatId?: string;
  whatsappProvider: WhatsAppProvider;
  whatsappToken?: string;
  whatsappPhoneId?: string;
  whatsappRecipientPhone?: string;
}

export interface DealAlertPayload {
  alertId?: string;
  productId: string;
  storeSlug: ScraperStoreSlug;
  storeName: string;
  productTitle: string;
  productUrl: string;
  imageUrl?: string | null;
  flag: DealFlag;
  previousAvgCentavos: number;
  newPriceCentavos: number;
  discountPercent: number;
  isAllTimeLow?: boolean;
  promoLabel?: string | null;
  branchPickup?: BranchPickupMetadata | null;
  createdAt?: string;
}

export interface ChannelDeliveryResult {
  channel: "telegram" | "whatsapp";
  sent: boolean;
  method?: string;
  statusCode?: number;
  error?: string;
}

export interface MultiChannelDeliveryReport {
  telegram: ChannelDeliveryResult;
  whatsapp: ChannelDeliveryResult;
  deliveredChannels: Array<"telegram" | "whatsapp">;
}

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

const STORE_DISPLAY_NAMES: Record<ScraperStoreSlug, string> = {
  "amazon-mx": "Amazon México",
  "mercadolibre-mx": "Mercado Libre México",
  liverpool: "Liverpool México",
  elektra: "Elektra México",
  chedraui: "Chedraui México",
  "palacio-de-hierro": "El Palacio de Hierro",
  coppel: "Coppel México",
  "walmart-mx": "Walmart México",
  cyberpuerta: "Cyberpuerta",
  ddtech: "DDTech",
  sanborns: "Sanborns",
  "sears-mx": "Sears México",
  generic: "Tienda MX",
};

export function getStoreDisplayName(slug: ScraperStoreSlug): string {
  return STORE_DISPLAY_NAMES[slug] ?? slug;
}

export function formatMxnFromCentavos(centavos: number): string {
  return (
    new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(centavos / 100) + " MXN"
  );
}

export function getDealBadge(flag: DealFlag): string {
  return flag === "potential_glitch" ? "🚨 POSIBLE BUGAZO" : "🔥 OFERTA ELECTRÓNICA";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatPickupSummary(pickup: BranchPickupMetadata | null | undefined): string {
  if (!pickup) {
    return "Envío a domicilio";
  }
  const parts: string[] = [];
  if (pickup.branchName) parts.push(pickup.branchName);
  if (pickup.postalCode) parts.push(`C.P. ${pickup.postalCode}`);
  if (pickup.city) parts.push(pickup.city);
  if (pickup.availabilityText) {
    parts.push(pickup.availabilityText);
  } else if (pickup.estimatedPickup) {
    parts.push(pickup.estimatedPickup);
  } else if (pickup.available) {
    parts.push("Recoge en tienda disponible");
  } else {
    parts.push("Sin recolección en sucursal");
  }
  return parts.join(" · ");
}

export function formatTelegramHtmlMessage(alert: DealAlertPayload): string {
  const badge = getDealBadge(alert.flag);
  const prevPrice = formatMxnFromCentavos(alert.previousAvgCentavos);
  const newPrice = formatMxnFromCentavos(alert.newPriceCentavos);
  const pickupInfo = formatPickupSummary(alert.branchPickup);
  const lines = [
    `<b>${badge}</b>`,
    `🏬 <b>Tienda:</b> ${escapeHtml(alert.storeName)}`,
    `📦 <b>Producto:</b> ${escapeHtml(alert.productTitle)}`,
    `💸 <b>Precio anterior (prom.):</b> <s>${escapeHtml(prevPrice)}</s>`,
    `✅ <b>Nuevo Precio:</b> <b>${escapeHtml(newPrice)}</b> (-${alert.discountPercent.toFixed(1)}%)${
      alert.promoLabel ? ` <i>(${escapeHtml(alert.promoLabel)})</i>` : ""
    }`,
    `📍 <b>Sucursal / Recolección:</b> ${escapeHtml(pickupInfo)}`,
  ];

  if (alert.isAllTimeLow) {
    lines.push("🏆 <b>¡Mínimo histórico registrado!</b>");
  }

  lines.push(`🔗 <a href="${escapeHtml(alert.productUrl)}">Ver oferta en ${escapeHtml(alert.storeName)}</a>`);
  return lines.join("\n");
}

export function formatPlainTextMessage(alert: DealAlertPayload): string {
  const badge = getDealBadge(alert.flag);
  const prevPrice = formatMxnFromCentavos(alert.previousAvgCentavos);
  const newPrice = formatMxnFromCentavos(alert.newPriceCentavos);
  const pickupInfo = formatPickupSummary(alert.branchPickup);

  const lines = [
    `${badge}`,
    `Tienda: ${alert.storeName}`,
    `Producto: ${alert.productTitle}`,
    `Antes: ${prevPrice} -> Ahora: *${newPrice}* (-${alert.discountPercent.toFixed(1)}%)`,
    `Sucursal/Envío: ${pickupInfo}`,
  ];

  if (alert.isAllTimeLow) {
    lines.push("Mínimo histórico!");
  }

  lines.push(`Link: ${alert.productUrl}`);
  return lines.join("\n");
}

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.startsWith("your_");
}

/**
 * Sends a Telegram alert using sendPhoto when imageUrl is provided,
 * automatically falling back to sendMessage if no image is present or sendPhoto fails.
 */
export async function sendTelegramAlert(
  alert: DealAlertPayload,
  cfg: Pick<NotifierConfig, "telegramBotToken" | "telegramChatId">,
  fetchImpl: FetchLike = fetch,
): Promise<ChannelDeliveryResult> {
  if (isPlaceholder(cfg.telegramBotToken) || isPlaceholder(cfg.telegramChatId)) {
    return {
      channel: "telegram",
      sent: false,
      error: "Telegram credentials not configured",
    };
  }

  const token = cfg.telegramBotToken as string;
  const chatId = cfg.telegramChatId as string;
  const htmlMessage = formatTelegramHtmlMessage(alert);

  // 1. Try sendPhoto when product imageUrl is available
  if (alert.imageUrl) {
    try {
      const photoRes = await fetchImpl(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          photo: alert.imageUrl,
          caption: htmlMessage,
          parse_mode: "HTML",
        }),
      });

      if (photoRes.ok) {
        return {
          channel: "telegram",
          sent: true,
          method: "sendPhoto",
          statusCode: photoRes.status,
        };
      }
    } catch {
      // Fall through to sendMessage
    }
  }

  // 2. Fallback to sendMessage
  try {
    const msgRes = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlMessage,
        parse_mode: "HTML",
        disable_web_page_preview: false,
      }),
    });

    if (msgRes.ok) {
      return {
        channel: "telegram",
        sent: true,
        method: "sendMessage",
        statusCode: msgRes.status,
      };
    }

    const bodyText = await msgRes.text().catch(() => "");
    return {
      channel: "telegram",
      sent: false,
      method: "sendMessage",
      statusCode: msgRes.status,
      error: bodyText || `Telegram HTTP ${msgRes.status}`,
    };
  } catch (error) {
    return {
      channel: "telegram",
      sent: false,
      method: "sendMessage",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Sends a WhatsApp alert using either the CallMeBot HTTP GET driver or
 * Meta Graph API v21.0 Cloud API driver based on WHATSAPP_PROVIDER.
 */
export async function sendWhatsAppAlert(
  alert: DealAlertPayload,
  cfg: Pick<
    NotifierConfig,
    "whatsappProvider" | "whatsappToken" | "whatsappPhoneId" | "whatsappRecipientPhone"
  >,
  fetchImpl: FetchLike = fetch,
): Promise<ChannelDeliveryResult> {
  if (isPlaceholder(cfg.whatsappToken) || isPlaceholder(cfg.whatsappPhoneId)) {
    return {
      channel: "whatsapp",
      sent: false,
      error: "WhatsApp credentials not configured",
    };
  }

  const token = cfg.whatsappToken as string;
  const phoneId = cfg.whatsappPhoneId as string;
  const text = formatPlainTextMessage(alert);

  try {
    if (cfg.whatsappProvider === "callmebot") {
      const url = new URL("https://api.callmebot.com/whatsapp.php");
      url.searchParams.set("phone", cfg.whatsappRecipientPhone || phoneId);
      url.searchParams.set("text", text);
      url.searchParams.set("apikey", token);

      const response = await fetchImpl(url.toString(), { method: "GET" });
      if (response.ok) {
        return {
          channel: "whatsapp",
          sent: true,
          method: "callmebot",
          statusCode: response.status,
        };
      }
      const errBody = await response.text().catch(() => "");
      return {
        channel: "whatsapp",
        sent: false,
        method: "callmebot",
        statusCode: response.status,
        error: errBody || `CallMeBot HTTP ${response.status}`,
      };
    }

    // Meta WhatsApp Cloud API v21.0
    const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`;
    const recipient = cfg.whatsappRecipientPhone || phoneId;
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: recipient,
        type: "text",
        text: {
          preview_url: true,
          body: text,
        },
      }),
    });

    if (response.ok) {
      return {
        channel: "whatsapp",
        sent: true,
        method: "cloud_api",
        statusCode: response.status,
      };
    }

    const errBody = await response.text().catch(() => "");
    return {
      channel: "whatsapp",
      sent: false,
      method: "cloud_api",
      statusCode: response.status,
      error: errBody || `WhatsApp Cloud API HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      channel: "whatsapp",
      sent: false,
      method: cfg.whatsappProvider,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export class NotifierService {
  private readonly cfg: NotifierConfig;
  private readonly fetchImpl: FetchLike;

  public constructor(cfg: NotifierConfig, fetchImpl: FetchLike = fetch) {
    this.cfg = cfg;
    this.fetchImpl = fetchImpl;
  }

  public async sendAll(alert: DealAlertPayload): Promise<MultiChannelDeliveryReport> {
    const [telegram, whatsapp] = await Promise.all([
      sendTelegramAlert(alert, this.cfg, this.fetchImpl),
      sendWhatsAppAlert(alert, this.cfg, this.fetchImpl),
    ]);

    const deliveredChannels: Array<"telegram" | "whatsapp"> = [];
    if (telegram.sent) deliveredChannels.push("telegram");
    if (whatsapp.sent) deliveredChannels.push("whatsapp");

    return {
      telegram,
      whatsapp,
      deliveredChannels,
    };
  }
}
