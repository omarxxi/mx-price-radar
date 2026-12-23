import type { ScrapedProductSnapshot, StoreSlug } from "@mx-price-radar/shared";
import { BaseStoreAdapter } from "../base.js";

export class ElektraAdapter extends BaseStoreAdapter {
  public readonly slug: StoreSlug = "elektra";
  public readonly displayName = "Elektra México";
  public readonly supportedHosts = ["elektra.mx", "www.elektra.mx"] as const;

  public extractSku(url: string): string | null {
    const match = url.match(/-(\d{6,12})\/p(?:[/?#]|$)/i) ?? url.match(/\/p\/(\d{6,12})/i);
    return match?.[1] ?? null;
  }

  public async fetchProductSnapshot(url: string): Promise<ScrapedProductSnapshot> {
    const sku = this.extractSku(url);
    if (!sku) {
      throw new Error(`Unable to extract Elektra SKU from URL: ${url}`);
    }

    throw new Error(
      `ElektraAdapter.fetchProductSnapshot not yet implemented for SKU ${sku}. ` +
        `Implement VTEX/API parsing returning listPriceCentavos, Crédito Elektra promoPriceCentavos, stockStatus, and branch pickup availability.`,
    );
  }
}
