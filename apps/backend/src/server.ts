import crypto from "node:crypto";
import cors from "@fastify/cors";
import {
  AlertChannelSchema,
  BranchPickupSchema,
  CategoryFilterInputSchema,
  CentavosSchema,
  CreateAlertRuleInputSchema,
  CreateCategoryRuleInputSchema,
  StockStatusSchema,
  StoreSlugSchema,
  UpdateCategoryRuleInputSchema,
} from "@mx-price-radar/shared";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import Fastify, { type FastifyInstance } from "fastify";
import { z } from "zod";
import { db, sqlite } from "./db/client.ts";
import { alertRules, categoryWatches, dealEvents, priceHistory, products } from "./db/schema.ts";
import {
  DAYTIME_CRON_DEFAULT,
  HIGH_PRIORITY_CRON_DEFAULT,
  getCdmxScheduleSummary,
  isHighPriorityElectronics,
} from "./jobs/priceMonitor.ts";
import type { ScraperRegistry } from "./scrapers/registry.ts";
import type { BranchPickupMetadata, ScraperStoreSlug } from "./scrapers/types.ts";
import {
  createCategoryRuleSqlite,
  deleteCategoryRuleSqlite,
  ensureDefaultCategoryRulesSqlite,
  evaluateCategoryRules,
  listCategoryRulesSqlite,
  resetDefaultCategoryRulesSqlite,
  updateCategoryRuleSqlite,
} from "./services/categoryFilter.ts";
import { DealDetectorService, type DealDetectionResult, type DealFlag } from "./services/dealDetector.ts";
import { writeDeltaPriceSnapshotSqlite } from "./services/deltaPriceWriter.ts";
import {
  NotifierService,
  formatMxnFromCentavos,
  getDealBadge,
  getStoreDisplayName,
  type DealAlertPayload,
} from "./services/notifier.ts";

const TrackProductRequestSchema = z.object({
  url: z.string().url(),
  /** Optional target price in integer centavos (MXN) */
  targetPrice: CentavosSchema.optional(),
  targetPriceCentavos: CentavosSchema.optional(),
  priority: z.enum(["high", "standard"]).optional(),
  channels: z.array(AlertChannelSchema).min(1).optional(),
});

const IngestProductRequestSchema = z.object({
  url: z.string().url(),
  storeSlug: StoreSlugSchema,
  externalSku: z.string().min(1),
  title: z.string().min(1),
  brand: z.string().min(1).nullable().optional(),
  category: z.string().min(1).nullable().optional(),
  imageUrl: z.string().url().nullable().optional(),
  listPriceCentavos: CentavosSchema,
  promoPriceCentavos: CentavosSchema.nullable().optional(),
  promoLabel: z.string().min(1).nullable().optional(),
  sellerName: z.string().min(1).nullable().optional(),
  weeklyCreditCentavos: CentavosSchema.nullable().optional(),
  stockStatus: StockStatusSchema.default("unknown"),
  branchPickup: BranchPickupSchema.nullable().optional(),
  capturedAt: z.string().datetime().optional(),
});

const TestAlertRequestSchema = z
  .object({
    flag: z.enum(["electronics_hot_deal", "potential_glitch"]).optional(),
    storeSlug: StoreSlugSchema.optional(),
    productTitle: z.string().min(1).optional(),
    productUrl: z.string().url().optional(),
    imageUrl: z.string().url().nullable().optional(),
    previousAvgCentavos: CentavosSchema.optional(),
    newPriceCentavos: CentavosSchema.optional(),
  })
  .optional();

const CreateCategoryWatchSchema = z.object({
  storeSlug: StoreSlugSchema,
  category: z.string().min(1),
  label: z.string().min(1),
  url: z.string().url(),
});

export interface ServerDependencies {
  scraperRegistry: ScraperRegistry;
  dealDetector?: DealDetectorService;
  notifier?: NotifierService;
  notificationStatus?: {
    telegramConfigured: boolean;
    whatsappConfigured: boolean;
    whatsappProvider: "cloud_api" | "callmebot";
  };
  cronSchedule?: {
    highPriorityCron: string;
    standardPriorityCron: string;
  };
}

async function recordPriceAndEvaluateDeal(params: {
  productId: string;
  storeSlug: ScraperStoreSlug;
  productTitle: string;
  productUrl: string;
  imageUrl: string | null;
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  promoLabel: string | null;
  stockStatus: string;
  sellerName?: string | null;
  weeklyCreditCentavos?: number | null;
  branchPickup: BranchPickupMetadata | null;
  capturedAt: string;
  dealDetector: DealDetectorService;
  notifier?: NotifierService;
}): Promise<{
  pricePointId: string;
  written: boolean;
  reason: "initial" | "delta" | "unchanged";
  deal: DealDetectionResult | null;
  dealEventId: string | null;
}> {
  const historyRows = await db
    .select({
      listPriceCentavos: priceHistory.listPriceCentavos,
      promoPriceCentavos: priceHistory.promoPriceCentavos,
      capturedAt: priceHistory.capturedAt,
    })
    .from(priceHistory)
    .where(eq(priceHistory.productId, params.productId))
    .orderBy(desc(priceHistory.capturedAt));

  const recentAlertRows = await db
    .select({
      productId: dealEvents.productId,
      detectedPriceCentavos: dealEvents.detectedPriceCentavos,
      createdAt: dealEvents.createdAt,
    })
    .from(dealEvents)
    .where(eq(dealEvents.productId, params.productId))
    .orderBy(desc(dealEvents.createdAt))
    .limit(20);

  const writeResult = writeDeltaPriceSnapshotSqlite(sqlite, {
    id: crypto.randomUUID(),
    productId: params.productId,
    currency: "MXN",
    listPriceCentavos: params.listPriceCentavos,
    promoPriceCentavos: params.promoPriceCentavos,
    promoLabel: params.promoLabel,
    stockStatus: params.stockStatus,
    sellerName: params.sellerName ?? null,
    weeklyCreditCentavos: params.weeklyCreditCentavos ?? null,
    branchPickup: params.branchPickup,
    capturedAt: params.capturedAt,
  });

  if (!writeResult.written) {
    return {
      pricePointId: writeResult.pricePointId,
      written: false,
      reason: writeResult.reason,
      deal: null,
      dealEventId: null,
    };
  }

  const deal = params.dealDetector.evaluate({
    productId: params.productId,
    productTitle: params.productTitle,
    listPriceCentavos: params.listPriceCentavos,
    promoPriceCentavos: params.promoPriceCentavos,
    history: historyRows,
    recentAlerts: recentAlertRows,
  });

  let dealEventId: string | null = null;

  if (deal.shouldAlert && deal.flag !== null && deal.summary !== null) {
    const alertPayload: DealAlertPayload = {
      productId: params.productId,
      storeSlug: params.storeSlug,
      storeName: getStoreDisplayName(params.storeSlug),
      productTitle: params.productTitle,
      productUrl: params.productUrl,
      imageUrl: params.imageUrl,
      flag: deal.flag,
      previousAvgCentavos: deal.baselinePriceCentavos,
      newPriceCentavos: deal.effectivePriceCentavos,
      discountPercent: deal.dropPercent,
      isAllTimeLow: deal.isAllTimeLow,
      promoLabel: params.promoLabel,
      branchPickup: params.branchPickup,
      createdAt: new Date().toISOString(),
    };

    const delivery = params.notifier
      ? await params.notifier.sendAll(alertPayload)
      : { deliveredChannels: [] as Array<"telegram" | "whatsapp"> };

    dealEventId = crypto.randomUUID();
    await db.insert(dealEvents).values({
      id: dealEventId,
      productId: params.productId,
      pricePointId: writeResult.pricePointId,
      alertRuleId: null,
      severity: deal.flag,
      baselinePriceCentavos: deal.baselinePriceCentavos,
      detectedPriceCentavos: deal.effectivePriceCentavos,
      dropPercent: deal.dropPercent,
      zScore: null,
      summary: deal.summary,
      notifiedChannelsJson: JSON.stringify(delivery.deliveredChannels),
      readAt: null,
      createdAt: new Date().toISOString(),
    });
  }

  return {
    pricePointId: writeResult.pricePointId,
    written: true,
    reason: writeResult.reason,
    deal,
    dealEventId,
  };
}

export async function buildServer(deps: ServerDependencies): Promise<FastifyInstance> {
  const app = Fastify({ logger: true });
  const dealDetector = deps.dealDetector ?? new DealDetectorService();
  ensureDefaultCategoryRulesSqlite(sqlite);

  await app.register(cors, {
    origin: true,
  });

  app.get("/health", async () => {
    return {
      status: "ok",
      service: "mx-price-radar-backend",
      currency: "MXN",
      timestamp: new Date().toISOString(),
    };
  });

  app.get("/api/stores", async () => {
    return {
      stores: deps.scraperRegistry.listAdapters().map((adapter) => ({
        slug: adapter.slug,
        displayName: adapter.displayName,
      })),
    };
  });

  app.get("/api/products", async () => {
    const rows = await db.select().from(products).orderBy(desc(products.updatedAt));
    const historyRows = await db
      .select()
      .from(priceHistory)
      .orderBy(desc(priceHistory.capturedAt));

    const latestByProduct = new Map<
      string,
      {
        listPriceCentavos: number;
        promoPriceCentavos: number | null;
        promoLabel: string | null;
        stockStatus: string;
        branchPickup: unknown;
        capturedAt: string;
      }
    >();

    for (const point of historyRows) {
      if (!latestByProduct.has(point.productId)) {
        latestByProduct.set(point.productId, {
          listPriceCentavos: point.listPriceCentavos,
          promoPriceCentavos: point.promoPriceCentavos,
          promoLabel: point.promoLabel,
          stockStatus: point.stockStatus,
          branchPickup: point.branchPickupJson ? JSON.parse(point.branchPickupJson) : null,
          capturedAt: point.capturedAt,
        });
      }
    }

    return {
      products: rows.map((row) => ({
        ...row,
        latestPrice: latestByProduct.get(row.id) ?? null,
      })),
    };
  });

  app.post("/api/products/track", async (request, reply) => {
    const parsed = TrackProductRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .status(400)
        .send({ error: "Invalid track payload", details: parsed.error.flatten() });
    }

    const scraped = await deps.scraperRegistry.extractProduct(parsed.data.url);
    const now = new Date().toISOString();
    const resolvedPriority =
      parsed.data.priority ??
      (isHighPriorityElectronics({
        priority: "standard",
        category: scraped.category,
        title: scraped.title,
      })
        ? "high"
        : "standard");

    const [existing] = await db
      .select()
      .from(products)
      .where(
        and(
          eq(products.storeSlug, scraped.storeSlug),
          eq(products.externalSku, scraped.externalSku),
        ),
      );

    let productId: string;
    if (existing) {
      productId = existing.id;
      await db
        .update(products)
        .set({
          title: scraped.title,
          brand: scraped.brand,
          category: scraped.category,
          imageUrl: scraped.imageUrl,
          url: scraped.url,
          priority: resolvedPriority,
          isActive: true,
          isPinned: true,
          updatedAt: now,
        })
        .where(eq(products.id, productId));
    } else {
      productId = crypto.randomUUID();
      await db.insert(products).values({
        id: productId,
        storeSlug: scraped.storeSlug,
        externalSku: scraped.externalSku,
        url: scraped.url,
        title: scraped.title,
        brand: scraped.brand,
        category: scraped.category,
        imageUrl: scraped.imageUrl,
        currency: "MXN",
        priority: resolvedPriority,
        isActive: true,
        isPinned: true,
        createdAt: now,
        updatedAt: now,
      });
    }

    const recorded = await recordPriceAndEvaluateDeal({
      productId,
      storeSlug: scraped.storeSlug,
      productTitle: scraped.title,
      productUrl: scraped.url,
      imageUrl: scraped.imageUrl,
      listPriceCentavos: scraped.listPriceCentavos,
      promoPriceCentavos: scraped.promoPriceCentavos,
      promoLabel: scraped.promoLabel,
      stockStatus: scraped.stockStatus,
      sellerName: scraped.sellerName ?? null,
      weeklyCreditCentavos: scraped.weeklyCredit?.weeklyPriceCentavos ?? null,
      branchPickup: scraped.branchPickup,
      capturedAt: scraped.capturedAt,
      dealDetector,
      ...(deps.notifier ? { notifier: deps.notifier } : {}),
    });

    const targetPriceCentavos =
      parsed.data.targetPriceCentavos ?? parsed.data.targetPrice ?? null;
    let alertRuleId: string | null = null;

    if (targetPriceCentavos !== null) {
      alertRuleId = crypto.randomUUID();
      await db.insert(alertRules).values({
        id: alertRuleId,
        productId,
        storeSlug: scraped.storeSlug,
        name: `Objetivo ${scraped.title}`,
        targetPriceCentavos,
        minDropPercent: null,
        includePromoPrice: true,
        requireInStock: true,
        requireBranchPickup: false,
        channelsJson: JSON.stringify(parsed.data.channels ?? ["telegram"]),
        cooldownMinutes: 720,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    }

    const [product] = await db.select().from(products).where(eq(products.id, productId));
    return reply.status(201).send({
      product,
      initialPricePointId: recorded.pricePointId,
      written: recorded.written,
      reason: recorded.reason,
      scraped,
      alertRuleId,
      deal: recorded.deal,
    });
  });

  app.post("/api/products/ingest", async (request, reply) => {
    const parsed = IngestProductRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .status(400)
        .send({ error: "Invalid ingest payload", details: parsed.error.flatten() });
    }

    const data = parsed.data;
    const now = new Date().toISOString();

    const [existing] = await db
      .select()
      .from(products)
      .where(
        and(
          eq(products.storeSlug, data.storeSlug),
          eq(products.externalSku, data.externalSku),
        ),
      );

    let productId: string;
    if (existing) {
      productId = existing.id;
      await db
        .update(products)
        .set({
          title: data.title,
          brand: data.brand ?? existing.brand,
          category: data.category ?? existing.category,
          imageUrl: data.imageUrl ?? existing.imageUrl,
          url: data.url,
          updatedAt: now,
        })
        .where(eq(products.id, productId));
    } else {
      const rules = listCategoryRulesSqlite(sqlite);
      const decision = evaluateCategoryRules(
        {
          title: data.title,
          category: data.category ?? null,
          url: data.url,
          isPinned: false,
        },
        rules,
      );
      if (!decision.allowed) {
        request.log.info(
          `[categoryFilter] Dropped ingested "${data.title}": ${decision.reason}`,
        );
        return reply.status(200).send({
          dropped: true,
          written: false,
          reason: decision.reason,
          decision,
        });
      }

      productId = crypto.randomUUID();
      const priority = isHighPriorityElectronics({
        priority: "standard",
        category: data.category ?? null,
        title: data.title,
      })
        ? "high"
        : "standard";

      await db.insert(products).values({
        id: productId,
        storeSlug: data.storeSlug,
        externalSku: data.externalSku,
        url: data.url,
        title: data.title,
        brand: data.brand ?? null,
        category: data.category ?? null,
        imageUrl: data.imageUrl ?? null,
        currency: "MXN",
        priority,
        isActive: true,
        isPinned: false,
        createdAt: now,
        updatedAt: now,
      });
    }

    const recorded = await recordPriceAndEvaluateDeal({
      productId,
      storeSlug: data.storeSlug as ScraperStoreSlug,
      productTitle: data.title,
      productUrl: data.url,
      imageUrl: data.imageUrl ?? null,
      listPriceCentavos: data.listPriceCentavos,
      promoPriceCentavos: data.promoPriceCentavos ?? null,
      promoLabel: data.promoLabel ?? null,
      stockStatus: data.stockStatus,
      sellerName: data.sellerName ?? null,
      weeklyCreditCentavos: data.weeklyCreditCentavos ?? null,
      branchPickup: (data.branchPickup as BranchPickupMetadata | null | undefined) ?? null,
      capturedAt: data.capturedAt ?? now,
      dealDetector,
      ...(deps.notifier ? { notifier: deps.notifier } : {}),
    });

    return reply.status(recorded.written ? 201 : 200).send({
      productId,
      pricePointId: recorded.pricePointId,
      written: recorded.written,
      reason: recorded.reason,
      dealEventId: recorded.dealEventId,
      deal: recorded.deal,
    });
  });

  app.get<{ Params: { id: string } }>("/api/products/:id/history", async (request) => {
    const history = await db
      .select()
      .from(priceHistory)
      .where(eq(priceHistory.productId, request.params.id))
      .orderBy(desc(priceHistory.capturedAt))
      .limit(365);

    return {
      productId: request.params.id,
      history: history.map((row) => ({
        id: row.id,
        productId: row.productId,
        currency: row.currency,
        listPriceCentavos: row.listPriceCentavos,
        promoPriceCentavos: row.promoPriceCentavos,
        promoLabel: row.promoLabel,
        stockStatus: row.stockStatus,
        branchPickup: row.branchPickupJson ? JSON.parse(row.branchPickupJson) : null,
        capturedAt: row.capturedAt,
      })),
    };
  });

  app.post<{ Params: { id: string } }>("/api/products/:id/check-now", async (request, reply) => {
    const productId = request.params.id;
    const [product] = await db.select().from(products).where(eq(products.id, productId));
    if (!product) {
      return reply.status(404).send({
        ok: false,
        status: "error",
        error: "Product not found",
      });
    }

    const adapter = deps.scraperRegistry.resolve(product.url);
    const startedAt = Date.now();
    try {
      const scraped = await adapter.extractProduct(product.url);
      const durationMs = Date.now() - startedAt;
      const now = new Date().toISOString();

      await db.update(products).set({ updatedAt: now }).where(eq(products.id, product.id));

      const recorded = await recordPriceAndEvaluateDeal({
        productId: product.id,
        storeSlug: scraped.storeSlug,
        productTitle: scraped.title || product.title,
        productUrl: scraped.url || product.url,
        imageUrl: scraped.imageUrl ?? product.imageUrl,
        listPriceCentavos: scraped.listPriceCentavos,
        promoPriceCentavos: scraped.promoPriceCentavos,
        promoLabel: scraped.promoLabel,
        stockStatus: scraped.stockStatus,
        sellerName: scraped.sellerName ?? null,
        weeklyCreditCentavos: scraped.weeklyCredit?.weeklyPriceCentavos ?? null,
        branchPickup: scraped.branchPickup,
        capturedAt: scraped.capturedAt,
        dealDetector,
        ...(deps.notifier ? { notifier: deps.notifier } : {}),
      });

      return reply.status(200).send({
        ok: true,
        status: "success",
        productId: product.id,
        adapter: adapter.slug,
        adapterName: adapter.displayName,
        method: scraped.extractionMeta?.method ?? "unknown",
        httpStatus: scraped.extractionMeta?.httpStatus ?? 200,
        usedPlaywright: scraped.extractionMeta?.usedPlaywright ?? false,
        blocked: false,
        durationMs,
        scraped,
        pricePointId: recorded.pricePointId,
        deal: recorded.deal,
      });
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const message = error instanceof Error ? error.message : String(error);
      const lower = message.toLowerCase();
      const statusMatch = message.match(/HTTP\s+(\d{3})/i);
      const httpStatus = statusMatch?.[1] ? Number.parseInt(statusMatch[1], 10) : null;
      const blocked =
        lower.includes("blocked") ||
        httpStatus === 403 ||
        httpStatus === 429 ||
        httpStatus === 503 ||
        lower.includes("akamai") ||
        lower.includes("captcha");

      return reply.status(200).send({
        ok: false,
        status: blocked ? "blocked" : "error",
        productId: product.id,
        adapter: adapter.slug,
        adapterName: adapter.displayName,
        method: "none",
        httpStatus,
        usedPlaywright: false,
        blocked,
        durationMs,
        error: message,
      });
    }
  });

  app.get("/api/alert-rules", async () => {
    const rows = await db.select().from(alertRules).orderBy(desc(alertRules.createdAt));
    return {
      alertRules: rows.map((row) => ({
        ...row,
        channels: JSON.parse(row.channelsJson) as string[],
      })),
    };
  });

  app.post("/api/alert-rules", async (request, reply) => {
    const parsed = CreateAlertRuleInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .status(400)
        .send({ error: "Invalid alert rule payload", details: parsed.error.flatten() });
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    await db.insert(alertRules).values({
      id,
      productId: parsed.data.productId ?? null,
      storeSlug: parsed.data.storeSlug ?? null,
      name: parsed.data.name,
      targetPriceCentavos: parsed.data.targetPriceCentavos ?? null,
      minDropPercent: parsed.data.minDropPercent ?? null,
      includePromoPrice: parsed.data.includePromoPrice ?? true,
      requireInStock: parsed.data.requireInStock ?? true,
      requireBranchPickup: parsed.data.requireBranchPickup ?? false,
      channelsJson: JSON.stringify(parsed.data.channels),
      cooldownMinutes: parsed.data.cooldownMinutes ?? 720,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    return reply.status(201).send({ id });
  });

  app.get<{ Querystring: { severity?: string; limit?: string } }>(
    "/api/deals",
    async (request) => {
      const limit = Math.min(Math.max(Number(request.query.limit ?? 50) || 50, 1), 200);
      const severityFilter = request.query.severity;

      const baseQuery = db
        .select({
          id: dealEvents.id,
          productId: dealEvents.productId,
          pricePointId: dealEvents.pricePointId,
          alertRuleId: dealEvents.alertRuleId,
          severity: dealEvents.severity,
          baselinePriceCentavos: dealEvents.baselinePriceCentavos,
          detectedPriceCentavos: dealEvents.detectedPriceCentavos,
          dropPercent: dealEvents.dropPercent,
          zScore: dealEvents.zScore,
          summary: dealEvents.summary,
          notifiedChannelsJson: dealEvents.notifiedChannelsJson,
          readAt: dealEvents.readAt,
          createdAt: dealEvents.createdAt,
          productTitle: products.title,
          productUrl: products.url,
          storeSlug: products.storeSlug,
          category: products.category,
          imageUrl: products.imageUrl,
          promoLabel: priceHistory.promoLabel,
          stockStatus: priceHistory.stockStatus,
          branchPickupJson: priceHistory.branchPickupJson,
        })
        .from(dealEvents)
        .innerJoin(products, eq(dealEvents.productId, products.id))
        .leftJoin(priceHistory, eq(dealEvents.pricePointId, priceHistory.id));

      const rows = severityFilter
        ? await baseQuery
            .where(eq(dealEvents.severity, severityFilter))
            .orderBy(desc(dealEvents.createdAt))
            .limit(limit)
        : await baseQuery.orderBy(desc(dealEvents.createdAt)).limit(limit);

      return {
        deals: rows.map((row) => {
          const flag: DealFlag =
            row.severity === "potential_glitch" ? "potential_glitch" : "electronics_hot_deal";
          const storeSlug = row.storeSlug as ScraperStoreSlug;
          return {
            id: row.id,
            productId: row.productId,
            pricePointId: row.pricePointId,
            alertRuleId: row.alertRuleId,
            severity: row.severity,
            baselinePriceCentavos: row.baselinePriceCentavos,
            detectedPriceCentavos: row.detectedPriceCentavos,
            dropPercent: row.dropPercent,
            zScore: row.zScore,
            summary: row.summary,
            notifiedChannels: JSON.parse(row.notifiedChannelsJson) as string[],
            readAt: row.readAt,
            createdAt: row.createdAt,
            productTitle: row.productTitle,
            productUrl: row.productUrl,
            storeSlug,
            storeName: getStoreDisplayName(storeSlug),
            category: row.category,
            imageUrl: row.imageUrl,
            promoLabel: row.promoLabel,
            stockStatus: row.stockStatus ?? "unknown",
            branchPickup: row.branchPickupJson ? JSON.parse(row.branchPickupJson) : null,
            badge: getDealBadge(flag),
            formattedNewPrice: formatMxnFromCentavos(row.detectedPriceCentavos),
          };
        }),
      };
    },
  );

  /**
   * GET /api/alerts/unread
   * Polled every 2 minutes by the Chrome Extension MV3 background worker to
   * trigger native chrome.notifications with click-to-open product URL.
   */
  app.get<{ Querystring: { markAsRead?: string; limit?: string } }>(
    "/api/alerts/unread",
    async (request) => {
      const limit = Math.min(Math.max(Number(request.query.limit ?? 20) || 20, 1), 100);
      const markAsRead = request.query.markAsRead === "true";

      const rows = await db
        .select({
          id: dealEvents.id,
          productId: dealEvents.productId,
          severity: dealEvents.severity,
          baselinePriceCentavos: dealEvents.baselinePriceCentavos,
          detectedPriceCentavos: dealEvents.detectedPriceCentavos,
          dropPercent: dealEvents.dropPercent,
          summary: dealEvents.summary,
          createdAt: dealEvents.createdAt,
          storeSlug: products.storeSlug,
          productTitle: products.title,
          productUrl: products.url,
          imageUrl: products.imageUrl,
        })
        .from(dealEvents)
        .innerJoin(products, eq(dealEvents.productId, products.id))
        .where(isNull(dealEvents.readAt))
        .orderBy(desc(dealEvents.createdAt))
        .limit(limit);

      if (markAsRead && rows.length > 0) {
        const readAt = new Date().toISOString();
        await db
          .update(dealEvents)
          .set({ readAt })
          .where(inArray(dealEvents.id, rows.map((r) => r.id)));
      }

      return {
        unreadCount: rows.length,
        alerts: rows.map((row) => {
          const flag: DealFlag =
            row.severity === "potential_glitch" ? "potential_glitch" : "electronics_hot_deal";
          const storeSlug = row.storeSlug as ScraperStoreSlug;
          return {
            id: row.id,
            productId: row.productId,
            flag,
            badge: getDealBadge(flag),
            storeSlug,
            storeName: getStoreDisplayName(storeSlug),
            productTitle: row.productTitle,
            productUrl: row.productUrl,
            imageUrl: row.imageUrl,
            previousAvgCentavos: row.baselinePriceCentavos,
            newPriceCentavos: row.detectedPriceCentavos,
            formattedNewPrice: formatMxnFromCentavos(row.detectedPriceCentavos),
            discountPercent: row.dropPercent,
            summary: row.summary,
            createdAt: row.createdAt,
          };
        }),
      };
    },
  );

  app.post<{ Params: { id: string } }>("/api/alerts/:id/read", async (request) => {
    const readAt = new Date().toISOString();
    await db
      .update(dealEvents)
      .set({ readAt })
      .where(eq(dealEvents.id, request.params.id));

    return { ok: true, id: request.params.id, readAt };
  });

  /**
   * POST /api/alerts/test
   * Fires a sample electronics deal alert to all configured channels (Telegram & WhatsApp)
   * so delivery can be verified immediately.
   */
  app.post("/api/alerts/test", async (request, reply) => {
    const parsed = TestAlertRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .status(400)
        .send({ error: "Invalid test alert payload", details: parsed.error.flatten() });
    }

    const overrides = parsed.data;
    const storeSlug = (overrides?.storeSlug ?? "liverpool") as ScraperStoreSlug;
    const previousAvgCentavos = overrides?.previousAvgCentavos ?? 2999900;
    const newPriceCentavos = overrides?.newPriceCentavos ?? 1899900;
    const discountPercent = Number(
      (((previousAvgCentavos - newPriceCentavos) / previousAvgCentavos) * 100).toFixed(2),
    );

    const sampleAlert: DealAlertPayload = {
      alertId: `test-${crypto.randomUUID()}`,
      productId: "test-sample-electronics",
      storeSlug,
      storeName: getStoreDisplayName(storeSlug),
      productTitle:
        overrides?.productTitle ?? 'Pantalla LG OLED evo 55" 4K Smart TV C4 (Alerta de Prueba)',
      productUrl:
        overrides?.productUrl ??
        "https://www.liverpool.com.mx/tienda/pdp/pantalla-lg-oled-55-c4/1154829301",
      imageUrl:
        overrides?.imageUrl !== undefined
          ? overrides.imageUrl
          : "https://ss628.liverpool.com.mx/xl/1154829301.jpg",
      flag: overrides?.flag ?? "electronics_hot_deal",
      previousAvgCentavos,
      newPriceCentavos,
      discountPercent,
      isAllTimeLow: true,
      promoLabel: "Tarjeta Liverpool",
      branchPickup: {
        available: true,
        branchName: "Liverpool Perisur",
        city: "CDMX",
        availabilityText: "Click & Collect disponible hoy en 2 horas",
      },
      createdAt: new Date().toISOString(),
    };

    if (!deps.notifier) {
      return reply.status(503).send({
        ok: false,
        error: "NotifierService is not configured",
        alert: sampleAlert,
      });
    }

    const delivery = await deps.notifier.sendAll(sampleAlert);
    return reply.status(200).send({
      ok: delivery.deliveredChannels.length > 0,
      alert: sampleAlert,
      delivery,
    });
  });

  /**
   * GET /api/scraper/health
   * Returns per-store scrape freshness, product/snapshot counts, cron cadence,
   * and safe boolean notification configuration status (no secrets exposed).
   */
  app.get("/api/scraper/health", async () => {
    const productRows = await db.select().from(products);
    const historyRows = await db
      .select({
        productId: priceHistory.productId,
        capturedAt: priceHistory.capturedAt,
      })
      .from(priceHistory)
      .orderBy(desc(priceHistory.capturedAt));

    const productStoreMap = new Map<string, string>();
    const trackedByStore = new Map<string, number>();
    for (const p of productRows) {
      productStoreMap.set(p.id, p.storeSlug);
      trackedByStore.set(p.storeSlug, (trackedByStore.get(p.storeSlug) ?? 0) + 1);
    }

    const snapshotsByStore = new Map<string, number>();
    const lastScrapeByStore = new Map<string, string>();
    let globalLastScrapeAt: string | null = null;

    for (const h of historyRows) {
      if (!globalLastScrapeAt || h.capturedAt > globalLastScrapeAt) {
        globalLastScrapeAt = h.capturedAt;
      }
      const slug = productStoreMap.get(h.productId);
      if (!slug) continue;
      snapshotsByStore.set(slug, (snapshotsByStore.get(slug) ?? 0) + 1);
      const prev = lastScrapeByStore.get(slug);
      if (!prev || h.capturedAt > prev) {
        lastScrapeByStore.set(slug, h.capturedAt);
      }
    }

    const adapters = deps.scraperRegistry.listAdapters().map((adapter) => {
      const lastScrapeAt = lastScrapeByStore.get(adapter.slug) ?? null;
      return {
        slug: adapter.slug,
        displayName: adapter.displayName,
        trackedCount: trackedByStore.get(adapter.slug) ?? 0,
        snapshotCount: snapshotsByStore.get(adapter.slug) ?? 0,
        lastScrapeAt,
        status: lastScrapeAt ? "healthy" : "idle",
      };
    });

    return {
      status: "ok",
      checkedAt: new Date().toISOString(),
      lastScrapeAt: globalLastScrapeAt,
      totalTrackedProducts: productRows.filter((p) => p.isActive).length,
      totalSnapshots: historyRows.length,
      highPriorityCron: deps.cronSchedule?.highPriorityCron ?? HIGH_PRIORITY_CRON_DEFAULT,
      standardPriorityCron: deps.cronSchedule?.standardPriorityCron ?? DAYTIME_CRON_DEFAULT,
      schedule: getCdmxScheduleSummary(),
      channels: {
        telegramConfigured: deps.notificationStatus?.telegramConfigured ?? false,
        whatsappConfigured: deps.notificationStatus?.whatsappConfigured ?? false,
        whatsappProvider: deps.notificationStatus?.whatsappProvider ?? "cloud_api",
        browserPollingEndpoint: "/api/alerts/unread",
      },
      adapters,
    };
  });

  app.get("/api/category-watches", async () => {
    const rows = await db
      .select()
      .from(categoryWatches)
      .orderBy(desc(categoryWatches.createdAt));
    return { watches: rows };
  });

  app.post("/api/category-watches", async (request, reply) => {
    const parsed = CreateCategoryWatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .status(400)
        .send({ error: "Invalid category watch payload", details: parsed.error.flatten() });
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    await db.insert(categoryWatches).values({
      id,
      storeSlug: parsed.data.storeSlug,
      category: parsed.data.category,
      label: parsed.data.label,
      url: parsed.data.url,
      isActive: true,
      lastScrapedAt: null,
      createdAt: now,
    });

    const [created] = await db
      .select()
      .from(categoryWatches)
      .where(eq(categoryWatches.id, id));
    return reply.status(201).send({ watch: created });
  });

  app.delete<{ Params: { id: string } }>("/api/category-watches/:id", async (request) => {
    await db
      .delete(categoryWatches)
      .where(eq(categoryWatches.id, request.params.id));
    return { ok: true, id: request.params.id };
  });

  app.get("/api/category-rules", async () => {
    return { rules: listCategoryRulesSqlite(sqlite) };
  });

  app.post("/api/category-rules", async (request, reply) => {
    const parsed = CreateCategoryRuleInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .status(400)
        .send({ error: "Invalid category rule payload", details: parsed.error.flatten() });
    }
    const created = createCategoryRuleSqlite(sqlite, {
      mode: parsed.data.mode,
      matchType: parsed.data.matchType,
      pattern: parsed.data.pattern,
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
    });
    return reply.status(201).send({ rule: created });
  });

  app.patch<{ Params: { id: string } }>("/api/category-rules/:id", async (request, reply) => {
    const parsed = UpdateCategoryRuleInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .status(400)
        .send({ error: "Invalid category rule update payload", details: parsed.error.flatten() });
    }
    const updated = updateCategoryRuleSqlite(sqlite, request.params.id, {
      ...(parsed.data.mode !== undefined ? { mode: parsed.data.mode } : {}),
      ...(parsed.data.matchType !== undefined ? { matchType: parsed.data.matchType } : {}),
      ...(parsed.data.pattern !== undefined ? { pattern: parsed.data.pattern } : {}),
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
    });
    if (!updated) {
      return reply.status(404).send({ error: "Category rule not found" });
    }
    return { rule: updated };
  });

  app.delete<{ Params: { id: string } }>("/api/category-rules/:id", async (request, reply) => {
    const deleted = deleteCategoryRuleSqlite(sqlite, request.params.id);
    if (!deleted) {
      return reply.status(404).send({ error: "Category rule not found" });
    }
    return { ok: true, id: request.params.id };
  });

  app.post("/api/category-rules/evaluate", async (request, reply) => {
    const parsed = CategoryFilterInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .status(400)
        .send({ error: "Invalid evaluation payload", details: parsed.error.flatten() });
    }
    const rules = listCategoryRulesSqlite(sqlite);
    const decision = evaluateCategoryRules(
      {
        title: parsed.data.title,
        ...(parsed.data.category !== undefined ? { category: parsed.data.category } : {}),
        ...(parsed.data.url !== undefined ? { url: parsed.data.url } : {}),
        ...(parsed.data.isPinned !== undefined ? { isPinned: parsed.data.isPinned } : {}),
      },
      rules,
      { explicitTest: true },
    );
    return decision;
  });

  app.post("/api/category-rules/reset-defaults", async () => {
    const rules = resetDefaultCategoryRulesSqlite(sqlite);
    return { ok: true, rules };
  });

  return app;
}
