import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const publicDir = path.join(rootDir, "public");
const publicIconsDir = path.join(publicDir, "icons");
const distDir = path.join(rootDir, "dist");
const distIconsDir = path.join(distDir, "icons");

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createRadarIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const center = (size - 1) / 2;
  const maxR = size / 2;

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x += 1) {
      const dx = x - center;
      const dy = y - center;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const px = rowStart + 1 + x * 4;

      // Dark slate circle badge with emerald radar rings
      if (dist > maxR - 0.3) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
      } else {
        const outerRing = Math.abs(dist - maxR * 0.72) <= Math.max(0.8, size * 0.06);
        const innerRing = Math.abs(dist - maxR * 0.4) <= Math.max(0.7, size * 0.05);
        const centerDot = dist <= Math.max(1.1, size * 0.12);
        const sweep = dx >= 0 && dy <= 0 && Math.abs(dx + dy) <= Math.max(0.9, size * 0.08) && dist <= maxR * 0.75;

        if (outerRing || innerRing || centerDot || sweep) {
          // Emerald #10b981 / bright #34d399
          raw[px] = centerDot ? 52 : 16;
          raw[px + 1] = centerDot ? 211 : 185;
          raw[px + 2] = centerDot ? 153 : 129;
          raw[px + 3] = 255;
        } else {
          // Slate #0f172a
          raw[px] = 15;
          raw[px + 1] = 23;
          raw[px + 2] = 42;
          raw[px + 3] = 255;
        }
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw);

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function runBunBuild(args) {
  const result = spawnSync("bun", ["build", ...args], {
    cwd: rootDir,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

// 1. Clean and prepare output directories
fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distIconsDir, { recursive: true });
fs.mkdirSync(publicIconsDir, { recursive: true });

// 2. Generate valid PNG icons (16, 48, 128)
for (const size of [16, 48, 128]) {
  const pngBuffer = createRadarIconPng(size);
  fs.writeFileSync(path.join(publicIconsDir, `icon-${size}.png`), pngBuffer);
  fs.writeFileSync(path.join(distIconsDir, `icon-${size}.png`), pngBuffer);
}

// 3. Copy MV3 manifest and external CSP-clean popup CSS
fs.copyFileSync(path.join(publicDir, "manifest.json"), path.join(distDir, "manifest.json"));
fs.copyFileSync(path.join(rootDir, "src/popup/popup.css"), path.join(distDir, "popup.css"));

// 4. Write CSP-clean dist/popup.html (zero inline script / style attributes)
const distPopupHtml = `<!doctype html>
<html lang="es-MX">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>MX Price Radar</title>
    <link rel="stylesheet" href="./popup.css" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./popup.js"></script>
  </body>
</html>
`;
fs.writeFileSync(path.join(distDir, "popup.html"), distPopupHtml, "utf8");

// 5. Bundle entrypoints with Bun (content.js MUST be IIFE for MV3 classic content script)
runBunBuild([
  "src/content/injector.tsx",
  "--target=browser",
  "--format=iife",
  "--minify",
  "--outfile=dist/content.js",
]);

runBunBuild([
  "src/background/sw.ts",
  "--target=browser",
  "--format=esm",
  "--minify",
  "--outfile=dist/sw.js",
]);

runBunBuild([
  "src/popup/main.tsx",
  "--target=browser",
  "--format=esm",
  "--minify",
  "--outfile=dist/popup.js",
]);

console.log("Built MX Price Radar MV3 extension into apps/extension/dist");
