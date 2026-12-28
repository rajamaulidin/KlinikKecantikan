import type { Metadata } from "next";
import { SettingsManager } from "@/components/admin/SettingsManager";
import { DEFAULT_CLINIC_SETTINGS } from "@/components/admin/admin-helpers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ClinicSettings, ClosedDate } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pengaturan Jadwal",
};

export default async function AdminSettingsPage() {
  const supabase = await createSupabaseServerClient();

  const [settingsRes, closedDatesRes] = await Promise.all([
    supabase
      .from("clinic_settings")
      .select("*")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("closed_dates")
      .select("*")
      .order("closed_date", { ascending: true }),
  ]);

  const settings: ClinicSettings = settingsRes.data
    ? (settingsRes.data as ClinicSettings)
    : DEFAULT_CLINIC_SETTINGS;

  const closedDates = (closedDatesRes.data ?? []) as ClosedDate[];
  const initialError =
    settingsRes.error || closedDatesRes.error
      ? "Gagal memuat pengaturan jadwal klinik. Muat ulang halaman atau coba lagi."
      : null;

  return (
    <SettingsManager
      initialSettings={settings}
      initialClosedDates={closedDates}
      initialError={initialError}
    />
  );
}
