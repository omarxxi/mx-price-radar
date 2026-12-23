import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NotifierService,
  sendTelegramAlert,
  sendWhatsAppAlert,
  type DealAlertPayload,
  type FetchLike,
} from "../notifier.ts";

const sampleAlert: DealAlertPayload = {
  productId: "prod-lg-c4",
  storeSlug: "liverpool",
  storeName: "Liverpool México",
  productTitle: 'Pantalla LG OLED evo 55" 4K C4',
  productUrl: "https://www.liverpool.com.mx/tienda/pdp/pantalla-lg-oled-55-c4/1154829301",
  imageUrl: "https://ss628.liverpool.com.mx/xl/1154829301.jpg",
  flag: "potential_glitch",
  previousAvgCentavos: 2999900,
  newPriceCentavos: 1199900,
  discountPercent: 60.0,
  isAllTimeLow: true,
  promoLabel: "Tarjeta Liverpool",
  branchPickup: {
    available: true,
    branchName: "Liverpool Perisur",
    city: "CDMX",
    availabilityText: "Click & Collect hoy en 2 horas",
  },
};

describe("NotifierService (Telegram & WhatsApp)", () => {
  it("sendTelegramAlert uses sendPhoto with formatted badge, MXN prices, pickup info, and link", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch: FetchLike = async (input, init) => {
      calls.push({ url: String(input), ...(init ? { init } : {}) });
      return { ok: true, status: 200, text: async () => '{"ok":true}' };
    };

    const result = await sendTelegramAlert(
      sampleAlert,
      { telegramBotToken: "123456:ABC-TOKEN", telegramChatId: "987654321" },
      mockFetch,
    );

    assert.equal(result.sent, true);
    assert.equal(result.method, "sendPhoto");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://api.telegram.org/bot123456:ABC-TOKEN/sendPhoto");

    const body = JSON.parse(String(calls[0]?.init?.body)) as {
      chat_id: string;
      photo: string;
      caption: string;
      parse_mode: string;
    };
    assert.equal(body.chat_id, "987654321");
    assert.equal(body.photo, sampleAlert.imageUrl);
    assert.equal(body.parse_mode, "HTML");
    assert.match(body.caption, /🚨 POSIBLE BUGAZO/);
    assert.match(body.caption, /Liverpool México/);
    assert.match(body.caption, /29,999\.00 MXN/);
    assert.match(body.caption, /11,999\.00 MXN/);
    assert.match(body.caption, /-60\.0%/);
    assert.match(body.caption, /Liverpool Perisur/);
    assert.match(body.caption, /href="https:\/\/www\.liverpool\.com\.mx/);
  });

  it("sendTelegramAlert falls back to sendMessage when sendPhoto fails", async () => {
    const calls: string[] = [];
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith("/sendPhoto")) {
        return { ok: false, status: 400, text: async () => "Bad Request: failed to get HTTP URL content" };
      }
      return { ok: true, status: 200, text: async () => '{"ok":true}' };
    };

    const result = await sendTelegramAlert(
      { ...sampleAlert, flag: "electronics_hot_deal" },
      { telegramBotToken: "123456:ABC-TOKEN", telegramChatId: "987654321" },
      mockFetch,
    );

    assert.equal(result.sent, true);
    assert.equal(result.method, "sendMessage");
    assert.equal(calls.length, 2);
    assert.match(calls[0] ?? "", /\/sendPhoto$/);
    assert.match(calls[1] ?? "", /\/sendMessage$/);
  });

  it("sendWhatsAppAlert supports callmebot GET driver with URL-encoded query params", async () => {
    const calls: Array<{ url: string; method?: string }> = [];
    const mockFetch: FetchLike = async (input, init) => {
      calls.push({ url: String(input), ...(init?.method ? { method: init.method } : {}) });
      return { ok: true, status: 200, text: async () => "Message queued" };
    };

    const result = await sendWhatsAppAlert(
      { ...sampleAlert, flag: "electronics_hot_deal" },
      {
        whatsappProvider: "callmebot",
        whatsappToken: "cmb-key-999",
        whatsappPhoneId: "5215512345678",
      },
      mockFetch,
    );

    assert.equal(result.sent, true);
    assert.equal(result.method, "callmebot");
    assert.equal(calls[0]?.method, "GET");

    const parsedUrl = new URL(calls[0]?.url ?? "");
    assert.equal(parsedUrl.origin + parsedUrl.pathname, "https://api.callmebot.com/whatsapp.php");
    assert.equal(parsedUrl.searchParams.get("phone"), "5215512345678");
    assert.equal(parsedUrl.searchParams.get("apikey"), "cmb-key-999");
    assert.match(parsedUrl.searchParams.get("text") ?? "", /🔥 OFERTA ELECTRÓNICA/);
  });

  it("sendWhatsAppAlert supports Meta Graph API v21.0 cloud_api driver", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const mockFetch: FetchLike = async (input, init) => {
      calls.push({ url: String(input), ...(init ? { init } : {}) });
      return { ok: true, status: 200, text: async () => '{"messages":[{"id":"wamid.123"}]}' };
    };

    const notifier = new NotifierService(
      {
        telegramBotToken: "123456:ABC-TOKEN",
        telegramChatId: "987654321",
        whatsappProvider: "cloud_api",
        whatsappToken: "EAAG-META-TOKEN",
        whatsappPhoneId: "1092837465",
        whatsappRecipientPhone: "5215599998888",
      },
      mockFetch,
    );

    const report = await notifier.sendAll(sampleAlert);
    assert.deepEqual(report.deliveredChannels, ["telegram", "whatsapp"]);
    assert.equal(report.whatsapp.sent, true);
    assert.equal(report.whatsapp.method, "cloud_api");

    const waCall = calls.find((c) => c.url.includes("graph.facebook.com"));
    assert.ok(waCall);
    assert.equal(waCall.url, "https://graph.facebook.com/v21.0/1092837465/messages");
    const waBody = JSON.parse(String(waCall.init?.body)) as {
      messaging_product: string;
      to: string;
      type: string;
      text: { body: string };
    };
    assert.equal(waBody.messaging_product, "whatsapp");
    assert.equal(waBody.to, "5215599998888");
    assert.equal(waBody.type, "text");
    assert.match(waBody.text.body, /🚨 POSIBLE BUGAZO/);
  });
});
