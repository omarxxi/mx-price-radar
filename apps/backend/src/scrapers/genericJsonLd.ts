import { REALISTIC_BROWSER_HEADERS, createDefaultScraperContext } from "./http.ts";
import {
  extractBrandName,
  extractImageUrl,
  extractMetaTags,
  extractPrimaryOffer,
  extractSellerName,
  findJsonLdProducts,
  normalizeStockStatus,
  parsePriceToCentavos,
  stripHtmlTags,
} from "./parsers.ts";
import type {
  ScrapedProduct,
  ScraperContext,
  ScraperStoreSlug,
  StoreAdapter,
} from "./types.ts";

const HOST_STORE_MAP: ReadonlyArray<readonly [string, ScraperStoreSlug]> = [
  ["amazon.com.mx", "amazon-mx"],
  ["mercadolibre.com.mx", "mercadolibre-mx"],
  ["cyberpuerta.mx", "cyberpuerta"],
  ["ddtech.mx", "ddtech"],
  ["walmart.com.mx", "walmart-mx"],
  ["coppel.com", "coppel"],
  ["sanborns.com.mx", "sanborns"],
  ["sears.com.mx", "sears-mx"],
];

export class GenericJsonLdAdapter implements StoreAdapter {
  public readonly slug = "generic" as const;
  public readonly displayName = "Generic MX JSON-LD / OpenGraph";
  private readonly ctx: ScraperContext;

  public constructor(ctx: ScraperContext = createDefaultScraperContext()) {
    this.ctx = ctx;
  }

  public canHandle(url: string): boolean {
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  }

  public async extractProduct(url: string): Promise<ScrapedProduct> {
    const response = await this.ctx.http.fetch(url, REALISTIC_BROWSER_HEADERS);
    if (response.status < 200 || response.status >= 400) {
      throw new Error(`GenericJsonLdAdapter failed to fetch ${url} (HTTP ${response.status})`);
    }
    const parsed = this.parseHtml(response.body, url);
    return {
      ...parsed,
      extractionMeta: {
        method: parsed.extractionMeta?.method ?? "json_ld",
        httpStatus: response.status,
        usedPlaywright: false,
        blocked: false,
      },
    };
  }

  public async searchCategoryDeals(categoryUrl: string): Promise<ScrapedProduct[]> {
    const response = await this.ctx.http.fetch(categoryUrl, REALISTIC_BROWSER_HEADERS);
    if (response.status < 200 || response.status >= 400) {
      throw new Error(
        `GenericJsonLdAdapter failed to fetch category ${categoryUrl} (HTTP ${response.status})`,
      );
    }

    const ldProducts = findJsonLdProducts(response.body);
    return ldProducts
      .map((product) => this.mapJsonLdProduct(product, categoryUrl))
      .filter((item): item is ScrapedProduct => item !== null);
  }

  public parseHtml(html: string, url: string): ScrapedProduct {
    // 1. JSON-LD schema.org/Product
    const ldProducts = findJsonLdProducts(html);
    const primary = ldProducts[0];
    if (primary) {
      const mapped = this.mapJsonLdProduct(primary, url);
      if (mapped) {
        return {
          ...mapped,
          extractionMeta: {
            method: "json_ld",
            httpStatus: null,
            usedPlaywright: false,
            blocked: false,
          },
        };
      }
    }

    // 2. OpenGraph / product meta tags fallback
    const meta = extractMetaTags(html);
    const priceCentavos = parsePriceToCentavos(
      meta["product:price:amount"] ??
        meta["og:price:amount"] ??
        meta["twitter:data1"],
    );

    if (priceCentavos === null) {
      throw new Error(`GenericJsonLdAdapter could not extract price from ${url}`);
    }

    const title =
      meta["og:title"] ??
      this.extractTitleTag(html) ??
      "Producto MX";

    const listPriceCentavos = Math.max(
      parsePriceToCentavos(meta["product:original_price:amount"]) ?? priceCentavos,
      priceCentavos,
    );
    const promoPriceCentavos = priceCentavos < listPriceCentavos ? priceCentavos : null;

    return {
      storeSlug: this.detectStoreSlug(url),
      externalSku: meta["product:retailer_item_id"] ?? this.extractFallbackSku(url),
      url: meta["og:url"] ?? url,
      title,
      brand: meta["product:brand"] ?? null,
      category: meta["product:category"] ?? null,
      imageUrl: meta["og:image"] ?? null,
      currency: "MXN",
      listPriceCentavos,
      promoPriceCentavos,
      promoLabel: promoPriceCentavos !== null ? "Precio Promo" : null,
      sellerName: meta["og:site_name"] ?? null,
      isMarketplace: false,
      stockStatus: normalizeStockStatus(
        meta["product:availability"] ?? meta["og:availability"] ?? "unknown",
      ),
      branchPickup: null,
      capturedAt: new Date().toISOString(),
      extractionMeta: {
        method: "opengraph",
        httpStatus: null,
        usedPlaywright: false,
        blocked: false,
      },
    };
  }

  private mapJsonLdProduct(
    product: ReturnType<typeof findJsonLdProducts>[number],
    url: string,
  ): ScrapedProduct | null {
    const offer = extractPrimaryOffer(product.offers);
    const priceCentavos = parsePriceToCentavos(offer?.price ?? offer?.lowPrice);
    const highPriceCentavos = parsePriceToCentavos(offer?.highPrice);
    if (priceCentavos === null) {
      return null;
    }

    const listPriceCentavos =
      highPriceCentavos !== null && highPriceCentavos > priceCentavos
        ? highPriceCentavos
        : priceCentavos;
    const promoPriceCentavos = listPriceCentavos > priceCentavos ? priceCentavos : null;

    return {
      storeSlug: this.detectStoreSlug(url),
      externalSku: product.sku ?? product.mpn ?? product.gtin13 ?? this.extractFallbackSku(url),
      url: offer?.url ?? url,
      title: product.name?.trim() || "Producto MX",
      brand: extractBrandName(product.brand),
      category: product.category ?? null,
      imageUrl: extractImageUrl(product.image),
      currency: "MXN",
      listPriceCentavos,
      promoPriceCentavos,
      promoLabel: promoPriceCentavos !== null ? "Precio Promo" : null,
      sellerName: extractSellerName(offer?.seller),
      isMarketplace: false,
      stockStatus: normalizeStockStatus(offer?.availability),
      branchPickup: null,
      capturedAt: new Date().toISOString(),
    };
  }

  private detectStoreSlug(rawUrl: string): ScraperStoreSlug {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      for (const [domain, slug] of HOST_STORE_MAP) {
        if (host === domain || host.endsWith(`.${domain}`)) {
          return slug;
        }
      }
      return "generic";
    } catch {
      return "generic";
    }
  }

  private extractTitleTag(html: string): string | null {
    const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return match?.[1] ? stripHtmlTags(match[1]) : null;
  }

  private extractFallbackSku(rawUrl: string): string {
    const asinMatch = rawUrl.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
    if (asinMatch?.[1]) return asinMatch[1].toUpperCase();
    const mlMatch = rawUrl.match(/(MLM-?\d+)/i);
    if (mlMatch?.[1]) return mlMatch[1].toUpperCase();
    const numericMatch = rawUrl.match(/(\d{6,14})/);
    return numericMatch?.[1] ?? rawUrl;
  }
}
