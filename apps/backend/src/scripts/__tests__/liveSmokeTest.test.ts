import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { HttpFetcher } from "../../scrapers/types.ts";
import { runLiveSmokeTest } from "../liveSmokeTest.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const elektraFixture = fs.readFileSync(
  path.resolve(__dirname, "../../scrapers/__tests__/fixtures/elektra.vtex.json"),
  "utf8",
);

describe("liveSmokeTest", () => {
  it("runs adapters, classifies OK vs BLOCKED, and writes summary JSON", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mx-smoke-test-"));
    const outPath = path.join(tmpDir, "summary.json");

    const elektraUrl = "https://www.elektra.mx/consola-nintendo-switch-oled-1500459122/p";
    const elektraApi =
      "https://www.elektra.mx/api/catalog_system/pub/products/search/consola-nintendo-switch-oled-1500459122/p";
    const liverpoolUrl = "https://www.liverpool.com.mx/tienda/pdp/tv/1154829301";

    const mockHttp: HttpFetcher = {
      async fetch(url: string) {
        if (url === elektraApi) {
          return { status: 200, url, body: elektraFixture, headers: {} };
        }
        if (url === liverpoolUrl) {
          return { status: 403, url, body: "Access Denied - Akamai", headers: {} };
        }
        return { status: 404, url, body: "Not found", headers: {} };
      },
    };

    const logs: string[] = [];
    const summary = await runLiveSmokeTest([elektraUrl, liverpoolUrl], {
      http: mockHttp,
      allowPlaywright: false,
      outPath,
      writeFile: true,
      log: (line) => logs.push(line),
    });

    assert.equal(summary.timezone, "America/Mexico_City");
    assert.equal(summary.totals.total, 2);
    assert.equal(summary.totals.ok, 1);
    assert.equal(summary.totals.blocked, 1);
    assert.equal(summary.totals.error, 0);

    const okResult = summary.results[0]!;
    assert.equal(okResult.status, "ok");
    assert.equal(okResult.method, "VTEX JSON");
    assert.equal(okResult.httpStatus, 200);
    assert.equal(okResult.promoPriceCentavos, 599900);

    const blockedResult = summary.results[1]!;
    assert.equal(blockedResult.status, "blocked");
    assert.equal(blockedResult.httpStatus, 403);

    assert.equal(fs.existsSync(outPath), true);
    const written = JSON.parse(fs.readFileSync(outPath, "utf8")) as { totals: { ok: number } };
    assert.equal(written.totals.ok, 1);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("classifies Akamai errors.edgesuite.net 403 responses as blocked with httpStatus=403 (HTTP & Playwright)", async () => {
    const akamaiHtml = `<!doctype html><html><head><title>Access Denied</title></head><body>
      <h1>Access Denied</h1>
      Reference #18.deadbeef.1766530000.abcdef
      <p>https://errors.edgesuite.net/18.deadbeef.1766530000.abcdef</p>
    </body></html>`;

    const directUrl = "https://www.liverpool.com.mx/tienda/pdp/tv/1154829301";
    const fallbackUrl = "https://www.liverpool.com.mx/tienda/pdp/laptop/1154829302";

    const mockHttp: HttpFetcher = {
      async fetch(url: string) {
        if (url === directUrl) {
          return { status: 403, url, body: akamaiHtml, headers: {} };
        }
        // Initial HTTP 200 shell without __NEXT_DATA__ triggers Playwright fallback
        return { status: 200, url, body: "<html><body>Loading...</body></html>", headers: {} };
      },
    };

    const mockBrowser = {
      async renderHtml() {
        return akamaiHtml;
      },
      async renderWithStatus() {
        return { html: akamaiHtml, status: 403 };
      },
    };

    const summary = await runLiveSmokeTest([directUrl, fallbackUrl], {
      http: mockHttp,
      browser: mockBrowser,
      allowPlaywright: true,
      writeFile: false,
      log: () => {},
    });

    assert.equal(summary.totals.total, 2);
    assert.equal(summary.totals.blocked, 2);
    assert.equal(summary.totals.error, 0);

    const directResult = summary.results[0]!;
    assert.equal(directResult.status, "blocked");
    assert.equal(directResult.httpStatus, 403);
    assert.equal(directResult.usedPlaywright, true);

    const fallbackResult = summary.results[1]!;
    assert.equal(fallbackResult.status, "blocked");
    assert.equal(fallbackResult.httpStatus, 403);
    assert.equal(fallbackResult.usedPlaywright, true);
  });

  it("classifies Palacio de Hierro Cloudflare cf-error / Attention Required 403 as blocked with httpStatus=403", async () => {
    const cfHtml = `<!doctype html><html><head><title>Attention Required! | Cloudflare</title></head><body>
      <div class="cf-error-details">Sorry, you have been blocked</div>
    </body></html>`;

    const directUrl = "https://www.elpalaciodehierro.com/bose-audifonos-44190231.html";
    const fallbackUrl = "https://www.elpalaciodehierro.com/sony-wh1000xm5-44190232.html";

    const mockHttp: HttpFetcher = {
      async fetch(url: string) {
        if (url === directUrl) {
          return { status: 403, url, body: cfHtml, headers: {} };
        }
        // Initial HTTP 200 shell without JSON-LD triggers Playwright fallback
        return { status: 200, url, body: "<html><body>Loading...</body></html>", headers: {} };
      },
    };

    const mockBrowser = {
      async renderHtml() {
        return cfHtml;
      },
      async renderWithStatus() {
        return { html: cfHtml, status: 403 };
      },
    };

    const summary = await runLiveSmokeTest([directUrl, fallbackUrl], {
      http: mockHttp,
      browser: mockBrowser,
      allowPlaywright: true,
      writeFile: false,
      log: () => {},
    });

    assert.equal(summary.totals.total, 2);
    assert.equal(summary.totals.blocked, 2);
    assert.equal(summary.totals.error, 0);

    for (const result of summary.results) {
      assert.equal(result.adapter, "palacio-de-hierro");
      assert.equal(result.status, "blocked");
      assert.equal(result.httpStatus, 403);
      assert.equal(result.usedPlaywright, true);
    }
  });
});
