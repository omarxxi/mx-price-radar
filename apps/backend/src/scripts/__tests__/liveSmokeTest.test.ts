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
});
