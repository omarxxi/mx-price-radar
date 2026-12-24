import crypto from "node:crypto";
import { runInSqliteTransaction, type SqliteLikeDb } from "../db/pragmas.ts";
import type { BranchPickupMetadata } from "../scrapers/types.ts";

export interface ComparablePriceState {
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  stockStatus: string;
  sellerName: string | null;
  weeklyCreditCentavos: number | null;
}

export interface DeltaPriceWriteInput {
  id?: string;
  productId: string;
  currency?: string;
  listPriceCentavos: number;
  promoPriceCentavos: number | null;
  promoLabel: string | null;
  stockStatus: string;
  sellerName?: string | null;
  weeklyCreditCentavos?: number | null;
  branchPickup: BranchPickupMetadata | null;
  capturedAt: string;
  checkedAt?: string;
}

export interface DeltaPriceWriteResult {
  written: boolean;
  reason: "initial" | "delta" | "unchanged";
  pricePointId: string;
  checkedAt: string;
}

interface LatestPriceRow {
  id: string;
  list_price_centavos: number;
  promo_price_centavos: number | null;
  stock_status: string;
  seller_name: string | null;
  weekly_credit_centavos: number | null;
}

export function computeFinalPriceCentavos(
  listPriceCentavos: number,
  promoPriceCentavos: number | null,
): number {
  if (promoPriceCentavos !== null && promoPriceCentavos > 0 && promoPriceCentavos < listPriceCentavos) {
    return promoPriceCentavos;
  }
  return listPriceCentavos;
}

function normalizeSellerName(seller: string | null | undefined): string {
  return (seller ?? "").trim().toLowerCase();
}

export function hasPriceSnapshotChanged(
  previous: ComparablePriceState,
  next: ComparablePriceState,
): boolean {
  const prevFinal = computeFinalPriceCentavos(
    previous.listPriceCentavos,
    previous.promoPriceCentavos,
  );
  const nextFinal = computeFinalPriceCentavos(next.listPriceCentavos, next.promoPriceCentavos);
  if (prevFinal !== nextFinal) return true;
  if (previous.listPriceCentavos !== next.listPriceCentavos) return true;
  if (previous.promoPriceCentavos !== next.promoPriceCentavos) return true;

  const prevInStock = previous.stockStatus !== "out_of_stock";
  const nextInStock = next.stockStatus !== "out_of_stock";
  if (prevInStock !== nextInStock) return true;
  if (previous.stockStatus !== next.stockStatus) return true;

  if (normalizeSellerName(previous.sellerName) !== normalizeSellerName(next.sellerName)) {
    return true;
  }
  if ((previous.weeklyCreditCentavos ?? null) !== (next.weeklyCreditCentavos ?? null)) {
    return true;
  }

  return false;
}

/**
 * Delta-only SQLite price history writer.
 * Executes inside an immediate transaction to keep price_history and product
 * timestamps consistent under WAL mode.
 */
export function writeDeltaPriceSnapshotSqlite(
  db: SqliteLikeDb,
  input: DeltaPriceWriteInput,
): DeltaPriceWriteResult {
  const checkedAt = input.checkedAt ?? new Date().toISOString();
  const sellerName = input.sellerName ?? null;
  const weeklyCreditCentavos = input.weeklyCreditCentavos ?? null;

  return runInSqliteTransaction(db, () => {
    const latest = db
      .prepare(
        `SELECT id, list_price_centavos, promo_price_centavos, stock_status, seller_name, weekly_credit_centavos
         FROM price_history
         WHERE product_id = ?
         ORDER BY captured_at DESC, rowid DESC
         LIMIT 1`,
      )
      .get(input.productId) as LatestPriceRow | undefined | null;

    if (latest) {
      const changed = hasPriceSnapshotChanged(
        {
          listPriceCentavos: latest.list_price_centavos,
          promoPriceCentavos: latest.promo_price_centavos,
          stockStatus: latest.stock_status,
          sellerName: latest.seller_name ?? null,
          weeklyCreditCentavos: latest.weekly_credit_centavos ?? null,
        },
        {
          listPriceCentavos: input.listPriceCentavos,
          promoPriceCentavos: input.promoPriceCentavos,
          stockStatus: input.stockStatus,
          sellerName,
          weeklyCreditCentavos,
        },
      );

      if (!changed) {
        db.prepare(
          `UPDATE products
           SET last_checked_at = ?, last_seen_unchanged_at = ?, updated_at = ?
           WHERE id = ?`,
        ).run(checkedAt, checkedAt, checkedAt, input.productId);

        return {
          written: false,
          reason: "unchanged",
          pricePointId: latest.id,
          checkedAt,
        };
      }
    }

    const pricePointId = input.id ?? crypto.randomUUID();
    db.prepare(
      `INSERT INTO price_history
        (id, product_id, currency, list_price_centavos, promo_price_centavos, promo_label, stock_status, seller_name, weekly_credit_centavos, branch_pickup_json, captured_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      pricePointId,
      input.productId,
      input.currency ?? "MXN",
      input.listPriceCentavos,
      input.promoPriceCentavos,
      input.promoLabel,
      input.stockStatus,
      sellerName,
      weeklyCreditCentavos,
      input.branchPickup ? JSON.stringify(input.branchPickup) : null,
      input.capturedAt,
    );

    db.prepare(
      `UPDATE products
       SET last_checked_at = ?, last_price_change_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(checkedAt, checkedAt, checkedAt, input.productId);

    return {
      written: true,
      reason: latest ? "delta" : "initial",
      pricePointId,
      checkedAt,
    };
  });
}
