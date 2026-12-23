import { AlertCircle, CheckCircle2, Link2, Loader2, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  detectStoreFromUrl,
  formatCentavosMXN,
  getStoreLabel,
} from "../lib/radarLogic.ts";

export interface QuickAddBarProps {
  onTrack: (input: { url: string; targetPriceCentavos?: number }) => Promise<{
    ok: boolean;
    message: string;
    productId?: string;
  }>;
  onInspectProduct: (productId: string) => void;
}

export function QuickAddBar({ onTrack, onInspectProduct }: QuickAddBarProps) {
  const [url, setUrl] = useState("");
  const [targetMxn, setTargetMxn] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
    productId?: string;
  } | null>(null);

  const detectedStore = url.trim().length > 6 ? detectStoreFromUrl(url) : null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setFeedback({ kind: "err", text: "Pega la URL de un producto para comenzar a rastrear." });
      return;
    }

    try {
      new URL(trimmedUrl);
    } catch {
      setFeedback({ kind: "err", text: "La URL no es válida. Incluye https://" });
      return;
    }

    let targetPriceCentavos: number | undefined;
    if (targetMxn.trim().length > 0) {
      const parsed = Number.parseFloat(targetMxn);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setFeedback({ kind: "err", text: "Ingresa un precio objetivo válido en MXN." });
        return;
      }
      targetPriceCentavos = Math.round(parsed * 100);
    }

    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await onTrack({
        url: trimmedUrl,
        ...(targetPriceCentavos !== undefined ? { targetPriceCentavos } : {}),
      });
      if (res.ok) {
        setFeedback({
          kind: "ok",
          text:
            targetPriceCentavos !== undefined
              ? `${res.message} · Alerta en ${formatCentavosMXN(targetPriceCentavos)}`
              : res.message,
          ...(res.productId ? { productId: res.productId } : {}),
        });
        setUrl("");
        setTargetMxn("");
      } else {
        setFeedback({ kind: "err", text: res.message });
      }
    } catch (error) {
      setFeedback({
        kind: "err",
        text: error instanceof Error ? error.message : "Error al rastrear producto.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur">
      <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex flex-col gap-2.5 lg:flex-row lg:items-center"
        >
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Pega URL de Elektra, Chedraui, Liverpool, Palacio de Hierro, Amazon MX..."
              className="w-full rounded-xl border border-slate-700/80 bg-slate-950/90 py-2.5 pl-9 pr-32 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/40"
            />
            {detectedStore && (
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                {getStoreLabel(detectedStore)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative w-44">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                $ MXN
              </span>
              <input
                type="number"
                min="1"
                step="1"
                value={targetMxn}
                onChange={(e) => setTargetMxn(e.target.value)}
                placeholder="Objetivo (opc.)"
                className="tabular-nums w-full rounded-xl border border-slate-700/80 bg-slate-950/90 py-2.5 pl-14 pr-3 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-amber-500 focus:ring-1 focus:ring-amber-500/40"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-wait disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Rastreando...</span>
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  <span>Rastrear ahora</span>
                </>
              )}
            </button>
          </div>
        </form>

        {feedback && (
          <div
            className={`mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
              feedback.kind === "ok"
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/35 bg-rose-500/10 text-rose-200"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              {feedback.kind === "ok" ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              )}
              {feedback.text}
            </span>
            {feedback.productId && (
              <button
                type="button"
                onClick={() => onInspectProduct(feedback.productId!)}
                className="font-semibold text-emerald-300 underline-offset-2 hover:underline"
              >
                Ver historial →
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
