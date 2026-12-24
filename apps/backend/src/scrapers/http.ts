import type {
  BrowserRenderResult,
  BrowserRenderer,
  HttpFetcher,
  HttpResponse,
  ScraperContext,
} from "./types.ts";

export const REALISTIC_BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
  "Accept-Language": "es-MX,es;q=0.9,en-US;q=0.8,en;q=0.7",
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
  "Sec-Ch-Ua": '"Chromium";v="131", "Not_A Brand";v="24", "Google Chrome";v="131"',
  "Sec-Ch-Ua-Mobile": "?0",
  "Sec-Ch-Ua-Platform": '"Windows"',
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-User": "?1",
  "Upgrade-Insecure-Requests": "1",
};

export const JSON_API_HEADERS: Record<string, string> = {
  "User-Agent": REALISTIC_BROWSER_HEADERS["User-Agent"] ?? "Mozilla/5.0",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "es-MX,es;q=0.9",
};

const BLOCK_MARKERS: ReadonlyArray<string> = [
  "errors.edgesuite.net",
  "reference #18.",
  "<title>access denied</title>",
  "access denied",
  "akamai",
  "cf-error",
  "attention required",
  "cf-browser-verification",
  "just a moment...",
  "enable javascript and cookies to continue",
  "px-captcha",
];

export class BlockedResponseError extends Error {
  public readonly httpStatus: number | null;
  public readonly usedPlaywright: boolean;
  public readonly marker: string | null;

  public constructor(
    message: string,
    details: { httpStatus: number | null; usedPlaywright: boolean; marker: string | null },
  ) {
    super(message);
    this.name = "BlockedResponseError";
    this.httpStatus = details.httpStatus;
    this.usedPlaywright = details.usedPlaywright;
    this.marker = details.marker;
  }
}

export class NativeHttpFetcher implements HttpFetcher {
  public async fetch(
    url: string,
    headers: Record<string, string> = REALISTIC_BROWSER_HEADERS,
  ): Promise<HttpResponse> {
    const response = await fetch(url, {
      method: "GET",
      headers,
      redirect: "follow",
    });

    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });

    const body = await response.text();
    return {
      status: response.status,
      url: response.url || url,
      body,
      headers: responseHeaders,
    };
  }
}

export class PlaywrightStealthRenderer implements BrowserRenderer {
  public async renderHtml(
    url: string,
    headers: Record<string, string> = REALISTIC_BROWSER_HEADERS,
  ): Promise<string> {
    const result = await this.renderWithStatus(url, headers);
    return result.html;
  }

  public async renderWithStatus(
    url: string,
    headers: Record<string, string> = REALISTIC_BROWSER_HEADERS,
  ): Promise<BrowserRenderResult> {
    const playwrightModuleName = "playwright";
    const playwright = (await import(playwrightModuleName)) as {
      chromium: {
        launch: (opts: { headless: boolean; args: string[] }) => Promise<{
          newContext: (opts: {
            userAgent: string;
            locale: string;
            timezoneId: string;
            extraHTTPHeaders: Record<string, string>;
            viewport: { width: number; height: number };
          }) => Promise<{
            addInitScript: (script: string) => Promise<void>;
            newPage: () => Promise<{
              goto: (
                targetUrl: string,
                opts: { waitUntil: string; timeout: number },
              ) => Promise<{ status: () => number } | null>;
              content: () => Promise<string>;
            }>;
            close: () => Promise<void>;
          }>;
          close: () => Promise<void>;
        }>;
      };
    };

    const browser = await playwright.chromium.launch({
      headless: true,
      args: [
        "--disable-blink-features=AutomationControlled",
        "--no-sandbox",
        "--disable-setuid-sandbox",
      ],
    });

    try {
      const context = await browser.newContext({
        userAgent: headers["User-Agent"] ?? REALISTIC_BROWSER_HEADERS["User-Agent"] ?? "",
        locale: "es-MX",
        timezoneId: "America/Mexico_City",
        extraHTTPHeaders: headers,
        viewport: { width: 1366, height: 768 },
      });

      await context.addInitScript(
        `Object.defineProperty(navigator, 'webdriver', { get: () => undefined });`,
      );

      const page = await context.newPage();
      const navResponse = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
      const html = await page.content();
      const status = navResponse ? navResponse.status() : null;
      await context.close();
      return { html, status };
    } finally {
      await browser.close();
    }
  }
}

export async function renderViaBrowser(
  browser: BrowserRenderer,
  url: string,
  headers?: Record<string, string>,
): Promise<BrowserRenderResult> {
  if (typeof browser.renderWithStatus === "function") {
    return browser.renderWithStatus(url, headers);
  }
  const html = await browser.renderHtml(url, headers);
  return { html, status: null };
}

export function detectBlockMarker(body: string): string | null {
  const lower = body.toLowerCase();
  for (const marker of BLOCK_MARKERS) {
    if (lower.includes(marker)) {
      return marker;
    }
  }
  return null;
}

export function isBlockedResponse(status: number | null, body: string): boolean {
  if (status === 403 || status === 429 || status === 503) {
    return true;
  }
  return detectBlockMarker(body) !== null;
}

export function createDefaultScraperContext(): ScraperContext {
  return {
    http: new NativeHttpFetcher(),
    browser: new PlaywrightStealthRenderer(),
  };
}
