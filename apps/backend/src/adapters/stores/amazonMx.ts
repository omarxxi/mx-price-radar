import type { ScrapedProductSnapshot, StoreSlug } from "@mx-price-radar/shared";
import { BaseStoreAdapter } from "../base.js";

export class AmazonMxAdapter extends BaseStoreAdapter {
  public readonly slug: StoreSlug = "amazon-mx";
  public readonly displayName = "Amazon México";
  public readonly supportedHosts = ["amazon.com.mx", "www.amazon.com.mx"] as const;

  public extractSku(url: string): string | null {
    const match = url.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:[/?#]|$)/i);
    return match?.[1]?.toUpperCase() ?? null;
  }

  public async fetchProductSnapshot(url: string): Promise<ScrapedProductSnapshot> {
    const asin = this.extractSku(url);
    if (!asin) {
      throw new Error(`Unable to extract Amazon MX ASIN from URL: ${url}`);
    }

    throw new Error(
      `AmazonMxAdapter.fetchProductSnapshot not yet implemented for ASIN ${asin}. ` +
        `Implement PA-API / HTML parser returning MXN integer centavos and stockStatus.`,
    );
  }
}
