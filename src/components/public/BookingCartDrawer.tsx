"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import type { Service } from "@/lib/types";
import { formatIDR } from "@/lib/money";
import { calculateSlotSpan } from "@/lib/time";
import { formatServicePrice } from "./public-format";

export interface SelectedServiceEntry {
  service: Service;
  qty: number;
}

interface BookingCartDrawerProps {
  entries: SelectedServiceEntry[];
  slotIntervalMinutes: number;
  onChangeQty: (serviceId: string, nextQty: number) => void;
  onRemove: (serviceId: string) => void;
  tone?: "light" | "dark";
}

export function computeCartSummary(
  entries: SelectedServiceEntry[],
  slotIntervalMinutes: number,
) {
  let totalCount = 0;
  let totalDurationMinutes = 0;
  let estimatedTotal = 0;
  let hasStartingPrice = false;
  let hasUnpricedItem = false;

  for (const entry of entries) {
    totalCount += entry.qty;
    totalDurationMinutes += entry.service.duration_minutes * entry.qty;
    if (entry.service.price > 0) {
      estimatedTotal += entry.service.price * entry.qty;
    } else {
      hasUnpricedItem = true;
    }
    if (entry.service.is_starting_price) {
      hasStartingPrice = true;
    }
  }

  const slotSpan =
    totalDurationMinutes > 0
      ? calculateSlotSpan(totalDurationMinutes, slotIntervalMinutes)
      : 0;

  let estimatedCostLabel = "[HARGA RESMI KLINIK]";
  if (estimatedTotal > 0) {
    estimatedCostLabel =
      hasStartingPrice || hasUnpricedItem
        ? `Mulai dari ${formatIDR(estimatedTotal)}`
        : formatIDR(estimatedTotal);
  }

  return {
    totalCount,
    totalDurationMinutes,
    slotSpan,
    estimatedTotal,
    hasStartingPrice,
    hasUnpricedItem,
    estimatedCostLabel,
  };
}

export function BookingCartDrawer({
  entries,
  slotIntervalMinutes,
  onChangeQty,
  onRemove,
  tone = "light",
}: BookingCartDrawerProps) {
  const summary = computeCartSummary(entries, slotIntervalMinutes);
  const isDark = tone === "dark";

  if (entries.length === 0) {
    return (
      <div
        className={
          isDark
            ? "rounded-lg border border-dashed border-white/30 bg-white/5 p-4 text-sm text-on-dark-muted"
            : "rounded-lg border border-dashed border-border-strong bg-white p-5 text-sm text-ink-muted"
        }
      >
        Belum ada perawatan dipilih. Pilih minimal 1 layanan untuk melihat
        estimasi durasi, jumlah slot terkunci, dan jadwal tersedia.
      </div>
    );
  }

  return (
    <div
      className={
        isDark
          ? "rounded-lg border border-white/20 bg-white/10 p-4 text-white"
          : "rounded-lg border border-border bg-white p-5 text-ink"
      }
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3
          className={
            isDark
              ? "font-display text-lg font-medium text-white"
              : "font-display text-lg font-semibold text-emerald-deep"
          }
        >
          Ringkasan Pilihan ({summary.totalCount} layanan)
        </h3>
        <span
          className={
            isDark
              ? "text-xs font-semibold text-gold-on-dark"
              : "text-xs font-semibold text-gold-text"
          }
        >
          {summary.totalDurationMinutes} menit ({summary.slotSpan} slot berurutan)
        </span>
      </div>

      <ul className="divide-y divide-current/15">
        {entries.map(({ service, qty }) => (
          <li
            key={service.id}
            className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
          >
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold">{service.name}</div>
              <div
                className={
                  isDark
                    ? "mt-0.5 text-xs text-on-dark-muted"
                    : "mt-0.5 text-xs text-ink-muted"
                }
              >
                {service.duration_minutes * qty} menit ·{" "}
                {formatServicePrice(
                  service.price * qty,
                  service.is_starting_price,
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={`Kurangi jumlah ${service.name}`}
                onClick={() =>
                  qty > 1 ? onChangeQty(service.id, qty - 1) : onRemove(service.id)
                }
                className={
                  isDark
                    ? "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-white/30 bg-white/10 text-white hover:bg-white/20"
                    : "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-border-strong bg-white text-ink hover:bg-surface-alt"
                }
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="min-w-[24px] text-center text-sm font-semibold">
                {qty}
              </span>
              <button
                type="button"
                aria-label={`Tambah jumlah ${service.name}`}
                disabled={qty >= 10}
                onClick={() => onChangeQty(service.id, Math.min(10, qty + 1))}
                className={
                  isDark
                    ? "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-white/30 bg-white/10 text-white hover:bg-white/20"
                    : "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-border-strong bg-white text-ink hover:bg-surface-alt"
                }
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={`Hapus ${service.name} dari pilihan`}
                onClick={() => onRemove(service.id)}
                className={
                  isDark
                    ? "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-white/30 bg-transparent text-on-dark-muted hover:bg-white/15 hover:text-white"
                    : "inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-border text-ink-muted hover:border-danger hover:bg-danger-bg hover:text-danger"
                }
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </li>
        ))}
      </ul>

      <div
        className={
          isDark
            ? "mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/20 pt-3 text-sm"
            : "mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm"
        }
      >
        <span className={isDark ? "text-on-dark-muted" : "text-ink-muted"}>
          Estimasi biaya awal (bayar di klinik)
        </span>
        <strong
          className={
            isDark
              ? "text-base font-semibold text-gold-on-dark"
              : "text-base font-semibold text-emerald-deep"
          }
        >
          {summary.estimatedCostLabel}
        </strong>
      </div>
    </div>
  );
}
