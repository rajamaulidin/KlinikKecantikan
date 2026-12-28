import Image from "next/image";
import { clinicConfig } from "@/config/clinic";
import { buildBookingWhatsAppUrl } from "@/lib/whatsapp";

export function SiteFooter() {
  const waInquiryUrl = buildBookingWhatsAppUrl({
    phone: clinicConfig.whatsappNumber,
    template: "inquiry",
    clinicName: clinicConfig.name,
  });

  return (
    <footer
      id="lokasi"
      className="on-dark border-t-[3px] border-gold-fill bg-emerald-deep py-11 text-white"
    >
      <div className="mx-auto grid max-w-[1120px] grid-cols-1 gap-7 px-4 sm:px-6 md:grid-cols-[1.3fr_1fr_1fr] lg:px-9">
        <div className="flex flex-col gap-3">
          <a
            href="#beranda"
            className="inline-flex min-h-[44px] items-center gap-2.5 text-white no-underline"
            aria-label={`${clinicConfig.name}, kembali ke atas`}
          >
            <Image
              src={clinicConfig.logoPath}
              alt=""
              aria-hidden="true"
              width={44}
              height={44}
              className="h-11 w-11 shrink-0 rounded-full border-2 border-gold-fill bg-white object-contain p-1"
            />
            <span className="leading-[1.12]">
              <span className="block font-display text-base font-bold tracking-[0.1em] text-white">
                {clinicConfig.shortName}
              </span>
              <span className="block text-xs text-[#E4EFE9]">
                {clinicConfig.subtitle}
              </span>
            </span>
          </a>
          <p className="max-w-[44ch] text-[0.9375rem] text-[#E4EFE9]">
            Skin Clinic &amp; Spa Center di Banda Aceh. Melayani perawatan kulit
            dan relaksasi spa dengan ruang nyaman serta jadwal tertata.
          </p>
        </div>

        <div>
          <h2 className="mb-2 font-display text-[1.15rem] font-normal text-gold-on-dark">
            Lokasi &amp; Jam Buka
          </h2>
          <p className="mb-1.5 text-[0.9375rem] text-white">
            {clinicConfig.address}
          </p>
          {clinicConfig.openingHoursDisplay.map((row) => (
            <p
              key={row.days}
              className="mb-1 text-[0.9375rem] text-[#E4EFE9]"
            >
              {row.days}: {row.hours}
            </p>
          ))}
          <a
            href={clinicConfig.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex min-h-[44px] items-center text-[0.9375rem] font-medium text-gold-on-dark underline underline-offset-4 hover:text-white"
          >
            Buka Lokasi di Google Maps
          </a>
        </div>

        <div>
          <h2 className="mb-2 font-display text-[1.15rem] font-normal text-gold-on-dark">
            Kontak &amp; Navigasi
          </h2>
          <div className="flex flex-col">
            <a
              href={waInquiryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center text-[0.9375rem] text-[#E4EFE9] no-underline hover:underline"
            >
              WhatsApp Admin: {clinicConfig.whatsappDisplay}
            </a>
            <a
              href="#layanan"
              className="inline-flex min-h-[44px] items-center text-[0.9375rem] text-[#E4EFE9] no-underline hover:underline"
            >
              Lihat Daftar Layanan
            </a>
            <a
              href="#booking"
              className="inline-flex min-h-[44px] items-center text-[0.9375rem] text-[#E4EFE9] no-underline hover:underline"
            >
              Reservasi Jadwal Online
            </a>
            <a
              href="#faq"
              className="inline-flex min-h-[44px] items-center text-[0.9375rem] text-[#E4EFE9] no-underline hover:underline"
            >
              Pertanyaan Umum
            </a>
          </div>
        </div>
      </div>

      <div className="mx-auto mt-8 max-w-[1120px] px-4 sm:px-6 lg:px-9">
        <div className="border-t border-white/20 pt-4 text-[0.8125rem] leading-relaxed text-[#E4EFE9]">
          {clinicConfig.publicDataNotice} Foto interior, perawatan, dan produk
          adalah visual demo ramah muslimah sebelum diganti foto resmi klinik;
          foto tampak depan adalah foto asli gedung klinik.
        </div>
      </div>
    </footer>
  );
}
