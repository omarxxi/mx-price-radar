import {
  BlockedResponseError,
  REALISTIC_BROWSER_HEADERS,
  createDefaultScraperContext,
  detectBlockMarker,
  isBlockedResponse,
  renderViaBrowser,
} from "./http.ts";
import {
  extractBrandName,
  extractImageUrl,
  extractNextData,
  extractPrimaryOffer,
  findJsonLdProducts,
  matchesHost,
  normalizeStockStatus,
  parsePriceToCentavos,
  stripHtmlTags,
} from "./parsers.ts";
import type {
  BranchPickupMetadata,
  ScrapedProduct,
  ScraperContext,
  StoreAdapter,
} from "./types.ts";

interface LiverpoolNextProduct {
  productId?: string;
  skuId?: string;
  productDisplayName?: string;
  brand?: string;
  category?: string;
  lgImage?: string;
  listPrice?: number | string;
  promoPrice?: number | string;
  maximumListPrice?: number | string;
  minimumPromoPrice?: number | string;
  inStock?: boolean;
  availability?: string;
  clickAndCollectText?: string;
  clickAndCollectStore?: string;
  clickAndCollectAvailable?: boolean;
}

export class LiverpoolAdapter implements StoreAdapter {
  public readonly slug = "liverpool" as const;
  public readonly displayName = "Liverpool México";
  private readonly hosts = [
    "www.liverpool.com.mx",
    "liverpool.com.mx",
    "www.liverpool.mx",
    "liverpool.mx",
  ] as const;
  private readonly ctx: ScraperContext;

  public constructor(ctx: ScraperContext = createDefaultScraperContext()) {
    this.ctx = ctx;
  }

  public canHandle(url: string): boolean {
    return matchesHost(url, this.hosts);
  }

  public normalizeUrl(rawUrl: string): string {
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      if (host === "liverpool.mx" || host === "www.liverpool.mx" || host === "liverpool.com.mx") {
        parsed.hostname = "www.liverpool.com.mx";
        return parsed.toString();
      }
      return rawUrl;
    } catch {
      return rawUrl;
    }
  }

  public async extractProduct(url: string): Promise<ScrapedProduct> {
    const targetUrl = this.normalizeUrl(url);
    let html: string;
    let usedPlaywright = false;
    const response = await this.ctx.http.fetch(targetUrl, REALISTIC_BROWSER_HEADERS);
    let effectiveHttpStatus: number = response.status;

    if (isBlockedResponse(response.status, response.body)) {
      if (!this.ctx.browser) {
        throw new BlockedResponseError(
          `LiverpoolAdapter blocked (HTTP ${response.status}) and no Playwright fallback configured`,
          {
            httpStatus: response.status,
            usedPlaywright: false,
            marker: detectBlockMarker(response.body),
          },
        );
      }
      const rendered = await renderViaBrowser(
        this.ctx.browser,
        targetUrl,
        REALISTIC_BROWSER_HEADERS,
      );
      usedPlaywright = true;
      if (isBlockedResponse(rendered.status, rendered.html)) {
        const blockedStatus =
          rendered.status ??
          (response.status === 403 || response.status === 429 || response.status === 503
            ? response.status
            : 403);
        throw new BlockedResponseError(
          `LiverpoolAdapter blocked by Akamai/WAF after Playwright fallback (HTTP ${blockedStatus})`,
          {
            httpStatus: blockedStatus,
            usedPlaywright: true,
            marker: detectBlockMarker(rendered.html),
          },
        );
      }
      html = rendered.html;
      effectiveHttpStatus = rendered.status ?? response.status;
    } else if (response.status >= 400) {
      throw new Error(`LiverpoolAdapter failed to fetch ${targetUrl} (HTTP ${response.status})`);
    } else {
      html = response.body;
    }

    try {
      const parsed = this.parseHtml(html, targetUrl);
      return {
        ...parsed,
        extractionMeta: {
          method: usedPlaywright ? "playwright_fallback" : (parsed.extractionMeta?.method ?? "next_data"),
          httpStatus: effectiveHttpStatus,
          usedPlaywright,
          blocked: false,
        },
      };
    } catch (error) {
      // Retry via Playwright if static HTML lacked __NEXT_DATA__ and JSON-LD
      if (this.ctx.browser && !isBlockedResponse(response.status, response.body)) {
        const rendered = await renderViaBrowser(
          this.ctx.browser,
          targetUrl,
          REALISTIC_BROWSER_HEADERS,
        );
        if (isBlockedResponse(rendered.status, rendered.html)) {
          const blockedStatus =
            rendered.status === 403 || rendered.status === 429 || rendered.status === 503
              ? rendered.status
              : (rendered.status ?? 403);
          throw new BlockedResponseError(
            `LiverpoolAdapter blocked by Akamai/WAF during Playwright fallback (HTTP ${blockedStatus})`,
            {
              httpStatus: blockedStatus,
              usedPlaywright: true,
              marker: detectBlockMarker(rendered.html),
            },
          );
        }
        const parsed = this.parseHtml(rendered.html, targetUrl);
        return {
          ...parsed,
          extractionMeta: {
            method: "playwright_fallback",
            httpStatus: rendered.status ?? response.status,
            usedPlaywright: true,
            blocked: false,
          },
        };
      }
      throw error;
    }
  }

  public async searchCategoryDeals(categoryUrl: string): Promise<ScrapedProduct[]> {
    const targetUrl = this.normalizeUrl(categoryUrl);
    const response = await this.ctx.http.fetch(targetUrl, REALISTIC_BROWSER_HEADERS);
    const html = isBlockedResponse(response.status, response.body) && this.ctx.browser
      ? await this.ctx.browser.renderHtml(targetUrl, REALISTIC_BROWSER_HEADERS)
      : response.body;

    const nextData = extractNextData(html);
    if (nextData) {
      const records = this.findNextDataCategoryRecords(nextData);
      if (records.length > 0) {
        return records
          .map((record) => this.mapNextProduct(record, targetUrl, html))
          .filter((item) => item.listPriceCentavos > 0);
      }
    }

    const ldProducts = findJsonLdProducts(html);
    return ldProducts
      .map((prod) => this.mapJsonLdProduct(prod, targetUrl, html))
      .filter((item): item is ScrapedProduct => item !== null);
  }

  public parseHtml(html: string, url: string): ScrapedProduct {
    // 1. Prefer __NEXT_DATA__ payload
    const nextData = extractNextData(html);
    if (nextData) {
      const product = this.findNextDataProduct(nextData);
      if (product) {
        return {
          ...this.mapNextProduct(product, url, html),
          extractionMeta: {
            method: "next_data",
            httpStatus: null,
            usedPlaywright: false,
            blocked: false,
          },
        };
      }
    }

    // 2. Fallback to JSON-LD schema.org/Product
    const ldProducts = findJsonLdProducts(html);
    const primary = ldProducts[0];
    if (primary) {
      const mapped = this.mapJsonLdProduct(primary, url, html);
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

    throw new Error(`LiverpoolAdapter could not extract product data from ${url}`);
  }

  private findNextDataProduct(nextData: Record<string, unknown>): LiverpoolNextProduct | null {
    const props = nextData["props"] as Record<string, unknown> | undefined;
    const pageProps = props?.["pageProps"] as Record<string, unknown> | undefined;
    const initialData = pageProps?.["initialData"] as Record<string, unknown> | undefined;

    const candidates: unknown[] = [
      pageProps?.["productInfo"],
      pageProps?.["product"],
      initialData?.["productInfo"],
      (initialData?.["mainContent"] as Record<string, unknown> | undefined)?.["productInfo"],
    ];

    for (const candidate of candidates) {
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
        const record = candidate as LiverpoolNextProduct;
        if (record.productDisplayName || record.listPrice !== undefined || record.promoPrice !== undefined) {
          return record;
        }
      }
    }
    return null;
  }

  private findNextDataCategoryRecords(nextData: Record<string, unknown>): LiverpoolNextProduct[] {
    const props = nextData["props"] as Record<string, unknown> | undefined;
    const pageProps = props?.["pageProps"] as Record<string, unknown> | undefined;
    const records = pageProps?.["records"] ?? pageProps?.["products"];
    return Array.isArray(records) ? (records as LiverpoolNextProduct[]) : [];
  }

  private mapNextProduct(
    record: LiverpoolNextProduct,
    url: string,
    html: string,
  ): ScrapedProduct {
    const listPriceCentavos =
      parsePriceToCentavos(record.listPrice ?? record.maximumListPrice ?? record.promoPrice) ?? 0;
    const promoCandidate = parsePriceToCentavos(record.promoPrice ?? record.minimumPromoPrice);
    const hasDiscount =
      promoCandidate !== null && promoCandidate > 0 && promoCandidate < listPriceCentavos;

    const clickAndCollectText =
      record.clickAndCollectText ?? this.extractClickAndCollectFromHtml(html);

    const branchPickup: BranchPickupMetadata | null =
      clickAndCollectText || record.clickAndCollectStore || record.clickAndCollectAvailable !== undefined
        ? {
            available: record.clickAndCollectAvailable ?? Boolean(clickAndCollectText),
            ...(record.clickAndCollectStore ? { branchName: record.clickAndCollectStore } : {}),
            ...(clickAndCollectText ? { availabilityText: clickAndCollectText } : {}),
          }
        : null;

    const stockStatus =
      record.inStock !== undefined
        ? normalizeStockStatus(record.inStock)
        : normalizeStockStatus(record.availability ?? "in_stock");

    return {
      storeSlug: this.slug,
      externalSku: record.skuId ?? record.productId ?? this.extractSkuFallback(url),
      url,
      title: record.productDisplayName?.trim() || "Producto Liverpool",
      brand: record.brand?.trim() || null,
      category: record.category?.trim() || null,
      imageUrl: record.lgImage ?? null,
      currency: "MXN",
      listPriceCentavos: listPriceCentavos || (promoCandidate ?? 0),
      promoPriceCentavos: hasDiscount ? promoCandidate : null,
      promoLabel: hasDiscount ? "Precio con descuento / Tarjeta Liverpool" : null,
      sellerName: "Liverpool",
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

    const clickAndCollectText = this.extractClickAndCollectFromHtml(html);

    return {
      storeSlug: this.slug,
      externalSku: product.sku ?? product.mpn ?? this.extractSkuFallback(url),
      url: offer?.url ?? url,
      title: product.name?.trim() || "Producto Liverpool",
      brand: extractBrandName(product.brand),
      category: product.category ?? null,
      imageUrl: extractImageUrl(product.image),
      currency: "MXN",
      listPriceCentavos,
      promoPriceCentavos,
      promoLabel: promoPriceCentavos !== null ? "Precio con descuento / Tarjeta Liverpool" : null,
      sellerName: "Liverpool",
      isMarketplace: false,
      stockStatus: normalizeStockStatus(offer?.availability),
      branchPickup: clickAndCollectText
        ? {
            available: !clickAndCollectText.toLowerCase().includes("no disponible"),
            availabilityText: clickAndCollectText,
          }
        : null,
      capturedAt: new Date().toISOString(),
    };
  }

  private extractClickAndCollectFromHtml(html: string): string | null {
    const classMatch = html.match(
      /<[^>]*class=["'][^"']*click[-_]?and[-_]?collect[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
    );
    if (classMatch?.[1]) {
      const cleaned = stripHtmlTags(classMatch[1]);
      if (cleaned) return cleaned;
    }

    const textMatch = html.match(/(Click\s*&\s*Collect[^<\n]{0,100})/i);
    return textMatch?.[1] ? stripHtmlTags(textMatch[1]) : null;
  }

  private extractSkuFallback(url: string): string {
    const match = url.match(/\/pdp\/[^/]+\/(\d+)/i) ?? url.match(/(\d{8,12})/);
    return match?.[1] ?? url;
  }
}
