import type { Metadata } from "next";
import {
  ReportsView,
  type RevenueSummaryCards,
} from "@/components/admin/ReportsView";
import {
  DEFAULT_CLINIC_SETTINGS,
  getMonthRangeForDate,
} from "@/components/admin/admin-helpers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getClinicDateParts,
  getClinicDayUtcRange,
  getClinicNow,
} from "@/lib/time";
import type { Invoice } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Laporan Omzet",
};

export default async function AdminReportsPage() {
  const supabase = await createSupabaseServerClient();

  const { data: settingsData } = await supabase
    .from("clinic_settings")
    .select("timezone")
    .order("id", { ascending: true })
    .limit(1)
    .maybeSingle();

  const timezone =
    (settingsData?.timezone as string | undefined) ??
    DEFAULT_CLINIC_SETTINGS.timezone;

  const todayIso = getClinicNow(timezone).date;
  const monthBounds = getMonthRangeForDate(todayIso);

  const monthStartUtc = getClinicDayUtcRange(
    monthBounds.startDate,
    timezone,
  ).startIso;
  const monthEndExclusiveUtc = getClinicDayUtcRange(
    monthBounds.endDate,
    timezone,
  ).nextDayStartIso;

  const [monthInvoicesRes, activeBookingsRes] = await Promise.all([
    supabase
      .from("invoices")
      .select("*")
      .eq("payment_status", "paid")
      .gte("paid_at", monthStartUtc)
      .lt("paid_at", monthEndExclusiveUtc)
      .order("paid_at", { ascending: false })
      .limit(1000),
    supabase
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .in("status", ["pending", "confirmed"])
      .gte("booking_date", todayIso),
  ]);

  const monthInvoices = (monthInvoicesRes.data ?? []) as Invoice[];

  let todayRevenue = 0;
  let todayPaidCount = 0;
  let monthRevenue = 0;

  for (const inv of monthInvoices) {
    monthRevenue += inv.total_amount;
    if (inv.paid_at) {
      try {
        const localDate = getClinicDateParts(inv.paid_at, timezone).date;
        if (localDate === todayIso) {
          todayRevenue += inv.total_amount;
          todayPaidCount += 1;
        }
      } catch {
        // Skip malformed timestamp gracefully
      }
    }
  }

  const summary: RevenueSummaryCards = {
    todayRevenue,
    todayPaidCount,
    monthRevenue,
    monthLabel: monthBounds.label,
    activeBookingsCount: activeBookingsRes.count ?? 0,
  };

  return (
    <ReportsView
      initialSummary={summary}
      initialInvoices={monthInvoices}
      timezone={timezone}
      todayIso={todayIso}
      initialError={
        monthInvoicesRes.error
          ? "Gagal memuat laporan transaksi. Muat ulang halaman atau coba lagi."
          : null
      }
    />
  );
}
