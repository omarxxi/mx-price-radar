import type { ScrapedProductSnapshot, StoreAdapter, StoreSlug } from "@mx-price-radar/shared";

export abstract class BaseStoreAdapter implements StoreAdapter {
  public abstract readonly slug: StoreSlug;
  public abstract readonly displayName: string;
  public abstract readonly supportedHosts: ReadonlyArray<string>;

  public canHandleUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      return this.supportedHosts.some(
        (supported) => host === supported || host.endsWith(`.${supported}`),
      );
    } catch {
      return false;
    }
  }

  public abstract extractSku(url: string): string | null;
  public abstract fetchProductSnapshot(url: string): Promise<ScrapedProductSnapshot>;
}
