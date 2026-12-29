export type ThemePreset =
  | "burgundy-editorial"
  | "emerald-editorial"
  | "clinical-emerald";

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
  brandTint: string;
  onDarkMuted: string;
  mediaBg: string;
  white: string;
  border: string;
  borderStrong: string;
  error: string;
  errorBg: string;
  okBg: string;
  okText: string;
  okBorder: string;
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
  publicDataNotice: string;
  receiptFooter: string;
  defaultTimezone: ClinicTimezone;
  metrics: ClinicMetric[];
  gallery: ClinicGalleryItem[];
  testimonials: ClinicTestimonial[];
  faqs: ClinicFaqItem[];
  seo: ClinicSeoConfig;
}

const BURGUNDY_WCAG_COLORS = {
  emerald: "#6E1D34",
  emeraldDeep: "#4A1222",
  emeraldHover: "#5B172A",
  goldText: "#7A561E",
  goldTextWhite: "#8A6122",
  goldOnDark: "#E8C67E",
  goldFill: "#C99746",
  ink: "#1C1517",
  inkMuted: "#544348",
  surface: "#FAF7F5",
  surfaceAlt: "#F6ECEF",
  brandTint: "#F6ECEF",
  onDarkMuted: "#F1E3E7",
  mediaBg: "#EFEAE7",
  white: "#FFFFFF",
  border: "#DFCDD2",
  borderStrong: "#9C7D86",
  error: "#9B1C1C",
  errorBg: "#FEF2F2",
  okBg: "#EAF4EE",
  okText: "#0F5132",
  okBorder: "#96C7AC",
} as const;

const EMERALD_WCAG_COLORS = {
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
  brandTint: "#EAF4EE",
  onDarkMuted: "#E4EFE9",
  mediaBg: "#DCE5DF",
  white: "#FFFFFF",
  border: "#C4D2C8",
  borderStrong: "#6A8073",
  error: "#9B1C1C",
  errorBg: "#FEF2F2",
  okBg: "#EAF4EE",
  okText: "#0F5132",
  okBorder: "#96C7AC",
} as const;

export const THEME_PRESETS: Record<ThemePreset, ClinicThemeTokens> = {
  "burgundy-editorial": {
    ...BURGUNDY_WCAG_COLORS,
    btnRadius: "6px",
    mediaRadius: "8px",
    heroTone: "light",
  },
  "emerald-editorial": {
    ...EMERALD_WCAG_COLORS,
    btnRadius: "4px",
    mediaRadius: "6px",
    heroTone: "light",
  },
  "clinical-emerald": {
    ...EMERALD_WCAG_COLORS,
    btnRadius: "8px",
    mediaRadius: "10px",
    heroTone: "dark",
  },
};

export function resolveThemePreset(raw?: string): ThemePreset {
  if (raw === "emerald-editorial") {
    return "emerald-editorial";
  }
  if (raw === "clinical-emerald") {
    return "clinical-emerald";
  }
  return "burgundy-editorial";
}

function formatWhatsappDisplay(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const normalized = digits.startsWith("0")
    ? `62${digits.slice(1)}`
    : digits.startsWith("62")
      ? digits
      : `62${digits}`;
  const local = normalized.slice(2);
  if (local.length >= 10) {
    return `+62 ${local.slice(0, 3)}-${local.slice(3, 7)}-${local.slice(7)}`;
  }
  if (local.length >= 7) {
    return `+62 ${local.slice(0, 3)}-${local.slice(3)}`;
  }
  return `+${normalized}`;
}

const resolvedTheme = resolveThemePreset(process.env.NEXT_PUBLIC_CLINIC_THEME);
const resolvedName =
  process.env.NEXT_PUBLIC_CLINIC_NAME?.trim() || "Aluna Aesthetics";
const resolvedSiteUrl =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000";
const resolvedWhatsapp =
  process.env.NEXT_PUBLIC_CLINIC_WHATSAPP?.trim() || "6283121924078";
const resolvedInstagram =
  process.env.NEXT_PUBLIC_CLINIC_INSTAGRAM?.trim() || "";

export const clinicConfig: ClinicConfig = {
  name: resolvedName,
  shortName: resolvedName.toUpperCase(),
  subtitle: "Beauty & Skin Clinic",
  tagline: "Perawatan Kulit & Spa Ramah Muslimah di Banda Aceh",
  description:
    "Ruang perawatan privat dengan jadwal reservasi real-time. Pelajari layanan kami dan amankan jam kunjungan Anda tanpa menunggu antrean chat.",
  theme: resolvedTheme,
  themeTokens: THEME_PRESETS[resolvedTheme],
  logoPath: "/images/aluna-logo.png",
  heroImagePath: "/images/hero.jpg",
  facadeImagePath: "/images/facade.jpg",
  interiorImagePath: "/images/interior.jpg",
  whatsappNumber: resolvedWhatsapp,
  whatsappDisplay: formatWhatsappDisplay(resolvedWhatsapp),
  address: "Jl. Contoh Raya No. 12, Banda Aceh (Alamat Demo)",
  shortAddress: "Jl. Contoh Raya No. 12, Banda Aceh",
  city: "Banda Aceh",
  region: "Aceh",
  mapsUrl: "https://www.google.com/maps/search/?api=1&query=Banda+Aceh",
  instagramHandle: resolvedInstagram,
  openingHoursDisplay: [
    { days: "Senin - Sabtu", hours: "09.30 - 18.00 WIB" },
    { days: "Minggu", hours: "09.30 - 17.00 WIB" },
  ],
  publicDataNotice:
    "Situs ini adalah simulasi demo white-label untuk Aluna Aesthetics. Seluruh nama, foto, alamat, tarif, dan jadwal operasional dapat disesuaikan sepenuhnya dengan identitas klinik Anda.",
  receiptFooter:
    "Terima kasih telah mempercayakan perawatan Anda di Aluna Aesthetics.",
  defaultTimezone: "Asia/Jakarta",
  metrics: [
    { label: "Hari Buka", value: "Setiap Hari" },
    { label: "Ruang Perawatan", value: "Privat Muslimah" },
    { label: "Sistem Jadwal", value: "Slot Real-Time" },
  ],
  gallery: [
    {
      src: "/images/interior.jpg",
      alt: "Ruang resepsionis Aluna Aesthetics bernuansa travertine krem, panel burgundy, dan aksen emas",
      width: 1200,
      height: 675,
      category: "interior",
    },
    {
      src: "/images/facade.jpg",
      alt: "Tampak depan ruko klinik Aluna Aesthetics bernuansa travertine dan burgundy",
      width: 1200,
      height: 900,
      category: "facade",
    },
    {
      src: "/images/facial.jpg",
      alt: "Ruang perawatan facial privat ramah muslimah dengan terapis bersarung tangan",
      width: 800,
      height: 600,
      category: "treatment",
    },
    {
      src: "/images/led.jpg",
      alt: "Ruang terapi cahaya LED hangat dengan selimut burgundy untuk relaksasi kulit",
      width: 800,
      height: 533,
      category: "treatment",
    },
    {
      src: "/images/products.jpg",
      alt: "Rangkaian serum dan krim perawatan kulit klinik estetika",
      width: 800,
      height: 600,
      category: "products",
    },
  ],
  // Intentionally empty until verified client reviews are supplied at go-live.
  testimonials: [],
  faqs: [
    {
      question: "Apakah saya perlu booking sebelum datang ke klinik?",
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
    title: `${resolvedName} | Beauty & Skin Clinic Banda Aceh`,
    titleTemplate: `%s | ${resolvedName}`,
    description:
      "Reservasi online perawatan wajah, terapi cahaya, dan spa ramah muslimah di Aluna Aesthetics Banda Aceh.",
    siteUrl: resolvedSiteUrl,
    ogImage: "/images/hero.jpg",
    locale: "id_ID",
  },
};
