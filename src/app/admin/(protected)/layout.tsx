import { redirect } from "next/navigation";
import { AdminNav } from "@/components/admin/AdminNav";
import { isSupabaseEnvConfigured } from "@/components/admin/admin-helpers";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AdminProtectedLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  if (!isSupabaseEnvConfigured()) {
    redirect("/admin/login");
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/admin/login");
  }

  return (
    <div className="flex min-h-screen flex-col lg:flex-row print:block print:min-h-0">
      <AdminNav userEmail={user.email ?? "Admin Klinik"} />
      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 print:m-0 print:w-auto print:p-0">
        {children}
      </main>
    </div>
  );
}
