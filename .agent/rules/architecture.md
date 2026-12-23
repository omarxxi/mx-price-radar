# Architecture & Engineering Rules — mx-price-radar

These rules are mandatory for all packages, apps, adapters, and contributors working inside `mx-price-radar`.

## 1. Strict TypeScript Across All Packages

- Every package and app MUST extend the root `tsconfig.base.json` with `"strict": true`, `"noUncheckedIndexedAccess": true`, `"exactOptionalPropertyTypes": true`, `"noImplicitOverride": true`, and `"noFallthroughCasesInSwitch": true`.
- Do NOT use `any`. Use `unknown` with runtime validation via Zod schemas from `@mx-price-radar/shared`.
- All cross-boundary data (HTTP request/response payloads, store adapter outputs, cron job payloads, extension messages) MUST be validated with shared Zod schemas.
- Shared domain types (`Product`, `PricePoint`, `AlertRule`, `DealEvent`, `StoreSlug`, `StoreAdapter`) live exclusively in `packages/shared` and MUST NOT be duplicated in `apps/*`.

## 2. Modular Store Adapter Pattern

- Core services (scheduler, price history ingestion, anomaly detector, alert engine, REST API, UI) MUST NEVER contain store-specific parsing, selectors, URL heuristics, or API logic.
- Every Mexican retailer (e.g., `amazon-mx`, `mercadolibre-mx`, `liverpool`, `elektra`, `coppel`, `walmart-mx`, `cyberpuerta`, `ddtech`, `sanborns`, `sears-mx`) MUST be implemented as an isolated adapter conforming to the `StoreAdapter` interface from `@mx-price-radar/shared`.
- Adapters are registered via the central `StoreAdapterRegistry` in `apps/backend/src/adapters/registry.ts`. Adding a new store requires only:
  1. Adding the slug to `StoreSlugSchema` in `packages/shared`.
  2. Creating a new adapter module under `apps/backend/src/adapters/stores/<store-slug>.ts`.
  3. Registering the adapter instance in `apps/backend/src/adapters/registry.ts`.
- Core tracking, storage, anomaly detection, and notification pipelines MUST remain untouched when adding or modifying a store.

## 3. Monetary Representation, Pricing & Availability Semantics

- **Centavos Only**: All monetary values MUST be stored, transmitted, and calculated as **integers in centavos** (`1 MXN = 100 centavos`, e.g., `$12,499.50 MXN` → `1249950`). Never store or compute prices as floating-point pesos.
- **Currency**: Currency is explicitly tracked as `"MXN"` (`CurrencySchema`).
- **Dual Price Tracking**: Every `PricePoint` MUST track:
  - `listPriceCentavos`: The regular/standard list or cash price in centavos.
  - `promoPriceCentavos`: Nullable promotional, bank/store card, or financing-exclusive price in centavos (e.g., Tarjeta Liverpool, Crédito Elektra, MSI/bank promo), paired with optional `promoLabel` (e.g., `"Tarjeta Liverpool"`, `"Crédito Elektra"`, `"Cupón ML"`).
  - Effective price calculations MUST consider both list price and promo/card price explicitly rather than overwriting list price with card-only promos.
- **Stock & Branch Pickup Availability**:
  - Every `PricePoint` MUST record `stockStatus` (`in_stock` | `low_stock` | `out_of_stock` | `preorder` | `unknown`).
  - When a retailer exposes store/branch pickup (e.g., Click & Collect Liverpool, Recoge en tienda Elektra/Walmart/Coppel), capture structured `branchPickup` metadata (`available`, `branchName`, `branchId`, `city`, `state`, `estimatedPickup`) without breaking adapters for online-only stores.
