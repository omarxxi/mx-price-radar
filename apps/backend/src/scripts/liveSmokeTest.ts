import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BlockedResponseError,
  NativeHttpFetcher,
  PlaywrightStealthRenderer,
  isBlockedResponse,
  renderViaBrowser,
} from "../scrapers/http.ts";
import { createDefaultScraperRegistry } from "../scrapers/registry.ts";
import type {
  BrowserRenderResult,
  BrowserRenderer,
  ExtractionMethod,
  HttpFetcher,
  HttpResponse,
  ScraperContext,
} from "../scrapers/types.ts";

export interface SmokeTestEntryResult {
  url: string;
  adapter: string;
  adapterName: string;
  status: "ok" | "blocked" | "error";
  httpStatus: number | null;
  method: string;
  rawMethod: ExtractionMethod | "none";
  usedPlaywright: boolean;
  title: string | null;
  listPriceMXN: string | null;
  listPriceCentavos: number | null;
  promoPriceMXN: string | null;
  promoPriceCentavos: number | null;
  stockStatus: string | null;
  pickupText: string | null;
  durationMs: number;
  error: string | null;
}

export interface SmokeTestSummary {
  generatedAt: string;
  timezone: "America/Mexico_City";
  totals: {
    total: number;
    ok: number;
    blocked: number;
    error: number;
  };
  results: SmokeTestEntryResult[];
}

export interface RunLiveSmokeTestOptions {
  outPath?: string;
  http?: HttpFetcher;
  browser?: BrowserRenderer;
  allowPlaywright?: boolean;
  writeFile?: boolean;
  log?: (line: string) => void;
}

const METHOD_LABELS: Record<ExtractionMethod | "none", string> = {
  vtex_json: "VTEX JSON",
  next_data: "__NEXT_DATA__",
  json_ld: "JSON-LD",
  dom_fallback: "DOM Fallback",
  opengraph: "OpenGraph",
  playwright_fallback: "Playwright Fallback",
  none: "None",
};

function formatMXN(centavos: number | null): string | null {
  if (centavos === null) return null;
  return (
    new Intl.NumberFormat("es-MX", {
      style: "currency",
      currency: "MXN",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(centavos / 100) + " MXN"
  );
}

function formatPickup(
  pickup: {
    available: boolean;
    branchName?: string;
    postalCode?: string;
    availabilityText?: string;
    estimatedPickup?: string;
  } | null,
): string | null {
  if (!pickup) return null;
  const parts: string[] = [];
  if (pickup.branchName) parts.push(pickup.branchName);
  if (pickup.postalCode) parts.push(`C.P. ${pickup.postalCode}`);
  if (pickup.availabilityText) {
    parts.push(pickup.availabilityText);
  } else if (pickup.estimatedPickup) {
    parts.push(pickup.estimatedPickup);
  } else {
    parts.push(pickup.available ? "Recoge en tienda" : "No disponible en tienda");
  }
  return parts.join(" · ");
}

function inferMethodLabel(rawMethod: ExtractionMethod | "none", usedPlaywright: boolean): string {
  if (usedPlaywright) return METHOD_LABELS.playwright_fallback;
  return METHOD_LABELS[rawMethod] ?? rawMethod;
}

function isBlockedMessage(message: string, httpStatus: number | null): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("blocked") ||
    httpStatus === 403 ||
    httpStatus === 429 ||
    httpStatus === 503 ||
    lower.includes("akamai") ||
    lower.includes("errors.edgesuite.net") ||
    lower.includes("reference #18.") ||
    lower.includes("access denied") ||
    lower.includes("cf-error") ||
    lower.includes("attention required") ||
    lower.includes("waf") ||
    lower.includes("captcha")
  );
}

export async function runLiveSmokeTest(
  urls: ReadonlyArray<string>,
  options: RunLiveSmokeTestOptions = {},
): Promise<SmokeTestSummary> {
  const log = options.log ?? console.log;
  const allowPlaywright = options.allowPlaywright !== false;
  const baseHttp = options.http ?? new NativeHttpFetcher();
  const baseBrowser = allowPlaywright
    ? (options.browser ?? new PlaywrightStealthRenderer())
    : undefined;

  const results: SmokeTestEntryResult[] = [];

  for (const url of urls) {
    let lastHttpStatus: number | null = null;
    let lastHttpBody: string | null = null;
    let lastBrowserStatus: number | null = null;
    let lastBrowserBody: string | null = null;
    let attemptedPlaywright = false;

    const spyHttp: HttpFetcher = {
      async fetch(targetUrl: string, headers?: Record<string, string>): Promise<HttpResponse> {
        const res = await baseHttp.fetch(targetUrl, headers);
        lastHttpStatus = res.status;
        lastHttpBody = res.body;
        return res;
      },
    };

    const spyBrowser: BrowserRenderer | undefined = baseBrowser
      ? {
          async renderHtml(targetUrl: string, headers?: Record<string, string>): Promise<string> {
            attemptedPlaywright = true;
            const rendered = await renderViaBrowser(baseBrowser, targetUrl, headers);
            lastBrowserStatus = rendered.status;
            lastBrowserBody = rendered.html;
            return rendered.html;
          },
          async renderWithStatus(
            targetUrl: string,
            headers?: Record<string, string>,
          ): Promise<BrowserRenderResult> {
            attemptedPlaywright = true;
            const rendered = await renderViaBrowser(baseBrowser, targetUrl, headers);
            lastBrowserStatus = rendered.status;
            lastBrowserBody = rendered.html;
            return rendered;
          },
        }
      : undefined;

    const ctx: ScraperContext = {
      http: spyHttp,
      ...(spyBrowser ? { browser: spyBrowser } : {}),
    };
    const registry = createDefaultScraperRegistry(ctx);
    const adapter = registry.resolve(url);
    const startedAt = Date.now();

    try {
      const scraped = await adapter.extractProduct(url);
      const durationMs = Date.now() - startedAt;
      const rawMethod = scraped.extractionMeta?.method ?? "none";
      const usedPlaywright = scraped.extractionMeta?.usedPlaywright ?? attemptedPlaywright;
      const httpStatus = scraped.extractionMeta?.httpStatus ?? lastBrowserStatus ?? lastHttpStatus;
      const methodLabel = inferMethodLabel(rawMethod, usedPlaywright);
      const pickupText = formatPickup(scraped.branchPickup);

      const entry: SmokeTestEntryResult = {
        url,
        adapter: adapter.slug,
        adapterName: adapter.displayName,
        status: "ok",
        httpStatus,
        method: methodLabel,
        rawMethod,
        usedPlaywright,
        title: scraped.title,
        listPriceMXN: formatMXN(scraped.listPriceCentavos),
        listPriceCentavos: scraped.listPriceCentavos,
        promoPriceMXN: formatMXN(scraped.promoPriceCentavos),
        promoPriceCentavos: scraped.promoPriceCentavos,
        stockStatus: scraped.stockStatus,
        pickupText,
        durationMs,
        error: null,
      };
      results.push(entry);

      log(`[OK] ${adapter.displayName} (${methodLabel}, HTTP ${httpStatus ?? "N/A"}, ${durationMs}ms)`);
      log(`     URL:    ${url}`);
      log(`     Title:  ${entry.title}`);
      log(
        `     Price:  List ${entry.listPriceMXN}${entry.promoPriceMXN ? ` | Promo ${entry.promoPriceMXN}` : ""}`,
      );
      log(`     Stock:  ${entry.stockStatus}${entry.pickupText ? ` | Pickup: ${entry.pickupText}` : ""}`);
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const message = error instanceof Error ? error.message : String(error);
      const statusFromMsg = message.match(/HTTP\s+(\d{3})/i)?.[1];
      const parsedStatus = statusFromMsg ? Number.parseInt(statusFromMsg, 10) : null;
      const isBlockedErr = error instanceof BlockedResponseError;
      const httpStatus = isBlockedErr
        ? (error.httpStatus ?? lastBrowserStatus ?? parsedStatus ?? lastHttpStatus)
        : (lastBrowserStatus ?? parsedStatus ?? lastHttpStatus);
      const usedPlaywright = isBlockedErr
        ? error.usedPlaywright || attemptedPlaywright
        : attemptedPlaywright;
      const blocked =
        isBlockedErr ||
        isBlockedMessage(message, httpStatus) ||
        isBlockedResponse(httpStatus, lastBrowserBody ?? lastHttpBody ?? "");
      const rawMethod: ExtractionMethod | "none" = usedPlaywright
        ? "playwright_fallback"
        : "none";

      const entry: SmokeTestEntryResult = {
        url,
        adapter: adapter.slug,
        adapterName: adapter.displayName,
        status: blocked ? "blocked" : "error",
        httpStatus,
        method: inferMethodLabel(rawMethod, usedPlaywright),
        rawMethod,
        usedPlaywright,
        title: null,
        listPriceMXN: null,
        listPriceCentavos: null,
        promoPriceMXN: null,
        promoPriceCentavos: null,
        stockStatus: null,
        pickupText: null,
        durationMs,
        error: message,
      };
      results.push(entry);

      log(
        `[${blocked ? "BLOCKED" : "ERROR"}] ${adapter.displayName} (${entry.method}, HTTP ${httpStatus ?? "N/A"}, ${durationMs}ms)`,
      );
      log(`     URL:   ${url}`);
      log(`     Error: ${message}`);
    }
  }

  const summary: SmokeTestSummary = {
    generatedAt: new Date().toISOString(),
    timezone: "America/Mexico_City",
    totals: {
      total: results.length,
      ok: results.filter((r) => r.status === "ok").length,
      blocked: results.filter((r) => r.status === "blocked").length,
      error: results.filter((r) => r.status === "error").length,
    },
    results,
  };

  if (options.writeFile !== false) {
    const outPath = path.resolve(
      process.cwd(),
      options.outPath ?? "./data/live-smoke-summary.json",
    );
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(summary, null, 2), "utf8");
    log(`\nSummary JSON written to: ${outPath}`);
  }

  return summary;
}

function parseCliArgs(argv: ReadonlyArray<string>): {
  urls: string[];
  outPath: string;
  allowPlaywright: boolean;
  showHelp: boolean;
} {
  const urls: string[] = [];
  let outPath = "./data/live-smoke-summary.json";
  let allowPlaywright = true;
  let showHelp = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg) continue;
    if (arg === "--help" || arg === "-h") {
      showHelp = true;
    } else if (arg === "--no-playwright") {
      allowPlaywright = false;
    } else if (arg === "--out" && argv[i + 1]) {
      outPath = argv[i + 1]!;
      i += 1;
    } else if (arg.startsWith("--out=")) {
      outPath = arg.slice("--out=".length);
    } else if (!arg.startsWith("-")) {
      urls.push(arg);
    }
  }

  return { urls, outPath, allowPlaywright, showHelp };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const { urls, outPath, allowPlaywright, showHelp } = parseCliArgs(process.argv.slice(2));
  if (showHelp || urls.length === 0) {
    console.log(
      [
        "MX Price Radar — Live Store Adapter Smoke Test",
        "",
        "Usage:",
        "  bun run src/scripts/liveSmokeTest.ts [--no-playwright] [--out <file.json>] <url1> [url2...]",
        "  node src/scripts/liveSmokeTest.ts [--no-playwright] [--out <file.json>] <url1> [url2...]",
        "",
        "Example:",
        "  bun run src/scripts/liveSmokeTest.ts \\",
        '    "https://www.elektra.mx/consola-playstation-5-slim/p" \\',
        '    "https://www.liverpool.com.mx/tienda/pdp/pantalla-lg-oled-55-c4/1154829301"',
      ].join("\n"),
    );
    process.exit(showHelp ? 0 : 1);
  }

  void runLiveSmokeTest(urls, { outPath, allowPlaywright, writeFile: true }).then((summary) => {
    process.exit(summary.totals.ok > 0 ? 0 : 1);
  });
}
