"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Wrench } from "lucide-react";
import { clinicConfig } from "@/config/clinic";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { startGlobalLoading, startRouteLoading } from "@/lib/tab-loading";

interface AdminLoginFormProps {
  isConfigured: boolean;
}

export function AdminLoginForm({ isConfigured }: AdminLoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage("Masukkan email dan kata sandi admin.");
      return;
    }

    setSubmitting(true);
    const stopLoading = startGlobalLoading("Masuk ke Panel Admin...");
    let navigated = false;
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });

      if (error) {
        const lowerMsg = error.message.toLowerCase();
        if (
          lowerMsg.includes("invalid login") ||
          lowerMsg.includes("invalid credentials")
        ) {
          setErrorMessage(
            "Email atau kata sandi tidak sesuai. Periksa kembali akun admin Anda.",
          );
        } else if (
          lowerMsg.includes("rate limit") ||
          lowerMsg.includes("too many")
        ) {
          setErrorMessage(
            "Terlalu banyak percobaan masuk. Tunggu beberapa menit lalu coba lagi.",
          );
        } else {
          setErrorMessage(
            "Gagal masuk ke panel admin. Pastikan kredensial benar dan coba lagi.",
          );
        }
        return;
      }

      navigated = true;
      startRouteLoading("Membuka Dashboard Admin...");
      router.replace("/admin");
      router.refresh();
    } catch {
      setErrorMessage(
        "Gagal terhubung ke layanan autentikasi. Coba beberapa saat lagi.",
      );
    } finally {
      stopLoading();
      if (!navigated) {
        setSubmitting(false);
      }
    }
  };

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[var(--surface)] px-4 py-10">
      <div className="w-full max-w-md rounded-[6px] border border-[var(--border)] bg-white p-6 shadow-sm sm:p-8">
        <div className="mb-6 flex items-center gap-3.5 border-b border-[var(--border)] pb-5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] p-1.5">
            <Image
              src={clinicConfig.logoPath}
              alt={clinicConfig.name}
              width={36}
              height={36}
              className="h-9 w-9 object-contain"
            />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-xl font-semibold text-[var(--ink)]">
              Panel Admin Klinik
            </h1>
            <p className="truncate text-sm text-[var(--ink-muted)]">
              {clinicConfig.name}
            </p>
          </div>
        </div>

        {!isConfigured ? (
          <section
            aria-label="Panduan Konfigurasi Supabase"
            className="space-y-4"
          >
            <div className="flex items-start gap-3 rounded-[4px] border border-[#D9B675] bg-[#FEF7E6] p-4 text-sm text-[var(--gold-text)]">
              <Wrench className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Konfigurasi Supabase Belum Terpasang
                </p>
                <p className="text-[var(--ink)]">
                  Dashboard admin memerlukan kredensial proyek Supabase agar
                  login, data booking, kasir, dan laporan omzet dapat berjalan.
                </p>
              </div>
            </div>

            <ol className="list-decimal space-y-2.5 pl-5 text-sm text-[var(--ink)]">
              <li>
                Salin file <code className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-xs">.env.example</code>{" "}
                menjadi <code className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-xs">.env.local</code>{" "}
                di folder proyek.
              </li>
              <li>
                Isi <code className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-xs">NEXT_PUBLIC_SUPABASE_URL</code>{" "}
                dan <code className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-xs">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{" "}
                dari menu <strong>Project Settings &gt; API</strong> di Supabase.
              </li>
              <li>
                Jalankan skrip SQL{" "}
                <code className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-xs">0001_schema_and_rls.sql</code>,{" "}
                <code className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-xs">0002_rpc_functions.sql</code>, dan{" "}
                <code className="rounded bg-[var(--surface-alt)] px-1.5 py-0.5 text-xs">seed.sql</code>.
              </li>
              <li>
                Buat 1 akun admin melalui menu <strong>Authentication &gt; Users</strong>{" "}
                di dashboard Supabase, lalu muat ulang server Next.js.
              </li>
            </ol>

            <div className="pt-2">
              <Link
                href="/"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[4px] border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
              >
                Kembali ke Halaman Publik Klinik
              </Link>
            </div>
          </section>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[4px] border border-[#E5B2B2] bg-[var(--error-bg)] p-3.5 text-sm text-[var(--error)]"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{errorMessage}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="admin-email"
                className="mb-1.5 block text-sm font-medium text-[var(--ink)]"
              >
                Email Admin
              </label>
              <input
                id="admin-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@klinikanda.id"
                className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/70"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-sm font-medium text-[var(--ink)]"
              >
                Kata Sandi
              </label>
              <div className="relative flex items-center">
                <input
                  id="admin-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi"
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white py-2 pl-3.5 pr-12 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/70"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword
                      ? "Sembunyikan kata sandi"
                      : "Tampilkan kata sandi"
                  }
                  className="absolute right-0 flex h-11 w-11 items-center justify-center rounded-[4px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              aria-busy={submitting}
              disabled={submitting}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[4px] bg-[var(--emerald)] px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-[var(--emerald-hover)]"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Lock className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{submitting ? "Memverifikasi & Masuk..." : "Masuk ke Dashboard"}</span>
            </button>

            <div className="pt-2 text-center">
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center justify-center px-2 text-sm text-[var(--emerald)] underline-offset-4 hover:underline"
              >
                Kembali ke Situs Publik
              </Link>
            </div>
          </form>
        )}
      </div>

      <p className="mt-6 text-center text-xs text-[var(--ink-muted)]">
        Akses khusus resepsionis dan pengelola {clinicConfig.name}.
      </p>
    </main>
  );
}
