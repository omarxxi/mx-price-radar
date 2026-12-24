import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MessageCircle,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { formatRelativeTimeMX, getStoreLabel } from "../lib/radarLogic.ts";
import { CategoryRuleManager } from "./CategoryRuleManager.tsx";
import type {
  CategoryFilterDecision,
  CategoryRule,
  CategoryRuleMatchType,
  CategoryRuleMode,
  CategoryWatchItem,
  DealSeverity,
  RadarCategory,
  ScraperHealthResponse,
  TestAlertResponse,
  WebStoreSlug,
} from "../lib/types.ts";

export interface SettingsTabProps {
  health: ScraperHealthResponse;
  watches: CategoryWatchItem[];
  categoryRules: CategoryRule[];
  online: boolean;
  onTestAlert: (flag: DealSeverity) => Promise<TestAlertResponse>;
  onAddWatch: (input: {
    storeSlug: WebStoreSlug;
    category: RadarCategory;
    label: string;
    url: string;
  }) => Promise<void>;
  onDeleteWatch: (id: string) => Promise<void>;
  onAddCategoryRule: (input: {
    mode: CategoryRuleMode;
    matchType: CategoryRuleMatchType;
    pattern: string;
  }) => Promise<void>;
  onToggleCategoryRule: (id: string, enabled: boolean) => Promise<void>;
  onDeleteCategoryRule: (id: string) => Promise<void>;
  onResetCategoryRules: () => Promise<void>;
  onEvaluateCategoryRules: (input: {
    title: string;
    category?: string | null;
    url?: string | null;
  }) => Promise<CategoryFilterDecision>;
}

const WATCH_STORES: ReadonlyArray<{ value: WebStoreSlug; label: string }> = [
  { value: "liverpool", label: "Liverpool" },
  { value: "palacio-de-hierro", label: "El Palacio de Hierro" },
  { value: "elektra", label: "Elektra" },
  { value: "chedraui", label: "Chedraui" },
  { value: "cyberpuerta", label: "Cyberpuerta" },
  { value: "amazon-mx", label: "Amazon MX" },
];

const WATCH_CATEGORIES: ReadonlyArray<RadarCategory> = [
  "Pantallas",
  "Consolas",
  "Laptops",
  "Celulares",
  "Audio",
];

export function SettingsTab({
  health,
  watches,
  categoryRules,
  online,
  onTestAlert,
  onAddWatch,
  onDeleteWatch,
  onAddCategoryRule,
  onToggleCategoryRule,
  onDeleteCategoryRule,
  onResetCategoryRules,
  onEvaluateCategoryRules,
}: SettingsTabProps) {
  const [testingFlag, setTestingFlag] = useState<DealSeverity | null>(null);
  const [testResult, setTestResult] = useState<TestAlertResponse | null>(null);

  const [storeSlug, setStoreSlug] = useState<WebStoreSlug>("liverpool");
  const [category, setCategory] = useState<RadarCategory>("Pantallas");
  const [label, setLabel] = useState("");
  const [watchUrl, setWatchUrl] = useState("");
  const [watchSaving, setWatchSaving] = useState(false);
  const [watchError, setWatchError] = useState<string | null>(null);

  const handleTriggerTest = async (flag: DealSeverity) => {
    setTestingFlag(flag);
    setTestResult(null);
    try {
      const result = await onTestAlert(flag);
      setTestResult(result);
    } catch (error) {
      setTestResult({
        ok: false,
        error: error instanceof Error ? error.message : "No se pudo disparar la alerta de prueba.",
      });
    } finally {
      setTestingFlag(null);
    }
  };

  const handleAddWatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedLabel = label.trim();
    const trimmedUrl = watchUrl.trim();
    if (!trimmedLabel || !trimmedUrl) {
      setWatchError("Completa el nombre y la URL de categoría.");
      return;
    }
    try {
      new URL(trimmedUrl);
    } catch {
      setWatchError("Ingresa una URL válida (incluyendo https://).");
      return;
    }

    setWatchSaving(true);
    setWatchError(null);
    try {
      await onAddWatch({ storeSlug, category, label: trimmedLabel, url: trimmedUrl });
      setLabel("");
      setWatchUrl("");
    } catch (error) {
      setWatchError(error instanceof Error ? error.message : "No se pudo guardar la categoría.");
    } finally {
      setWatchSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Notification Testing Card */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <BellRing className="h-5 w-5 text-emerald-400" />
              Pruebas de Notificaciones (Telegram &amp; WhatsApp)
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Envía una alerta de prueba en un clic a todos los canales configurados en{" "}
              <code className="rounded bg-slate-950 px-1.5 py-0.5 text-slate-300">
                apps/backend/.env
              </code>
              .
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={testingFlag !== null}
              onClick={() => void handleTriggerTest("electronics_hot_deal")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60"
            >
              {testingFlag === "electronics_hot_deal" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Probar Alerta (Oferta)
            </button>
            <button
              type="button"
              disabled={testingFlag !== null}
              onClick={() => void handleTriggerTest("potential_glitch")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-60"
            >
              {testingFlag === "potential_glitch" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              Probar Bugazo (-55%)
            </button>
          </div>
        </div>

        {/* Channel status badges */}
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-300">
                <Send className="h-3.5 w-3.5" />
                Telegram Bot
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  health.channels.telegramConfigured
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-slate-800 text-slate-400"
                }`}
              >
                {health.channels.telegramConfigured ? "Configurado" : "Pendiente"}
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              Usa <code>sendPhoto</code> con fallback a <code>sendMessage</code>.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp ({health.channels.whatsappProvider})
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  health.channels.whatsappConfigured
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-slate-800 text-slate-400"
                }`}
              >
                {health.channels.whatsappConfigured ? "Configurado" : "Pendiente"}
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              Drivers soportados: <code>cloud_api</code> y <code>callmebot</code>.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-300">Chrome Extension</span>
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                Polling 2 min
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              Consulta <code>{health.channels.browserPollingEndpoint}</code> con alertas nativas.
            </p>
          </div>
        </div>

        {/* Test Delivery Feedback */}
        {testResult && (
          <div
            className={`mt-4 rounded-xl border p-4 text-xs ${
              testResult.ok
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-100"
                : "border-amber-500/40 bg-amber-500/10 text-amber-100"
            }`}
          >
            {testResult.delivery ? (
              <div className="space-y-1.5">
                <p className="font-bold">
                  {testResult.ok
                    ? "Alerta de prueba enviada correctamente."
                    : "El backend respondió, pero ningún canal envió el mensaje."}
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-lg bg-slate-950/60 px-3 py-2">
                    <span className="font-semibold text-sky-300">Telegram:</span>{" "}
                    {testResult.delivery.telegram.sent
                      ? `Enviado (${testResult.delivery.telegram.method})`
                      : `No enviado — ${testResult.delivery.telegram.error ?? "Error"}`}
                  </div>
                  <div className="rounded-lg bg-slate-950/60 px-3 py-2">
                    <span className="font-semibold text-emerald-300">WhatsApp:</span>{" "}
                    {testResult.delivery.whatsapp.sent
                      ? `Enviado (${testResult.delivery.whatsapp.method})`
                      : `No enviado — ${testResult.delivery.whatsapp.error ?? "Error"}`}
                  </div>
                </div>
              </div>
            ) : (
              <p>{testResult.error ?? "No se pudo conectar con POST /api/alerts/test."}</p>
            )}
          </div>
        )}
      </section>

      {/* Scraper Health & Last Scrape Timestamps */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Activity className="h-5 w-5 text-sky-400" />
              Salud de Scrapers y Últimos Chequeos
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Zona horaria: <code>{health.schedule?.timezone ?? "America/Mexico_City"}</code> ·{" "}
              <code>noOverlap: true</code>
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300">
            <Clock className="h-3.5 w-3.5 text-emerald-400" />
            <span>Último scrape global: {formatRelativeTimeMX(health.lastScrapeAt)}</span>
          </div>
        </div>

        {health.schedule && (
          <div className="mb-5 space-y-3 rounded-xl border border-sky-500/30 bg-sky-950/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-bold text-sky-300">
                  Próxima ejecución programada: {health.schedule.nextRun.windowLabel}
                </p>
                <p className="mt-0.5 text-slate-300">
                  {health.schedule.nextRun.scheduledAtCdmx} (en {health.schedule.nextRun.inMinutes}{" "}
                  min) · cron <code>{health.schedule.nextRun.cronExpression}</code>
                </p>
              </div>
              <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-200">
                Hora CDMX: {health.schedule.currentCdmxTime}
              </span>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              {health.schedule.windows.map((win) => (
                <div
                  key={win.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-[11px]"
                >
                  <p className="font-bold text-slate-100">{win.label}</p>
                  <p className="mt-0.5 text-emerald-300">{win.timeRange}</p>
                  <p className="mt-1 text-slate-400">
                    <code>{win.crons.join(" | ")}</code> · jitter {win.jitterRange}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="py-2.5 pr-4">Adaptador</th>
                <th className="py-2.5 pr-4">Productos</th>
                <th className="py-2.5 pr-4">Snapshots MXN</th>
                <th className="py-2.5 pr-4">Último scrape</th>
                <th className="py-2.5 text-right">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {health.adapters.map((adapter) => (
                <tr key={adapter.slug}>
                  <td className="py-3 pr-4 font-semibold text-slate-100">{adapter.displayName}</td>
                  <td className="tabular-nums py-3 pr-4 text-slate-300">{adapter.trackedCount}</td>
                  <td className="tabular-nums py-3 pr-4 text-slate-300">{adapter.snapshotCount}</td>
                  <td className="py-3 pr-4 text-slate-400">
                    {formatRelativeTimeMX(adapter.lastScrapeAt)}
                  </td>
                  <td className="py-3 text-right">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        adapter.status === "healthy"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {adapter.status === "healthy" && <CheckCircle2 className="h-3 w-3" />}
                      {adapter.status === "healthy" ? "Activo" : "En espera"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Category Watch URLs */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
        <div className="mb-4">
          <h2 className="text-base font-bold text-white">
            URLs de Categorías Vigiladas (Descubrimiento Automático)
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            {online
              ? "Se guardan directamente en SQLite (category_watches) para que los adaptadores busquen ofertas."
              : "Modo demo local: los cambios se guardan localmente hasta conectar http://localhost:3001."}
          </p>
        </div>

        <form
          onSubmit={(e) => void handleAddWatch(e)}
          className="mb-5 grid gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4 md:grid-cols-12"
        >
          <select
            value={storeSlug}
            onChange={(e) => setStoreSlug(e.target.value as WebStoreSlug)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500 md:col-span-2"
          >
            {WATCH_STORES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as RadarCategory)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500 md:col-span-2"
          >
            {WATCH_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Nombre (ej. Liverpool Pantallas OLED)"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500 md:col-span-3"
          />

          <input
            type="url"
            value={watchUrl}
            onChange={(e) => setWatchUrl(e.target.value)}
            placeholder="https://www.liverpool.com.mx/tienda/pantallas/..."
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500 md:col-span-3"
          />

          <button
            type="submit"
            disabled={watchSaving}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60 md:col-span-2"
          >
            {watchSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Agregar
          </button>

          {watchError && (
            <p className="text-xs text-rose-300 md:col-span-12">{watchError}</p>
          )}
        </form>

        {watches.length === 0 ? (
          <p className="text-center text-xs text-slate-500">
            No hay URLs de categoría configuradas todavía.
          </p>
        ) : (
          <div className="space-y-2">
            {watches.map((watch) => (
              <div
                key={watch.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                      {getStoreLabel(watch.storeSlug)}
                    </span>
                    <span className="rounded bg-slate-800/70 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                      {watch.category}
                    </span>
                    <span className="font-semibold text-slate-100">{watch.label}</span>
                  </div>
                  <a
                    href={watch.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-[11px] text-slate-400 hover:text-emerald-300"
                  >
                    <span className="truncate">{watch.url}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-slate-500">
                    {formatRelativeTimeMX(watch.lastScrapedAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void onDeleteWatch(watch.id)}
                    aria-label={`Eliminar ${watch.label}`}
                    className="rounded-lg border border-slate-700 p-1.5 text-slate-400 transition hover:border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <CategoryRuleManager
        rules={categoryRules}
        online={online}
        onAddRule={onAddCategoryRule}
        onToggleRule={onToggleCategoryRule}
        onDeleteRule={onDeleteCategoryRule}
        onResetDefaults={onResetCategoryRules}
        onEvaluate={onEvaluateCategoryRules}
      />
    </div>
  );
}
