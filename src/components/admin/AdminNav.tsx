"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  CalendarCheck,
  ExternalLink,
  Loader2,
  LogOut,
  Menu,
  Package,
  Settings,
  X,
} from "lucide-react";
import { clinicConfig } from "@/config/clinic";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { startGlobalLoading, startRouteLoading } from "@/lib/tab-loading";

interface AdminNavProps {
  userEmail: string;
}

interface NavGroup {
  label: string;
  items: Array<{
    href: string;
    label: string;
    description: string;
    match: (pathname: string) => boolean;
    icon: typeof CalendarCheck;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Meja Depan",
    items: [
      {
        href: "/admin",
        label: "Booking Masuk",
        description: "Antrean reservasi & kasir",
        match: (p) => p === "/admin" || p.startsWith("/admin/invoices"),
        icon: CalendarCheck,
      },
      {
        href: "/admin/catalog",
        label: "Katalog & Stok",
        description: "Perawatan, produk, paket, tim",
        match: (p) => p.startsWith("/admin/catalog"),
        icon: Package,
      },
    ],
  },
  {
    label: "Operasional",
    items: [
      {
        href: "/admin/reports",
        label: "Laporan Omzet",
        description: "Rekap harian & bulanan",
        match: (p) => p.startsWith("/admin/reports"),
        icon: BarChart3,
      },
      {
        href: "/admin/settings",
        label: "Pengaturan Jadwal",
        description: "Jam buka, kapasitas, libur",
        match: (p) => p.startsWith("/admin/settings"),
        icon: Settings,
      },
    ],
  },
];

export function AdminNav({ userEmail }: AdminNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;

    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDrawerOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen]);

  const closeDrawer = () => {
    setDrawerOpen(false);
    menuButtonRef.current?.focus();
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    const stopLoading = startGlobalLoading("Keluar dari Admin...");
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
    } finally {
      stopLoading();
      startRouteLoading("Kembali ke Halaman Login...");
      router.replace("/admin/login");
      router.refresh();
    }
  };

  const renderLinks = (onNavigate?: () => void) => (
    <nav aria-label="Navigasi Admin Klinik" className="flex-1 space-y-6 px-3 py-4">
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wider text-[var(--gold-on-dark)]">
            {group.label}
          </p>
          <ul className="space-y-1">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = item.match(pathname);
              const isPending = pendingHref === item.href && !isActive;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-busy={isPending || undefined}
                    onClick={() => {
                      if (!isActive) {
                        setPendingHref(item.href);
                      }
                      onNavigate?.();
                    }}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex min-h-[44px] items-center gap-3 rounded-[4px] border-l-[3px] px-3 py-2.5 text-sm transition-all ${
                      isActive
                        ? "border-[var(--gold-on-dark)] bg-white/15 font-semibold text-white"
                        : "border-transparent text-white/90 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    {isPending ? (
                      <Loader2
                        className="h-4 w-4 shrink-0 animate-spin text-[var(--gold-on-dark)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">
                      {isPending ? `Membuka ${item.label}...` : item.label}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const renderFooter = (onNavigate?: () => void) => (
    <div className="border-t border-white/15 p-3">
      <div className="mb-3 rounded-[4px] bg-black/15 px-3 py-2">
        <p className="text-[11px] uppercase tracking-wider text-[var(--gold-on-dark)]">
          Masuk sebagai Admin
        </p>
        <p className="truncate text-xs font-medium text-white" title={userEmail}>
          {userEmail}
        </p>
      </div>

      <div className="space-y-1.5">
        <Link
          href="/"
          onClick={onNavigate}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[4px] px-3 py-2 text-sm text-white/90 transition-colors hover:bg-white/10 hover:text-white"
        >
          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Lihat Situs Publik</span>
        </Link>

        <button
          type="button"
          onClick={handleSignOut}
          aria-busy={signingOut}
          disabled={signingOut}
          className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[4px] border border-white/25 px-3 py-2 text-sm font-medium text-white transition-all hover:bg-white/15"
        >
          {signingOut ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{signingOut ? "Keluar..." : "Keluar"}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile top bar */}
      <header className="no-print on-dark sticky top-0 z-30 flex items-center justify-between border-b border-white/15 bg-[var(--emerald-deep)] px-4 py-2.5 text-white lg:hidden">
        <Link href="/admin" className="flex min-h-[44px] items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white p-1">
            <Image
              src={clinicConfig.logoPath}
              alt={clinicConfig.name}
              width={28}
              height={28}
              className="h-7 w-7 object-contain"
            />
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold tracking-wide text-white">
              {clinicConfig.shortName}
            </span>
            <span className="block text-[11px] text-[var(--gold-on-dark)]">
              Panel Admin Klinik
            </span>
          </span>
        </Link>

        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-expanded={drawerOpen}
          aria-controls="admin-mobile-drawer"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] border border-white/30 px-3 py-2 text-sm font-medium text-white hover:bg-white/10"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
          <span>Menu</span>
        </button>
      </header>

      {/* Mobile slide-over drawer */}
      {drawerOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu Navigasi Admin"
          id="admin-mobile-drawer"
        >
          <div
            className="fixed inset-0 bg-black/55"
            aria-hidden="true"
            onClick={closeDrawer}
          />
          <aside className="on-dark relative z-10 flex w-72 max-w-[85vw] flex-col bg-[var(--emerald-deep)] text-white shadow-xl">
            <div className="flex items-center justify-between border-b border-white/15 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white p-1">
                  <Image
                    src={clinicConfig.logoPath}
                    alt={clinicConfig.name}
                    width={28}
                    height={28}
                    className="h-7 w-7 object-contain"
                  />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">
                    {clinicConfig.shortName}
                  </p>
                  <p className="text-[11px] text-[var(--gold-on-dark)]">
                    Admin Meja Depan
                  </p>
                </div>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closeDrawer}
                aria-label="Tutup menu navigasi"
                className="flex h-11 w-11 items-center justify-center rounded-[4px] text-white hover:bg-white/15"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {renderLinks(() => setDrawerOpen(false))}
            {renderFooter(() => setDrawerOpen(false))}
          </aside>
        </div>
      )}

      {/* Desktop persistent left rail */}
      <aside className="no-print on-dark hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-white/15 lg:bg-[var(--emerald-deep)] lg:text-white">
        <div className="border-b border-white/15 px-4 py-4">
          <Link href="/admin" className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white p-1.5">
              <Image
                src={clinicConfig.logoPath}
                alt={clinicConfig.name}
                width={30}
                height={30}
                className="h-7 w-7 object-contain"
              />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-wide text-white">
                {clinicConfig.shortName}
              </p>
              <p className="truncate text-xs text-[var(--gold-on-dark)]">
                Panel Admin Klinik
              </p>
            </div>
          </Link>
        </div>

        {renderLinks()}
        {renderFooter()}
      </aside>
    </>
  );
}
