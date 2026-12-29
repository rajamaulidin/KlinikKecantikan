"use client";

import Image from "next/image";
import { useState } from "react";
import { Info, MessageCircle, Printer } from "lucide-react";
import { clinicConfig } from "@/config/clinic";
import { formatIDR } from "@/lib/money";
import { getClinicDateParts, getTimezoneShortLabel } from "@/lib/time";
import type {
  DiscountType,
  InvoiceItemSourceType,
  PaymentMethod,
  PaymentStatus,
  ReceiptWidth,
} from "@/lib/types";
import { buildReceiptWhatsAppUrl } from "@/lib/whatsapp";
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_META } from "./admin-helpers";

export interface ReceiptDisplayItem {
  id: string;
  source_type: InvoiceItemSourceType;
  source_id: string | null;
  item_name: string;
  unit_price: number;
  qty: number;
  line_total: number;
  packageRemainingNote?: string;
}

interface ThermalReceiptProps {
  invoiceNumber: string;
  bookingCode?: string | null;
  patientName: string;
  patientPhone: string;
  paymentStatus: PaymentStatus;
  paidAt: string | null;
  createdAt: string;
  timezone: string;
  items: ReceiptDisplayItem[];
  subtotal: number;
  discountType: DiscountType;
  discountValue: number;
  discountAmount: number;
  totalAmount: number;
  paymentMethod: PaymentMethod | null;
  cashReceived: number | null;
  changeAmount: number | null;
  notes: string | null;
  defaultWidth: ReceiptWidth;
  hasUnsavedChanges?: boolean;
}

export function ThermalReceipt({
  invoiceNumber,
  bookingCode,
  patientName,
  patientPhone,
  paymentStatus,
  paidAt,
  createdAt,
  timezone,
  items,
  subtotal,
  discountType,
  discountValue,
  discountAmount,
  totalAmount,
  paymentMethod,
  cashReceived,
  changeAmount,
  notes,
  defaultWidth,
  hasUnsavedChanges = false,
}: ThermalReceiptProps) {
  const [width, setWidth] = useState<ReceiptWidth>(defaultWidth);
  const tzLabel = getTimezoneShortLabel(timezone);
  const displayTimestamp = paidAt || createdAt;

  let formattedTimestamp = "-";
  try {
    const parts = getClinicDateParts(displayTimestamp, timezone);
    formattedTimestamp = `${parts.date} ${parts.time} ${tzLabel}`;
  } catch {
    formattedTimestamp = displayTimestamp;
  }

  const paymentMethodLabel = paymentMethod
    ? PAYMENT_METHOD_LABELS[paymentMethod]
    : "Belum dipilih";
  const statusLabel = PAYMENT_STATUS_META[paymentStatus].label;

  let waReceiptUrl: string | null = null;
  try {
    waReceiptUrl = buildReceiptWhatsAppUrl({
      clinicName: clinicConfig.name,
      clinicAddress: clinicConfig.shortAddress,
      patientPhone,
      patientName,
      invoiceNumber,
      paidAt: formattedTimestamp,
      items: items.map((item) => ({
        name: item.item_name,
        qty: item.qty,
        lineTotal: item.line_total,
        note: item.packageRemainingNote,
      })),
      subtotal,
      discountAmount,
      totalAmount,
      paymentMethod: paymentMethodLabel,
      paymentStatusLabel: statusLabel,
      cashReceived: paymentMethod === "tunai" ? cashReceived : null,
      changeAmount: paymentMethod === "tunai" ? changeAmount : null,
      footer: clinicConfig.receiptFooter,
    });
  } catch {
    waReceiptUrl = null;
  }

  return (
    <section
      aria-label="Pratinjau dan Cetak Struk Thermal"
      className="space-y-4 print:m-0 print:space-y-0 print:p-0"
    >
      {/* Controls bar - hidden during print */}
      <div className="no-print space-y-3 rounded-[6px] border border-[var(--border)] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--ink)]">
              Pratinjau Struk Thermal
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Format kasir ringkas siap cetak 58mm / 80mm atau kirim via WA.
            </p>
          </div>

          <div
            className="inline-flex rounded-[4px] border border-[var(--border-strong)] bg-[var(--surface)] p-0.5"
            role="group"
            aria-label="Pilih lebar kertas thermal"
          >
            {([58, 80] as const).map((size) => {
              const active = width === size;
              return (
                <button
                  key={size}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setWidth(size)}
                  className={`min-h-[40px] rounded-[3px] px-3 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-[var(--emerald)] text-white"
                      : "text-[var(--ink)] hover:bg-white"
                  }`}
                >
                  {size}mm
                </button>
              );
            })}
          </div>
        </div>

        {hasUnsavedChanges && (
          <p className="rounded-[4px] border border-[#D9B675] bg-[#FEF7E6] px-3 py-2 text-xs text-[var(--gold-text)]">
            Ada perubahan yang belum disimpan. Simpan draf atau tandai Lunas
            sebelum mencetak struk final.
          </p>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[4px] bg-[var(--emerald)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--emerald-hover)]"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Cetak Struk ({width}mm)</span>
          </button>

          {waReceiptUrl ? (
            <a
              href={waReceiptUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[4px] border border-[var(--emerald)] bg-white px-4 py-2.5 text-sm font-semibold text-[var(--emerald-deep)] hover:bg-[var(--brand-tint)]"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>Kirim Struk via WA</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink-muted)]"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>Nomor WA Tidak Valid</span>
            </button>
          )}
        </div>

        <div className="flex items-start gap-2 rounded-[4px] bg-[var(--surface)] p-2.5 text-xs text-[var(--ink-muted)]">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--emerald)]" aria-hidden="true" />
          <span>
            Tips cetak thermal: pada jendela cetak browser, nonaktifkan opsi{" "}
            <strong>Headers and footers</strong> dan atur{" "}
            <strong>Margins: None</strong> agar hasil pas di kertas {width}mm.
            Jika printer sedang bermasalah, gunakan tombol{" "}
            <strong>Kirim Struk via WA</strong>.
          </span>
        </div>
      </div>

      {/* Actual thermal receipt surface (centered in preview, flush at 0,0 in @media print) */}
      <div className="flex justify-center overflow-x-auto rounded-[6px] border border-[var(--border)] bg-[var(--surface-alt)] p-4 print:block print:overflow-visible print:rounded-none print:border-0 print:bg-white print:p-0">
        <div
          className={`${
            width === 58 ? "thermal-print-58" : "thermal-print-80"
          } rounded-[2px] border border-[var(--border)] p-3 shadow-sm print:rounded-none print:border-0 print:shadow-none`}
        >
          {/* Clinic Header */}
          <div className="text-center">
            <div className="mb-1.5 flex justify-center">
              <Image
                src={clinicConfig.logoPath}
                alt={clinicConfig.name}
                width={38}
                height={38}
                priority
                unoptimized
                className="h-9 w-9 object-contain"
              />
            </div>
            <p className="font-bold uppercase tracking-tight text-black">
              {clinicConfig.shortName}
            </p>
            <p className="text-[10px] leading-snug text-black">
              {clinicConfig.subtitle}
            </p>
            <p className="mt-0.5 text-[10px] leading-snug text-black">
              {clinicConfig.shortAddress}
            </p>
            <p className="text-[10px] text-black">
              WA: {clinicConfig.whatsappDisplay}
            </p>
          </div>

          <hr className="my-2 border-0 border-t border-dashed border-black" />

          {/* Metadata */}
          <div className="space-y-0.5 text-[10px] leading-tight text-black">
            <div className="flex justify-between gap-2">
              <span>No. Struk</span>
              <span className="font-semibold tabular-nums">{invoiceNumber}</span>
            </div>
            {bookingCode && (
              <div className="flex justify-between gap-2">
                <span>Booking</span>
                <span className="tabular-nums">{bookingCode}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span>Waktu</span>
              <span className="text-right tabular-nums">
                {formattedTimestamp}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Pasien</span>
              <span className="text-right font-semibold">{patientName}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Status</span>
              <span className="font-bold uppercase">{statusLabel}</span>
            </div>
          </div>

          <hr className="my-2 border-0 border-t border-dashed border-black" />

          {/* Items */}
          <div className="space-y-1.5 text-black">
            {items.length === 0 ? (
              <p className="py-1 text-center text-[10px]">Belum ada item</p>
            ) : (
              items.map((item) => (
                <div key={item.id} className="leading-tight">
                  <p className="font-semibold break-words">{item.item_name}</p>
                  {item.source_type === "package_redemption" ? (
                    <div className="flex justify-between gap-2 text-[10px]">
                      <span>
                        {item.packageRemainingNote || "Pakai Kuota Paket"}
                      </span>
                      <span className="shrink-0 tabular-nums">Rp 0</span>
                    </div>
                  ) : (
                    <div className="flex justify-between gap-2 text-[10px]">
                      <span className="tabular-nums">
                        {item.qty} x {formatIDR(item.unit_price)}
                      </span>
                      <span className="shrink-0 font-medium tabular-nums">
                        {formatIDR(item.line_total)}
                      </span>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <hr className="my-2 border-0 border-t border-dashed border-black" />

          {/* Totals (all-in) */}
          <div className="space-y-0.5 text-[11px] text-black">
            <div className="flex justify-between gap-2">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatIDR(subtotal)}</span>
            </div>

            {discountAmount > 0 && (
              <div className="flex justify-between gap-2">
                <span>
                  Diskon
                  {discountType === "percent" ? ` (${discountValue}%)` : ""}
                </span>
                <span className="tabular-nums">
                  -{formatIDR(discountAmount)}
                </span>
              </div>
            )}

            <div className="flex justify-between gap-2 border-t border-dashed border-black pt-1 text-xs font-bold">
              <span>TOTAL</span>
              <span className="tabular-nums">{formatIDR(totalAmount)}</span>
            </div>

            <div className="flex justify-between gap-2 pt-0.5 text-[10px]">
              <span>Metode</span>
              <span>{paymentMethodLabel}</span>
            </div>

            {paymentMethod === "tunai" && cashReceived !== null && (
              <>
                <div className="flex justify-between gap-2 text-[10px]">
                  <span>Uang Bayar</span>
                  <span className="tabular-nums">
                    {formatIDR(cashReceived)}
                  </span>
                </div>
                {changeAmount !== null && (
                  <div className="flex justify-between gap-2 text-[10px] font-semibold">
                    <span>Kembalian</span>
                    <span className="tabular-nums">
                      {formatIDR(changeAmount)}
                    </span>
                  </div>
                )}
              </>
            )}
          </div>

          {notes && notes.trim().length > 0 && (
            <>
              <hr className="my-2 border-0 border-t border-dashed border-black" />
              <p className="text-[10px] leading-snug text-black">
                Catatan: {notes.trim()}
              </p>
            </>
          )}

          <hr className="my-2 border-0 border-t border-dashed border-black" />

          <p className="text-center text-[10px] leading-snug text-black">
            {clinicConfig.receiptFooter}
          </p>
        </div>
      </div>
    </section>
  );
}
