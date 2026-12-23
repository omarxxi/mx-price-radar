import {
  parsePriceToCentavos,
  type BranchPickupInfo,
  type ExtensionStockStatus,
  type ExtensionStoreSlug,
  type ExtractedPageProduct,
} from "../lib/format.ts";

const STORE_HOSTS: ReadonlyArray<readonly [string, ExtensionStoreSlug]> = [
  ["elektra.mx", "elektra"],
  ["chedraui.com.mx", "chedraui"],
  ["liverpool.mx", "liverpool"],
  ["liverpool.com.mx", "liverpool"],
  ["elpalaciodehierro.com", "palacio-de-hierro"],
];

interface JsonLdOffer {
  price?: number | string;
  lowPrice?: number | string;
  highPrice?: number | string;
  availability?: string;
  url?: string;
}

interface JsonLdProduct {
  name?: string;
  sku?: string;
  mpn?: string;
  gtin13?: string;
  brand?: string | { name?: string };
  category?: string;
  image?: string | string[] | { url?: string };
  offers?: JsonLdOffer | JsonLdOffer[];
}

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
  clickAndCollectAvailable?: boolean;
  clickAndCollectStore?: string;
  clickAndCollectText?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripTags(htmlFragment: string): string {
  return decodeHtmlEntities(htmlFragment.replace(/<[^>]+>/g, " "));
}

export function normalizeStockStatus(raw: unknown): ExtensionStockStatus {
  if (typeof raw === "boolean") {
    return raw ? "in_stock" : "out_of_stock";
  }
  if (typeof raw !== "string") return "unknown";

  const lower = raw.toLowerCase();
  if (
    lower.includes("outofstock") ||
    lower.includes("out_of_stock") ||
    lower.includes("out of stock") ||
    lower.includes("agotado") ||
    lower.includes("no disponible")
  ) {
    return "out_of_stock";
  }
  if (lower.includes("preorder") || lower.includes("preventa")) {
    return "preorder";
  }
  if (
    lower.includes("limitedavailability") ||
    lower.includes("low_stock") ||
    lower.includes("pocas piezas") ||
    lower.includes("últimas piezas")
  ) {
    return "low_stock";
  }
  if (
    lower.includes("instock") ||
    lower.includes("in_stock") ||
    lower.includes("in stock") ||
    lower.includes("disponible")
  ) {
    return "in_stock";
  }
  return "unknown";
}

export function detectSupportedStore(rawUrl: string): ExtensionStoreSlug | null {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    for (const [domain, slug] of STORE_HOSTS) {
      if (hostname === domain || hostname.endsWith(`.${domain}`)) {
        return slug;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function extractJsonLdProducts(html: string): JsonLdProduct[] {
  const blocks: unknown[] = [];
  const regex =
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null = regex.exec(html);

  while (match !== null) {
    const raw = match[1]?.trim();
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          blocks.push(...parsed);
        } else {
          blocks.push(parsed);
        }
      } catch {
        // Ignore invalid JSON-LD blocks
      }
    }
    match = regex.exec(html);
  }

  const found: JsonLdProduct[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (!isRecord(node)) return;

    const typeVal = node["@type"];
    const isProduct =
      (typeof typeVal === "string" && typeVal.toLowerCase() === "product") ||
      (Array.isArray(typeVal) &&
        typeVal.some((t) => typeof t === "string" && t.toLowerCase() === "product"));

    if (isProduct) {
      found.push(node as unknown as JsonLdProduct);
      return;
    }
    if (Array.isArray(node["@graph"])) {
      visit(node["@graph"]);
    }
  };

  visit(blocks);
  return found;
}

function extractNextDataProduct(html: string): LiverpoolNextProduct | null {
  const match = html.match(
    /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  const raw = match?.[1]?.trim();
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const props = isRecord(parsed["props"]) ? parsed["props"] : undefined;
    const pageProps = props && isRecord(props["pageProps"]) ? props["pageProps"] : undefined;
    const initialData =
      pageProps && isRecord(pageProps["initialData"]) ? pageProps["initialData"] : undefined;
    const mainContent =
      initialData && isRecord(initialData["mainContent"]) ? initialData["mainContent"] : undefined;

    const candidates: unknown[] = [
      pageProps?.["productInfo"],
      pageProps?.["product"],
      initialData?.["productInfo"],
      mainContent?.["productInfo"],
    ];

    for (const candidate of candidates) {
      if (isRecord(candidate)) {
        const record = candidate as LiverpoolNextProduct;
        if (
          record.productDisplayName ||
          record.listPrice !== undefined ||
          record.promoPrice !== undefined
        ) {
          return record;
        }
      }
    }
  } catch {
    // Ignore malformed __NEXT_DATA__
  }
  return null;
}

function extractMetaTags(html: string): Record<string, string> {
  const tags: Record<string, string> = {};
  const regex = /<meta\s+[^>]*>/gi;
  let match: RegExpExecArray | null = regex.exec(html);

  while (match !== null) {
    const tag = match[0];
    const keyMatch = tag.match(/(?:property|name)=["']([^"']+)["']/i);
    const contentMatch = tag.match(/content=["']([^"']*)["']/i);
    if (keyMatch?.[1] && contentMatch?.[1] !== undefined) {
      tags[keyMatch[1].toLowerCase()] = decodeHtmlEntities(contentMatch[1]);
    }
    match = regex.exec(html);
  }
  return tags;
}

function extractBrandName(brand: JsonLdProduct["brand"]): string | null {
  if (!brand) return null;
  if (typeof brand === "string") return brand.trim() || null;
  return typeof brand.name === "string" ? brand.name.trim() || null : null;
}

function extractImageUrl(image: JsonLdProduct["image"]): string | null {
  if (!image) return null;
  if (typeof image === "string") return image.trim() || null;
  if (Array.isArray(image)) {
    const first = image[0];
    return typeof first === "string" ? first.trim() || null : null;
  }
  return typeof image.url === "string" ? image.url.trim() || null : null;
}

function extractPickupMetadata(
  storeSlug: ExtensionStoreSlug,
  html: string,
  nextProduct?: LiverpoolNextProduct | null,
): BranchPickupInfo | null {
  if (storeSlug === "liverpool") {
    const classMatch = html.match(
      /<[^>]*class=["'][^"']*click[-_]?and[-_]?collect[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
    );
    const textMatch = html.match(/(Click\s*&\s*Collect[^<\n]{0,120})/i);
    const availabilityText =
      nextProduct?.clickAndCollectText ??
      (classMatch?.[1] ? stripTags(classMatch[1]) : null) ??
      (textMatch?.[1] ? stripTags(textMatch[1]) : null);

    if (
      availabilityText ||
      nextProduct?.clickAndCollectStore ||
      nextProduct?.clickAndCollectAvailable !== undefined
    ) {
      const info: BranchPickupInfo = {
        available:
          nextProduct?.clickAndCollectAvailable ??
          Boolean(
            availabilityText &&
              !availabilityText.toLowerCase().includes("no disponible"),
          ),
      };
      if (nextProduct?.clickAndCollectStore) info.branchName = nextProduct.clickAndCollectStore;
      if (availabilityText) info.availabilityText = availabilityText;
      return info;
    }
    return null;
  }

  if (storeSlug === "chedraui") {
    const postalMatch = html.match(/(?:C\.?P\.?|postalCode["']?\s*[:=]\s*["']?)\s*(\d{5})/i);
    const branchMatch = html.match(
      /(?:Sucursal|Tienda|Recoge en)\s*[:\-]?\s*([A-Za-zÁÉÍÓÚÑáéíóúñ0-9\s]{3,50})/i,
    );
    if (postalMatch?.[1] || branchMatch?.[1]) {
      const info: BranchPickupInfo = { available: true };
      if (branchMatch?.[1]) info.branchName = branchMatch[1].trim();
      if (postalMatch?.[1]) info.postalCode = postalMatch[1];
      return info;
    }
    return null;
  }

  if (storeSlug === "elektra") {
    const pickupMatch = html.match(/(Recoge en tienda[^<\n]{0,100})/i);
    if (pickupMatch?.[1]) {
      return {
        available: !pickupMatch[1].toLowerCase().includes("no disponible"),
        availabilityText: stripTags(pickupMatch[1]),
      };
    }
    return null;
  }

  if (storeSlug === "palacio-de-hierro") {
    const pickupMatch = html.match(
      /<[^>]*class=["'][^"']*b-product_availability[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
    );
    if (pickupMatch?.[1]) {
      const text = stripTags(pickupMatch[1]);
      if (text) {
        return {
          available: !text.toLowerCase().includes("agotado") && !text.toLowerCase().includes("no disponible"),
          availabilityText: text,
        };
      }
    }
    return null;
  }

  return null;
}

function extractFallbackSku(storeSlug: ExtensionStoreSlug, url: string, html: string): string {
  const pidMatch = html.match(/data-pid=["']([^"']+)["']/i);
  if (pidMatch?.[1]) return pidMatch[1].trim();

  if (storeSlug === "liverpool") {
    const m = url.match(/\/pdp\/[^/]+\/(\d+)/i) ?? url.match(/(\d{8,12})/);
    if (m?.[1]) return m[1];
  }
  if (storeSlug === "palacio-de-hierro") {
    const m = url.match(/-(\d{6,14})\.html/i) ?? url.match(/(\d{6,14})/);
    if (m?.[1]) return m[1];
  }
  const vtexMatch = url.match(/-(\d{6,12})\/p/i) ?? url.match(/(\d{6,14})/);
  return vtexMatch?.[1] ?? url;
}

function extractDomPrices(html: string): {
  listPriceCentavos: number | null;
  salePriceCentavos: number | null;
} {
  const listMatch = html.match(
    /class=["'][^"']*(?:b-product_price-old|b-product_price-list|list-price|old-price|m-product__price--regular)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
  );
  const saleMatch = html.match(
    /class=["'][^"']*(?:b-product_price-sales|b-product_price-value|selling-price|final-price|m-product__price--discount)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i,
  );

  return {
    listPriceCentavos: listMatch?.[1] ? parsePriceToCentavos(stripTags(listMatch[1])) : null,
    salePriceCentavos: saleMatch?.[1] ? parsePriceToCentavos(stripTags(saleMatch[1])) : null,
  };
}

function extractH1Title(html: string): string | null {
  const match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  return match?.[1] ? stripTags(match[1]) : null;
}

/**
 * Determines whether the given URL + HTML corresponds to a product detail page
 * on one of the 4 supported Mexican retailers.
 */
export function isProductDetailPage(url: string, html: string): boolean {
  const storeSlug = detectSupportedStore(url);
  if (!storeSlug) return false;

  const urlMatchesPdp =
    (storeSlug === "elektra" && /\/p\/?(?:[?#]|$)/i.test(url)) ||
    (storeSlug === "chedraui" && /\/p\/?(?:[?#]|$)/i.test(url)) ||
    (storeSlug === "liverpool" && /\/pdp\//i.test(url)) ||
    (storeSlug === "palacio-de-hierro" && /-\d{6,14}\.html(?:[?#]|$)/i.test(url));

  if (urlMatchesPdp) return true;

  if (storeSlug === "liverpool" && extractNextDataProduct(html) !== null) {
    return true;
  }

  return extractJsonLdProducts(html).length > 0;
}

/**
 * Extracts normalized product telemetry from the page HTML (JSON-LD, __NEXT_DATA__,
 * OpenGraph meta tags, and store-specific DOM selectors).
 */
export function extractProductFromHtml(
  url: string,
  html: string,
): ExtractedPageProduct | null {
  const storeSlug = detectSupportedStore(url);
  if (!storeSlug) return null;

  const nowIso = new Date().toISOString();

  // 1. Liverpool __NEXT_DATA__ priority
  if (storeSlug === "liverpool") {
    const nextProduct = extractNextDataProduct(html);
    if (nextProduct) {
      const listCandidate = parsePriceToCentavos(
        nextProduct.listPrice ?? nextProduct.maximumListPrice ?? nextProduct.promoPrice,
      );
      const promoCandidate = parsePriceToCentavos(
        nextProduct.promoPrice ?? nextProduct.minimumPromoPrice,
      );
      const effectiveList = listCandidate ?? promoCandidate;
      if (effectiveList !== null && effectiveList > 0) {
        const hasPromo =
          promoCandidate !== null && promoCandidate > 0 && promoCandidate < effectiveList;
        return {
          storeSlug,
          externalSku:
            nextProduct.skuId ?? nextProduct.productId ?? extractFallbackSku(storeSlug, url, html),
          url,
          title: nextProduct.productDisplayName?.trim() || extractH1Title(html) || "Producto Liverpool",
          brand: nextProduct.brand?.trim() || null,
          category: nextProduct.category?.trim() || null,
          imageUrl: nextProduct.lgImage ?? null,
          listPriceCentavos: effectiveList,
          promoPriceCentavos: hasPromo ? promoCandidate : null,
          promoLabel: hasPromo ? "Precio con descuento / Tarjeta Liverpool" : null,
          stockStatus:
            nextProduct.inStock !== undefined
              ? normalizeStockStatus(nextProduct.inStock)
              : normalizeStockStatus(nextProduct.availability ?? "in_stock"),
          branchPickup: extractPickupMetadata(storeSlug, html, nextProduct),
          capturedAt: nowIso,
        };
      }
    }
  }

  // 2. JSON-LD schema.org/Product enriched with store DOM prices & pickup info
  const ldProducts = extractJsonLdProducts(html);
  const primary = ldProducts[0];
  const domPrices = extractDomPrices(html);
  const meta = extractMetaTags(html);

  if (primary) {
    const offer = Array.isArray(primary.offers) ? primary.offers[0] : primary.offers;
    const ldPrice = parsePriceToCentavos(offer?.price ?? offer?.lowPrice);
    const ldHigh = parsePriceToCentavos(offer?.highPrice);
    const finalPrice = ldPrice ?? domPrices.salePriceCentavos;

    if (finalPrice !== null && finalPrice > 0) {
      const listPriceCentavos = Math.max(
        domPrices.listPriceCentavos ?? 0,
        ldHigh ?? 0,
        finalPrice,
      );
      const hasPromo = finalPrice < listPriceCentavos;

      return {
        storeSlug,
        externalSku:
          primary.sku ?? primary.mpn ?? primary.gtin13 ?? extractFallbackSku(storeSlug, url, html),
        url: offer?.url ?? url,
        title: primary.name?.trim() || extractH1Title(html) || meta["og:title"] || "Producto MX",
        brand: extractBrandName(primary.brand) ?? meta["product:brand"] ?? null,
        category: primary.category ?? null,
        imageUrl: extractImageUrl(primary.image) ?? meta["og:image"] ?? null,
        listPriceCentavos,
        promoPriceCentavos: hasPromo ? finalPrice : null,
        promoLabel: hasPromo ? "Precio Promo" : null,
        stockStatus: normalizeStockStatus(offer?.availability ?? meta["product:availability"]),
        branchPickup: extractPickupMetadata(storeSlug, html, null),
        capturedAt: nowIso,
      };
    }
  }

  // 3. DOM + OpenGraph meta fallback
  const metaPrice = parsePriceToCentavos(
    meta["product:price:amount"] ?? meta["og:price:amount"],
  );
  const finalPrice = domPrices.salePriceCentavos ?? metaPrice;
  const title = extractH1Title(html) ?? meta["og:title"];
  if (!title || finalPrice === null || finalPrice <= 0) {
    return null;
  }

  const listPriceCentavos = Math.max(
    domPrices.listPriceCentavos ?? 0,
    parsePriceToCentavos(meta["product:original_price:amount"]) ?? 0,
    finalPrice,
  );
  const hasPromo = finalPrice < listPriceCentavos;

  return {
    storeSlug,
    externalSku: meta["product:retailer_item_id"] ?? extractFallbackSku(storeSlug, url, html),
    url,
    title,
    brand: meta["product:brand"] ?? null,
    category: meta["product:category"] ?? null,
    imageUrl: meta["og:image"] ?? null,
    listPriceCentavos,
    promoPriceCentavos: hasPromo ? finalPrice : null,
    promoLabel: hasPromo ? "Precio Promo" : null,
    stockStatus: normalizeStockStatus(meta["product:availability"] ?? "unknown"),
    branchPickup: extractPickupMetadata(storeSlug, html, null),
    capturedAt: nowIso,
  };
}

const PRICE_BLOCK_SELECTORS: Record<ExtensionStoreSlug, ReadonlyArray<string>> = {
  elektra: [
    "[class*='vtex-product-price']",
    "[class*='sellingPrice']",
    "[data-testid='product-price']",
    "[class*='price']",
  ],
  chedraui: [
    "[class*='vtex-product-price']",
    "[class*='sellingPrice']",
    "[class*='price']",
  ],
  liverpool: [
    ".m-product__price",
    ".m-product__price-info",
    ".a-product__paragraphDiscountPrice",
    "[class*='product__price']",
    "[class*='price']",
  ],
  "palacio-de-hierro": [
    ".b-product_price",
    ".b-product_price-sales",
    ".b-product_main_info",
    "[class*='price']",
  ],
};

/**
 * Finds the best DOM anchor element representing the product's price block so
 * the Shadow DOM widget mounts cleanly right below it.
 */
export function findPriceBlockAnchor(
  doc: Document,
  storeSlug: ExtensionStoreSlug,
): Element | null {
  const selectors = PRICE_BLOCK_SELECTORS[storeSlug] ?? ["[class*='price']"];
  for (const selector of selectors) {
    const el = doc.querySelector(selector);
    if (el && el.parentElement) {
      return el;
    }
  }
  const h1 = doc.querySelector("h1");
  return h1 ?? doc.body.firstElementChild;
}
