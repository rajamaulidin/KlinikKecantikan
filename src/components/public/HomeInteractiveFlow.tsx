"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { Check, MessageCircle, Search, X } from "lucide-react";
import { clinicConfig } from "@/config/clinic";
import type {
  ClinicSettings,
  ClosedDate,
  Service,
  ServiceCategory,
  StaffProfile,
} from "@/lib/types";
import { buildBookingWhatsAppUrl } from "@/lib/whatsapp";
import { isPlaceholderStaffProfile } from "./demo-data";
import { FaqAccordion } from "./FaqAccordion";
import {
  BookingCartDrawer,
  computeCartSummary,
  type SelectedServiceEntry,
} from "./BookingCartDrawer";
import { BookingForm } from "./BookingForm";
import { formatServicePrice, resolveSafeImageUrl } from "./public-format";

interface HomeInteractiveFlowProps {
  settings: ClinicSettings;
  closedDates: ClosedDate[];
  categories: ServiceCategory[];
  services: Service[];
  staffProfiles: StaffProfile[];
  initialTodayDate: string;
  initialNowTime: string;
  isDemoMode: boolean;
}

export function HomeInteractiveFlow({
  settings,
  closedDates,
  categories,
  services,
  staffProfiles,
  initialTodayDate,
  initialNowTime,
  isDemoMode,
}: HomeInteractiveFlowProps) {
  const [activeCategoryId, setActiveCategoryId] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [cartBarDismissed, setCartBarDismissed] = useState<boolean>(false);
  const [selectedMap, setSelectedMap] = useState<Record<string, number>>(() => {
    const firstFeatured =
      services.find((svc) => svc.is_featured) ?? services[0];
    return firstFeatured ? { [firstFeatured.id]: 1 } : {};
  });

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of categories) {
      map.set(cat.id, cat.name);
    }
    return map;
  }, [categories]);

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((svc) => {
      const matchesCat =
        activeCategoryId === "all" || svc.category_id === activeCategoryId;
      if (!matchesCat) return false;
      if (!q) return true;
      const haystack = `${svc.name} ${svc.description ?? ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [services, activeCategoryId, searchQuery]);

  const selectedEntries: SelectedServiceEntry[] = useMemo(() => {
    const list: SelectedServiceEntry[] = [];
    for (const svc of services) {
      const qty = selectedMap[svc.id];
      if (qty && qty > 0) {
        list.push({ service: svc, qty });
      }
    }
    return list;
  }, [services, selectedMap]);

  const cartSummary = useMemo(
    () => computeCartSummary(selectedEntries, settings.slot_interval_minutes),
    [selectedEntries, settings.slot_interval_minutes],
  );

  const realStaffProfiles = useMemo(
    () => staffProfiles.filter((profile) => !isPlaceholderStaffProfile(profile)),
    [staffProfiles],
  );

  function toggleService(serviceId: string) {
    const isCurrentlySelected = Boolean(selectedMap[serviceId]);
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[serviceId]) {
        delete next[serviceId];
      } else {
        next[serviceId] = 1;
      }
      return next;
    });
    if (!isCurrentlySelected) {
      setCartBarDismissed(false);
    }
  }

  function changeQty(serviceId: string, nextQty: number) {
    setSelectedMap((prev) => ({
      ...prev,
      [serviceId]: Math.max(1, Math.min(10, nextQty)),
    }));
  }

  function removeService(serviceId: string) {
    setSelectedMap((prev) => {
      const next = { ...prev };
      delete next[serviceId];
      return next;
    });
  }

  const waInquiryUrl = buildBookingWhatsAppUrl({
    phone: clinicConfig.whatsappNumber,
    template: "inquiry",
    clinicName: clinicConfig.name,
    treatments: selectedEntries.map((entry) => entry.service.name),
  });

  return (
    <>
      {/* 4. Layanan (#layanan) - Editorial horizontal rows */}
      <section id="layanan" className="bg-surface py-12 md:py-16">
        <div className="mx-auto max-w-[1120px] px-4 sm:px-6 lg:px-9">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-1.5 text-sm font-semibold text-gold-text">
                Layanan &amp; Estimasi Durasi
              </p>
              <h2 className="font-display text-[clamp(1.55rem,3vw,2.3rem)] font-normal leading-[1.14] tracking-[-0.015em] text-ink">
                Pilih Perawatan untuk Jadwal Anda
              </h2>
            </div>
            <p className="text-sm text-ink-muted">
              {isDemoMode
                ? "Tarif contoh dapat disesuaikan dengan pricelist resmi klinik."
                : "Semua harga sudah termasuk layanan di klinik (all-in)."}
            </p>
          </div>

          {/* Category filter chips + search */}
          <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div
              role="group"
              aria-label="Filter kategori layanan"
              className="flex flex-wrap gap-2"
            >
              <button
                type="button"
                aria-pressed={activeCategoryId === "all"}
                onClick={() => setActiveCategoryId("all")}
                className={
                  activeCategoryId === "all"
                    ? "min-h-[44px] rounded-md border border-emerald-deep bg-emerald-deep px-4 text-sm font-medium text-white"
                    : "min-h-[44px] rounded-md border border-border-strong bg-white px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-alt"
                }
              >
                Semua ({services.length})
              </button>
              {categories.map((category) => {
                const active = activeCategoryId === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveCategoryId(category.id)}
                    className={
                      active
                        ? "min-h-[44px] rounded-md border border-emerald-deep bg-emerald-deep px-4 text-sm font-medium text-white"
                        : "min-h-[44px] rounded-md border border-border-strong bg-white px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-alt"
                    }
                  >
                    {category.name}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full md:max-w-xs">
              <label htmlFor="service-search" className="sr-only">
                Cari perawatan
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                id="service-search"
                type="search"
                placeholder="Cari nama perawatan..."
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                className="min-h-[44px] w-full rounded-md border border-border-strong bg-white py-2 pl-9 pr-3 text-sm text-ink"
              />
            </div>
          </div>

          {filteredServices.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border-strong bg-white p-5 text-[0.9375rem] text-ink-muted">
              Tidak ada perawatan yang cocok dengan filter Anda.{" "}
              <button
                type="button"
                onClick={() => {
                  setActiveCategoryId("all");
                  setSearchQuery("");
                }}
                className="ml-2 inline-flex min-h-[44px] items-center rounded-md border border-border-strong bg-white px-3.5 text-sm font-medium text-ink hover:bg-surface-alt"
              >
                Reset Filter
              </button>
            </div>
          ) : (
            <div className="border-t border-border-strong">
              {filteredServices.map((service) => {
                const isSelected = Boolean(selectedMap[service.id]);
                const catName =
                  (service.category_id &&
                    categoryNameById.get(service.category_id)) ||
                  "Perawatan Klinik";
                const imageSrc = resolveSafeImageUrl(service.image_url);

                return (
                  <article
                    key={service.id}
                    className="grid grid-cols-1 items-center gap-4 border-b border-border py-6 md:grid-cols-[180px_minmax(0,1fr)_auto] md:gap-6"
                  >
                    <div className="aspect-[4/3] overflow-hidden rounded-[var(--media-radius)] border border-border bg-[#DCE5DF]">
                      <Image
                        src={imageSrc}
                        alt={`Ilustrasi layanan ${service.name} di ${clinicConfig.name}`}
                        width={800}
                        height={600}
                        className="h-full w-full object-cover"
                      />
                    </div>

                    <div>
                      <div className="text-[0.8125rem] font-semibold text-gold-text">
                        {catName} ({service.duration_minutes} menit)
                      </div>
                      <h3 className="mt-1 font-display text-[1.2rem] font-semibold leading-[1.28] text-ink">
                        {service.name}
                      </h3>
                      {service.description && (
                        <p className="mt-1.5 max-w-[60ch] text-[0.9375rem] text-ink-muted">
                          {service.description}
                        </p>
                      )}
                      <div className="mt-2 text-sm font-semibold text-emerald-deep">
                        {formatServicePrice(
                          service.price,
                          service.is_starting_price,
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => toggleService(service.id)}
                        className={
                          isSelected
                            ? "inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[var(--btn-radius)] border border-emerald bg-emerald px-5 text-[0.9375rem] font-semibold whitespace-nowrap text-white transition-colors hover:bg-emerald-hover"
                            : "inline-flex min-h-[46px] items-center justify-center rounded-[var(--btn-radius)] border border-emerald-deep bg-transparent px-5 text-[0.9375rem] font-semibold whitespace-nowrap text-emerald-deep transition-colors hover:bg-surface-alt"
                        }
                      >
                        {isSelected && (
                          <Check className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>{isSelected ? "Dipilih" : "Pilih Layanan"}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Dismissible sticky / bottom cart bar scrolling to #booking */}
          {cartBarDismissed ? (
            <div
              role="status"
              aria-live="polite"
              className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-[var(--btn-radius)] border border-border bg-white px-4 py-3 text-sm text-ink-muted"
            >
              <span>
                {cartSummary.totalCount > 0 ? (
                  <>
                    <strong className="text-ink">
                      {cartSummary.totalCount} layanan dipilih
                    </strong>{" "}
                    ({cartSummary.totalDurationMinutes} menit,{" "}
                    {cartSummary.slotSpan} slot)
                  </>
                ) : (
                  "Ringkasan pilihan layanan disembunyikan."
                )}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCartBarDismissed(false)}
                  className="inline-flex min-h-[44px] items-center rounded-[var(--btn-radius)] border border-border-strong bg-white px-3.5 text-sm font-medium text-ink transition-colors hover:bg-surface-alt"
                >
                  Tampilkan Ringkasan
                </button>
                <a
                  href="#booking"
                  className="inline-flex min-h-[44px] items-center rounded-[var(--btn-radius)] border border-emerald-deep bg-emerald-deep px-4 text-sm font-semibold whitespace-nowrap text-white no-underline transition-colors hover:bg-emerald-hover"
                >
                  Isi Jadwal di Bawah
                </a>
              </div>
            </div>
          ) : (
            <div
              role="status"
              aria-live="polite"
              className="on-dark sticky bottom-3 z-20 mt-6 flex flex-col gap-3 rounded-[var(--btn-radius)] bg-emerald-deep px-4 py-3.5 text-white shadow-[0_8px_24px_rgba(0,45,30,0.22)] sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-4"
            >
              <div className="min-w-0 flex-1 pr-11 sm:pr-0">
                {cartSummary.totalCount > 0 ? (
                  <>
                    <div className="text-sm leading-snug sm:text-base">
                      <strong>{cartSummary.totalCount} layanan dipilih</strong> (
                      {cartSummary.totalDurationMinutes} menit, otomatis mengunci{" "}
                      <strong>{cartSummary.slotSpan} slot</strong> berurutan) ·{" "}
                      <span className="font-semibold text-gold-on-dark">
                        {cartSummary.estimatedCostLabel}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[#E4EFE9] sm:text-sm">
                      Lanjut lihat ruang klinik, lalu lengkapi jadwal reservasi di
                      bagian akhir halaman.
                    </div>
                  </>
                ) : (
                  <div className="text-sm sm:text-base">
                    <strong>Belum ada layanan dipilih.</strong> Pilih satu atau
                    beberapa perawatan di atas untuk mengunci jadwal kunjungan.
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 sm:shrink-0">
                <a
                  href="#booking"
                  className="inline-flex min-h-[46px] flex-1 shrink-0 items-center justify-center rounded-[var(--btn-radius)] border border-gold-fill bg-gold-fill px-5 text-[0.9375rem] font-semibold whitespace-nowrap text-ink no-underline transition-colors hover:bg-[#BA893A] sm:flex-initial"
                >
                  Isi Jadwal di Bawah
                </a>

                <button
                  type="button"
                  onClick={() => setCartBarDismissed(true)}
                  aria-label="Tutup ringkasan pilihan layanan"
                  title="Tutup"
                  className="absolute right-1.5 top-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-white/25 bg-transparent text-white transition-colors hover:bg-white/15 active:bg-white/25 sm:static"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 5. Ruang & Galeri (#ruang) - ZERO captions under images */}
      <section id="ruang" className="border-y border-border bg-white py-12 md:py-16">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-6 px-4 sm:px-6 lg:px-9">
          <div className="grid grid-cols-1 items-end gap-5 lg:grid-cols-2 lg:gap-12">
            <div>
              <p className="mb-1.5 text-sm font-semibold text-gold-text">
                Suasana &amp; Fasilitas
              </p>
              <h2 className="font-display text-[clamp(1.55rem,3vw,2.3rem)] font-normal leading-[1.14] tracking-[-0.015em] text-ink">
                Ruang Privat &amp; Bersih untuk Setiap Sesi
              </h2>
            </div>
            <p className="max-w-[58ch] text-base text-ink-muted">
              Tersedia paket perawatan multi-sesi dengan pencatatan sisa kuota
              otomatis, serta opsi struk thermal 58/80mm atau nota digital
              WhatsApp setelah perawatan selesai.
            </p>
          </div>

          <div className="aspect-[16/10] overflow-hidden rounded-[var(--media-radius)] border border-border bg-[#DCE5DF]">
            <Image
              src={clinicConfig.interiorImagePath}
              alt="Ruang resepsionis klinik bernuansa marmer krem, panel hijau emerald, dan aksen emas"
              width={1200}
              height={675}
              className="h-full w-full object-cover"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="aspect-[4/3] overflow-hidden rounded-[var(--media-radius)] border border-border bg-[#DCE5DF]">
              <Image
                src="/images/facade.jpg"
                alt="Fasad asli Xavier Aesthetic Skin Clinic & Spa Center di Lambhuk, Banda Aceh"
                width={551}
                height={421}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="aspect-[4/3] overflow-hidden rounded-[var(--media-radius)] border border-border bg-[#DCE5DF]">
              <Image
                src="/images/facial.jpg"
                alt="Ruang perawatan facial privat dengan terapis bersarung tangan"
                width={800}
                height={600}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="aspect-[4/3] overflow-hidden rounded-[var(--media-radius)] border border-border bg-[#DCE5DF]">
              <Image
                src="/images/led.jpg"
                alt="Ruang terapi cahaya LED hangat untuk relaksasi dan perawatan kulit"
                width={800}
                height={533}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="aspect-[4/3] overflow-hidden rounded-[var(--media-radius)] border border-border bg-[#DCE5DF]">
              <Image
                src="/images/products.jpg"
                alt="Koleksi botol serum dan krim perawatan kulit klinik"
                width={800}
                height={600}
                className="h-full w-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 6. Tim & Ulasan (#tim) - real DB staff or honest labeled slots */}
      <section
        id="tim"
        className="border-b border-border bg-surface-alt py-12 md:py-16"
      >
        <div className="mx-auto flex max-w-[1120px] flex-col gap-6 px-4 sm:px-6 lg:px-9">
          <div>
            <p className="mb-1.5 text-sm font-semibold text-gold-text">
              Tim &amp; Ulasan
            </p>
            <h2 className="font-display text-[clamp(1.55rem,3vw,2.3rem)] font-normal leading-[1.14] tracking-[-0.015em] text-ink">
              {realStaffProfiles.length > 0
                ? "Tim Dokter & Terapis Klinik"
                : "Slot Data Resmi Klinik"}
            </h2>
            <p className="mt-2 max-w-[62ch] text-base text-ink-muted">
              {realStaffProfiles.length > 0
                ? "Ditangani tenaga berpengalaman dengan ruang perawatan tertutup yang menjaga kenyamanan pasien."
                : "Sesuai prinsip kejujuran konten, foto profil tim dan kutipan ulasan pasien tidak dibuat fiktif. Bagian ini langsung terisi saat klinik memperbarui data resmi melalui dashboard admin."}
            </p>
          </div>

          {realStaffProfiles.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {realStaffProfiles.map((member) => {
                const initials = member.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((word) => word[0]?.toUpperCase() ?? "")
                  .join("");
                const photoSrc = member.photo_url
                  ? resolveSafeImageUrl(member.photo_url, "")
                  : "";

                return (
                  <article
                    key={member.id}
                    className="flex flex-col gap-3 rounded-lg border border-border bg-white p-5"
                  >
                    <div className="flex items-center gap-3.5">
                      {photoSrc ? (
                        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full border border-border bg-surface-alt">
                          <Image
                            src={photoSrc}
                            alt={`Foto ${member.name}, ${member.role_title}`}
                            width={128}
                            height={128}
                            className="h-full w-full object-cover object-top"
                          />
                        </div>
                      ) : (
                        <div
                          aria-hidden="true"
                          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-emerald/30 bg-ok-bg font-display text-lg font-semibold text-emerald-deep"
                        >
                          {initials || "XA"}
                        </div>
                      )}
                      <div>
                        <h3 className="font-display text-lg font-semibold text-ink">
                          {member.name}
                        </h3>
                        <p className="text-sm font-medium text-gold-text">
                          {member.role_title}
                        </p>
                      </div>
                    </div>
                    {member.bio && (
                      <p className="text-sm leading-relaxed text-ink-muted">
                        {member.bio}
                      </p>
                    )}
                  </article>
                );
              })}

              {clinicConfig.testimonials.length === 0 && (
                <div className="rounded-lg border border-dashed border-border-strong bg-white p-5 text-[0.9375rem] text-ink-muted">
                  <div className="font-semibold text-ink">
                    Ulasan Google Maps ({clinicConfig.ratingScore})
                  </div>
                  <p className="mt-1.5">
                    Berdasarkan {clinicConfig.ratingReviewCount} di direktori
                    publik. Kutipan ulasan resmi ditampilkan setelah verifikasi
                    pemilik klinik.
                  </p>
                  <a
                    href={clinicConfig.mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex min-h-[44px] items-center text-sm font-semibold text-emerald-deep underline underline-offset-4 hover:text-emerald"
                  >
                    Lihat Ulasan di Google Maps
                  </a>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-lg border border-dashed border-border-strong bg-white p-5 text-[0.9375rem] text-ink-muted">
                <div className="font-semibold text-ink">Dokter Estetika</div>
                <p className="mt-1.5">
                  [Foto asli, nama lengkap &amp; jadwal praktik dokter resmi]
                </p>
              </div>
              <div className="rounded-lg border border-dashed border-border-strong bg-white p-5 text-[0.9375rem] text-ink-muted">
                <div className="font-semibold text-ink">
                  Tim Terapis Spa &amp; Facial
                </div>
                <p className="mt-1.5">
                  [Foto asli tim &amp; spesialisasi perawatan muslimah]
                </p>
              </div>
              <div className="rounded-lg border border-dashed border-border-strong bg-white p-5 text-[0.9375rem] text-ink-muted">
                <div className="font-semibold text-ink">
                  Ulasan Google Maps ({clinicConfig.ratingScore})
                </div>
                <p className="mt-1.5">
                  [Impor kutipan ulasan asli dari {clinicConfig.ratingReviewCount}{" "}
                  Google Maps klinik]
                </p>
                <a
                  href={clinicConfig.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex min-h-[44px] items-center text-sm font-semibold text-emerald-deep underline underline-offset-4 hover:text-emerald"
                >
                  Lihat Ulasan di Google Maps
                </a>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 7. FAQ (#faq) */}
      <section id="faq" className="border-b border-border bg-white py-12 md:py-16">
        <div className="mx-auto max-w-[780px] px-4 sm:px-6 lg:px-9">
          <p className="mb-1.5 text-sm font-semibold text-gold-text">
            Pertanyaan Umum
          </p>
          <h2 className="mb-5 font-display text-[clamp(1.55rem,3vw,2.3rem)] font-normal leading-[1.14] tracking-[-0.015em] text-ink">
            Informasi Sebelum Berkunjung
          </h2>
          <FaqAccordion items={clinicConfig.faqs} />
        </div>
      </section>

      {/* 8. Reservasi di bagian akhir (#booking) */}
      <section id="booking" className="on-dark bg-emerald-deep py-12 text-white md:py-16">
        <div className="mx-auto grid max-w-[1120px] grid-cols-1 items-start gap-8 px-4 sm:px-6 lg:grid-cols-2 lg:gap-12 lg:px-9">
          <div className="flex flex-col gap-4">
            <div>
              <p className="mb-1.5 text-sm font-semibold text-gold-on-dark">
                Reservasi Jadwal
              </p>
              <h2 className="font-display text-[clamp(1.55rem,3vw,2.3rem)] font-normal leading-[1.14] tracking-[-0.015em] text-white">
                Sudah Kenal Klinik Kami? Amankan Jadwal Kunjungan Anda
              </h2>
            </div>
            <p className="max-w-[56ch] text-base text-[#E4EFE9]">
              Pilih tanggal dan jam yang sesuai. Slot otomatis terkunci
              berdasarkan total durasi perawatan Anda, dan pembayaran dilakukan
              langsung di klinik tanpa uang muka online.
            </p>

            <BookingCartDrawer
              entries={selectedEntries}
              slotIntervalMinutes={settings.slot_interval_minutes}
              onChangeQty={changeQty}
              onRemove={removeService}
              tone="dark"
            />

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="#layanan"
                className="inline-flex min-h-[44px] items-center text-sm font-semibold text-gold-on-dark underline underline-offset-4 hover:text-white"
              >
                Ubah pilihan layanan
              </a>
              <a
                href={waInquiryUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[var(--btn-radius)] border border-[#E4EFE9] bg-transparent px-4 text-sm font-semibold whitespace-nowrap text-white no-underline transition-colors hover:bg-white/10"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                <span>Tanya Admin via WA</span>
              </a>
            </div>
          </div>

          <BookingForm
            selectedEntries={selectedEntries}
            settings={settings}
            closedDates={closedDates}
            initialTodayDate={initialTodayDate}
            initialNowTime={initialNowTime}
            isDemoMode={isDemoMode}
            idPrefix="home-booking"
          />
        </div>
      </section>
    </>
  );
}
