import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { InvoiceEditor } from "@/components/admin/InvoiceEditor";
import {
  DEFAULT_CLINIC_SETTINGS,
  UUID_REGEX,
  mapRpcError,
} from "@/components/admin/admin-helpers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AddonProduct,
  Booking,
  EnsureInvoiceRpcResult,
  Invoice,
  InvoiceItem,
  PackageTemplate,
  PatientPackage,
  ReceiptWidth,
  Service,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Kasir & Struk",
};

interface AdminInvoicePageProps {
  params: Promise<{ bookingId: string }>;
}

export default async function AdminInvoicePage({
  params,
}: AdminInvoicePageProps) {
  const { bookingId } = await params;

  if (!UUID_REGEX.test(bookingId)) {
    return (
      <div className="mx-auto max-w-2xl rounded-[6px] border border-[var(--border)] bg-white p-6">
        <h1 className="font-display text-xl font-semibold text-[var(--ink)]">
          ID Reservasi Tidak Valid
        </h1>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          Tautan struk yang Anda buka tidak mengarah ke reservasi yang valid.
        </p>
        <Link
          href="/admin"
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--emerald)] px-4 text-sm font-semibold text-white"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali ke Booking Masuk</span>
        </Link>
      </div>
    );
  }

  const supabase = await createSupabaseServerClient();

  const { data: ensured, error: ensureError } = await supabase.rpc(
    "ensure_invoice_for_booking",
    {
      p_booking_id: bookingId,
    },
  );

  if (ensureError || !ensured) {
    const mapped = mapRpcError(ensureError);
    return (
      <div className="mx-auto max-w-2xl rounded-[6px] border border-[#E5B2B2] bg-[var(--error-bg)] p-6 text-[var(--error)]">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <h1 className="font-display text-xl font-semibold">
              Gagal Membuka Struk
            </h1>
            <p className="mt-1 text-sm">{mapped.message}</p>
            <Link
              href="/admin"
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--error)] px-4 text-sm font-semibold text-white"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Kembali ke Booking Masuk</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const ensuredResult = ensured as EnsureInvoiceRpcResult;

  const [
    invoiceRes,
    itemsRes,
    bookingRes,
    servicesRes,
    addonsRes,
    templatesRes,
    settingsRes,
  ] = await Promise.all([
    supabase
      .from("invoices")
      .select("*")
      .eq("id", ensuredResult.invoice_id)
      .single(),
    supabase
      .from("invoice_items")
      .select("*")
      .eq("invoice_id", ensuredResult.invoice_id)
      .order("sort_order", { ascending: true }),
    supabase.from("bookings").select("*").eq("id", bookingId).maybeSingle(),
    supabase
      .from("services")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("addon_products")
      .select("*")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("package_templates")
      .select("*")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("clinic_settings")
      .select("timezone, default_receipt_width")
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  if (invoiceRes.error || !invoiceRes.data) {
    return (
      <div className="mx-auto max-w-2xl rounded-[6px] border border-[#E5B2B2] bg-[var(--error-bg)] p-6 text-[var(--error)]">
        <h1 className="font-display text-xl font-semibold">
          Data Struk Tidak Ditemukan
        </h1>
        <p className="mt-1 text-sm">
          Gagal memuat detail struk. Muat ulang halaman atau kembali ke daftar reservasi.
        </p>
        <Link
          href="/admin"
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--error)] px-4 text-sm font-semibold text-white"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali ke Booking Masuk</span>
        </Link>
      </div>
    );
  }

  const invoice = invoiceRes.data as Invoice;

  const { data: patientPackagesData } = await supabase
    .from("patient_packages")
    .select("*")
    .eq("patient_phone", invoice.patient_phone)
    .order("created_at", { ascending: false });

  const timezone =
    (settingsRes.data?.timezone as string | undefined) ??
    DEFAULT_CLINIC_SETTINGS.timezone;
  const defaultReceiptWidth: ReceiptWidth =
    settingsRes.data?.default_receipt_width === 80 ? 80 : 58;

  return (
    <InvoiceEditor
      initialInvoice={invoice}
      initialItems={(itemsRes.data ?? []) as InvoiceItem[]}
      initialBooking={(bookingRes.data as Booking | null) ?? null}
      initialServices={(servicesRes.data ?? []) as Service[]}
      initialAddons={(addonsRes.data ?? []) as AddonProduct[]}
      initialPackageTemplates={(templatesRes.data ?? []) as PackageTemplate[]}
      initialPatientPackages={(patientPackagesData ?? []) as PatientPackage[]}
      timezone={timezone}
      defaultReceiptWidth={defaultReceiptWidth}
    />
  );
}
