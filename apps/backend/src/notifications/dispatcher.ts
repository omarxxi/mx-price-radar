import type { AlertChannel } from "@mx-price-radar/shared";
import type { AppConfig } from "../config.js";

export interface DealNotificationPayload {
  title: string;
  body: string;
  productUrl: string;
}

export class NotificationDispatcher {
  public constructor(private readonly appConfig: AppConfig) {}

  public async send(
    channels: ReadonlyArray<AlertChannel>,
    payload: DealNotificationPayload,
  ): Promise<AlertChannel[]> {
    const delivered: AlertChannel[] = [];

    for (const channel of channels) {
      if (channel === "telegram") {
        const sent = await this.sendTelegram(payload);
        if (sent) {
          delivered.push("telegram");
        }
      } else if (channel === "whatsapp") {
        const sent = await this.sendWhatsApp(payload);
        if (sent) {
          delivered.push("whatsapp");
        }
      }
    }

    return delivered;
  }

  private async sendTelegram(payload: DealNotificationPayload): Promise<boolean> {
    const token = this.appConfig.TELEGRAM_BOT_TOKEN;
    const chatId = this.appConfig.TELEGRAM_CHAT_ID;
    if (!token || !chatId || token.startsWith("your_")) {
      return false;
    }

    const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: `${payload.title}\n\n${payload.body}\n${payload.productUrl}`,
        disable_web_page_preview: false,
      }),
    });

    return response.ok;
  }

  private async sendWhatsApp(payload: DealNotificationPayload): Promise<boolean> {
    const token = this.appConfig.WHATSAPP_TOKEN;
    const phoneId = this.appConfig.WHATSAPP_PHONE_ID;
    if (!token || !phoneId || token.startsWith("your_")) {
      return false;
    }

    const text = `${payload.title}\n${payload.body}\n${payload.productUrl}`;

    if (this.appConfig.WHATSAPP_PROVIDER === "callmebot") {
      const url = new URL("https://api.callmebot.com/whatsapp.php");
      url.searchParams.set("phone", phoneId);
      url.searchParams.set("text", text);
      url.searchParams.set("apikey", token);
      const response = await fetch(url);
      return response.ok;
    }

    const endpoint = `https://graph.facebook.com/v21.0/${phoneId}/messages`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: phoneId,
        type: "text",
        text: { body: text },
      }),
    });

    return response.ok;
  }
}
