import { JSON_API_HEADERS, REALISTIC_BROWSER_HEADERS, createDefaultScraperContext } from "./http.ts";
import {
  extractBrandName,
  extractImageUrl,
  extractPrimaryOffer,
  findJsonLdProducts,
  matchesHost,
  normalizeStockStatus,
  parsePriceToCentavos,
} from "./parsers.ts";
import type {
  BranchPickupMetadata,
  ScrapedProduct,
  ScraperContext,
  StoreAdapter,
} from "./types.ts";

interface ChedrauiVtexProduct {
  productId?: string;
  productName?: string;
  brand?: string;
  categories?: string[];
  link?: string;
  linkText?: string;
  pickupStore?: {
    storeId?: string;
    storeName?: string;
    postalCode?: string;
    city?: string;
    available?: boolean;
    estimatedPickup?: string;
  };
  items?: Array<{
    itemId?: string;
    name?: string;
    images?: Array<{ imageUrl?: string }>;
    sellers?: Array<{
      sellerId?: string;
      sellerName?: string;
      sellerDefault?: boolean;
      commertialOffer?: {
        ListPrice?: number;
        Price?: number;
        AvailableQuantity?: number;
        IsAvailable?: boolean;
        PromotionTeasers?: Array<{ Name?: string }>;
      };
    }>;
  }>;
}

export class ChedrauiAdapter implements StoreAdapter {
  public readonly slug = "chedraui" as const;
  public readonly displayName = "Chedraui México";
  private readonly hosts = ["chedraui.com.mx", "www.chedraui.com.mx"] as const;
  private readonly ctx: ScraperContext;

  public constructor(ctx: ScraperContext = createDefaultScraperContext()) {
    this.ctx = ctx;
  }

  public canHandle(url: string): boolean {
    return matchesHost(url, this.hosts);
  }

  public async extractProduct(url: string): Promise<ScrapedProduct> {
    const slug = this.extractVtexSlug(url);
    const postalCodeFromUrl = this.extractPostalCodeFromUrl(url);

    if (slug) {
      const apiUrl = `https://www.chedraui.com.mx/api/catalog_system/pub/products/search/${encodeURIComponent(slug)}/p`;
      try {
        const apiResp = await this.ctx.http.fetch(apiUrl, JSON_API_HEADERS);
        if (apiResp.status >= 200 && apiResp.status < 300) {
          const parsed = JSON.parse(apiResp.body) as unknown;
          const products = Array.isArray(parsed) ? (parsed as ChedrauiVtexProduct[]) : [];
          const first = products[0];
          if (first) {
            return {
              ...this.mapVtexProduct(first, url, postalCodeFromUrl),
              extractionMeta: {
                method: "vtex_json",
                httpStatus: apiResp.status,
                usedPlaywright: false,
                blocked: false,
              },
            };
          }
        }
      } catch {
        // Fallback to HTML JSON-LD
      }
    }

    const response = await this.ctx.http.fetch(url, REALISTIC_BROWSER_HEADERS);
    if (response.status < 200 || response.status >= 400) {
      throw new Error(`ChedrauiAdapter failed to fetch ${url} (HTTP ${response.status})`);
    }
    return {
      ...this.parseHtml(response.body, url),
      extractionMeta: {
        method: "json_ld",
        httpStatus: response.status,
        usedPlaywright: false,
        blocked: false,
      },
    };
  }

  public async searchCategoryDeals(categoryUrl: string): Promise<ScrapedProduct[]> {
    const response = await this.ctx.http.fetch(categoryUrl, JSON_API_HEADERS);
    if (response.status < 200 || response.status >= 400) {
      throw new Error(
        `ChedrauiAdapter failed to fetch category ${categoryUrl} (HTTP ${response.status})`,
      );
    }

    const postalCode = this.extractPostalCodeFromUrl(categoryUrl);
    const trimmed = response.body.trim();
    if (trimmed.startsWith("[")) {
      const products = JSON.parse(trimmed) as ChedrauiVtexProduct[];
      return products
        .map((product) => {
          const itemUrl =
            product.link ??
            (product.linkText ? `https://www.chedraui.com.mx/${product.linkText}/p` : categoryUrl);
          return this.mapVtexProduct(product, itemUrl, postalCode);
        })
        .filter((item) => item.listPriceCentavos > 0);
    }

    const ldProducts = findJsonLdProducts(response.body);
    return ldProducts
      .map((prod) => this.mapJsonLdProduct(prod, categoryUrl, response.body))
      .filter((item): item is ScrapedProduct => item !== null);
  }

  public parseHtml(html: string, url: string): ScrapedProduct {
    const ldProducts = findJsonLdProducts(html);
    const primary = ldProducts[0];
    if (!primary) {
      throw new Error(`ChedrauiAdapter could not find schema.org/Product JSON-LD in ${url}`);
    }
    const mapped = this.mapJsonLdProduct(primary, url, html);
    if (!mapped) {
      throw new Error(`ChedrauiAdapter could not parse valid MXN price from ${url}`);
    }
    return mapped;
  }

  private mapVtexProduct(
    product: ChedrauiVtexProduct,
    url: string,
    postalCodeFromUrl?: string,
  ): ScrapedProduct {
    const skuItem = product.items?.[0];
    const sellers = skuItem?.sellers ?? [];
    const seller = sellers.find((s) => s.sellerDefault) ?? sellers[0];
    const offer = seller?.commertialOffer;

    const listPriceCentavos = parsePriceToCentavos(offer?.ListPrice ?? offer?.Price) ?? 0;
    const promoCandidate = parsePriceToCentavos(offer?.Price);
    const hasPromo =
      promoCandidate !== null && promoCandidate > 0 && promoCandidate < listPriceCentavos;

    const promoLabel = hasPromo
      ? offer?.PromotionTeasers?.[0]?.Name ?? "Precio Promo Chedraui"
      : null;

    const stockStatus =
      offer?.AvailableQuantity !== undefined
        ? normalizeStockStatus(offer.AvailableQuantity)
        : normalizeStockStatus(offer?.IsAvailable);

    const branchPickup = this.buildBranchPickup(product, seller?.sellerName, postalCodeFromUrl);

    return {
      storeSlug: this.slug,
      externalSku: skuItem?.itemId ?? product.productId ?? this.extractSkuFallback(url),
      url: product.link ?? url,
      title: product.productName ?? skuItem?.name ?? "Producto Chedraui",
      brand: product.brand ?? null,
      category: product.categories?.[0]?.replace(/^\/|\/$/g, "") ?? null,
      imageUrl: skuItem?.images?.[0]?.imageUrl ?? null,
      currency: "MXN",
      listPriceCentavos: listPriceCentavos || (promoCandidate ?? 0),
      promoPriceCentavos: hasPromo ? promoCandidate : null,
      promoLabel,
      sellerName: seller?.sellerName ?? "Chedraui",
      isMarketplace: false,
      stockStatus,
      branchPickup,
      capturedAt: new Date().toISOString(),
    };
  }

  private mapJsonLdProduct(
    product: ReturnType<typeof findJsonLdProducts>[number],
    url: string,
    html: string,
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

    const postalMatch = html.match(/(?:C\.?P\.?|postalCode["']?\s*[:=]\s*["']?)\s*(\d{5})/i);
    const branchMatch = html.match(
      /(?:Sucursal|Tienda|Recoge en)\s*[:\-]?\s*([A-Za-zÁÉÍÓÚÑáéíóúñ0-9\s]{3,45})/i,
    );

    const branchPickup: BranchPickupMetadata | null =
      postalMatch?.[1] || branchMatch?.[1]
        ? {
            available: normalizeStockStatus(offer?.availability) !== "out_of_stock",
            ...(branchMatch?.[1] ? { branchName: branchMatch[1].trim() } : {}),
            ...(postalMatch?.[1] ? { postalCode: postalMatch[1] } : {}),
          }
        : null;

    return {
      storeSlug: this.slug,
      externalSku: product.sku ?? product.mpn ?? this.extractSkuFallback(url),
      url: offer?.url ?? url,
      title: product.name?.trim() || "Producto Chedraui",
      brand: extractBrandName(product.brand),
      category: product.category ?? null,
      imageUrl: extractImageUrl(product.image),
      currency: "MXN",
      listPriceCentavos,
      promoPriceCentavos,
      promoLabel: promoPriceCentavos !== null ? "Precio Promo Chedraui" : null,
      sellerName: "Chedraui",
      isMarketplace: false,
      stockStatus: normalizeStockStatus(offer?.availability),
      branchPickup,
      capturedAt: new Date().toISOString(),
    };
  }

  private buildBranchPickup(
    product: ChedrauiVtexProduct,
    sellerName: string | undefined,
    postalCodeFromUrl: string | undefined,
  ): BranchPickupMetadata | null {
    const pickup = product.pickupStore;
    if (!pickup && !postalCodeFromUrl && !sellerName) {
      return null;
    }

    const branchName = pickup?.storeName ?? sellerName;
    const postalCode = pickup?.postalCode ?? postalCodeFromUrl;
    return {
      available: pickup?.available ?? true,
      ...(pickup?.storeId ? { branchId: pickup.storeId } : {}),
      ...(branchName !== undefined && branchName.length > 0 ? { branchName } : {}),
      ...(postalCode !== undefined && postalCode.length > 0 ? { postalCode } : {}),
      ...(pickup?.city ? { city: pickup.city } : {}),
      ...(pickup?.estimatedPickup ? { estimatedPickup: pickup.estimatedPickup } : {}),
    };
  }

  private extractVtexSlug(rawUrl: string): string | null {
    try {
      const pathname = new URL(rawUrl).pathname;
      const match = pathname.match(/^\/([^/]+)\/p\/?$/i);
      return match?.[1] ?? null;
    } catch {
      return null;
    }
  }

  private extractPostalCodeFromUrl(rawUrl: string): string | undefined {
    try {
      const parsed = new URL(rawUrl);
      return parsed.searchParams.get("cp") ?? parsed.searchParams.get("postalCode") ?? undefined;
    } catch {
      return undefined;
    }
  }

  private extractSkuFallback(url: string): string {
    const match = url.match(/-(\d{6,12})\/p/i) ?? url.match(/(\d{6,12})/);
    return match?.[1] ?? url;
  }
}
