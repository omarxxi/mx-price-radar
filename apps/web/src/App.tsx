import { Flame, Radar, RefreshCw, Settings, Wifi, WifiOff } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DealRadarFeed } from "./components/DealRadarFeed.tsx";
import { ProductDetailModal } from "./components/ProductDetailModal.tsx";
import { QuickAddBar } from "./components/QuickAddBar.tsx";
import { SettingsTab } from "./components/SettingsTab.tsx";
import {
  FALLBACK_DEALS,
  FALLBACK_HEALTH,
  FALLBACK_HISTORIES,
  FALLBACK_PRODUCTS,
  FALLBACK_WATCHES,
} from "./data/mockProducts.ts";
import {
  API_BASE_URL,
  checkProductNow,
  createAlertRule,
  createCategoryRule,
  createCategoryWatch,
  deleteCategoryRule,
  deleteCategoryWatch,
  evaluateCategoryRulesApi,
  fetchAlertRules,
  fetchCategoryRules,
  fetchCategoryWatches,
  fetchDeals,
  fetchProductHistory,
  fetchProducts,
  fetchScraperHealth,
  resetCategoryRulesDefaults,
  sendTestAlert,
  trackProductUrl,
  updateCategoryRule,
} from "./lib/api.ts";
import {
  addCategoryRuleItem,
  buildDefaultCategoryRules,
  evaluateCategoryRules,
  removeCategoryRuleItem,
  toggleCategoryRuleItem,
} from "./lib/categoryRules.ts";
import type {
  AlertChannel,
  AlertRuleItem,
  CategoryFilterDecision,
  CategoryRule,
  CategoryRuleMatchType,
  CategoryRuleMode,
  CategoryWatchItem,
  DealFeedItem,
  DealFilters,
  DealSeverity,
  PriceHistoryPoint,
  RadarCategory,
  ScraperHealthResponse,
  TestAlertResponse,
  TrackedProductItem,
  WebStoreSlug,
} from "./lib/types.ts";

type DashboardTab = "radar" | "settings";

const LOCAL_WATCHES_KEY = "mx-price-radar:category-watches";
const LOCAL_CATEGORY_RULES_KEY = "mx-price-radar:category-rules";

function loadLocalWatches(): CategoryWatchItem[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_WATCHES_KEY);
    if (!raw) return FALLBACK_WATCHES;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CategoryWatchItem[]) : FALLBACK_WATCHES;
  } catch {
    return FALLBACK_WATCHES;
  }
}

function loadLocalCategoryRules(): CategoryRule[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_CATEGORY_RULES_KEY);
    if (!raw) return buildDefaultCategoryRules();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as CategoryRule[]) : buildDefaultCategoryRules();
  } catch {
    return buildDefaultCategoryRules();
  }
}

function saveLocalCategoryRules(rules: CategoryRule[]): void {
  try {
    window.localStorage.setItem(LOCAL_CATEGORY_RULES_KEY, JSON.stringify(rules));
  } catch {
    // Ignore storage quota errors
  }
}

export function App() {
  const [activeTab, setActiveTab] = useState<DashboardTab>("radar");
  const [online, setOnline] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  const [products, setProducts] = useState<TrackedProductItem[]>(FALLBACK_PRODUCTS);
  const [deals, setDeals] = useState<DealFeedItem[]>(FALLBACK_DEALS);
  const [alertRules, setAlertRules] = useState<AlertRuleItem[]>([]);
  const [health, setHealth] = useState<ScraperHealthResponse>(FALLBACK_HEALTH);
  const [watches, setWatches] = useState<CategoryWatchItem[]>(() => loadLocalWatches());
  const [categoryRules, setCategoryRules] = useState<CategoryRule[]>(() => loadLocalCategoryRules());

  const [filters, setFilters] = useState<DealFilters>({
    store: "all",
    category: "all",
    minDiscount: 0,
    severity: "all",
    query: "",
  });

  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedHistory, setSelectedHistory] = useState<PriceHistoryPoint[]>([]);
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);

  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    try {
      const [liveProducts, liveDeals, liveRules, liveHealth, liveWatches, liveCategoryRules] =
        await Promise.all([
          fetchProducts(),
          fetchDeals(60),
          fetchAlertRules(),
          fetchScraperHealth(),
          fetchCategoryWatches(),
          fetchCategoryRules(),
        ]);

      setOnline(true);
      setProducts(liveProducts);
      setDeals(liveDeals);
      setAlertRules(liveRules);
      setHealth(liveHealth);
      setWatches(liveWatches);
      setCategoryRules(liveCategoryRules);
    } catch {
      // Backend offline: stay responsive with rich MXN demo fixtures
      setOnline(false);
      setProducts(FALLBACK_PRODUCTS);
      setDeals(FALLBACK_DEALS);
      setHealth(FALLBACK_HEALTH);
      setWatches(loadLocalWatches());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  const handleOpenProductModal = useCallback(
    async (productId: string) => {
      setSelectedProductId(productId);
      setLoadingHistory(true);
      try {
        if (online) {
          const hist = await fetchProductHistory(productId);
          setSelectedHistory(hist);
        } else {
          setSelectedHistory(FALLBACK_HISTORIES[productId] ?? []);
        }
      } catch {
        setSelectedHistory(FALLBACK_HISTORIES[productId] ?? []);
      } finally {
        setLoadingHistory(false);
      }
    },
    [online],
  );

  const handleQuickTrack = useCallback(
    async (input: { url: string; targetPriceCentavos?: number }) => {
      if (!online) {
        return {
          ok: false,
          message: `Backend desconectado en ${API_BASE_URL}. Inicia apps/backend para rastrear URLs en vivo.`,
        };
      }
      const result = await trackProductUrl({
        url: input.url,
        ...(input.targetPriceCentavos !== undefined
          ? { targetPriceCentavos: input.targetPriceCentavos }
          : {}),
        channels: ["telegram", "browser"],
      });
      await loadDashboardData();
      return {
        ok: true,
        message: `Rastreando "${result.product.title}"`,
        productId: result.product.id,
      };
    },
    [online, loadDashboardData],
  );

  const handleSaveAlertRule = useCallback(
    async (input: {
      productId: string;
      storeSlug: WebStoreSlug;
      name: string;
      targetPriceCentavos: number;
      minDropPercent: number | null;
      channels: AlertChannel[];
    }) => {
      if (!online) {
        return {
          ok: false,
          message: `Backend offline (${API_BASE_URL}). Inicia el servidor para guardar reglas en SQLite.`,
        };
      }
      await createAlertRule(input);
      const refreshed = await fetchAlertRules();
      setAlertRules(refreshed);
      return {
        ok: true,
        message: `Alerta activada en: ${input.channels.join(", ")}.`,
      };
    },
    [online],
  );

  const handleTestAlert = useCallback(
    async (flag: DealSeverity): Promise<TestAlertResponse> => {
      if (!online) {
        return {
          ok: false,
          error: `Backend offline en ${API_BASE_URL}. Inicia apps/backend para enviar pruebas a Telegram y WhatsApp.`,
        };
      }
      return sendTestAlert(flag);
    },
    [online],
  );

  const handleAddWatch = useCallback(
    async (input: {
      storeSlug: WebStoreSlug;
      category: RadarCategory;
      label: string;
      url: string;
    }) => {
      if (online) {
        const created = await createCategoryWatch(input);
        setWatches((prev) => [created, ...prev]);
        return;
      }
      const localWatch: CategoryWatchItem = {
        id: `local-${Date.now()}`,
        storeSlug: input.storeSlug,
        category: input.category,
        label: input.label,
        url: input.url,
        isActive: true,
        lastScrapedAt: null,
        createdAt: new Date().toISOString(),
      };
      setWatches((prev) => {
        const next = [localWatch, ...prev];
        try {
          window.localStorage.setItem(LOCAL_WATCHES_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [online],
  );

  const handleDeleteWatch = useCallback(
    async (id: string) => {
      if (online) {
        await deleteCategoryWatch(id);
        setWatches((prev) => prev.filter((w) => w.id !== id));
        return;
      }
      setWatches((prev) => {
        const next = prev.filter((w) => w.id !== id);
        try {
          window.localStorage.setItem(LOCAL_WATCHES_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        return next;
      });
    },
    [online],
  );

  const handleAddCategoryRule = useCallback(
    async (input: {
      mode: CategoryRuleMode;
      matchType: CategoryRuleMatchType;
      pattern: string;
    }) => {
      if (online) {
        const created = await createCategoryRule(input);
        setCategoryRules((prev) => [created, ...prev]);
        return;
      }
      setCategoryRules((prev) => {
        const next = addCategoryRuleItem(prev, input);
        saveLocalCategoryRules(next);
        return next;
      });
    },
    [online],
  );

  const handleToggleCategoryRule = useCallback(
    async (id: string, enabled: boolean) => {
      if (online) {
        const updated = await updateCategoryRule(id, { enabled });
        setCategoryRules((prev) => prev.map((r) => (r.id === id ? updated : r)));
        return;
      }
      setCategoryRules((prev) => {
        const next = toggleCategoryRuleItem(prev, id, enabled);
        saveLocalCategoryRules(next);
        return next;
      });
    },
    [online],
  );

  const handleDeleteCategoryRule = useCallback(
    async (id: string) => {
      if (online) {
        await deleteCategoryRule(id);
        setCategoryRules((prev) => prev.filter((r) => r.id !== id));
        return;
      }
      setCategoryRules((prev) => {
        const next = removeCategoryRuleItem(prev, id);
        saveLocalCategoryRules(next);
        return next;
      });
    },
    [online],
  );

  const handleResetCategoryRules = useCallback(async () => {
    if (online) {
      const reset = await resetCategoryRulesDefaults();
      setCategoryRules(reset);
      return;
    }
    const defaults = buildDefaultCategoryRules();
    saveLocalCategoryRules(defaults);
    setCategoryRules(defaults);
  }, [online]);

  const handleEvaluateCategoryRules = useCallback(
    async (input: {
      title: string;
      category?: string | null;
      url?: string | null;
    }): Promise<CategoryFilterDecision> => {
      if (online) {
        return evaluateCategoryRulesApi(input);
      }
      return evaluateCategoryRules(input, categoryRules, { explicitTest: true });
    },
    [online, categoryRules],
  );

  const selectedProduct = selectedProductId
    ? products.find((p) => p.id === selectedProductId) ?? null
    : null;
  const selectedRule = selectedProductId
    ? alertRules.find((r) => r.productId === selectedProductId && r.isActive) ?? null
    : null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
              <Radar className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-white sm:text-lg">
                MX Price Radar
              </h1>
              <p className="text-[11px] text-slate-400">
                Keepa Mexicano · Ofertas y Bugazos en MXN
              </p>
            </div>
          </div>

          <nav className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("radar")}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                activeTab === "radar"
                  ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                  : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              Deal Radar
              <span className="rounded-full bg-slate-950 px-1.5 py-0.5 text-[10px] text-emerald-300">
                {deals.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                activeTab === "settings"
                  ? "border-sky-500/60 bg-sky-500/15 text-sky-300"
                  : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
              }`}
            >
              <Settings className="h-3.5 w-3.5" />
              Notificaciones &amp; Salud
            </button>

            <button
              type="button"
              onClick={() => void loadDashboardData()}
              disabled={loading}
              title="Reconectar / actualizar datos"
              className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-300 transition hover:border-slate-600 hover:text-white disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </button>

            <div
              className={`hidden items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold sm:inline-flex ${
                online
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-300"
              }`}
            >
              {online ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              <span>{online ? "API conectada" : "Modo demo offline"}</span>
            </div>
          </nav>
        </div>
      </header>

      {/* Persistent Top Quick-Add Bar */}
      <QuickAddBar
        onTrack={handleQuickTrack}
        onInspectProduct={(id) => void handleOpenProductModal(id)}
      />

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === "radar" ? (
          <DealRadarFeed
            deals={deals}
            products={products}
            filters={filters}
            onFiltersChange={setFilters}
            onSelectProduct={(id) => void handleOpenProductModal(id)}
          />
        ) : (
          <SettingsTab
            health={health}
            watches={watches}
            categoryRules={categoryRules}
            online={online}
            onTestAlert={handleTestAlert}
            onAddWatch={handleAddWatch}
            onDeleteWatch={handleDeleteWatch}
            onAddCategoryRule={handleAddCategoryRule}
            onToggleCategoryRule={handleToggleCategoryRule}
            onDeleteCategoryRule={handleDeleteCategoryRule}
            onResetCategoryRules={handleResetCategoryRules}
            onEvaluateCategoryRules={handleEvaluateCategoryRules}
          />
        )}
      </main>

      {/* Interactive Product Detail Modal */}
      {selectedProduct && (
        <ProductDetailModal
          product={selectedProduct}
          history={selectedHistory}
          loadingHistory={loadingHistory}
          existingRule={selectedRule}
          onClose={() => setSelectedProductId(null)}
          onCheckNow={async (productId) => {
            const res = await checkProductNow(productId);
            if (res.ok) {
              const refreshedHistory = await fetchProductHistory(productId);
              setSelectedHistory(refreshedHistory);
              await loadDashboardData();
            }
            return res;
          }}
          onSaveAlert={handleSaveAlertRule}
        />
      )}
    </div>
  );
}
