import {
  Ban,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { evaluateCategoryRules } from "../lib/categoryRules.ts";
import type {
  CategoryFilterDecision,
  CategoryRule,
  CategoryRuleMatchType,
  CategoryRuleMode,
} from "../lib/types.ts";

export interface CategoryRuleManagerProps {
  rules: CategoryRule[];
  online: boolean;
  onAddRule: (input: {
    mode: CategoryRuleMode;
    matchType: CategoryRuleMatchType;
    pattern: string;
  }) => Promise<void>;
  onToggleRule: (id: string, enabled: boolean) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
  onResetDefaults: () => Promise<void>;
  onEvaluate: (input: {
    title: string;
    category?: string | null;
    url?: string | null;
  }) => Promise<CategoryFilterDecision>;
}

const MATCH_TYPE_LABELS: Record<CategoryRuleMatchType, string> = {
  keyword: "keyword",
  category: "category",
  url_pattern: "url_pattern",
};

export function CategoryRuleManager({
  rules,
  online,
  onAddRule,
  onToggleRule,
  onDeleteRule,
  onResetDefaults,
  onEvaluate,
}: CategoryRuleManagerProps) {
  const [mode, setMode] = useState<CategoryRuleMode>("allow");
  const [matchType, setMatchType] = useState<CategoryRuleMatchType>("keyword");
  const [pattern, setPattern] = useState("");
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [testTitle, setTestTitle] = useState("");
  const [testCategory, setTestCategory] = useState("");
  const [testUrl, setTestUrl] = useState("");
  const [testDecision, setTestDecision] = useState<CategoryFilterDecision | null>(null);
  const [testing, setTesting] = useState(false);

  const allowRules = rules.filter((r) => r.mode === "allow");
  const avoidRules = rules.filter((r) => r.mode === "avoid");

  const handleAdd = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = pattern.trim();
    if (!trimmed) {
      setFormError("Ingresa un patrón o palabra clave válida.");
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await onAddRule({ mode, matchType, pattern: trimmed });
      setPattern("");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "No se pudo agregar la regla.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setFormError(null);
    try {
      await onResetDefaults();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "No se pudieron restaurar las reglas.");
    } finally {
      setResetting(false);
    }
  };

  const handleTest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = testTitle.trim();
    if (!title) return;
    setTesting(true);
    try {
      const result = await onEvaluate({
        title,
        ...(testCategory.trim() ? { category: testCategory.trim() } : {}),
        ...(testUrl.trim() ? { url: testUrl.trim() } : {}),
      });
      setTestDecision(result);
    } catch {
      setTestDecision(
        evaluateCategoryRules(
          {
            title,
            ...(testCategory.trim() ? { category: testCategory.trim() } : {}),
            ...(testUrl.trim() ? { url: testUrl.trim() } : {}),
          },
          rules,
          { explicitTest: true },
        ),
      );
    } finally {
      setTesting(false);
    }
  };

  const renderRuleList = (items: CategoryRule[], accent: "allow" | "avoid") => {
    if (items.length === 0) {
      return (
        <p className="py-4 text-center text-xs text-slate-500">
          Sin reglas en esta lista.
        </p>
      );
    }
    return (
      <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
        {items.map((rule) => (
          <div
            key={rule.id}
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
              rule.enabled
                ? accent === "allow"
                  ? "border-emerald-500/25 bg-emerald-500/5"
                  : "border-rose-500/25 bg-rose-500/5"
                : "border-slate-800 bg-slate-950/60 opacity-60"
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => void onToggleRule(rule.id, !rule.enabled)}
                aria-label={`${rule.enabled ? "Desactivar" : "Activar"} regla ${rule.pattern}`}
                className={`h-4 w-7 shrink-0 rounded-full border transition ${
                  rule.enabled
                    ? accent === "allow"
                      ? "border-emerald-400 bg-emerald-500/40"
                      : "border-rose-400 bg-rose-500/40"
                    : "border-slate-700 bg-slate-800"
                }`}
              >
                <span
                  className={`block h-3 w-3 rounded-full bg-white transition-transform ${
                    rule.enabled ? "translate-x-3" : "translate-x-0.5"
                  }`}
                />
              </button>
              <span className="truncate font-semibold text-slate-100">{rule.pattern}</span>
              <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                {MATCH_TYPE_LABELS[rule.matchType]}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void onDeleteRule(rule.id)}
              aria-label={`Eliminar regla ${rule.pattern}`}
              className="rounded-lg border border-slate-700 p-1 text-slate-400 transition hover:border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    );
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Category Rule Manager (Allowlist / Avoid-List)
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            {online
              ? "Reglas persistidas en SQLite (category_rules). Avoid-List tiene prioridad sobre Allowlist y normaliza acentos en español."
              : "Modo demo local: las reglas se aplican y guardan localmente hasta conectar la API."}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleReset()}
          disabled={resetting}
          className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2 text-xs font-bold text-sky-200 transition hover:bg-sky-500/20 disabled:opacity-60"
        >
          {resetting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RotateCcw className="h-3.5 w-3.5" />
          )}
          Reset to Electronics Preset
        </button>
      </div>

      {/* Add Rule Form */}
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="mb-5 grid gap-2.5 rounded-xl border border-slate-800 bg-slate-950/60 p-4 md:grid-cols-12"
      >
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as CategoryRuleMode)}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500 md:col-span-2"
        >
          <option value="allow">Allow (Focus)</option>
          <option value="avoid">Avoid (Drop)</option>
        </select>

        <select
          value={matchType}
          onChange={(e) => setMatchType(e.target.value as CategoryRuleMatchType)}
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500 md:col-span-3"
        >
          <option value="keyword">Keyword</option>
          <option value="category">Category</option>
          <option value="url_pattern">URL Pattern</option>
        </select>

        <input
          type="text"
          value={pattern}
          onChange={(e) => setPattern(e.target.value)}
          placeholder="Patrón (ej. electrónica, panadería, /abarrotes/*)"
          className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500 md:col-span-5"
        />

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-60 md:col-span-2"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          Agregar regla
        </button>

        {formError && <p className="text-xs text-rose-300 md:col-span-12">{formError}</p>}
      </form>

      {/* Two Columns: Allowlist / Avoid-List */}
      <div className="mb-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Allowlist (Focus)
            </h3>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
              {allowRules.filter((r) => r.enabled).length}/{allowRules.length} activas
            </span>
          </div>
          {renderRuleList(allowRules, "allow")}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-rose-300">
              <Ban className="h-3.5 w-3.5" />
              Avoid-List (Drop)
            </h3>
            <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-300">
              {avoidRules.filter((r) => r.enabled).length}/{avoidRules.length} activas
            </span>
          </div>
          {renderRuleList(avoidRules, "avoid")}
        </div>
      </div>

      {/* Live Rule Tester */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
        <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-sky-300">
          <FlaskConical className="h-3.5 w-3.5" />
          Live Rule Tester
        </h3>

        <form onSubmit={(e) => void handleTest(e)} className="grid gap-2.5 md:grid-cols-12">
          <input
            type="text"
            value={testTitle}
            onChange={(e) => setTestTitle(e.target.value)}
            placeholder="Título (ej. Panadería Integral 500g o Pantalla LG OLED 55)"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500 md:col-span-4"
          />
          <input
            type="text"
            value={testCategory}
            onChange={(e) => setTestCategory(e.target.value)}
            placeholder="Categoría opcional (ej. Electrónica)"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500 md:col-span-3"
          />
          <input
            type="text"
            value={testUrl}
            onChange={(e) => setTestUrl(e.target.value)}
            placeholder="URL opcional"
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500 md:col-span-3"
          />
          <button
            type="submit"
            disabled={testing || !testTitle.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-60 md:col-span-2"
          >
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />}
            Probar
          </button>
        </form>

        {testDecision && (
          <div
            className={`mt-3 flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
              testDecision.allowed
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/40 bg-rose-500/10 text-rose-200"
            }`}
          >
            <span
              className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                testDecision.allowed
                  ? "bg-emerald-500 text-slate-950"
                  : "bg-rose-500 text-white"
              }`}
            >
              {testDecision.allowed ? "ALLOWED" : "DROPPED"}
            </span>
            <span className="font-medium">{testDecision.reason}</span>
            {testDecision.matchedRule && (
              <span className="rounded bg-slate-900/70 px-1.5 py-0.5 text-[10px] text-slate-300">
                id: {testDecision.matchedRule.id}
              </span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
