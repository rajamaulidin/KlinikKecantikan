import "server-only";

import { createClient } from "@supabase/supabase-js";
import type {
  ClinicSettings,
  ClosedDate,
  Service,
  ServiceCategory,
  StaffProfile,
} from "@/lib/types";
import {
  DEMO_CATEGORIES,
  DEMO_CLINIC_SETTINGS,
  DEMO_CLOSED_DATES,
  DEMO_SERVICES,
  DEMO_STAFF_PROFILES,
  hasSupabasePublicEnv,
} from "./demo-data";

export interface PublicClinicData {
  isDemoMode: boolean;
  settings: ClinicSettings;
  closedDates: ClosedDate[];
  categories: ServiceCategory[];
  services: Service[];
  staffProfiles: StaffProfile[];
}

function getDemoClinicData(): PublicClinicData {
  return {
    isDemoMode: true,
    settings: DEMO_CLINIC_SETTINGS,
    closedDates: DEMO_CLOSED_DATES,
    categories: DEMO_CATEGORIES,
    services: DEMO_SERVICES,
    staffProfiles: DEMO_STAFF_PROFILES,
  };
}

/**
 * Loads public catalog and clinic operational metadata from Supabase via anon-safe RLS.
 * Uses a stateless anon client so public pages support Next.js ISR without reading cookies,
 * and falls back cleanly to Aceh demo data when Supabase env vars are not configured locally.
 */
export async function getPublicClinicData(): Promise<PublicClinicData> {
  if (!hasSupabasePublicEnv()) {
    return getDemoClinicData();
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) {
    return getDemoClinicData();
  }

  try {
    const supabase = createClient(url, anonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const [
      settingsRes,
      closedDatesRes,
      categoriesRes,
      servicesRes,
      staffRes,
    ] = await Promise.all([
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
      supabase
        .from("service_categories")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      supabase
        .from("services")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      supabase
        .from("staff_profiles")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
    ]);

    if (
      settingsRes.error &&
      categoriesRes.error &&
      servicesRes.error
    ) {
      return getDemoClinicData();
    }

    const settings =
      (settingsRes.data as ClinicSettings | null) ?? DEMO_CLINIC_SETTINGS;
    const closedDates =
      (closedDatesRes.data as ClosedDate[] | null) ?? DEMO_CLOSED_DATES;
    const categories =
      (categoriesRes.data as ServiceCategory[] | null) ?? [];
    const services =
      (servicesRes.data as Service[] | null) ?? [];
    const staffProfiles =
      (staffRes.data as StaffProfile[] | null) ?? [];

    return {
      isDemoMode: false,
      settings,
      closedDates,
      categories,
      services,
      staffProfiles,
    };
  } catch {
    return getDemoClinicData();
  }
}
