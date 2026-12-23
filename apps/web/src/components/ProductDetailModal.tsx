import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  MapPin,
  MessageCircle,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  buildTimelineAnalysis,
  formatCentavosMXN,
  formatPickupLocation,
  getStoreLabel,
  sanitizeHttpsUrl,
} from "../lib/radarLogic.ts";
import type {
  AlertChannel,
  AlertRuleItem,
  CheckNowResponse,
  PriceHistoryPoint,
  TrackedProductItem,
} from "../lib/types.ts";

export interface ProductDetailModalProps {
  product: TrackedProductItem;
  history: PriceHistoryPoint[];
  loadingHistory: boolean;
  existingRule: AlertRuleItem | null;
  onClose: () => void;
  onCheckNow: (productId: string) => Promise<CheckNowResponse>;
  onSaveAlert: (input: {
    productId: string;
    storeSlug: TrackedProductItem["storeSlug"];
    name: string;
    targetPriceCentavos: number;
    minDropPercent: number | null;
    channels: AlertChannel[];
  }) => Promise<{ ok: boolean; message: string }>;
}

export function ProductDetailModal({
  product,
  history,
  loadingHistory,
  existingRule,
  onClose,
  onCheckNow,
  onSaveAlert,
}: ProductDetailModalProps) {
  const [rangeDays, setRangeDays] = useState<30 | 90 | "all">("all");
  const analysis = buildTimelineAnalysis(history, rangeDays);

  const initialTargetMxn =
    existingRule?.targetPriceCentavos !== null && existingRule?.targetPriceCentavos !== undefined
      ? Math.round(existingRule.targetPriceCentavos / 100)
      : analysis.currentCentavos > 0
        ? Math.round((analysis.currentCentavos * 0.8) / 100)
        : 0;

  const [targetMxnInput, setTargetMxnInput] = useState<string>(
    initialTargetMxn > 0 ? String(initialTargetMxn) : "",
  );
  const [minDropPercent, setMinDropPercent] = useState<number | null>(
    existingRule?.minDropPercent ?? null,
  );
  const [channels, setChannels] = useState<Record<AlertChannel, boolean>>({
    telegram: existingRule ? existingRule.channels.includes("telegram") : true,
    whatsapp: existingRule ? existingRule.channels.includes("whatsapp") : false,
    browser: existingRule ? existingRule.channels.includes("browser") : true,
  });
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [checkingNow, setCheckingNow] = useState(false);
  const [checkResult, setCheckResult] = useState<CheckNowResponse | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const parsedTargetMxn = Number.parseFloat(targetMxnInput);
  const liveTargetMxn =
    Number.isFinite(parsedTargetMxn) && parsedTargetMxn > 0 ? parsedTargetMxn : null;

  const handleToggleChannel = (channel: AlertChannel) => {
    setChannels((prev) => ({ ...prev, [channel]: !prev[channel] }));
  };

  const applyQuickDrop = (percent: number) => {
    if (analysis.currentCentavos <= 0) return;
    const multiplier = (100 - percent) / 100;
    setTargetMxnInput(String(Math.round((analysis.currentCentavos * multiplier) / 100)));
    setMinDropPercent(percent);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (liveTargetMxn === null) {
      setFeedback({ kind: "err", text: "Ingresa un precio objetivo válido en MXN." });
      return;
    }
    const selected: AlertChannel[] = [];
    if (channels.telegram) selected.push("telegram");
    if (channels.whatsapp) selected.push("whatsapp");
    if (channels.browser) selected.push("browser");

    if (selected.length === 0) {
      setFeedback({ kind: "err", text: "Selecciona al menos un canal de alerta." });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const res = await onSaveAlert({
        productId: product.id,
        storeSlug: product.storeSlug,
        name: `Alerta ${product.title.slice(0, 60)}`,
        targetPriceCentavos: Math.round(liveTargetMxn * 100),
        minDropPercent,
        channels: selected,
      });
      setFeedback({ kind: res.ok ? "ok" : "err", text: res.message });
    } catch (error) {
      setFeedback({
        kind: "err",
        text: error instanceof Error ? error.message : "Error al guardar la alerta.",
      });
    } finally {
      setSaving(false);
    }
  };

  const latestPoint = history[0] ?? null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Historial de ${product.title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-700/80 bg-slate-900 shadow-2xl shadow-black/70">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-800 bg-slate-900/95 px-6 py-4 backdrop-blur">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded bg-slate-800 px-2 py-0.5 font-bold uppercase text-emerald-300">
                {getStoreLabel(product.storeSlug)}
              </span>
              <span className="text-slate-400">SKU {product.externalSku}</span>
              <span className="inline-flex items-center gap-1 text-slate-300">
                <MapPin className="h-3.5 w-3.5 text-emerald-400" />
                {formatPickupLocation(
                  product.latestPrice?.branchPickup ?? latestPoint?.branchPickup,
                )}
              </span>
            </div>
            <h2 className="text-lg font-bold text-white">{product.title}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={checkingNow}
              onClick={async () => {
                setCheckingNow(true);
                setCheckResult(null);
                try {
                  const res = await onCheckNow(product.id);
                  setCheckResult(res);
                } catch (err) {
                  setCheckResult({
                    ok: false,
                    status: "error",
                    productId: product.id,
                    adapter: product.storeSlug,
                    adapterName: getStoreLabel(product.storeSlug),
                    method: "none",
                    httpStatus: null,
                    usedPlaywright: false,
                    blocked: false,
                    durationMs: 0,
                    error: err instanceof Error ? err.message : "Error de conexión",
                  });
                } finally {
                  setCheckingNow(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingNow ? "animate-spin" : ""}`} />
              {checkingNow ? "Checando..." : "Re-checar ahora"}
            </button>
            {(() => {
              const safeUrl = sanitizeHttpsUrl(product.url);
              return safeUrl ? (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
                >
                  Buy Now
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null;
            })()}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar modal"
              className="rounded-xl border border-slate-700 bg-slate-950 p-2 text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-6 p-6">
          {checkResult && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs ${
                checkResult.status === "success"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                  : checkResult.status === "blocked"
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-200"
              }`}
            >
              {checkResult.status === "success" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                <p className="font-bold">
                  {checkResult.status === "success"
                    ? `Extracción exitosa (${checkResult.adapterName} · ${checkResult.method} · HTTP ${checkResult.httpStatus ?? 200} · ${checkResult.durationMs}ms)`
                    : checkResult.status === "blocked"
                      ? `Bloqueado por WAF/Anti-bot (${checkResult.adapterName} · HTTP ${checkResult.httpStatus ?? "N/A"} · ${checkResult.durationMs}ms)`
                      : `No se pudo extraer en vivo (${checkResult.adapterName} · ${checkResult.durationMs}ms)`}
                </p>
                {checkResult.error && (
                  <p className="mt-0.5 opacity-90">{checkResult.error}</p>
                )}
              </div>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Precio Actual</p>
              <p className="tabular-nums mt-1 text-lg font-extrabold text-emerald-400">
                {analysis.currentCentavos > 0
                  ? formatCentavosMXN(analysis.currentCentavos)
                  : "N/A"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Prom. 30 días</p>
              <p className="tabular-nums mt-1 text-lg font-extrabold text-amber-300">
                {analysis.avg30dCentavos > 0
                  ? formatCentavosMXN(analysis.avg30dCentavos)
                  : "N/A"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Mínimo Histórico</p>
              <p className="tabular-nums mt-1 text-lg font-extrabold text-sky-400">
                {analysis.allTimeLowCentavos > 0
                  ? formatCentavosMXN(analysis.allTimeLowCentavos)
                  : "N/A"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Precio Objetivo</p>
              <p className="tabular-nums mt-1 text-lg font-extrabold text-rose-300">
                {liveTargetMxn !== null
                  ? formatCentavosMXN(Math.round(liveTargetMxn * 100))
                  : "Sin definir"}
              </p>
            </div>
          </div>

          {/* Timeframe Selector + Keepa-style Recharts Timeline */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Línea de tiempo Keepa (MXN)
              </p>
              <div className="flex gap-1.5">
                {(
                  [
                    { value: 30, label: "30D" },
                    { value: 90, label: "90D" },
                    { value: "all", label: "Todo" },
                  ] as const
                ).map((item) => (
                  <button
                    key={String(item.value)}
                    type="button"
                    onClick={() => setRangeDays(item.value)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                      rangeDays === item.value
                        ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                        : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {loadingHistory ? (
              <div className="flex h-72 items-center justify-center gap-2 text-sm text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                Cargando historial de precios...
              </div>
            ) : analysis.points.length === 0 ? (
              <div className="flex h-72 items-center justify-center text-sm text-slate-500">
                Aún no hay puntos históricos registrados para este producto.
              </div>
            ) : (
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={analysis.points}
                    margin={{ top: 18, right: 20, left: 10, bottom: 5 }}
                  >
                    <defs>
                      <linearGradient id="modalListGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="modalPromoGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="dateLabel" stroke="#94a3b8" fontSize={12} />
                    <YAxis
                      stroke="#94a3b8"
                      fontSize={12}
                      tickFormatter={(val: number) => `$${val.toLocaleString("es-MX")}`}
                      domain={["auto", "auto"]}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#020617",
                        borderColor: "#334155",
                        borderRadius: "0.75rem",
                        color: "#f8fafc",
                      }}
                      formatter={(value: number | string | Array<number | string>, name: string) => {
                        const num = typeof value === "number" ? value : Number(value);
                        return [
                          Number.isFinite(num)
                            ? `$${num.toLocaleString("es-MX", { minimumFractionDigits: 2 })} MXN`
                            : String(value),
                          name,
                        ];
                      }}
                    />
                    <Legend />

                    <Area
                      type="stepAfter"
                      dataKey="listPriceMxn"
                      name="Precio lista"
                      stroke="#10b981"
                      strokeWidth={2}
                      fill="url(#modalListGrad)"
                    />
                    <Area
                      type="stepAfter"
                      dataKey="promoPriceMxn"
                      name="Precio tarjeta / promo"
                      stroke="#f59e0b"
                      strokeWidth={2}
                      fill="url(#modalPromoGrad)"
                      connectNulls
                    />

                    {/* All-Time Low horizontal dashed marker */}
                    {analysis.allTimeLowCentavos > 0 && (
                      <ReferenceLine
                        y={analysis.allTimeLowCentavos / 100}
                        stroke="#38bdf8"
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                        label={{
                          value: `Mínimo histórico $${(analysis.allTimeLowCentavos / 100).toLocaleString("es-MX")}`,
                          position: "insideBottomLeft",
                          fill: "#38bdf8",
                          fontSize: 11,
                        }}
                      />
                    )}

                    {/* Exact All-Time Low Dot */}
                    {analysis.allTimeLowPoint && (
                      <ReferenceDot
                        x={analysis.allTimeLowPoint.dateLabel}
                        y={analysis.allTimeLowPoint.effectivePriceMxn}
                        r={6}
                        fill="#38bdf8"
                        stroke="#020617"
                        strokeWidth={2}
                      />
                    )}

                    {/* Interactive Target Price Threshold Line */}
                    {liveTargetMxn !== null && (
                      <ReferenceLine
                        y={liveTargetMxn}
                        stroke="#fb7185"
                        strokeDasharray="6 3"
                        strokeWidth={2}
                        label={{
                          value: `Objetivo $${liveTargetMxn.toLocaleString("es-MX")}`,
                          position: "insideTopRight",
                          fill: "#fda4af",
                          fontSize: 11,
                        }}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Alert Channels & Target Price Form */}
          <form
            onSubmit={(e) => void handleSave(e)}
            className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:p-5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Bell className="h-4 w-4 text-emerald-400" />
                Configurar alertas de precio
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => applyQuickDrop(20)}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-bold text-amber-300 hover:bg-amber-500/20"
                >
                  -20%
                </button>
                <button
                  type="button"
                  onClick={() => applyQuickDrop(30)}
                  className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-bold text-rose-300 hover:bg-rose-500/20"
                >
                  -30%
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3 md:flex-row md:items-center">
              <div className="relative w-full md:w-56">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                  $ MXN
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={targetMxnInput}
                  onChange={(e) => {
                    setTargetMxnInput(e.target.value);
                    setMinDropPercent(null);
                  }}
                  placeholder="Ej. 15000"
                  className="tabular-nums w-full rounded-xl border border-slate-700 bg-slate-900 py-2.5 pl-14 pr-3 text-sm text-white outline-none focus:border-rose-400"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleChannel("telegram")}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    channels.telegram
                      ? "border-sky-500 bg-sky-500/20 text-sky-300"
                      : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Send className="h-3.5 w-3.5" />
                  Telegram
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleChannel("whatsapp")}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    channels.whatsapp
                      ? "border-emerald-500 bg-emerald-500/20 text-emerald-300"
                      : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleChannel("browser")}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    channels.browser
                      ? "border-amber-500 bg-amber-500/20 text-amber-300"
                      : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  Browser
                </button>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60 md:ml-auto"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}
                Guardar Alerta
              </button>
            </div>

            {feedback && (
              <div
                className={`mt-3 flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs ${
                  feedback.kind === "ok"
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                    : "border-rose-500/35 bg-rose-500/10 text-rose-200"
                }`}
              >
                {feedback.kind === "ok" && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                {feedback.text}
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
