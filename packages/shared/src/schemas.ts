import { z } from "zod";

export const CurrencySchema = z.literal("MXN");

export const CentavosSchema = z
  .number()
  .int("Prices must be integer centavos")
  .nonnegative("Prices cannot be negative");

export const StoreSlugSchema = z.enum([
  "amazon-mx",
  "mercadolibre-mx",
  "liverpool",
  "elektra",
  "chedraui",
  "palacio-de-hierro",
  "coppel",
  "walmart-mx",
  "cyberpuerta",
  "ddtech",
  "sanborns",
  "sears-mx",
  "generic",
]);

export const StockStatusSchema = z.enum([
  "in_stock",
  "low_stock",
  "out_of_stock",
  "preorder",
  "unknown",
]);

export const BranchPickupSchema = z.object({
  available: z.boolean(),
  branchId: z.string().min(1).optional(),
  branchName: z.string().min(1).optional(),
  city: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  estimatedPickup: z.string().min(1).optional(),
  stockCount: z.number().int().nonnegative().optional(),
});

export const ProductSchema = z.object({
  id: z.string().min(1),
  storeSlug: StoreSlugSchema,
  externalSku: z.string().min(1),
  url: z.string().url(),
  title: z.string().min(1),
  brand: z.string().min(1).nullable(),
  category: z.string().min(1).nullable(),
  imageUrl: z.string().url().nullable(),
  currency: CurrencySchema.default("MXN"),
  isActive: z.boolean().default(true),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const CreateProductInputSchema = z.object({
  storeSlug: StoreSlugSchema,
  externalSku: z.string().min(1),
  url: z.string().url(),
  title: z.string().min(1),
  brand: z.string().min(1).nullable().optional(),
  category: z.string().min(1).nullable().optional(),
  imageUrl: z.string().url().nullable().optional(),
});

export const PricePointSchema = z.object({
  id: z.string().min(1),
  productId: z.string().min(1),
  currency: CurrencySchema.default("MXN"),
  listPriceCentavos: CentavosSchema,
  promoPriceCentavos: CentavosSchema.nullable(),
  promoLabel: z.string().min(1).nullable(),
  stockStatus: StockStatusSchema,
  branchPickup: BranchPickupSchema.nullable(),
  capturedAt: z.string().datetime(),
});

export const CreatePricePointInputSchema = z.object({
  productId: z.string().min(1),
  listPriceCentavos: CentavosSchema,
  promoPriceCentavos: CentavosSchema.nullable().optional(),
  promoLabel: z.string().min(1).nullable().optional(),
  stockStatus: StockStatusSchema,
  branchPickup: BranchPickupSchema.nullable().optional(),
  capturedAt: z.string().datetime().optional(),
});

export const AlertChannelSchema = z.enum(["telegram", "whatsapp", "browser"]);

export const AlertRuleSchema = z.object({
  id: z.string().min(1),
  productId: z.string().min(1).nullable(),
  storeSlug: StoreSlugSchema.nullable(),
  name: z.string().min(1),
  targetPriceCentavos: CentavosSchema.nullable(),
  minDropPercent: z.number().min(1).max(99).nullable(),
  includePromoPrice: z.boolean().default(true),
  requireInStock: z.boolean().default(true),
  requireBranchPickup: z.boolean().default(false),
  channels: z.array(AlertChannelSchema).min(1),
  cooldownMinutes: z.number().int().nonnegative().default(60),
  isActive: z.boolean().default(true),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const CreateAlertRuleInputSchema = z.object({
  productId: z.string().min(1).nullable().optional(),
  storeSlug: StoreSlugSchema.nullable().optional(),
  name: z.string().min(1),
  targetPriceCentavos: CentavosSchema.nullable().optional(),
  minDropPercent: z.number().min(1).max(99).nullable().optional(),
  includePromoPrice: z.boolean().optional(),
  requireInStock: z.boolean().optional(),
  requireBranchPickup: z.boolean().optional(),
  channels: z.array(AlertChannelSchema).min(1),
  cooldownMinutes: z.number().int().nonnegative().optional(),
});

export const DealSeveritySchema = z.enum([
  "minor_drop",
  "notable_deal",
  "historical_low",
  "price_error_candidate",
]);

export const DealEventSchema = z.object({
  id: z.string().min(1),
  productId: z.string().min(1),
  pricePointId: z.string().min(1),
  alertRuleId: z.string().min(1).nullable(),
  severity: DealSeveritySchema,
  baselinePriceCentavos: CentavosSchema,
  detectedPriceCentavos: CentavosSchema,
  dropPercent: z.number(),
  zScore: z.number().nullable(),
  summary: z.string().min(1),
  notifiedChannels: z.array(AlertChannelSchema),
  createdAt: z.string().datetime(),
});

export const CategoryRuleModeSchema = z.enum(["allow", "avoid"]);

export const CategoryRuleMatchTypeSchema = z.enum(["category", "keyword", "url_pattern"]);

export const CategoryRuleSchema = z.object({
  id: z.string().min(1),
  mode: CategoryRuleModeSchema,
  matchType: CategoryRuleMatchTypeSchema,
  pattern: z.string().min(1),
  enabled: z.boolean().default(true),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export const CreateCategoryRuleInputSchema = z.object({
  mode: CategoryRuleModeSchema,
  matchType: CategoryRuleMatchTypeSchema,
  pattern: z.string().trim().min(1),
  enabled: z.boolean().optional(),
});

export const UpdateCategoryRuleInputSchema = z.object({
  mode: CategoryRuleModeSchema.optional(),
  matchType: CategoryRuleMatchTypeSchema.optional(),
  pattern: z.string().trim().min(1).optional(),
  enabled: z.boolean().optional(),
});

export const CategoryFilterInputSchema = z.object({
  title: z.string().min(1),
  category: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  isPinned: z.boolean().optional(),
});

export const CategoryFilterDecisionSchema = z.object({
  allowed: z.boolean(),
  matchedRuleId: z.string().min(1).optional(),
  matchedRule: CategoryRuleSchema.optional(),
  reason: z.string().min(1),
});

