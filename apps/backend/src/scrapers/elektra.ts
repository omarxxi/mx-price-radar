import { JSON_API_HEADERS, REALISTIC_BROWSER_HEADERS, createDefaultScraperContext } from "./http.ts";
import {
  extractBrandName,
  extractImageUrl,
  extractPrimaryOffer,
  extractSellerName,
  findJsonLdProducts,
  matchesHost,
  normalizeStockStatus,
  parsePriceToCentavos,
} from "./parsers.ts";
import type { ScrapedProduct, ScraperContext, StoreAdapter, WeeklyCreditInfo } from "./types.ts";

interface VtexInstallment {
  Value?: number;
  NumberOfInstallments?: number;
  PaymentSystemName?: string;
  Name?: string;
}

interface VtexCommercialOffer {
  ListPrice?: number;
  Price?: number;
  AvailableQuantity?: number;
  IsAvailable?: boolean;
  Installments?: VtexInstallment[];
}

interface VtexSeller {
  sellerId?: string;
  sellerName?: string;
  sellerDefault?: boolean;
  commertialOffer?: VtexCommercialOffer;
}

interface VtexItem {
  itemId?: string;
  name?: string;
  images?: Array<{ imageUrl?: string }>;
  sellers?: VtexSeller[];
}

interface VtexProduct {
  productId?: string;
  productName?: string;
  brand?: string;
  categories?: string[];
  link?: string;
  linkText?: string;
  items?: VtexItem[];
}

export class ElektraAdapter implements StoreAdapter {
  public readonly slug = "elektra" as const;
  public readonly displayName = "Elektra México";
  private readonly hosts = ["elektra.mx", "www.elektra.mx"] as const;
  private readonly ctx: ScraperContext;

  public constructor(ctx: ScraperContext = createDefaultScraperContext()) {
    this.ctx = ctx;
  }

  public canHandle(url: string): boolean {
    return matchesHost(url, this.hosts);
  }

  public async extractProduct(url: string): Promise<ScrapedProduct> {
    const slug = this.extractVtexSlug(url);

    // 1. Try VTEX Catalog Search API first when slug is available
    if (slug) {
      const apiUrl = `https://www.elektra.mx/api/catalog_system/pub/products/search/${encodeURIComponent(slug)}/p`;
      try {
        const apiResp = await this.ctx.http.fetch(apiUrl, JSON_API_HEADERS);
        if (apiResp.status >= 200 && apiResp.status < 300) {
          const parsed = JSON.parse(apiResp.body) as unknown;
          const products = Array.isArray(parsed) ? (parsed as VtexProduct[]) : [];
          const first = products[0];
          if (first) {
            return {
              ...this.mapVtexProduct(first, url),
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
        // Fall through to HTML + JSON-LD extraction
      }
    }

    // 2. Fallback to PDP HTML (JSON-LD + weekly credit text extraction)
    const response = await this.ctx.http.fetch(url, REALISTIC_BROWSER_HEADERS);
    if (response.status < 200 || response.status >= 400) {
      throw new Error(`ElektraAdapter failed to fetch ${url} (HTTP ${response.status})`);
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
        `ElektraAdapter failed to fetch category ${categoryUrl} (HTTP ${response.status})`,
      );
    }

    const trimmed = response.body.trim();
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      const parsed = JSON.parse(trimmed) as unknown;
      const list = Array.isArray(parsed) ? (parsed as VtexProduct[]) : [];
      return list
        .map((product) => {
          const itemUrl =
            product.link ??
            (product.linkText ? `https://www.elektra.mx/${product.linkText}/p` : categoryUrl);
          return this.mapVtexProduct(product, itemUrl);
        })
        .filter((item) => item.listPriceCentavos > 0);
    }

    const ldProducts = findJsonLdProducts(response.body);
    return ldProducts
      .map((prod) => this.mapJsonLdProduct(prod, categoryUrl, response.body))
      .filter((item): item is ScrapedProduct => item !== null);
  }

  public parseVtexProduct(product: VtexProduct, url: string): ScrapedProduct {
    return this.mapVtexProduct(product, url);
  }

  public parseHtml(html: string, url: string): ScrapedProduct {
    const ldProducts = findJsonLdProducts(html);
    const primary = ldProducts[0];
    if (!primary) {
      throw new Error(`ElektraAdapter could not find schema.org/Product JSON-LD in ${url}`);
    }
    const mapped = this.mapJsonLdProduct(primary, url, html);
    if (!mapped) {
      throw new Error(`ElektraAdapter could not extract valid MXN price from ${url}`);
    }
    return mapped;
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

  private mapVtexProduct(product: VtexProduct, url: string): ScrapedProduct {
    const skuItem = product.items?.[0];
    const sellers = skuItem?.sellers ?? [];
    const seller = sellers.find((s) => s.sellerDefault) ?? sellers[0];
    const offer = seller?.commertialOffer;

    const listPriceCentavos = parsePriceToCentavos(offer?.ListPrice ?? offer?.Price) ?? 0;
    const cashPriceCentavos = parsePriceToCentavos(offer?.Price);
    const hasDiscount =
      cashPriceCentavos !== null && cashPriceCentavos > 0 && cashPriceCentavos < listPriceCentavos;

    const weeklyCredit = this.extractWeeklyCreditFromInstallments(offer?.Installments);

    const sellerName = seller?.sellerName?.trim() || "Elektra";
    const isMarketplace = !sellerName.toLowerCase().includes("elektra");

    const stockStatus =
      offer?.AvailableQuantity !== undefined
        ? normalizeStockStatus(offer.AvailableQuantity)
        : normalizeStockStatus(offer?.IsAvailable);

    const category = product.categories?.[0]?.replace(/^\/|\/$/g, "") ?? null;

    return {
      storeSlug: this.slug,
      externalSku: skuItem?.itemId ?? product.productId ?? this.extractSkuFallback(url),
      url: product.link ?? url,
      title: product.productName ?? skuItem?.name ?? "Producto Elektra",
      brand: product.brand ?? null,
      category,
      imageUrl: skuItem?.images?.[0]?.imageUrl ?? null,
      currency: "MXN",
      listPriceCentavos: listPriceCentavos || (cashPriceCentavos ?? 0),
      promoPriceCentavos: hasDiscount ? cashPriceCentavos : null,
      promoLabel: hasDiscount ? "Precio de contado" : null,
      weeklyCredit,
      sellerName,
      isMarketplace,
      stockStatus,
      branchPickup: null,
      capturedAt: new Date().toISOString(),
    };
  }

  private mapJsonLdProduct(
    product: ReturnType<typeof findJsonLdProducts>[number],
    url: string,
    html: string,
  ): ScrapedProduct | null {
    const offer = extractPrimaryOffer(product.offers);
    const cashPriceCentavos = parsePriceToCentavos(offer?.price ?? offer?.lowPrice);
    const highPriceCentavos = parsePriceToCentavos(offer?.highPrice);

    if (cashPriceCentavos === null) {
      return null;
    }

    const listPriceCentavos =
      highPriceCentavos !== null && highPriceCentavos > cashPriceCentavos
        ? highPriceCentavos
        : cashPriceCentavos;
    const promoPriceCentavos = listPriceCentavos > cashPriceCentavos ? cashPriceCentavos : null;

    const sellerName = extractSellerName(offer?.seller) ?? "Elektra";
    const isMarketplace = !sellerName.toLowerCase().includes("elektra");

    return {
      storeSlug: this.slug,
      externalSku: product.sku ?? product.mpn ?? this.extractSkuFallback(url),
      url: offer?.url ?? url,
      title: product.name?.trim() || "Producto Elektra",
      brand: extractBrandName(product.brand),
      category: product.category ?? null,
      imageUrl: extractImageUrl(product.image),
      currency: "MXN",
      listPriceCentavos,
      promoPriceCentavos,
      promoLabel: promoPriceCentavos !== null ? "Precio de contado" : null,
      weeklyCredit: this.extractWeeklyCreditFromHtml(html),
      sellerName,
      isMarketplace,
      stockStatus: normalizeStockStatus(offer?.availability),
      branchPickup: null,
      capturedAt: new Date().toISOString(),
    };
  }

  private extractWeeklyCreditFromInstallments(
    installments: VtexInstallment[] | undefined,
  ): WeeklyCreditInfo | null {
    if (!installments || installments.length === 0) {
      return null;
    }
    const creditPlan = installments.find((inst) => {
      const name = `${inst.PaymentSystemName ?? ""} ${inst.Name ?? ""}`.toLowerCase();
      return name.includes("crédito elektra") || name.includes("credito elektra") || name.includes("semanal");
    });

    if (!creditPlan || creditPlan.Value === undefined) {
      return null;
    }
    const weeklyPriceCentavos = parsePriceToCentavos(creditPlan.Value);
    if (weeklyPriceCentavos === null) {
      return null;
    }

    const info: WeeklyCreditInfo = {
      weeklyPriceCentavos,
      label: creditPlan.PaymentSystemName ?? "Crédito Elektra",
    };
    if (creditPlan.NumberOfInstallments !== undefined) {
      info.weeks = creditPlan.NumberOfInstallments;
    }
    return info;
  }

  private extractWeeklyCreditFromHtml(html: string): WeeklyCreditInfo | null {
    const match = html.match(
      /\$\s*([\d,]+(?:\.\d{1,2})?)\s*(?:pesos\s*)?semanales(?:\s*(?:durante|a|por)?\s*(\d+)\s*semanas)?/i,
    );
    if (!match?.[1]) {
      return null;
    }
    const weeklyPriceCentavos = parsePriceToCentavos(match[1]);
    if (weeklyPriceCentavos === null) {
      return null;
    }
    const info: WeeklyCreditInfo = {
      weeklyPriceCentavos,
      label: "Crédito Elektra",
    };
    if (match[2]) {
      info.weeks = Number.parseInt(match[2], 10);
    }
    return info;
  }

  private extractSkuFallback(url: string): string {
    const match = url.match(/-(\d{6,12})\/p/i) ?? url.match(/(\d{6,12})/);
    return match?.[1] ?? url;
  }
}
