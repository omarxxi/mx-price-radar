import type { z } from "zod";
import type {
  AlertChannelSchema,
  AlertRuleSchema,
  BranchPickupSchema,
  CategoryFilterDecisionSchema,
  CategoryFilterInputSchema,
  CategoryRuleMatchTypeSchema,
  CategoryRuleModeSchema,
  CategoryRuleSchema,
  CreateAlertRuleInputSchema,
  CreateCategoryRuleInputSchema,
  CreatePricePointInputSchema,
  CreateProductInputSchema,
  CurrencySchema,
  DealEventSchema,
  DealSeveritySchema,
  PricePointSchema,
  ProductSchema,
  StockStatusSchema,
  StoreSlugSchema,
  UpdateCategoryRuleInputSchema,
} from "./schemas.js";

export type Currency = z.infer<typeof CurrencySchema>;
export type StoreSlug = z.infer<typeof StoreSlugSchema>;
export type StockStatus = z.infer<typeof StockStatusSchema>;
export type AlertChannel = z.infer<typeof AlertChannelSchema>;
export type DealSeverity = z.infer<typeof DealSeveritySchema>;

export interface BranchPickupAvailability extends z.infer<typeof BranchPickupSchema> {}

export interface Product extends z.infer<typeof ProductSchema> {}
export interface CreateProductInput extends z.infer<typeof CreateProductInputSchema> {}

export interface PricePoint extends z.infer<typeof PricePointSchema> {}
export interface CreatePricePointInput extends z.infer<typeof CreatePricePointInputSchema> {}

export interface AlertRule extends z.infer<typeof AlertRuleSchema> {}
export interface CreateAlertRuleInput extends z.infer<typeof CreateAlertRuleInputSchema> {}

export interface DealEvent extends z.infer<typeof DealEventSchema> {}

export type CategoryRuleMode = z.infer<typeof CategoryRuleModeSchema>;
export type CategoryRuleMatchType = z.infer<typeof CategoryRuleMatchTypeSchema>;
export interface CategoryRule extends z.infer<typeof CategoryRuleSchema> {}
export interface CreateCategoryRuleInput extends z.infer<typeof CreateCategoryRuleInputSchema> {}
export interface UpdateCategoryRuleInput extends z.infer<typeof UpdateCategoryRuleInputSchema> {}
export interface CategoryFilterInput extends z.infer<typeof CategoryFilterInputSchema> {}
export interface CategoryFilterDecision extends z.infer<typeof CategoryFilterDecisionSchema> {}

/**
 * Normalized snapshot returned by a Mexican retailer StoreAdapter.
 * Monetary fields MUST be integer centavos (MXN).
 */
export interface ScrapedProductSnapshot {
  storeSlug: StoreSlug;
  externalSku: string;
  url: string;
  title: string;
  brand: string | null;
  category: string | null;
  imageUrl: string | null;
  currency: Currency;
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  promoLabel: string | null;
  stockStatus: StockStatus;
  branchPickup: BranchPickupAvailability | null;
  capturedAt: string;
}

/**
 * Modular store adapter contract.
 * New Mexican stores implement this interface and register in StoreAdapterRegistry
 * without modifying core tracking, anomaly, or notification logic.
 */
export interface StoreAdapter {
  readonly slug: StoreSlug;
  readonly displayName: string;
  readonly supportedHosts: ReadonlyArray<string>;
  canHandleUrl(url: string): boolean;
  extractSku(url: string): string | null;
  fetchProductSnapshot(url: string): Promise<ScrapedProductSnapshot>;
}
