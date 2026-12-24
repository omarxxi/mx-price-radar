import crypto from "node:crypto";
import type { ScrapedProduct, ScraperStoreSlug } from "../scrapers/types.ts";
import {
  DealDetectorService,
  type DealFlag,
  type HistoricalPriceEntry,
  type RecentAlertEntry,
} from "../services/dealDetector.ts";
import {
  NotifierService,
  getStoreDisplayName,
} from "../services/notifier.ts";
import {
  evaluateCategoryRules,
  type CategoryRule,
} from "../services/categoryFilter.ts";
import type { DeltaPriceWriteResult } from "../services/deltaPriceWriter.ts";

export type ProductPriority = "high" | "standard";
export type MonitorPriorityTier = ProductPriority | "all";
export type CdmxWindowId = "midnight" | "early_morning" | "daytime";

export function normalizeProductPriority(priority: string | null | undefined): ProductPriority {
  return priority === "high" ? "high" : "standard";
}

export const CDMX_TIMEZONE = "America/Mexico_City";
export const HIGH_PRIORITY_CRON_DEFAULT = "*/15 0-2 * * *";
export const MIDNIGHT_FINAL_CRON_DEFAULT = "0 3 * * *";
export const EARLY_MORNING_CRON_DEFAULT = "*/20 5-7 * * *";
export const DAYTIME_CRON_DEFAULT = "0 8-23 * * *";
export const STANDARD_PRIORITY_CRON_DEFAULT = DAYTIME_CRON_DEFAULT;
export const MIN_JITTER_MS = 2_000;
export const MAX_JITTER_MS = 8_000;

export interface CdmxWindowDescriptor {
  id: CdmxWindowId;
  label: string;
  timeRange: string;
  crons: ReadonlyArray<string>;
  tier: MonitorPriorityTier;
  jitterRange: string;
}

export const CDMX_PRICING_WINDOWS: ReadonlyArray<CdmxWindowDescriptor> = [
  {
    id: "midnight",
    label: "Ventana Nocturna (Cambios de precio)",
    timeRange: "00:00 – 03:00 CDMX",
    crons: [HIGH_PRIORITY_CRON_DEFAULT, MIDNIGHT_FINAL_CRON_DEFAULT],
    tier: "high",
    jitterRange: "2–8s",
  },
  {
    id: "early_morning",
    label: "Ventana Madrugada (Liquidaciones)",
    timeRange: "05:00 – 07:40 CDMX",
    crons: [EARLY_MORNING_CRON_DEFAULT],
    tier: "high",
    jitterRange: "2–8s",
  },
  {
    id: "daytime",
    label: "Ventana Diurna (Seguimiento horario)",
    timeRange: "08:00 – 23:00 CDMX",
    crons: [DAYTIME_CRON_DEFAULT],
    tier: "all",
    jitterRange: "2–8s",
  },
];

export interface CdmxNextRun {
  windowId: CdmxWindowId;
  windowLabel: string;
  cronExpression: string;
  tier: MonitorPriorityTier;
  scheduledAtCdmx: string;
  scheduledAtIso: string;
  inMinutes: number;
}

export interface CdmxScheduleSummary {
  timezone: typeof CDMX_TIMEZONE;
  noOverlap: true;
  currentCdmxTime: string;
  activeWindow: CdmxWindowId | "quiet_hours";
  nextRun: CdmxNextRun;
  windows: ReadonlyArray<CdmxWindowDescriptor>;
}

const HIGH_PRIORITY_ELECTRONICS_KEYWORDS = [
  "electrónica",
  "electronica",
  "televisores",
  "pantallas",
  "tv",
  "videojuegos",
  "consolas",
  "audio",
  "audífonos",
  "audifonos",
  "cómputo",
  "computo",
  "laptops",
  "celulares",
  "smartphones",
  "tarjetas de video",
  "gaming",
  "monitores",
];

export interface MonitoredProductRecord {
  id: string;
  storeSlug: ScraperStoreSlug;
  url: string;
  title: string;
  category: string | null;
  imageUrl: string | null;
  priority: ProductPriority;
  isPinned?: boolean;
}

export interface PriceMonitorRepository {
  listActiveProducts(): Promise<MonitoredProductRecord[]>;
  getPriceHistory(productId: string): Promise<HistoricalPriceEntry[]>;
  getRecentAlerts(productId: string): Promise<RecentAlertEntry[]>;
  getCategoryRules?(): Promise<CategoryRule[]>;
  savePricePoint(productId: string, snapshot: ScrapedProduct): Promise<DeltaPriceWriteResult>;
  saveDealEvent(event: {
    id: string;
    productId: string;
    pricePointId: string;
    severity: DealFlag;
    baselinePriceCentavos: number;
    detectedPriceCentavos: number;
    dropPercent: number;
    summary: string;
    notifiedChannels: Array<"telegram" | "whatsapp">;
    createdAt: string;
  }): Promise<void>;
}

export interface ProductExtractor {
  extractProduct(url: string): Promise<ScrapedProduct>;
}

export interface PriceMonitorBatchResult {
  tier: MonitorPriorityTier;
  totalMatched: number;
  checked: number;
  skippedUnchanged: number;
  skippedFiltered: number;
  dealsDetected: number;
  alertsSent: number;
  errors: Array<{ productId: string; message: string }>;
  appliedJittersMs: number[];
}

export interface PriceMonitorBatchOptions {
  tier: MonitorPriorityTier;
  repository: PriceMonitorRepository;
  scraper: ProductExtractor;
  dealDetector?: DealDetectorService;
  notifier: NotifierService;
  categoryRules?: ReadonlyArray<CategoryRule>;
  logger?: (message: string) => void;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  minJitterMs?: number;
  maxJitterMs?: number;
}

const cdmxPartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: CDMX_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function getCdmxHourMinute(date: Date): {
  year: string;
  month: string;
  day: string;
  hour: number;
  minute: number;
} {
  const parts = cdmxPartsFormatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? "00";
  const rawHour = Number.parseInt(read("hour"), 10);
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number.parseInt(read("minute"), 10),
  };
}

function formatCdmxDateTime(date: Date): string {
  const p = getCdmxHourMinute(date);
  const hh = String(p.hour).padStart(2, "0");
  const mm = String(p.minute).padStart(2, "0");
  return `${p.year}-${p.month}-${p.day} ${hh}:${mm} CDMX`;
}

function matchCdmxCronWindow(
  hour: number,
  minute: number,
): {
  windowId: CdmxWindowId;
  windowLabel: string;
  cronExpression: string;
  tier: MonitorPriorityTier;
} | null {
  if (hour >= 0 && hour <= 2 && minute % 15 === 0) {
    return {
      windowId: "midnight",
      windowLabel: "Ventana Nocturna (Cambios de precio)",
      cronExpression: HIGH_PRIORITY_CRON_DEFAULT,
      tier: "high",
    };
  }
  if (hour === 3 && minute === 0) {
    return {
      windowId: "midnight",
      windowLabel: "Ventana Nocturna (Cierre 03:00)",
      cronExpression: MIDNIGHT_FINAL_CRON_DEFAULT,
      tier: "high",
    };
  }
  if (hour >= 5 && hour <= 7 && minute % 20 === 0) {
    return {
      windowId: "early_morning",
      windowLabel: "Ventana Madrugada (Liquidaciones)",
      cronExpression: EARLY_MORNING_CRON_DEFAULT,
      tier: "high",
    };
  }
  if (hour >= 8 && hour <= 23 && minute === 0) {
    return {
      windowId: "daytime",
      windowLabel: "Ventana Diurna (Seguimiento horario)",
      cronExpression: DAYTIME_CRON_DEFAULT,
      tier: "all",
    };
  }
  return null;
}

function getActiveCdmxWindow(hour: number): CdmxWindowId | "quiet_hours" {
  if (hour >= 0 && hour <= 3) return "midnight";
  if (hour >= 5 && hour <= 7) return "early_morning";
  if (hour >= 8 && hour <= 23) return "daytime";
  return "quiet_hours";
}

/**
 * Computes the current CDMX time, active retail pricing window, and the exact
 * next scheduled cron execution across all America/Mexico_City windows.
 */
export function getCdmxScheduleSummary(now: Date = new Date()): CdmxScheduleSummary {
  const current = getCdmxHourMinute(now);
  const activeWindow = getActiveCdmxWindow(current.hour);

  // Align search start to the next full minute
  const startMs = (Math.floor(now.getTime() / 60_000) + 1) * 60_000;
  let nextRun: CdmxNextRun | null = null;

  for (let offsetMin = 0; offsetMin <= 24 * 60; offsetMin += 1) {
    const candidate = new Date(startMs + offsetMin * 60_000);
    const { hour, minute } = getCdmxHourMinute(candidate);
    const matched = matchCdmxCronWindow(hour, minute);
    if (matched) {
      nextRun = {
        windowId: matched.windowId,
        windowLabel: matched.windowLabel,
        cronExpression: matched.cronExpression,
        tier: matched.tier,
        scheduledAtCdmx: formatCdmxDateTime(candidate),
        scheduledAtIso: candidate.toISOString(),
        inMinutes: Math.max(1, Math.round((candidate.getTime() - now.getTime()) / 60_000)),
      };
      break;
    }
  }

  // Fallback should never trigger because daytime/midnight windows run every day
  const fallback: CdmxNextRun = nextRun ?? {
    windowId: "daytime",
    windowLabel: "Ventana Diurna (Seguimiento horario)",
    cronExpression: DAYTIME_CRON_DEFAULT,
    tier: "all",
    scheduledAtCdmx: formatCdmxDateTime(new Date(startMs)),
    scheduledAtIso: new Date(startMs).toISOString(),
    inMinutes: 1,
  };

  return {
    timezone: CDMX_TIMEZONE,
    noOverlap: true,
    currentCdmxTime: formatCdmxDateTime(now),
    activeWindow,
    nextRun: fallback,
    windows: CDMX_PRICING_WINDOWS,
  };
}

export function isHighPriorityElectronics(
  product: Pick<MonitoredProductRecord, "priority" | "category" | "title">,
): boolean {
  if (product.priority === "high") {
    return true;
  }
  const haystack = `${product.category ?? ""} ${product.title}`.toLowerCase();
  return HIGH_PRIORITY_ELECTRONICS_KEYWORDS.some((kw) => haystack.includes(kw));
}

export function computeRandomJitterMs(
  minMs = MIN_JITTER_MS,
  maxMs = MAX_JITTER_MS,
  random: () => number = Math.random,
): number {
  const clampedRandom = Math.min(Math.max(random(), 0), 0.999999);
  return Math.floor(minMs + clampedRandom * (maxMs - minMs + 1));
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runPriceMonitorBatch(
  options: PriceMonitorBatchOptions,
): Promise<PriceMonitorBatchResult> {
  const dealDetector = options.dealDetector ?? new DealDetectorService();
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const minJitterMs = options.minJitterMs ?? MIN_JITTER_MS;
  const maxJitterMs = options.maxJitterMs ?? MAX_JITTER_MS;

  const allActive = await options.repository.listActiveProducts();
  const targets =
    options.tier === "all"
      ? allActive
      : allActive.filter((product) => {
          const highPriority = isHighPriorityElectronics(product);
          return options.tier === "high" ? highPriority : !highPriority;
        });

  const activeRules =
    options.categoryRules ??
    (options.repository.getCategoryRules ? await options.repository.getCategoryRules() : []);
  const log = options.logger ?? ((message: string) => console.log(message));

  let checked = 0;
  let skippedUnchanged = 0;
  let skippedFiltered = 0;
  let dealsDetected = 0;
  let alertsSent = 0;
  const errors: Array<{ productId: string; message: string }> = [];
  const appliedJittersMs: number[] = [];

  for (let index = 0; index < targets.length; index += 1) {
    const product = targets[index];
    if (!product) continue;

    if (activeRules.length > 0 && product.isPinned !== true) {
      const decision = evaluateCategoryRules(
        {
          title: product.title,
          category: product.category,
          url: product.url,
          isPinned: false,
        },
        activeRules,
      );
      if (!decision.allowed) {
        skippedFiltered += 1;
        log(`[categoryFilter] Skipped "${product.title}": ${decision.reason}`);
        continue;
      }
    }

    // Apply randomized 2-8s jitter between consecutive requests to avoid rate limits
    if (checked > 0) {
      const jitterMs = computeRandomJitterMs(minJitterMs, maxJitterMs, random);
      appliedJittersMs.push(jitterMs);
      await sleep(jitterMs);
    }

    try {
      const snapshot = await options.scraper.extractProduct(product.url);
      checked += 1;

      const [history, recentAlerts] = await Promise.all([
        options.repository.getPriceHistory(product.id),
        options.repository.getRecentAlerts(product.id),
      ]);

      const writeResult = await options.repository.savePricePoint(product.id, snapshot);
      if (!writeResult.written) {
        skippedUnchanged += 1;
        continue;
      }

      const detection = dealDetector.evaluate({
        productId: product.id,
        productTitle: snapshot.title || product.title,
        listPriceCentavos: snapshot.listPriceCentavos,
        promoPriceCentavos: snapshot.promoPriceCentavos,
        history,
        recentAlerts,
      });

      if (detection.isDeal) {
        dealsDetected += 1;
      }

      if (detection.shouldAlert && detection.flag !== null && detection.summary !== null) {
        const delivery = await options.notifier.sendAll({
          productId: product.id,
          storeSlug: snapshot.storeSlug,
          storeName: getStoreDisplayName(snapshot.storeSlug),
          productTitle: snapshot.title || product.title,
          productUrl: snapshot.url || product.url,
          imageUrl: snapshot.imageUrl ?? product.imageUrl,
          flag: detection.flag,
          previousAvgCentavos: detection.baselinePriceCentavos,
          newPriceCentavos: detection.effectivePriceCentavos,
          discountPercent: detection.dropPercent,
          isAllTimeLow: detection.isAllTimeLow,
          promoLabel: snapshot.promoLabel,
          branchPickup: snapshot.branchPickup,
          createdAt: new Date().toISOString(),
        });

        await options.repository.saveDealEvent({
          id: crypto.randomUUID(),
          productId: product.id,
          pricePointId: writeResult.pricePointId,
          severity: detection.flag,
          baselinePriceCentavos: detection.baselinePriceCentavos,
          detectedPriceCentavos: detection.effectivePriceCentavos,
          dropPercent: detection.dropPercent,
          summary: detection.summary,
          notifiedChannels: delivery.deliveredChannels,
          createdAt: new Date().toISOString(),
        });

        alertsSent += 1;
      }
    } catch (error) {
      errors.push({
        productId: product.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return {
    tier: options.tier,
    totalMatched: targets.length,
    checked,
    skippedUnchanged,
    skippedFiltered,
    dealsDetected,
    alertsSent,
    errors,
    appliedJittersMs,
  };
}

export interface ScheduledMonitorHandle {
  stop(): void;
  getSchedule(): CdmxScheduleSummary;
}

export interface StartPriceMonitorOptions {
  repository: PriceMonitorRepository;
  scraper: ProductExtractor;
  notifier: NotifierService;
  dealDetector?: DealDetectorService;
  logger?: (message: string) => void;
}

/**
 * Starts CDMX retail pricing window monitors with timezone: "America/Mexico_City"
 * and noOverlap: true (plus an in-flight mutex guard for older node-cron builds):
 * - Midnight window (`* /15 0-2 * * *` and `0 3 * * *`): high-priority electronics + 2–8s jitter
 * - Early morning window (`* /20 5-7 * * *`): high-priority electronics + 2–8s jitter
 * - Daytime window (`0 8-23 * * *`): all active tracked products once per hour
 */
export async function startPriceMonitorJobs(
  options: StartPriceMonitorOptions,
): Promise<ScheduledMonitorHandle> {
  const { default: cron } = await import("node-cron");
  const dealDetector = options.dealDetector ?? new DealDetectorService();
  const logger = options.logger ?? console.log;

  const cronSpecs: ReadonlyArray<{ expression: string; tier: MonitorPriorityTier; label: string }> = [
    { expression: HIGH_PRIORITY_CRON_DEFAULT, tier: "high", label: "Midnight (00:00–02:45)" },
    { expression: MIDNIGHT_FINAL_CRON_DEFAULT, tier: "high", label: "Midnight Close (03:00)" },
    { expression: EARLY_MORNING_CRON_DEFAULT, tier: "high", label: "Early Morning (05:00–07:40)" },
    { expression: DAYTIME_CRON_DEFAULT, tier: "all", label: "Daytime Hourly (08:00–23:00)" },
  ];

  const scheduleOptions = {
    timezone: CDMX_TIMEZONE,
    noOverlap: true,
  } as Parameters<typeof cron.schedule>[2];

  const tasks = cronSpecs.map((spec) => {
    let inFlight = false;
    return cron.schedule(
      spec.expression,
      () => {
        if (inFlight) {
          logger(`[priceMonitor] Skipping overlapping run for ${spec.label} (${spec.expression})`);
          return;
        }
        inFlight = true;
        void runPriceMonitorBatch({
          tier: spec.tier,
          repository: options.repository,
          scraper: options.scraper,
          dealDetector,
          notifier: options.notifier,
        }).finally(() => {
          inFlight = false;
        });
      },
      scheduleOptions,
    );
  });

  const startupSchedule = getCdmxScheduleSummary();
  logger(
    `[priceMonitor] Scheduled ${tasks.length} CDMX jobs (${CDMX_TIMEZONE}, noOverlap=true). Next run: ${startupSchedule.nextRun.windowLabel} at ${startupSchedule.nextRun.scheduledAtCdmx} (in ${startupSchedule.nextRun.inMinutes} min, cron: "${startupSchedule.nextRun.cronExpression}")`,
  );

  return {
    stop() {
      for (const task of tasks) {
        task.stop();
      }
    },
    getSchedule() {
      return getCdmxScheduleSummary();
    },
  };
}
