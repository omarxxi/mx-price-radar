import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_PATH: z.string().min(1).default("./data/mx-price-radar.sqlite"),
  PRICE_CHECK_CRON: z.string().min(1).default("*/30 * * * *"),
  HIGH_PRIORITY_CRON: z.string().min(1).default("*/30 * * * *"),
  STANDARD_PRIORITY_CRON: z.string().min(1).default("0 */2 * * *"),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_CHAT_ID: z.string().optional(),
  WHATSAPP_PROVIDER: z.enum(["cloud_api", "callmebot"]).default("cloud_api"),
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_ID: z.string().optional(),
  WHATSAPP_RECIPIENT_PHONE: z.string().optional(),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export const config: AppConfig = EnvSchema.parse(process.env);
