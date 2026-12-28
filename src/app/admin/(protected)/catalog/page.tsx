import type { Metadata } from "next";
import { CatalogManager } from "@/components/admin/CatalogManager";
import { DEFAULT_CLINIC_SETTINGS } from "@/components/admin/admin-helpers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  AddonProduct,
  PackageTemplate,
  PatientPackage,
  Service,
  ServiceCategory,
  StaffProfile,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Katalog & Stok",
};

export default async function AdminCatalogPage() {
  const supabase = await createSupabaseServerClient();

  const [catRes, svcRes, addonRes, tplRes, ppRes, staffRes, settingsRes] =
    await Promise.all([
      supabase
        .from("service_categories")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("services")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("addon_products")
        .select("*")
        .order("name", { ascending: true }),
      supabase
        .from("package_templates")
        .select("*")
        .order("name", { ascending: true }),
      supabase
        .from("patient_packages")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("staff_profiles")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("clinic_settings")
        .select("timezone")
        .order("id", { ascending: true })
        .limit(1)
        .maybeSingle(),
    ]);

  const hasError = Boolean(
    catRes.error ||
      svcRes.error ||
      addonRes.error ||
      tplRes.error ||
      ppRes.error ||
      staffRes.error,
  );
  const firstError = hasError
    ? "Sebagian data katalog gagal dimuat. Muat ulang halaman atau coba beberapa saat lagi."
    : null;

  const timezone =
    (settingsRes.data?.timezone as string | undefined) ??
    DEFAULT_CLINIC_SETTINGS.timezone;

  return (
    <CatalogManager
      initialCategories={(catRes.data ?? []) as ServiceCategory[]}
      initialServices={(svcRes.data ?? []) as Service[]}
      initialAddons={(addonRes.data ?? []) as AddonProduct[]}
      initialPackageTemplates={(tplRes.data ?? []) as PackageTemplate[]}
      initialPatientPackages={(ppRes.data ?? []) as PatientPackage[]}
      initialStaff={(staffRes.data ?? []) as StaffProfile[]}
      timezone={timezone}
      initialError={firstError}
    />
  );
}
