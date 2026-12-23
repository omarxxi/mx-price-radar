import { ChedrauiAdapter } from "./chedraui.ts";
import { ElektraAdapter } from "./elektra.ts";
import { GenericJsonLdAdapter } from "./genericJsonLd.ts";
import { createDefaultScraperContext } from "./http.ts";
import { LiverpoolAdapter } from "./liverpool.ts";
import { PalacioAdapter } from "./palacio.ts";
import type { ScrapedProduct, ScraperContext, StoreAdapter } from "./types.ts";

export class ScraperRegistry {
  private readonly specializedAdapters: StoreAdapter[] = [];
  private readonly fallbackAdapter: StoreAdapter;

  public constructor(fallbackAdapter: StoreAdapter) {
    this.fallbackAdapter = fallbackAdapter;
  }

  public register(adapter: StoreAdapter): void {
    this.specializedAdapters.push(adapter);
  }

  public resolve(url: string): StoreAdapter {
    for (const adapter of this.specializedAdapters) {
      if (adapter.canHandle(url)) {
        return adapter;
      }
    }
    if (this.fallbackAdapter.canHandle(url)) {
      return this.fallbackAdapter;
    }
    throw new Error(`No store adapter available for URL: ${url}`);
  }

  public listAdapters(): ReadonlyArray<StoreAdapter> {
    return [...this.specializedAdapters, this.fallbackAdapter];
  }

  public async extractProduct(url: string): Promise<ScrapedProduct> {
    const adapter = this.resolve(url);
    return adapter.extractProduct(url);
  }

  public async searchCategoryDeals(categoryUrl: string): Promise<ScrapedProduct[]> {
    const adapter = this.resolve(categoryUrl);
    return adapter.searchCategoryDeals(categoryUrl);
  }
}

export function createDefaultScraperRegistry(
  ctx: ScraperContext = createDefaultScraperContext(),
): ScraperRegistry {
  const registry = new ScraperRegistry(new GenericJsonLdAdapter(ctx));
  registry.register(new ElektraAdapter(ctx));
  registry.register(new ChedrauiAdapter(ctx));
  registry.register(new LiverpoolAdapter(ctx));
  registry.register(new PalacioAdapter(ctx));
  return registry;
}
