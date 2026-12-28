import Image from "next/image";
import { clinicConfig } from "@/config/clinic";
import { getClinicNow } from "@/lib/time";
import { getPublicClinicData } from "@/components/public/server-data";
import { SiteHeader } from "@/components/public/SiteHeader";
import { HomeInteractiveFlow } from "@/components/public/HomeInteractiveFlow";
import { SiteFooter } from "@/components/public/SiteFooter";

export const revalidate = 60;

export default async function HomePage() {
  const {
    isDemoMode,
    settings,
    closedDates,
    categories,
    services,
    staffProfiles,
  } = await getPublicClinicData();

  const clinicNow = getClinicNow(settings.timezone);
  const initialTodayDate = clinicNow.date;
  const initialNowTime = clinicNow.time;

  return (
    <div className="min-h-screen bg-surface text-ink">
      {/* 1. Single-line Header */}
      <SiteHeader
        promoEnabled={settings.promo_banner_enabled}
        promoText={settings.promo_banner_text}
      />

      <main id="konten-utama">
        {/* 2. Hero (#beranda) - Clean H1 (no eyebrow pill badge), verified Xavier facts, high-priority focal photo */}
        <section
          id="beranda"
          className="bg-surface pb-12 pt-8 md:pb-16 md:pt-14"
        >
          <div className="mx-auto grid max-w-[1120px] grid-cols-1 items-center gap-7 px-4 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12 lg:px-9">
            <div className="flex flex-col gap-4">
              <h1 className="font-display text-[clamp(2rem,4.4vw,3.35rem)] font-normal leading-[1.12] tracking-[-0.015em] text-ink">
                Perawatan Kulit &amp; Spa Ramah Muslimah di Lambhuk, Banda Aceh
              </h1>
              <p className="max-w-[58ch] text-[clamp(0.97rem,1.3vw,1.075rem)] leading-relaxed text-ink-muted">
                Buka 7 hari setiap minggu (rating {clinicConfig.ratingScore}{" "}
                dari {clinicConfig.ratingReviewCount}). Pelajari layanan kami
                dan atur jadwal kunjungan tanpa menunggu antrean chat.
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href="#tentang"
                  className="inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-[var(--btn-radius)] border border-emerald bg-emerald px-5 text-[0.9375rem] font-semibold whitespace-nowrap text-white no-underline transition-colors hover:border-emerald-hover hover:bg-emerald-hover active:translate-y-px"
                >
                  Kenali Klinik Kami
                </a>
                <a
                  href="#booking"
                  className="inline-flex min-h-[46px] shrink-0 items-center justify-center rounded-[var(--btn-radius)] border border-emerald-deep bg-transparent px-5 text-[0.9375rem] font-semibold whitespace-nowrap text-emerald-deep no-underline transition-colors hover:bg-surface-alt active:translate-y-px"
                >
                  Reservasi Jadwal
                </a>
              </div>
            </div>

            <div className="aspect-[4/3] overflow-hidden rounded-[var(--media-radius)] border border-border bg-[#DCE5DF]">
              <Image
                src={clinicConfig.heroImagePath}
                alt="Pasien muslimah berhijab krem di ruang klinik bernuansa hijau emerald"
                width={1200}
                height={800}
                priority
                fetchPriority="high"
                sizes="(min-width: 1024px) 520px, 100vw"
                className="h-full w-full object-cover object-top"
              />
            </div>
          </div>
        </section>

        {/* 3. Tentang (#tentang) - Asymmetric split with real storefront photo */}
        <section
          id="tentang"
          className="border-y border-border bg-white py-12 md:py-16"
        >
          <div className="mx-auto grid max-w-[1120px] grid-cols-1 items-center gap-8 px-4 sm:px-6 lg:grid-cols-2 lg:gap-14 lg:px-9">
            <div className="aspect-[5/4] overflow-hidden rounded-[var(--media-radius)] border border-border bg-[#DCE5DF]">
              <Image
                src={clinicConfig.facadeImagePath}
                alt="Tampak depan asli gedung Xavier Aesthetic Skin Clinic & Spa Center di Lambhuk, Banda Aceh"
                width={551}
                height={421}
                sizes="(min-width: 1024px) 520px, 100vw"
                className="h-full w-full object-cover"
              />
            </div>

            <div className="flex flex-col gap-4">
              <p className="text-sm font-semibold text-gold-text">
                Tentang Xavier Aesthetic
              </p>
              <h2 className="font-display text-[clamp(1.55rem,3vw,2.3rem)] font-normal leading-[1.14] tracking-[-0.015em] text-ink">
                Satu Tempat untuk Perawatan Wajah &amp; Relaksasi Spa
              </h2>
              <p className="max-w-[58ch] text-base leading-relaxed text-ink-muted">
                Berlokasi di {clinicConfig.address}, {clinicConfig.name}{" "}
                menggabungkan layanan perawatan wajah modern (facial, mesoglow,
                chemical peeling, LED light therapy, dan skin booster) dengan
                ruang perawatan yang tenang serta menjaga privasi pasien
                muslimah.
              </p>
              <dl className="mt-2 grid grid-cols-2 gap-4 border-t border-border pt-4 sm:grid-cols-3">
                {clinicConfig.metrics.map((metric) => (
                  <div key={metric.label}>
                    <dt className="text-[0.8125rem] text-ink-muted">
                      {metric.label}
                    </dt>
                    <dd className="mt-0.5 font-display text-[1.35rem] font-normal text-emerald-deep">
                      {metric.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        {/* 4-8. Layanan, Ruang & Galeri, Tim & Ulasan, FAQ, and Reservasi (#booking) */}
        <HomeInteractiveFlow
          settings={settings}
          closedDates={closedDates}
          categories={categories}
          services={services}
          staffProfiles={staffProfiles}
          initialTodayDate={initialTodayDate}
          initialNowTime={initialNowTime}
          isDemoMode={isDemoMode}
        />
      </main>

      {/* 9. Footer (#lokasi) */}
      <SiteFooter />
    </div>
  );
}
