import type { DiscountType } from "./types";

export interface InvoiceLineInput {
  unitPrice: number;
  qty: number;
}

export interface InvoiceTotals {
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
}

export interface CashChangeResult {
  changeAmount: number | null;
  isInsufficient: boolean;
}

/**
 * Formats integer Rupiah with deterministic dot grouping (e.g. 175000 -> "Rp 175.000").
 */
export function formatIDR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const sign = safe < 0 ? "-" : "";
  const formatted = Math.abs(safe)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}Rp ${formatted}`;
}

/**
 * Calculates all-in invoice subtotal, invoice-level discount, and total amount.
 * Discounts are clamped so totalAmount is never negative and all amounts are integer Rupiah.
 */
export function calculateInvoiceTotals(
  items: InvoiceLineInput[],
  discountType: DiscountType,
  discountValue: number,
): InvoiceTotals {
  const subtotal = items.reduce((sum, item) => {
    const safePrice = Number.isFinite(item.unitPrice)
      ? Math.max(0, Math.round(item.unitPrice))
      : 0;
    const safeQty = Number.isFinite(item.qty)
      ? Math.max(0, Math.round(item.qty))
      : 0;
    return sum + safePrice * safeQty;
  }, 0);

  const safeDiscountValue = Number.isFinite(discountValue)
    ? Math.max(0, discountValue)
    : 0;

  let rawDiscount = 0;
  if (discountType === "amount") {
    rawDiscount = Math.round(safeDiscountValue);
  } else if (discountType === "percent") {
    const clampedPercent = Math.min(100, safeDiscountValue);
    rawDiscount = Math.round((subtotal * clampedPercent) / 100);
  }

  const discountAmount = Math.min(subtotal, Math.max(0, rawDiscount));
  const totalAmount = Math.max(0, subtotal - discountAmount);

  return {
    subtotal,
    discountAmount,
    totalAmount,
  };
}

/**
 * Calculates cash change for `tunai` payments.
 * Returns null changeAmount when cashReceived is omitted or insufficient.
 */
export function calculateCashChange(
  totalAmount: number,
  cashReceived: number | null | undefined,
): CashChangeResult {
  if (
    cashReceived === null ||
    cashReceived === undefined ||
    !Number.isFinite(cashReceived)
  ) {
    return { changeAmount: null, isInsufficient: false };
  }

  const roundedTotal = Number.isFinite(totalAmount)
    ? Math.max(0, Math.round(totalAmount))
    : 0;
  const roundedCash = Math.round(cashReceived);

  if (roundedCash < roundedTotal) {
    return { changeAmount: null, isInsufficient: true };
  }

  return {
    changeAmount: roundedCash - roundedTotal,
    isInsufficient: false,
  };
}
