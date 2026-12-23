import {
  Clock,
  ExternalLink,
  Flame,
  LineChart,
  MapPin,
  Search,
  Sparkles,
  Tag,
} from "lucide-react";
import {
  filterDeals,
  formatCentavosMXN,
  formatPickupLocation,
  formatRelativeTimeMX,
  getEffectiveCentavos,
  getStoreLabel,
  normalizeRadarCategory,
  sanitizeHttpsUrl,
} from "../lib/radarLogic.ts";
import type {
  DealFeedItem,
  DealFilters,
  RadarCategory,
  TrackedProductItem,
  WebStoreSlug,
} from "../lib/types.ts";

export interface DealRadarFeedProps {
  deals: DealFeedItem[];
  products: TrackedProductItem[];
  filters: DealFilters;
  onFiltersChange: (next: DealFilters) => void;
  onSelectProduct: (productId: string) => void;
}

const STORE_OPTIONS: ReadonlyArray<{ value: DealFilters["store"]; label: string }> = [
  { value: "all", label: "Todas" },
  { value: "liverpool", label: "Liverpool" },
  { value: "palacio-de-hierro", label: "Palacio" },
  { value: "elektra", label: "Elektra" },
  { value: "chedraui", label: "Chedraui" },
];

const CATEGORY_OPTIONS: ReadonlyArray<{ value: "all" | RadarCategory; label: string }> = [
  { value: "all", label: "Todas" },
  { value: "Pantallas", label: "Pantallas" },
  { value: "Consolas", label: "Consolas" },
  { value: "Laptops", label: "Laptops" },
  { value: "Celulares", label: "Celulares" },
  { value: "Audio", label: "Audio" },
];

const DISCOUNT_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: "Todos" },
  { value: 20, label: ">20%" },
  { value: 30, label: ">30%" },
  { value: 40, label: ">40%" },
  { value: 50, label: ">50% Bugazos" },
];

function storeBadgeClass(slug: WebStoreSlug): string {
  switch (slug) {
    case "liverpool":
      return "border-pink-500/40 bg-pink-500/15 text-pink-300";
    case "palacio-de-hierro":
      return "border-amber-500/40 bg-amber-500/15 text-amber-200";
    case "elektra":
      return "border-red-500/40 bg-red-500/15 text-red-300";
    case "chedraui":
      return "border-orange-500/40 bg-orange-500/15 text-orange-300";
    default:
      return "border-slate-600 bg-slate-800 text-slate-200";
  }
}

export function DealRadarFeed({
  deals,
  products,
  filters,
  onFiltersChange,
  onSelectProduct,
}: DealRadarFeedProps) {
  const filteredDeals = filterDeals(deals, filters);
  const glitchCount = deals.filter((d) => d.severity === "potential_glitch").length;

  return (
    <div className="space-y-8">
      {/* Filter Toolbar */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
                <Flame className="h-4 w-4 text-emerald-400" />
                Electronics Deal Radar
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-xs font-medium text-slate-300">
                {filteredDeals.length} resultados
              </span>
              {glitchCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-xs font-semibold text-rose-300">
                  <Sparkles className="h-3 w-3" />
                  {glitchCount} posible{glitchCount === 1 ? "" : "s"} bugazo
                  {glitchCount === 1 ? "" : "s"}
                </span>
              )}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={filters.query}
                onChange={(e) => onFiltersChange({ ...filters, query: e.target.value })}
                placeholder="Buscar modelo, marca..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {/* Store Filter */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Tienda
              </p>
              <div className="flex flex-wrap gap-1.5">
                {STORE_OPTIONS.map((opt) => {
                  const active = filters.store === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onFiltersChange({ ...filters, store: opt.value })}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        active
                          ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                          : "border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Category Filter */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Categoría
              </p>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_OPTIONS.map((opt) => {
                  const active = filters.category === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onFiltersChange({ ...filters, category: opt.value })}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        active
                          ? "border-sky-500 bg-sky-500/20 text-sky-300"
                          : "border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Discount + Severity Filter */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Descuento mínimo
              </p>
              <div className="flex flex-wrap gap-1.5">
                {DISCOUNT_OPTIONS.map((opt) => {
                  const active = filters.minDiscount === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onFiltersChange({ ...filters, minDiscount: opt.value })}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        active
                          ? "border-amber-500 bg-amber-500/20 text-amber-300"
                          : "border-slate-700/80 bg-slate-950/70 text-slate-300 hover:border-slate-500"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Deal Cards Grid */}
      {filteredDeals.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 p-10 text-center">
          <p className="text-sm font-medium text-slate-300">
            No hay ofertas que coincidan con los filtros actuales.
          </p>
          <button
            type="button"
            onClick={() =>
              onFiltersChange({
                store: "all",
                category: "all",
                minDiscount: 0,
                severity: "all",
                query: "",
              })
            }
            className="mt-3 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            Limpiar filtros
          </button>
        </div>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filteredDeals.map((deal) => {
            const isGlitch = deal.severity === "potential_glitch";
            const radarCategory = normalizeRadarCategory(deal.category, deal.productTitle);
            return (
              <article
                key={deal.id}
                className={`group flex flex-col justify-between rounded-2xl border p-5 transition hover:-translate-y-0.5 hover:shadow-xl ${
                  isGlitch
                    ? "border-rose-500/40 bg-gradient-to-b from-rose-950/25 via-slate-900/90 to-slate-900 hover:border-rose-400/70 hover:shadow-rose-950/40"
                    : "border-slate-800 bg-slate-900/80 hover:border-emerald-500/50 hover:shadow-emerald-950/30"
                }`}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${storeBadgeClass(
                        deal.storeSlug,
                      )}`}
                    >
                      {getStoreLabel(deal.storeSlug)}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold tabular-nums ${
                        isGlitch
                          ? "bg-rose-500 text-white"
                          : "bg-emerald-500 text-slate-950"
                      }`}
                    >
                      -{deal.dropPercent.toFixed(1)}%
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`text-[11px] font-bold ${
                        isGlitch ? "text-rose-300" : "text-amber-300"
                      }`}
                    >
                      {deal.badge}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                      <Tag className="h-3 w-3" />
                      {radarCategory}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectProduct(deal.productId)}
                    className="block w-full text-left"
                  >
                    <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-slate-100 transition group-hover:text-emerald-300">
                      {deal.productTitle}
                    </h3>
                  </button>

                  <div className="flex items-start gap-1.5 text-xs text-slate-400">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span className="line-clamp-1">{formatPickupLocation(deal.branchPickup)}</span>
                  </div>
                </div>

                <div className="mt-5 space-y-3 border-t border-slate-800/80 pt-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <p className="tabular-nums text-xs text-slate-500 line-through">
                        {formatCentavosMXN(deal.baselinePriceCentavos)}
                      </p>
                      <p className="tabular-nums text-xl font-extrabold tracking-tight text-white">
                        {formatCentavosMXN(deal.detectedPriceCentavos)}
                      </p>
                    </div>
                    <div className="text-right">
                      {deal.promoLabel && (
                        <span className="inline-block rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                          {deal.promoLabel}
                        </span>
                      )}
                      <p className="mt-1 inline-flex items-center gap-1 text-[10px] text-slate-500">
                        <Clock className="h-3 w-3" />
                        {formatRelativeTimeMX(deal.createdAt)}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectProduct(deal.productId)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-emerald-500/60 hover:text-emerald-300"
                    >
                      <LineChart className="h-3.5 w-3.5" />
                      Ver Historial
                    </button>
                    {(() => {
                      const safeUrl = sanitizeHttpsUrl(deal.productUrl);
                      return safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
                        >
                          Buy Now
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ) : (
                        <span className="inline-flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-500">
                          URL inválida
                        </span>
                      );
                    })()}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Compact Tracked Products Section */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">
            Productos rastreados ({products.length})
          </h2>
          <span className="text-xs text-slate-400">
            Haz clic en cualquier artículo para abrir su gráfica Keepa
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-2.5 pr-4">Producto</th>
                <th className="py-2.5 pr-4">Tienda</th>
                <th className="py-2.5 pr-4">Precio actual</th>
                <th className="py-2.5 pr-4">Recolección / Envío</th>
                <th className="py-2.5 pr-4">Último chequeo</th>
                <th className="py-2.5 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {products.map((product) => {
                const effective = product.latestPrice
                  ? getEffectiveCentavos(product.latestPrice)
                  : null;
                const safeUrl = sanitizeHttpsUrl(product.url);
                return (
                  <tr
                    key={product.id}
                    onClick={() => onSelectProduct(product.id)}
                    className="cursor-pointer transition hover:bg-slate-800/40"
                  >
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-slate-100">{product.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {normalizeRadarCategory(product.category, product.title)} · SKU{" "}
                        {product.externalSku}
                      </p>
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${storeBadgeClass(
                          product.storeSlug,
                        )}`}
                      >
                        {getStoreLabel(product.storeSlug)}
                      </span>
                    </td>
                    <td className="tabular-nums py-3 pr-4 font-bold text-emerald-300">
                      {effective !== null ? formatCentavosMXN(effective) : "Pendiente"}
                    </td>
                    <td className="py-3 pr-4 text-slate-400">
                      {formatPickupLocation(product.latestPrice?.branchPickup)}
                    </td>
                    <td className="py-3 pr-4 text-slate-400">
                      {formatRelativeTimeMX(product.latestPrice?.capturedAt ?? product.updatedAt)}
                    </td>
                    <td className="py-3 text-right">
                      {safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500 hover:text-slate-950"
                        >
                          Buy Now ↗
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-500">N/A</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
