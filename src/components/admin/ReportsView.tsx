"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import {
  AlertCircle,
  Download,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { formatIDR } from "@/lib/money";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { startGlobalLoading } from "@/lib/tab-loading";
import {
  formatClinicDateID,
  getClinicDateParts,
  getClinicDayUtcRange,
  getTimezoneShortLabel,
} from "@/lib/time";
import type { Invoice, PaymentMethod } from "@/lib/types";
import {
  PAYMENT_METHOD_LABELS,
  escapeCsvCell,
  getMonthRangeForDate,
  mapRpcError,
} from "./admin-helpers";

export interface RevenueSummaryCards {
  todayRevenue: number;
  todayPaidCount: number;
  monthRevenue: number;
  monthLabel: string;
  activeBookingsCount: number;
}

interface ReportsViewProps {
  initialSummary: RevenueSummaryCards;
  initialInvoices: Invoice[];
  timezone: string;
  todayIso: string;
  initialError?: string | null;
}

type PeriodMode = "today" | "month" | "custom";

export function ReportsView({
  initialSummary,
  initialInvoices,
  timezone,
  todayIso,
  initialError = null,
}: ReportsViewProps) {
  const tzLabel = getTimezoneShortLabel(timezone);
  const monthBounds = useMemo(() => getMonthRangeForDate(todayIso), [todayIso]);

  const [periodMode, setPeriodMode] = useState<PeriodMode>("month");
  const [startDate, setStartDate] = useState<string>(monthBounds.startDate);
  const [endDate, setEndDate] = useState<string>(monthBounds.endDate);

  const [invoices, setInvoices] = useState<Invoice[]>(initialInvoices);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);

  const fetchRange = useCallback(
    async (fromDate: string, toDate: string) => {
      if (!fromDate || !toDate) return;
      if (fromDate > toDate) {
        setErrorMessage(
          "Tanggal mulai tidak boleh lebih besar daripada tanggal akhir.",
        );
        return;
      }

      setLoading(true);
      setErrorMessage(null);
      const stopLoading = startGlobalLoading("Memuat Laporan Omzet...");
      try {
        const startBound = getClinicDayUtcRange(fromDate, timezone).startIso;
        const endExclusiveBound = getClinicDayUtcRange(
          toDate,
          timezone,
        ).nextDayStartIso;

        const supabase = createSupabaseBrowserClient();
        const { data, error } = await supabase
          .from("invoices")
          .select("*")
          .eq("payment_status", "paid")
          .gte("paid_at", startBound)
          .lt("paid_at", endExclusiveBound)
          .order("paid_at", { ascending: false })
          .limit(1000);

        if (error) throw error;
        setInvoices((data ?? []) as Invoice[]);
      } catch (err) {
        setErrorMessage(mapRpcError(err).message);
      } finally {
        stopLoading();
        setLoading(false);
      }
    },
    [timezone],
  );

  const handleSelectPeriod = (mode: PeriodMode) => {
    setPeriodMode(mode);
    setErrorMessage(null);
    if (mode === "today") {
      setStartDate(todayIso);
      setEndDate(todayIso);
      void fetchRange(todayIso, todayIso);
    } else if (mode === "month") {
      setStartDate(monthBounds.startDate);
      setEndDate(monthBounds.endDate);
      void fetchRange(monthBounds.startDate, monthBounds.endDate);
    }
  };

  const periodStats = useMemo(() => {
    let totalRevenue = 0;
    let totalSubtotal = 0;
    let totalDiscount = 0;
    const byMethod: Record<PaymentMethod, { count: number; total: number }> = {
      tunai: { count: 0, total: 0 },
      qris: { count: 0, total: 0 },
      transfer: { count: 0, total: 0 },
    };

    for (const inv of invoices) {
      totalRevenue += inv.total_amount;
      totalSubtotal += inv.subtotal;
      totalDiscount += inv.discount_amount;
      if (inv.payment_method && byMethod[inv.payment_method]) {
        byMethod[inv.payment_method].count += 1;
        byMethod[inv.payment_method].total += inv.total_amount;
      }
    }

    return {
      totalRevenue,
      totalSubtotal,
      totalDiscount,
      count: invoices.length,
      byMethod,
    };
  }, [invoices]);

  const handleExportCsv = () => {
    if (invoices.length === 0) return;

    const headers = [
      "No Struk",
      `Tanggal Bayar (${tzLabel})`,
      `Jam Bayar (${tzLabel})`,
      "Nama Pasien",
      "No HP",
      "Metode Bayar",
      "Subtotal (Rp)",
      "Diskon (Rp)",
      "Total Bayar All-In (Rp)",
      "Catatan",
    ];

    const rows = invoices.map((inv) => {
      let paidDate = "";
      let paidTime = "";
      if (inv.paid_at) {
        try {
          const parts = getClinicDateParts(inv.paid_at, timezone);
          paidDate = parts.date;
          paidTime = parts.time;
        } catch {
          paidDate = inv.paid_at;
        }
      }

      return [
        inv.invoice_number,
        paidDate,
        paidTime,
        inv.patient_name,
        inv.patient_phone,
        inv.payment_method
          ? PAYMENT_METHOD_LABELS[inv.payment_method]
          : "",
        inv.subtotal,
        inv.discount_amount,
        inv.total_amount,
        inv.notes ?? "",
      ]
        .map(escapeCsvCell)
        .join(",");
    });

    const csvContent = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `laporan-omzet-${startDate}_${endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Page header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
            Laporan Omzet Klinik
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Rekap transaksi berstatus Lunas dihitung berdasarkan zona waktu
            klinik ({timezone} / {tzLabel}) dengan harga all-in.
          </p>
        </div>

        <button
          type="button"
          disabled={invoices.length === 0 || loading}
          onClick={handleExportCsv}
          className="inline-flex min-h-[44px] items-center gap-2 self-start rounded-[4px] bg-[var(--emerald)] px-4 text-sm font-semibold text-white hover:bg-[var(--emerald-hover)] sm:self-auto"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Ekspor CSV ({invoices.length})</span>
        </button>
      </div>

      {/* 4 Real Summary Cards */}
      <section
        aria-label="Ringkasan omzet dan operasional"
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <div className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
            Omzet Hari Ini
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--emerald-deep)]">
            {formatIDR(initialSummary.todayRevenue)}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            {formatClinicDateID(todayIso)} ({tzLabel})
          </p>
        </div>

        <div className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
            Transaksi Lunas Hari Ini
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--ink)]">
            {initialSummary.todayPaidCount}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Struk berstatus Lunas hari ini
          </p>
        </div>

        <div className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
            Omzet Bulan Ini
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--gold-text)]">
            {formatIDR(initialSummary.monthRevenue)}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Periode {initialSummary.monthLabel}
          </p>
        </div>

        <div className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
            Booking Aktif
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[var(--ink)]">
            {initialSummary.activeBookingsCount}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            Menunggu / Dikonfirmasi mulai hari ini
          </p>
        </div>
      </section>

      {/* Period Filter */}
      <section
        aria-label="Filter periode laporan"
        className="flex flex-col gap-3 rounded-[6px] border border-[var(--border)] bg-white p-4 lg:flex-row lg:items-end lg:justify-between"
      >
        <div className="flex flex-wrap gap-2" role="group" aria-label="Preset periode">
          {(
            [
              { key: "today", label: "Hari Ini" },
              { key: "month", label: `Bulan Ini (${initialSummary.monthLabel})` },
              { key: "custom", label: "Rentang Tanggal" },
            ] as const
          ).map((btn) => (
            <button
              key={btn.key}
              type="button"
              aria-pressed={periodMode === btn.key}
              onClick={() => handleSelectPeriod(btn.key)}
              className={`min-h-[44px] rounded-[4px] border px-3.5 text-sm font-semibold transition-colors ${
                periodMode === btn.key
                  ? "border-[var(--emerald)] bg-[var(--emerald)] text-white"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)]"
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label
              htmlFor="report-start-date"
              className="mb-1 block text-xs font-medium text-[var(--ink)]"
            >
              Dari Tanggal
            </label>
            <input
              id="report-start-date"
              type="date"
              value={startDate}
              onChange={(e) => {
                setPeriodMode("custom");
                setStartDate(e.target.value);
              }}
              className="min-h-[44px] rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
            />
          </div>
          <div>
            <label
              htmlFor="report-end-date"
              className="mb-1 block text-xs font-medium text-[var(--ink)]"
            >
              Sampai Tanggal
            </label>
            <input
              id="report-end-date"
              type="date"
              value={endDate}
              onChange={(e) => {
                setPeriodMode("custom");
                setEndDate(e.target.value);
              }}
              className="min-h-[44px] rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
            />
          </div>
          <button
            type="button"
            aria-busy={loading}
            disabled={loading}
            onClick={() => void fetchRange(startDate, endDate)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[var(--emerald)] bg-[var(--brand-tint)] px-4 text-sm font-semibold text-[var(--emerald-deep)] transition-all hover:bg-[var(--emerald)] hover:text-white"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{loading ? "Memuat..." : "Terapkan"}</span>
          </button>
        </div>
      </section>

      {/* Error State (R-27) */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[6px] border border-[#E5B2B2] bg-[var(--error-bg)] p-4 text-sm text-[var(--error)]"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Gagal memuat laporan omzet</p>
            <p className="mt-0.5">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Breakdown per Payment Method */}
      <section
        aria-label="Rincian omzet per metode pembayaran"
        className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--ink)]">
              Rincian Metode Pembayaran ({startDate} s.d. {endDate})
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              Total periode:{" "}
              <strong className="tabular-nums text-[var(--emerald-deep)]">
                {formatIDR(periodStats.totalRevenue)}
              </strong>{" "}
              dari {periodStats.count} transaksi lunas
              {periodStats.totalDiscount > 0
                ? ` (total diskon: ${formatIDR(periodStats.totalDiscount)})`
                : ""}
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {(["tunai", "qris", "transfer"] as const).map((method) => {
            const stat = periodStats.byMethod[method];
            const pct =
              periodStats.totalRevenue > 0
                ? Math.round((stat.total / periodStats.totalRevenue) * 100)
                : 0;

            return (
              <div
                key={method}
                className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-3.5"
              >
                <div className="flex items-center justify-between text-xs font-medium text-[var(--ink-muted)]">
                  <span>{PAYMENT_METHOD_LABELS[method]}</span>
                  <span className="tabular-nums">{pct}%</span>
                </div>
                <p className="mt-1 text-lg font-bold tabular-nums text-[var(--ink)]">
                  {formatIDR(stat.total)}
                </p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {stat.count} transaksi lunas
                </p>
                <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[var(--border)]">
                  <div
                    className="h-full bg-[var(--emerald)]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Paid Invoices Table */}
      <section
        aria-label="Daftar transaksi lunas"
        className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5"
      >
        <h2 className="font-display text-base font-semibold text-[var(--ink)]">
          Daftar Transaksi Lunas ({invoices.length})
        </h2>

        {loading ? (
          <div className="mt-4 rounded-[4px] bg-[var(--surface)] p-8 text-center text-sm text-[var(--ink-muted)]">
            Memuat data transaksi lunas untuk periode {startDate} s.d. {endDate}...
          </div>
        ) : invoices.length === 0 ? (
          <div className="mt-4 rounded-[4px] bg-[var(--surface)] p-8 text-center">
            <p className="font-semibold text-[var(--ink)]">
              Belum ada transaksi Lunas pada periode ini
            </p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Struk akan masuk ke laporan omzet secara otomatis setelah ditandai{" "}
              <strong>Lunas</strong> di halaman kasir.
            </p>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-xs uppercase tracking-wide text-[var(--ink-muted)]">
                  <th className="py-2.5 pr-4 font-semibold">No. Struk</th>
                  <th className="py-2.5 pr-4 font-semibold">
                    Waktu Bayar ({tzLabel})
                  </th>
                  <th className="py-2.5 pr-4 font-semibold">Pasien</th>
                  <th className="py-2.5 pr-4 font-semibold">Metode</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">
                    Subtotal
                  </th>
                  <th className="py-2.5 pr-4 text-right font-semibold">
                    Diskon
                  </th>
                  <th className="py-2.5 pr-4 text-right font-semibold">
                    Total Bayar
                  </th>
                  <th className="py-2.5 text-right font-semibold">Struk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {invoices.map((inv) => {
                  let paidLabel = "-";
                  if (inv.paid_at) {
                    try {
                      const parts = getClinicDateParts(inv.paid_at, timezone);
                      paidLabel = `${parts.date} ${parts.time}`;
                    } catch {
                      paidLabel = inv.paid_at;
                    }
                  }

                  return (
                    <tr key={inv.id} className="hover:bg-[var(--surface)]">
                      <td className="py-3 pr-4 font-mono text-xs font-semibold text-[var(--ink)]">
                        {inv.invoice_number}
                      </td>
                      <td className="py-3 pr-4 tabular-nums text-[var(--ink-muted)]">
                        {paidLabel}
                      </td>
                      <td className="py-3 pr-4 font-medium text-[var(--ink)]">
                        {inv.patient_name}
                      </td>
                      <td className="py-3 pr-4 text-[var(--ink)]">
                        {inv.payment_method
                          ? PAYMENT_METHOD_LABELS[inv.payment_method]
                          : "-"}
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums text-[var(--ink-muted)]">
                        {formatIDR(inv.subtotal)}
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums text-[var(--gold-text)]">
                        {inv.discount_amount > 0
                          ? `-${formatIDR(inv.discount_amount)}`
                          : "-"}
                      </td>
                      <td className="py-3 pr-4 text-right font-semibold tabular-nums text-[var(--emerald-deep)]">
                        {formatIDR(inv.total_amount)}
                      </td>
                      <td className="py-3 text-right">
                        {inv.booking_id ? (
                          <Link
                            href={`/admin/invoices/${inv.booking_id}`}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-[4px] border border-[var(--border-strong)] bg-white px-2.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                          >
                            <span>Buka</span>
                            <ExternalLink
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </Link>
                        ) : (
                          <span className="text-xs text-[var(--ink-muted)]">
                            -
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
