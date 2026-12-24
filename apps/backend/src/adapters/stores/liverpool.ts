import type { ScrapedProductSnapshot, StoreSlug } from "@mx-price-radar/shared";
import { BaseStoreAdapter } from "../base.js";

export class LiverpoolAdapter extends BaseStoreAdapter {
  public readonly slug: StoreSlug = "liverpool";
  public readonly displayName = "Liverpool México";
  public readonly supportedHosts = [
    "www.liverpool.com.mx",
    "liverpool.com.mx",
    "www.liverpool.mx",
    "liverpool.mx",
  ] as const;

  public extractSku(url: string): string | null {
    const match = url.match(/\/pdp\/[^/]+\/(\d+)/i) ?? url.match(/(\d{8,12})(?:[/?#]|$)/);
    return match?.[1] ?? null;
  }

  public async fetchProductSnapshot(url: string): Promise<ScrapedProductSnapshot> {
    const sku = this.extractSku(url);
    if (!sku) {
      throw new Error(`Unable to extract Liverpool SKU from URL: ${url}`);
    }

    throw new Error(
      `LiverpoolAdapter.fetchProductSnapshot not yet implemented for SKU ${sku}. ` +
        `Implement HTTP/JSON PDP parsing returning listPriceCentavos, Tarjeta Liverpool promoPriceCentavos, stockStatus, and Click & Collect branchPickup.`,
    );
  }
}
