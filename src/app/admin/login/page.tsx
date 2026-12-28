import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminLoginForm } from "@/components/admin/AdminLoginForm";
import { isSupabaseEnvConfigured } from "@/components/admin/admin-helpers";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Masuk Admin",
};

export default async function AdminLoginPage() {
  const configured = isSupabaseEnvConfigured();

  if (configured) {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      redirect("/admin");
    }
  }

  return <AdminLoginForm isConfigured={configured} />;
}
