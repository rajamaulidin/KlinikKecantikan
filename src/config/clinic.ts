export type ThemePreset = "emerald-editorial" | "clinical-emerald";

export type ClinicTimezone =
  | "Asia/Jakarta"
  | "Asia/Makassar"
  | "Asia/Jayapura";

export interface ClinicThemeTokens {
  emerald: string;
  emeraldDeep: string;
  emeraldHover: string;
  goldText: string;
  goldTextWhite: string;
  goldOnDark: string;
  goldFill: string;
  ink: string;
  inkMuted: string;
  surface: string;
  surfaceAlt: string;
  white: string;
  border: string;
  borderStrong: string;
  error: string;
  errorBg: string;
  okBg: string;
  btnRadius: string;
  mediaRadius: string;
  heroTone: "light" | "dark";
}

export interface ClinicOpeningHourDisplay {
  days: string;
  hours: string;
}

export interface ClinicGalleryItem {
  src: string;
  alt: string;
  width: number;
  height: number;
  category: "interior" | "facade" | "treatment" | "products";
}

export interface ClinicTestimonial {
  author: string;
  dateLabel: string;
  quote: string;
  rating: number;
  source?: string;
}

export interface ClinicMetric {
  label: string;
  value: string;
}

export interface ClinicFaqItem {
  question: string;
  answer: string;
}

export interface ClinicSeoConfig {
  title: string;
  titleTemplate: string;
  description: string;
  siteUrl: string;
  ogImage: string;
  locale: string;
}

export interface ClinicConfig {
  name: string;
  shortName: string;
  subtitle: string;
  tagline: string;
  description: string;
  theme: ThemePreset;
  themeTokens: ClinicThemeTokens;
  logoPath: string;
  heroImagePath: string;
  facadeImagePath: string;
  interiorImagePath: string;
  whatsappNumber: string;
  whatsappDisplay: string;
  address: string;
  shortAddress: string;
  city: string;
  region: string;
  mapsUrl: string;
  instagramHandle: string;
  openingHoursDisplay: ClinicOpeningHourDisplay[];
  ratingScore: string;
  ratingReviewCount: string;
  publicDataNotice: string;
  receiptFooter: string;
  defaultTimezone: ClinicTimezone;
  metrics: ClinicMetric[];
  gallery: ClinicGalleryItem[];
  testimonials: ClinicTestimonial[];
  faqs: ClinicFaqItem[];
  seo: ClinicSeoConfig;
}

const SHARED_WCAG_COLORS = {
  emerald: "#006B47",
  emeraldDeep: "#004B32",
  emeraldHover: "#005739",
  goldText: "#7A561E",
  goldTextWhite: "#8A6122",
  goldOnDark: "#E8C67E",
  goldFill: "#C99746",
  ink: "#151817",
  inkMuted: "#43534B",
  surface: "#F7F8F6",
  surfaceAlt: "#EDF2EE",
  white: "#FFFFFF",
  border: "#C4D2C8",
  borderStrong: "#6A8073",
  error: "#9B1C1C",
  errorBg: "#FEF2F2",
  okBg: "#EAF4EE",
} as const;

export const THEME_PRESETS: Record<ThemePreset, ClinicThemeTokens> = {
  "emerald-editorial": {
    ...SHARED_WCAG_COLORS,
    btnRadius: "4px",
    mediaRadius: "6px",
    heroTone: "light",
  },
  "clinical-emerald": {
    ...SHARED_WCAG_COLORS,
    btnRadius: "8px",
    mediaRadius: "10px",
    heroTone: "dark",
  },
};

export function resolveThemePreset(raw?: string): ThemePreset {
  if (raw === "clinical-emerald") {
    return "clinical-emerald";
  }
  return "emerald-editorial";
}

const resolvedTheme = resolveThemePreset(process.env.NEXT_PUBLIC_CLINIC_THEME);
const resolvedName =
  process.env.NEXT_PUBLIC_CLINIC_NAME?.trim() ||
  "Xavier Aesthetic Skin Clinic & Spa Center";
const resolvedSiteUrl =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000";
const resolvedWhatsapp =
  process.env.NEXT_PUBLIC_CLINIC_WHATSAPP?.trim() || "6281360606252";
const resolvedInstagram =
  process.env.NEXT_PUBLIC_CLINIC_INSTAGRAM?.trim() || "";

export const clinicConfig: ClinicConfig = {
  name: resolvedName,
  shortName: "XAVIER AESTHETIC",
  subtitle: "Skin Clinic & Spa Center",
  tagline: "Perawatan Kulit & Spa Ramah Muslimah di Lambhuk, Banda Aceh",
  description:
    "Klinik perawatan kulit dan relaksasi spa di Jl. Teuku Iskandar, Lambhuk, Banda Aceh dengan ruang privat nyaman dan reservasi jadwal online.",
  theme: resolvedTheme,
  themeTokens: THEME_PRESETS[resolvedTheme],
  logoPath: "/images/xavier-logo.png",
  heroImagePath: "/images/hero.jpg",
  facadeImagePath: "/images/facade.jpg",
  interiorImagePath: "/images/interior.jpg",
  whatsappNumber: resolvedWhatsapp,
  whatsappDisplay: "+62 813-6060-6252",
  address: "Jl. Teuku Iskandar, Lambhuk, Kec. Ulee Kareng, Banda Aceh",
  shortAddress: "Jl. Teuku Iskandar, Lambhuk, Banda Aceh",
  city: "Banda Aceh",
  region: "Aceh",
  mapsUrl:
    "https://www.google.com/maps/search/?api=1&query=Xavier+Aesthetic+Skin+Clinic+%26+Spa+Center+Lambhuk+Banda+Aceh",
  instagramHandle: resolvedInstagram,
  openingHoursDisplay: [
    { days: "Senin - Sabtu", hours: "09.30 - 18.00 WIB" },
    { days: "Minggu", hours: "09.30 - 17.00 WIB" },
  ],
  ratingScore: "4.5 / 5",
  ratingReviewCount: "24+ ulasan Google",
  publicDataNotice:
    "Data penilaian Google (4.5/5 dari 24+ ulasan) dan jam operasional bersumber dari direktori publik per 2026.",
  receiptFooter:
    "Terima kasih telah mempercayakan perawatan Anda di Xavier Aesthetic Skin Clinic & Spa Center.",
  defaultTimezone: "Asia/Jakarta",
  metrics: [
    { label: "Penilaian Google", value: "4.5 / 5" },
    { label: "Ulasan Publik", value: "24+ ulasan" },
    { label: "Hari Buka", value: "Setiap Hari" },
  ],
  gallery: [
    {
      src: "/images/interior.jpg",
      alt: "Ruang resepsionis klinik bernuansa marmer krem, panel hijau emerald, dan aksen emas",
      width: 1200,
      height: 675,
      category: "interior",
    },
    {
      src: "/images/facade.jpg",
      alt: "Tampak depan gedung Xavier Aesthetic Skin Clinic & Spa Center di Lambhuk, Banda Aceh",
      width: 551,
      height: 421,
      category: "facade",
    },
    {
      src: "/images/facial.jpg",
      alt: "Ruang perawatan facial privat dengan terapis bersarung tangan untuk pasien berhijab",
      width: 800,
      height: 600,
      category: "treatment",
    },
    {
      src: "/images/led.jpg",
      alt: "Ruang terapi cahaya LED hangat untuk relaksasi dan perawatan kulit",
      width: 800,
      height: 533,
      category: "treatment",
    },
    {
      src: "/images/products.jpg",
      alt: "Rangkaian serum dan krim perawatan kulit klinik kecantikan",
      width: 800,
      height: 600,
      category: "products",
    },
  ],
  // Intentionally empty until verified Google Maps reviews are supplied at client go-live.
  testimonials: [],
  faqs: [
    {
      question: "Apakah saya perlu booking sebelum datang ke Lambhuk?",
      answer:
        "Disarankan booking terlebih dahulu agar ruang perawatan dan terapis sudah dipastikan untuk Anda tanpa antre lama. Jika ingin bertanya dulu sebelum memilih jadwal, Anda tetap dapat menghubungi admin melalui WhatsApp.",
    },
    {
      question:
        "Bagaimana jika saat konsultasi saya menambah produk atau perawatan?",
      answer:
        "Tidak masalah. Pesanan awal bersifat fleksibel. Tambahan tindakan atau produk skincare dapat langsung ditambahkan admin ke struk Anda sebelum pembayaran selesai.",
    },
    {
      question: "Apakah tersedia ruang yang nyaman untuk pasien muslimah?",
      answer:
        "Klinik menyediakan ruang perawatan tertutup yang menjaga privasi dan kenyamanan pasien sesuai kebutuhan masyarakat Banda Aceh.",
    },
    {
      question: "Metode pembayaran apa saja yang berlaku?",
      answer:
        "Pembayaran dilakukan langsung di klinik tanpa uang muka online, melalui Tunai, QRIS, atau Transfer Bank.",
    },
    {
      question: "Bagaimana cara mengecek sisa sesi paket perawatan?",
      answer:
        "Sisa kuota paket multi-sesi Anda tercatat di sistem klinik berdasarkan nomor WhatsApp dan tercantum kembali pada struk setiap kali pemakaian.",
    },
  ],
  seo: {
    title: `${resolvedName} | Perawatan Kulit & Spa Banda Aceh`,
    titleTemplate: `%s | ${resolvedName}`,
    description:
      "Reservasi online perawatan wajah, terapi cahaya, dan spa ramah muslimah di Xavier Aesthetic Skin Clinic & Spa Center, Jl. Teuku Iskandar, Lambhuk, Banda Aceh.",
    siteUrl: resolvedSiteUrl,
    ogImage: "/images/hero.jpg",
    locale: "id_ID",
  },
};
