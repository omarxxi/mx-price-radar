import type { StoreAdapter, StoreSlug } from "@mx-price-radar/shared";
import { AmazonMxAdapter } from "./stores/amazonMx.js";
import { ElektraAdapter } from "./stores/elektra.js";
import { LiverpoolAdapter } from "./stores/liverpool.js";

export class StoreAdapterRegistry {
  private readonly adapters = new Map<StoreSlug, StoreAdapter>();

  public register(adapter: StoreAdapter): void {
    this.adapters.set(adapter.slug, adapter);
  }

  public getBySlug(slug: StoreSlug): StoreAdapter | undefined {
    return this.adapters.get(slug);
  }

  public resolveForUrl(url: string): StoreAdapter | undefined {
    for (const adapter of this.adapters.values()) {
      if (adapter.canHandleUrl(url)) {
        return adapter;
      }
    }
    return undefined;
  }

  public listAdapters(): ReadonlyArray<StoreAdapter> {
    return [...this.adapters.values()];
  }
}

export function createDefaultStoreRegistry(): StoreAdapterRegistry {
  const registry = new StoreAdapterRegistry();
  registry.register(new AmazonMxAdapter());
  registry.register(new LiverpoolAdapter());
  registry.register(new ElektraAdapter());
  return registry;
}
