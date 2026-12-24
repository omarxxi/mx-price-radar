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
  extractMetaTags,
  extractPrimaryOffer,
  findJsonLdProducts,
  matchesHost,
  normalizeStockStatus,
  parsePriceToCentavos,
  stripHtmlTags,
} from "./parsers.ts";
import type { ScrapedProduct, ScraperContext, StoreAdapter } from "./types.ts";

export class PalacioAdapter implements StoreAdapter {
  public readonly slug = "palacio-de-hierro" as const;
  public readonly displayName = "El Palacio de Hierro";
  private readonly hosts = [
    "elpalaciodehierro.com",
    "www.elpalaciodehierro.com",
  ] as const;
  private readonly ctx: ScraperContext;

  public constructor(ctx: ScraperContext = createDefaultScraperContext()) {
    this.ctx = ctx;
  }

  public canHandle(url: string): boolean {
    return matchesHost(url, this.hosts);
  }

  public async extractProduct(url: string): Promise<ScrapedProduct> {
    let html: string;
    let usedPlaywright = false;
    const response = await this.ctx.http.fetch(url, REALISTIC_BROWSER_HEADERS);
    let effectiveHttpStatus: number = response.status;

    if (isBlockedResponse(response.status, response.body)) {
      if (!this.ctx.browser) {
        throw new BlockedResponseError(
          `PalacioAdapter blocked (HTTP ${response.status}) and no Playwright fallback configured`,
          {
            httpStatus: response.status,
            usedPlaywright: false,
            marker: detectBlockMarker(response.body),
          },
        );
      }
      const rendered = await renderViaBrowser(
        this.ctx.browser,
        url,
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
          `PalacioAdapter blocked by WAF after Playwright fallback (HTTP ${blockedStatus})`,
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
      throw new Error(`PalacioAdapter failed to fetch ${url} (HTTP ${response.status})`);
    } else {
      html = response.body;
    }

    try {
      const parsed = this.parseHtml(html, url);
      return {
        ...parsed,
        extractionMeta: {
          method: usedPlaywright ? "playwright_fallback" : (parsed.extractionMeta?.method ?? "json_ld"),
          httpStatus: effectiveHttpStatus,
          usedPlaywright,
          blocked: false,
        },
      };
    } catch (error) {
      if (this.ctx.browser && !isBlockedResponse(response.status, response.body)) {
        const rendered = await renderViaBrowser(
          this.ctx.browser,
          url,
          REALISTIC_BROWSER_HEADERS,
        );
        if (isBlockedResponse(rendered.status, rendered.html)) {
          const blockedStatus =
            rendered.status === 403 || rendered.status === 429 || rendered.status === 503
              ? rendered.status
              : (rendered.status ?? 403);
          throw new BlockedResponseError(
            `PalacioAdapter blocked by WAF during Playwright fallback (HTTP ${blockedStatus})`,
            {
              httpStatus: blockedStatus,
              usedPlaywright: true,
              marker: detectBlockMarker(rendered.html),
            },
          );
        }
        const parsed = this.parseHtml(rendered.html, url);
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
    const response = await this.ctx.http.fetch(categoryUrl, REALISTIC_BROWSER_HEADERS);
    const html =
      isBlockedResponse(response.status, response.body) && this.ctx.browser
        ? await this.ctx.browser.renderHtml(categoryUrl, REALISTIC_BROWSER_HEADERS)
        : response.body;

    const ldProducts = findJsonLdProducts(html);
    return ldProducts
      .map((product) => this.mapJsonLdProduct(product, categoryUrl, html))
      .filter((item): item is ScrapedProduct => item !== null);
  }

  public parseHtml(html: string, url: string): ScrapedProduct {
    // 1. Try JSON-LD enriched with DOM list/final price selectors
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

    // 2. Fallback to Palacio DOM selectors + meta tags
    const domExtracted = this.parseDomFallback(html, url);
    if (domExtracted) {
      return {
        ...domExtracted,
        extractionMeta: {
          method: "dom_fallback",
          httpStatus: null,
          usedPlaywright: false,
          blocked: false,
        },
      };
    }

    throw new Error(`PalacioAdapter could not extract product data from ${url}`);
  }

  private mapJsonLdProduct(
    product: ReturnType<typeof findJsonLdProducts>[number],
    url: string,
    html: string,
  ): ScrapedProduct | null {
    const offer = extractPrimaryOffer(product.offers);
    const jsonLdPrice = parsePriceToCentavos(offer?.price ?? offer?.lowPrice);
    const domPrices = this.extractDomPrices(html);

    const finalPriceCentavos = jsonLdPrice ?? domPrices.finalPriceCentavos;
    if (finalPriceCentavos === null) {
      return null;
    }

    const listCandidate =
      domPrices.listPriceCentavos ?? parsePriceToCentavos(offer?.highPrice) ?? finalPriceCentavos;
    const listPriceCentavos = Math.max(listCandidate, finalPriceCentavos);
    const promoPriceCentavos =
      finalPriceCentavos < listPriceCentavos ? finalPriceCentavos : null;

    return {
      storeSlug: this.slug,
      externalSku: product.sku ?? product.mpn ?? this.extractSkuFromDomOrUrl(html, url),
      url: offer?.url ?? url,
      title: product.name?.trim() || this.extractTitleFromDom(html) || "Producto Palacio de Hierro",
      brand: extractBrandName(product.brand) ?? this.extractBrandFromDom(html),
      category: product.category ?? null,
      imageUrl: extractImageUrl(product.image),
      currency: "MXN",
      listPriceCentavos,
      promoPriceCentavos,
      promoLabel: promoPriceCentavos !== null ? "Precio Final Palacio" : null,
      sellerName: "El Palacio de Hierro",
      isMarketplace: false,
      stockStatus: normalizeStockStatus(offer?.availability ?? this.extractStockFromDom(html)),
      branchPickup: null,
      capturedAt: new Date().toISOString(),
    };
  }

  private parseDomFallback(html: string, url: string): ScrapedProduct | null {
    const meta = extractMetaTags(html);
    const title = this.extractTitleFromDom(html) ?? meta["og:title"];
    const domPrices = this.extractDomPrices(html);
    const metaPrice = parsePriceToCentavos(meta["product:price:amount"] ?? meta["og:price:amount"]);

    const finalPriceCentavos = domPrices.finalPriceCentavos ?? metaPrice;
    if (!title || finalPriceCentavos === null) {
      return null;
    }

    const listPriceCentavos = Math.max(
      domPrices.listPriceCentavos ?? finalPriceCentavos,
      finalPriceCentavos,
    );
    const promoPriceCentavos =
      finalPriceCentavos < listPriceCentavos ? finalPriceCentavos : null;

    return {
      storeSlug: this.slug,
      externalSku: this.extractSkuFromDomOrUrl(html, url),
      url,
      title,
      brand: this.extractBrandFromDom(html) ?? meta["product:brand"] ?? null,
      category: null,
      imageUrl: meta["og:image"] ?? null,
      currency: "MXN",
      listPriceCentavos,
      promoPriceCentavos,
      promoLabel: promoPriceCentavos !== null ? "Precio Final Palacio" : null,
      sellerName: "El Palacio de Hierro",
      isMarketplace: false,
      stockStatus: normalizeStockStatus(
        this.extractStockFromDom(html) ?? meta["product:availability"] ?? "in_stock",
      ),
      branchPickup: null,
      capturedAt: new Date().toISOString(),
    };
  }

  private extractDomPrices(html: string): {
    listPriceCentavos: number | null;
    finalPriceCentavos: number | null;
  } {
    const listMatch = html.match(
      /class=["'][^"']*(?:b-product_price-old|b-product_price-list|price-list)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
    );
    const finalMatch = html.match(
      /class=["'][^"']*(?:b-product_price-sales|b-product_price-value|price-final)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
    );

    return {
      listPriceCentavos: listMatch?.[1] ? parsePriceToCentavos(stripHtmlTags(listMatch[1])) : null,
      finalPriceCentavos: finalMatch?.[1]
        ? parsePriceToCentavos(stripHtmlTags(finalMatch[1]))
        : null,
    };
  }

  private extractTitleFromDom(html: string): string | null {
    const match =
      html.match(/<h1[^>]*class=["'][^"']*b-product_main_info-name[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i) ??
      html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    return match?.[1] ? stripHtmlTags(match[1]) : null;
  }

  private extractBrandFromDom(html: string): string | null {
    const match = html.match(
      /class=["'][^"']*b-product_main_info-brand[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
    );
    return match?.[1] ? stripHtmlTags(match[1]) : null;
  }

  private extractStockFromDom(html: string): string | null {
    const match = html.match(
      /class=["'][^"']*(?:b-product_availability|availability-status)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
    );
    return match?.[1] ? stripHtmlTags(match[1]) : null;
  }

  private extractSkuFromDomOrUrl(html: string, url: string): string {
    const domMatch =
      html.match(/data-pid=["']([^"']+)["']/i) ??
      html.match(/SKU[:\s#]*([A-Z0-9-]{5,20})/i);
    if (domMatch?.[1]) {
      return domMatch[1].trim();
    }
    const urlMatch = url.match(/-(\d{6,14})\.html/i) ?? url.match(/(\d{6,14})/);
    return urlMatch?.[1] ?? url;
  }
}
