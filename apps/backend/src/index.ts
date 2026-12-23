import { config } from "./config.ts";
import { initializeDatabase } from "./db/init.ts";
import { createDrizzlePriceMonitorRepository } from "./jobs/drizzlePriceMonitorRepo.ts";
import {
  DAYTIME_CRON_DEFAULT,
  HIGH_PRIORITY_CRON_DEFAULT,
  startPriceMonitorJobs,
} from "./jobs/priceMonitor.ts";
import { createDefaultScraperRegistry } from "./scrapers/registry.ts";
import { buildServer } from "./server.ts";
import { DealDetectorService } from "./services/dealDetector.ts";
import { NotifierService } from "./services/notifier.ts";

async function main(): Promise<void> {
  initializeDatabase();

  const scraperRegistry = createDefaultScraperRegistry();
  const dealDetector = new DealDetectorService();
  const notifier = new NotifierService({
    ...(config.TELEGRAM_BOT_TOKEN ? { telegramBotToken: config.TELEGRAM_BOT_TOKEN } : {}),
    ...(config.TELEGRAM_CHAT_ID ? { telegramChatId: config.TELEGRAM_CHAT_ID } : {}),
    whatsappProvider: config.WHATSAPP_PROVIDER,
    ...(config.WHATSAPP_TOKEN ? { whatsappToken: config.WHATSAPP_TOKEN } : {}),
    ...(config.WHATSAPP_PHONE_ID ? { whatsappPhoneId: config.WHATSAPP_PHONE_ID } : {}),
    ...(config.WHATSAPP_RECIPIENT_PHONE
      ? { whatsappRecipientPhone: config.WHATSAPP_RECIPIENT_PHONE }
      : {}),
  });

  const isConfigured = (val: string | undefined): boolean =>
    typeof val === "string" && val.trim().length > 0 && !val.trim().startsWith("your_");

  const app = await buildServer({
    scraperRegistry,
    dealDetector,
    notifier,
    notificationStatus: {
      telegramConfigured:
        isConfigured(config.TELEGRAM_BOT_TOKEN) && isConfigured(config.TELEGRAM_CHAT_ID),
      whatsappConfigured:
        isConfigured(config.WHATSAPP_TOKEN) && isConfigured(config.WHATSAPP_PHONE_ID),
      whatsappProvider: config.WHATSAPP_PROVIDER,
    },
    cronSchedule: {
      highPriorityCron: HIGH_PRIORITY_CRON_DEFAULT,
      standardPriorityCron: DAYTIME_CRON_DEFAULT,
    },
  });

  const monitor = await startPriceMonitorJobs({
    repository: createDrizzlePriceMonitorRepository(),
    scraper: scraperRegistry,
    notifier,
    dealDetector,
  });

  const shutdown = async (): Promise<void> => {
    monitor.stop();
    await app.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  await app.listen({ port: config.PORT, host: "0.0.0.0" });
}

void main();
