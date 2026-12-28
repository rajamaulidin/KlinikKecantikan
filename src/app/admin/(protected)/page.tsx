import type { Metadata } from "next";
import {
  BookingsRealtimeTable,
  type LinkedInvoiceSummary,
} from "@/components/admin/BookingsRealtimeTable";
import { DEFAULT_CLINIC_SETTINGS } from "@/components/admin/admin-helpers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { BookingWithItems } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Booking Masuk",
};

export default async function AdminBookingsPage() {
  const supabase = await createSupabaseServerClient();

  const [settingsRes, bookingsRes, invoicesRes] = await Promise.all([
    supabase
      .from("clinic_settings")
      .select("timezone")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("bookings")
      .select("*, booking_items(*)")
      .order("booking_date", { ascending: false })
      .order("slot_time", { ascending: true })
      .limit(300),
    supabase
      .from("invoices")
      .select("id, booking_id, invoice_number, payment_status, total_amount")
      .not("booking_id", "is", null)
      .limit(500),
  ]);

  const timezone =
    (settingsRes.data?.timezone as string | undefined) ??
    DEFAULT_CLINIC_SETTINGS.timezone;

  const initialBookings = (bookingsRes.data ?? []) as BookingWithItems[];

  const initialInvoicesByBooking: Record<string, LinkedInvoiceSummary> = {};
  for (const inv of (invoicesRes.data ?? []) as LinkedInvoiceSummary[]) {
    if (inv.booking_id) {
      initialInvoicesByBooking[inv.booking_id] = inv;
    }
  }

  return (
    <BookingsRealtimeTable
      initialBookings={initialBookings}
      initialInvoicesByBooking={initialInvoicesByBooking}
      timezone={timezone}
      initialError={
        bookingsRes.error
          ? "Gagal memuat daftar reservasi. Muat ulang halaman atau periksa koneksi database."
          : null
      }
    />
  );
}
