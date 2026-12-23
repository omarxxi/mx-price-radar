import type { ScraperStockStatus } from "./types.ts";

/**
 * Parse a MXN peso value (number or formatted string like "$18,999.50") into integer centavos.
 */
export function parsePriceToCentavos(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) {
      return null;
    }
    return Math.round(value * 100);
  }

  if (typeof value === "string") {
    const cleaned = value
      .replace(/MXN|MN|\$/gi, "")
      .replace(/\s+/g, "")
      .trim();

    if (!cleaned) {
      return null;
    }

    // Handle Mexican formatting: 12,499.50 (comma thousands, dot decimal)
    const normalized = cleaned.replace(/,/g, "");
    const match = normalized.match(/\d+(?:\.\d{1,2})?/);
    if (!match) {
      return null;
    }
    const parsed = Number.parseFloat(match[0]);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return null;
    }
    return Math.round(parsed * 100);
  }

  return null;
}

export function normalizeStockStatus(raw: unknown): ScraperStockStatus {
  if (typeof raw === "boolean") {
    return raw ? "in_stock" : "out_of_stock";
  }
  if (typeof raw === "number") {
    if (raw <= 0) return "out_of_stock";
    if (raw <= 3) return "low_stock";
    return "in_stock";
  }
  if (typeof raw !== "string") {
    return "unknown";
  }

  const lower = raw.toLowerCase();
  if (
    lower.includes("outofstock") ||
    lower.includes("out_of_stock") ||
    lower.includes("out of stock") ||
    lower.includes("agotado") ||
    lower.includes("sin existencias") ||
    lower.includes("no disponible") ||
    lower.includes("soldout")
  ) {
    return "out_of_stock";
  }
  if (
    lower.includes("preorder") ||
    lower.includes("preventa") ||
    lower.includes("pre-order")
  ) {
    return "preorder";
  }
  if (
    lower.includes("limitedavailability") ||
    lower.includes("low_stock") ||
    lower.includes("pocas piezas") ||
    lower.includes("últimas piezas") ||
    lower.includes("ultimas piezas")
  ) {
    return "low_stock";
  }
  if (
    lower.includes("instock") ||
    lower.includes("in_stock") ||
    lower.includes("in stock") ||
    lower.includes("disponible") ||
    lower.includes("en existencia") ||
    lower.includes("available")
  ) {
    return "in_stock";
  }
  return "unknown";
}

export function decodeHtmlEntities(text: string): string {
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

/**
 * Extracts all parsed JSON-LD blocks from <script type="application/ld+json">.
 */
export function extractJsonLdBlocks(html: string): unknown[] {
  const blocks: unknown[] = [];
  const regex =
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;

  let match: RegExpExecArray | null = regex.exec(html);
  while (match !== null) {
    const rawJson = match[1]?.trim();
    if (rawJson) {
      try {
        const parsed: unknown = JSON.parse(rawJson);
        if (Array.isArray(parsed)) {
          blocks.push(...parsed);
        } else {
          blocks.push(parsed);
        }
      } catch {
        // Ignore malformed JSON-LD blocks on retailer pages
      }
    }
    match = regex.exec(html);
  }
  return blocks;
}

export interface JsonLdProduct {
  name?: string;
  sku?: string;
  mpn?: string;
  gtin13?: string;
  brand?: string | { name?: string };
  category?: string;
  image?: string | string[] | { url?: string };
  offers?: JsonLdOffer | JsonLdOffer[];
}

export interface JsonLdOffer {
  price?: number | string;
  lowPrice?: number | string;
  highPrice?: number | string;
  priceCurrency?: string;
  availability?: string;
  url?: string;
  seller?: string | { name?: string };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasProductType(node: Record<string, unknown>): boolean {
  const typeValue = node["@type"];
  if (typeof typeValue === "string") {
    return typeValue.toLowerCase() === "product";
  }
  if (Array.isArray(typeValue)) {
    return typeValue.some(
      (entry) => typeof entry === "string" && entry.toLowerCase() === "product",
    );
  }
  return false;
}

/**
 * Recursively locates schema.org/Product nodes (including inside @graph or ItemList).
 */
export function findJsonLdProducts(html: string): JsonLdProduct[] {
  const blocks = extractJsonLdBlocks(html);
  const found: JsonLdProduct[] = [];

  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item);
      }
      return;
    }
    if (!isRecord(node)) {
      return;
    }

    if (hasProductType(node)) {
      found.push(node as unknown as JsonLdProduct);
      return;
    }

    if (Array.isArray(node["@graph"])) {
      visit(node["@graph"]);
    }
    if (Array.isArray(node["itemListElement"])) {
      for (const elem of node["itemListElement"]) {
        if (isRecord(elem) && "item" in elem) {
          visit(elem["item"]);
        } else {
          visit(elem);
        }
      }
    }
  };

  visit(blocks);
  return found;
}

export function extractPrimaryOffer(
  offers: JsonLdOffer | JsonLdOffer[] | undefined,
): JsonLdOffer | null {
  if (!offers) {
    return null;
  }
  if (Array.isArray(offers)) {
    return offers[0] ?? null;
  }
  return offers;
}

export function extractBrandName(brand: JsonLdProduct["brand"]): string | null {
  if (!brand) return null;
  if (typeof brand === "string") return brand.trim() || null;
  if (typeof brand.name === "string") return brand.name.trim() || null;
  return null;
}

export function extractImageUrl(image: JsonLdProduct["image"]): string | null {
  if (!image) return null;
  if (typeof image === "string") return image.trim() || null;
  if (Array.isArray(image)) {
    const first = image[0];
    return typeof first === "string" ? first.trim() || null : null;
  }
  if (typeof image.url === "string") return image.url.trim() || null;
  return null;
}

export function extractSellerName(seller: JsonLdOffer["seller"]): string | null {
  if (!seller) return null;
  if (typeof seller === "string") return seller.trim() || null;
  if (typeof seller.name === "string") return seller.name.trim() || null;
  return null;
}

/**
 * Extracts <script id="__NEXT_DATA__" type="application/json">...</script>.
 */
export function extractNextData(html: string): Record<string, unknown> | null {
  const match = html.match(
    /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  const raw = match?.[1]?.trim();
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Extracts <meta property="..." content="..."> and <meta name="..." content="..."> tags.
 */
export function extractMetaTags(html: string): Record<string, string> {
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

export function matchesHost(rawUrl: string, hosts: ReadonlyArray<string>): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return hosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

export function stripHtmlTags(htmlFragment: string): string {
  return decodeHtmlEntities(htmlFragment.replace(/<[^>]+>/g, " "));
}
