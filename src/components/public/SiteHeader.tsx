"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Menu, X } from "lucide-react";
import { clinicConfig } from "@/config/clinic";

interface SiteHeaderProps {
  promoEnabled?: boolean;
  promoText?: string | null;
}

export function SiteHeader({
  promoEnabled = false,
  promoText = null,
}: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        toggleBtnRef.current?.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen]);

  const navItems = [
    { label: "Tentang", href: "#tentang", mobileLabel: "Tentang Klinik" },
    { label: "Layanan", href: "#layanan", mobileLabel: "Daftar Layanan" },
    { label: "Galeri", href: "#ruang", mobileLabel: "Ruang & Galeri" },
    { label: "Tim", href: "#tim", mobileLabel: "Tim Dokter & Terapis" },
    { label: "FAQ", href: "#faq", mobileLabel: "Pertanyaan Umum" },
    { label: "Lokasi", href: "#lokasi", mobileLabel: "Lokasi & Jam Buka" },
  ];

  const showPromo = Boolean(promoEnabled && promoText && promoText.trim().length > 0);

  return (
    <>
      <a
        href="#konten-utama"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-emerald-deep focus:px-4 focus:py-3 focus:font-semibold focus:text-white"
      >
        Lewati ke konten utama
      </a>

      {showPromo && (
        <div
          role="region"
          aria-label="Informasi klinik"
          className="on-dark bg-emerald-deep px-4 py-2 text-center text-xs text-on-dark-muted sm:text-sm"
        >
          <p className="mx-auto max-w-[1120px]">{promoText}</p>
        </div>
      )}

      <header className="sticky top-0 z-40 border-b border-border bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1120px] items-center justify-between gap-4 px-4 py-2.5 sm:px-6 lg:px-9">
          <a
            href="#beranda"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2.5 text-ink no-underline"
            aria-label={`${clinicConfig.name}, kembali ke beranda`}
          >
            <Image
              src={clinicConfig.logoPath}
              alt=""
              aria-hidden="true"
              width={44}
              height={44}
              priority
              className="h-11 w-11 shrink-0 object-contain p-0.5"
            />
            <span className="leading-[1.12]">
              <span className="block font-display text-[0.98rem] font-bold tracking-[0.1em] whitespace-nowrap text-ink sm:text-base">
                {clinicConfig.shortName}
              </span>
              <span className="block text-xs whitespace-nowrap text-ink-muted">
                {clinicConfig.subtitle}
              </span>
            </span>
          </a>

          <nav
            aria-label="Navigasi utama klinik"
            className="hidden items-center gap-1 lg:flex"
          >
            {navItems.map((item) => (
              <a
                key={item.label}
                href={item.href}
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-md px-2.5 text-[0.9rem] font-medium whitespace-nowrap text-ink no-underline transition-colors hover:bg-surface-alt hover:underline"
              >
                {item.label}
              </a>
            ))}

            <a
              href="#booking"
              className="ml-2 inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-[var(--btn-radius)] border border-emerald bg-emerald px-5 text-[0.9375rem] font-semibold whitespace-nowrap text-white no-underline transition-colors hover:border-emerald-hover hover:bg-emerald-hover active:translate-y-px"
            >
              Reservasi Jadwal
            </a>
          </nav>

          <button
            ref={toggleBtnRef}
            type="button"
            id="mobile-menu-btn"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls="mobile-drawer"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-md border border-border-strong bg-white px-3.5 py-2 text-[0.9rem] font-semibold whitespace-nowrap text-ink transition-colors hover:bg-surface-alt lg:hidden"
          >
            {menuOpen ? (
              <X className="h-[18px] w-[18px]" aria-hidden="true" />
            ) : (
              <Menu className="h-[18px] w-[18px]" aria-hidden="true" />
            )}
            <span>{menuOpen ? "Tutup" : "Menu"}</span>
          </button>
        </div>

        {menuOpen && (
          <nav
            id="mobile-drawer"
            aria-label="Menu seluler"
            className="border-t border-border bg-white px-4 pb-5 pt-2 sm:px-6 lg:hidden"
          >
            <div className="mx-auto max-w-[1120px]">
              {navItems.map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-[46px] items-center border-b border-surface-alt py-1 text-[0.95rem] font-medium text-ink no-underline hover:text-emerald"
                >
                  {item.mobileLabel}
                </a>
              ))}
              <a
                href="#booking"
                onClick={() => setMenuOpen(false)}
                className="mt-3 inline-flex min-h-[46px] w-full items-center justify-center rounded-[var(--btn-radius)] border border-emerald bg-emerald px-5 text-[0.9375rem] font-semibold whitespace-nowrap text-white no-underline transition-colors hover:bg-emerald-hover"
              >
                Reservasi Jadwal
              </a>
            </div>
          </nav>
        )}
      </header>
    </>
  );
}
