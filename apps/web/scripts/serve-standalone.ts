import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const entryPath = path.join(__dirname, "standaloneApp.tsx");
const cssPath = path.join(__dirname, "standalone.css");

const buildResult = await Bun.build({
  entrypoints: [entryPath],
  tsconfig: path.join(__dirname, "tsconfig.json"),
  target: "browser",
  format: "esm",
  minify: false,
});

if (!buildResult.success) {
  console.error("Failed to bundle standalone dashboard:", buildResult.logs);
  process.exit(1);
}

const bundleOutput = buildResult.outputs[0];
if (!bundleOutput) {
  console.error("No bundle output generated");
  process.exit(1);
}

const bundledJs = await bundleOutput.text();
const cssText = fs.readFileSync(cssPath, "utf8");

const indexHtml = `<!doctype html>
<html lang="es-MX">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>MX Price Radar — Deal Radar &amp; Historial MXN</title>
    <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='15' fill='%230f172a' stroke='%2310b981' stroke-width='2'/%3E%3Ccircle cx='16' cy='16' r='8' fill='none' stroke='%2310b981' stroke-width='2'/%3E%3Ccircle cx='16' cy='16' r='2.5' fill='%2334d399'/%3E%3C/svg%3E" />
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/app.js"></script>
  </body>
</html>
`;

const port = Number(process.env["WEB_PORT"] ?? 5173);
const apiTarget = (process.env["API_PROXY_TARGET"] ?? "http://127.0.0.1:3001").replace(/\/+$/, "");

Bun.serve({
  port,
  hostname: "0.0.0.0",
  async fetch(req: Request): Promise<Response> {
    const reqUrl = new URL(req.url);
    const pathname = reqUrl.pathname;

    if (pathname.startsWith("/api/") || pathname === "/health") {
      const upstreamUrl = `${apiTarget}${pathname}${reqUrl.search}`;
      const body =
        req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
      const upstreamRes = await fetch(upstreamUrl, {
        method: req.method,
        headers: req.headers,
        ...(body !== undefined ? { body } : {}),
      });
      return new Response(upstreamRes.body, {
        status: upstreamRes.status,
        headers: upstreamRes.headers,
      });
    }

    if (pathname === "/favicon.ico") {
      return new Response(null, { status: 204 });
    }
    if (pathname === "/app.js") {
      return new Response(bundledJs, {
        headers: { "Content-Type": "application/javascript; charset=utf-8" },
      });
    }
    if (pathname === "/styles.css") {
      return new Response(cssText, {
        headers: { "Content-Type": "text/css; charset=utf-8" },
      });
    }

    return new Response(indexHtml, {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  },
});

console.log(`MX Price Radar Web Dashboard listening on http://localhost:${port}`);
