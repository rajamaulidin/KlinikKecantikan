import type {
  AvailableSlot,
  ClinicSettings,
  ClosedDate,
  CreateBookingRpcItem,
  DayOfWeekKey,
  Service,
  ServiceCategory,
  StaffProfile,
} from "@/lib/types";
import {
  calculateSlotSpan,
  clampRemainingCapacity,
  getClinicNow,
  isDateWithinBookingWindow,
  minutesToTime,
  parseTimeToMinutes,
} from "@/lib/time";

export function hasSupabasePublicEnv(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return false;
  if (url.includes("your-project") || anonKey.includes("your-anon-key")) {
    return false;
  }
  return true;
}

const DEMO_TIMESTAMP = "2026-01-01T00:00:00.000Z";

export const DEMO_CLINIC_SETTINGS: ClinicSettings = {
  id: "00000000-0000-4000-8000-000000000001",
  timezone: "Asia/Jakarta",
  weekly_hours: {
    mon: {
      is_open: true,
      open_time: "09:30",
      close_time: "18:00",
      break_start: null,
      break_end: null,
    },
    tue: {
      is_open: true,
      open_time: "09:30",
      close_time: "18:00",
      break_start: null,
      break_end: null,
    },
    wed: {
      is_open: true,
      open_time: "09:30",
      close_time: "18:00",
      break_start: null,
      break_end: null,
    },
    thu: {
      is_open: true,
      open_time: "09:30",
      close_time: "18:00",
      break_start: null,
      break_end: null,
    },
    fri: {
      is_open: true,
      open_time: "09:30",
      close_time: "18:00",
      break_start: "12:00",
      break_end: "13:30",
    },
    sat: {
      is_open: true,
      open_time: "09:30",
      close_time: "18:00",
      break_start: null,
      break_end: null,
    },
    sun: {
      is_open: true,
      open_time: "09:30",
      close_time: "17:00",
      break_start: null,
      break_end: null,
    },
  },
  slot_interval_minutes: 30,
  default_slot_capacity: 2,
  min_lead_time_minutes: 60,
  max_advance_days: 30,
  promo_banner_enabled: false,
  promo_banner_text:
    "Reservasi online tersedia setiap hari tanpa uang muka. Pembayaran dilakukan langsung di klinik melalui Tunai, QRIS, atau Transfer.",
  default_receipt_width: 58,
  created_at: DEMO_TIMESTAMP,
  updated_at: DEMO_TIMESTAMP,
};

export const DEMO_CLOSED_DATES: ClosedDate[] = [];

export const DEMO_CATEGORIES: ServiceCategory[] = [
  {
    id: "20000000-0000-4000-8000-000000000001",
    name: "Perawatan Wajah",
    sort_order: 1,
    is_active: true,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000002",
    name: "Spa & Relaksasi",
    sort_order: 2,
    is_active: true,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000003",
    name: "Terapi Cahaya",
    sort_order: 3,
    is_active: true,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
  {
    id: "20000000-0000-4000-8000-000000000004",
    name: "Layanan Dokter",
    sort_order: 4,
    is_active: true,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
];

export const DEMO_SERVICES: Service[] = [
  {
    id: "30000000-0000-4000-8000-000000000001",
    category_id: "20000000-0000-4000-8000-000000000002",
    name: "Facial Relaksasi & Pembersihan",
    slug: "facial-relaksasi-pembersihan",
    description:
      "Pembersihan mendalam, ekstraksi lembut, pijat relaksasi ringan, dan masker penenang di ruang perawatan tertutup.",
    duration_minutes: 60,
    price: 135000,
    is_starting_price: false,
    image_url: "/images/facial.jpg",
    is_featured: true,
    is_active: true,
    sort_order: 1,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
  {
    id: "30000000-0000-4000-8000-000000000002",
    category_id: "20000000-0000-4000-8000-000000000001",
    name: "Acne Deep Cleansing Facial",
    slug: "acne-deep-cleansing-facial",
    description:
      "Perawatan khusus kulit berjerawat dan berminyak dengan ekstraksi higienis serta masker anti-inflamasi.",
    duration_minutes: 60,
    price: 165000,
    is_starting_price: false,
    image_url: "/images/facial.jpg",
    is_featured: true,
    is_active: true,
    sort_order: 2,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
  {
    id: "30000000-0000-4000-8000-000000000003",
    category_id: "20000000-0000-4000-8000-000000000001",
    name: "Mesoglow Facial",
    slug: "mesoglow-facial",
    description:
      "Infusi serum nutrisi tanpa jarum untuk membantu kulit tampak lebih cerah, lembap, dan segar merata.",
    duration_minutes: 60,
    price: 250000,
    is_starting_price: false,
    image_url: "/images/products.jpg",
    is_featured: true,
    is_active: true,
    sort_order: 3,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
  {
    id: "30000000-0000-4000-8000-000000000004",
    category_id: "20000000-0000-4000-8000-000000000001",
    name: "Chemical Peeling",
    slug: "chemical-peeling",
    description:
      "Eksfoliasi terkontrol untuk membantu meratakan tekstur kulit, mengurangi komedo, dan memudarkan noda bekas jerawat.",
    duration_minutes: 45,
    price: 225000,
    is_starting_price: true,
    image_url: "/images/products.jpg",
    is_featured: true,
    is_active: true,
    sort_order: 4,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
  {
    id: "30000000-0000-4000-8000-000000000005",
    category_id: "20000000-0000-4000-8000-000000000003",
    name: "LED Light Therapy",
    slug: "led-light-therapy",
    description:
      "Terapi cahaya hangat tanpa jarum untuk menenangkan kulit sensitif, membantu pemulihan jerawat, dan relaksasi.",
    duration_minutes: 30,
    price: 95000,
    is_starting_price: false,
    image_url: "/images/led.jpg",
    is_featured: false,
    is_active: true,
    sort_order: 5,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
  {
    id: "30000000-0000-4000-8000-000000000006",
    category_id: "20000000-0000-4000-8000-000000000004",
    name: "Skin Booster Hydrating",
    slug: "skin-booster-hydrating",
    description:
      "Tindakan hidrasi kulit mendalam yang didahului konsultasi singkat untuk menyesuaikan dosis dengan kondisi kulit.",
    duration_minutes: 60,
    price: 450000,
    is_starting_price: true,
    image_url: "/images/hero.jpg",
    is_featured: true,
    is_active: true,
    sort_order: 6,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
  {
    id: "30000000-0000-4000-8000-000000000007",
    category_id: "20000000-0000-4000-8000-000000000002",
    name: "Facial & Spa Muslimah Signature",
    slug: "facial-spa-muslimah-signature",
    description:
      "Rangkaian lengkap pembersihan wajah, terapi uap lembut, masker kolagen, dan relaksasi bahu di ruang privat khusus wanita.",
    duration_minutes: 90,
    price: 285000,
    is_starting_price: false,
    image_url: "/images/interior.jpg",
    is_featured: true,
    is_active: true,
    sort_order: 7,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
  {
    id: "30000000-0000-4000-8000-000000000008",
    category_id: "20000000-0000-4000-8000-000000000004",
    name: "Konsultasi & Perawatan Bekas Jerawat",
    slug: "konsultasi-perawatan-bekas-jerawat",
    description:
      "Sesi konsultasi mendalam dilanjutkan kombinasi pembersihan, peeling ringan, dan terapi cahaya pemulihan.",
    duration_minutes: 120,
    price: 390000,
    is_starting_price: true,
    image_url: "/images/hero.jpg",
    is_featured: false,
    is_active: true,
    sort_order: 8,
    created_at: DEMO_TIMESTAMP,
    updated_at: DEMO_TIMESTAMP,
  },
];

export const DEMO_STAFF_PROFILES: StaffProfile[] = [];

export function isPlaceholderStaffProfile(profile: StaffProfile): boolean {
  const combined = `${profile.name} ${profile.role_title} ${profile.bio ?? ""}`.toLowerCase();
  return (
    combined.includes("lengkapi nama resmi") ||
    combined.includes("lengkapi profil resmi") ||
    combined.includes("ganti nama lengkap")
  );
}

interface DemoBookingEntry {
  date: string;
  startMin: number;
  endMin: number;
}

const demoBookingsByDate = new Map<string, DemoBookingEntry[]>();

const DAY_KEYS: DayOfWeekKey[] = [
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
];

export function getDayOfWeekKey(dateStr: string): DayOfWeekKey | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }
  return DAY_KEYS[utcDate.getUTCDay()] ?? null;
}

export function computeDemoAvailableSlots(
  dateStr: string,
  durationMinutes: number,
  settings: ClinicSettings = DEMO_CLINIC_SETTINGS,
  closedDates: ClosedDate[] = DEMO_CLOSED_DATES,
): AvailableSlot[] {
  if (durationMinutes < 1) return [];

  try {
    if (!isDateWithinBookingWindow(dateStr, settings.max_advance_days, settings.timezone)) {
      return [];
    }
  } catch {
    return [];
  }

  if (closedDates.some((d) => d.closed_date === dateStr)) {
    return [];
  }

  const dayKey = getDayOfWeekKey(dateStr);
  if (!dayKey) return [];

  const daySchedule = settings.weekly_hours[dayKey];
  if (!daySchedule || !daySchedule.is_open || !daySchedule.open_time || !daySchedule.close_time) {
    return [];
  }

  let openMin: number;
  let closeMin: number;
  try {
    openMin = parseTimeToMinutes(daySchedule.open_time);
    closeMin = parseTimeToMinutes(daySchedule.close_time);
  } catch {
    return [];
  }

  if (closeMin <= openMin) return [];

  let breakStartMin: number | null = null;
  let breakEndMin: number | null = null;
  if (daySchedule.break_start && daySchedule.break_end) {
    try {
      const bStart = parseTimeToMinutes(daySchedule.break_start);
      const bEnd = parseTimeToMinutes(daySchedule.break_end);
      if (bEnd > bStart) {
        breakStartMin = bStart;
        breakEndMin = bEnd;
      }
    } catch {
      // Ignore malformed break values in demo mode
    }
  }

  const hasBreak = breakStartMin !== null && breakEndMin !== null;
  const interval = Math.max(15, settings.slot_interval_minutes);
  const slotSpan = calculateSlotSpan(durationMinutes, interval);
  const spanMinutes = slotSpan * interval;

  const clinicNow = getClinicNow(settings.timezone);
  const isToday = dateStr === clinicNow.date;
  const earliestTodayMin = isToday
    ? parseTimeToMinutes(clinicNow.time) + settings.min_lead_time_minutes
    : -1;

  const existingBookings = demoBookingsByDate.get(dateStr) ?? [];
  const slots: AvailableSlot[] = [];

  let cursor = openMin;
  while (cursor + spanMinutes <= closeMin) {
    if (
      hasBreak &&
      breakStartMin !== null &&
      breakEndMin !== null &&
      cursor >= breakStartMin &&
      cursor < breakEndMin
    ) {
      cursor = breakEndMin;
      continue;
    }

    const candidateEnd = cursor + spanMinutes;

    if (
      hasBreak &&
      breakStartMin !== null &&
      breakEndMin !== null &&
      cursor < breakEndMin &&
      candidateEnd > breakStartMin
    ) {
      cursor = breakEndMin;
      continue;
    }

    if (!isToday || cursor >= earliestTodayMin) {
      let minRemaining = settings.default_slot_capacity;

      for (let subIdx = 0; subIdx < slotSpan; subIdx += 1) {
        const subStart = cursor + subIdx * interval;
        const subEnd = subStart + interval;

        const used = existingBookings.filter(
          (booking) => booking.startMin < subEnd && booking.endMin > subStart,
        ).length;

        minRemaining = Math.min(minRemaining, settings.default_slot_capacity - used);
      }

      slots.push({
        slot_time: minutesToTime(cursor),
        end_time: minutesToTime(candidateEnd),
        remaining_capacity: clampRemainingCapacity(minRemaining),
      });
    }

    cursor += interval;
  }

  return slots;
}

export type DemoBookingResult =
  | {
      ok: true;
      bookingCode: string;
      endTime: string;
      slotSpan: number;
      totalDurationMinutes: number;
    }
  | {
      ok: false;
      code: "DATE_CLOSED" | "INVALID_SLOT" | "SLOT_FULL" | "INVALID_SERVICE";
      message: string;
    };

export function createDemoBooking(params: {
  date: string;
  slotTime: string;
  items: CreateBookingRpcItem[];
}): DemoBookingResult {
  const settings = DEMO_CLINIC_SETTINGS;
  let totalDurationMinutes = 0;

  for (const item of params.items) {
    const svc = DEMO_SERVICES.find((s) => s.id === item.service_id && s.is_active);
    if (!svc) {
      return {
        ok: false,
        code: "INVALID_SERVICE",
        message: "Layanan yang dipilih tidak ditemukan. Muat ulang halaman lalu coba lagi.",
      };
    }
    totalDurationMinutes += svc.duration_minutes * item.qty;
  }

  if (DEMO_CLOSED_DATES.some((d) => d.closed_date === params.date)) {
    return {
      ok: false,
      code: "DATE_CLOSED",
      message: "Klinik tutup pada tanggal yang dipilih. Silakan pilih tanggal lain.",
    };
  }

  const dayKey = getDayOfWeekKey(params.date);
  const daySchedule = dayKey ? settings.weekly_hours[dayKey] : null;
  if (!daySchedule || !daySchedule.is_open) {
    return {
      ok: false,
      code: "DATE_CLOSED",
      message: "Klinik tidak beroperasi pada hari tersebut. Silakan pilih tanggal lain.",
    };
  }

  const slots = computeDemoAvailableSlots(params.date, totalDurationMinutes, settings, DEMO_CLOSED_DATES);
  const matched = slots.find((slot) => slot.slot_time === params.slotTime);

  if (!matched) {
    return {
      ok: false,
      code: "INVALID_SLOT",
      message:
        "Jam yang dipilih di luar jam operasional, memotong jam istirahat, atau melewati batas waktu pemesanan.",
    };
  }

  if (matched.remaining_capacity < 1) {
    return {
      ok: false,
      code: "SLOT_FULL",
      message:
        "Kapasitas slot pada jam tersebut sudah penuh. Silakan pilih jam lain yang tersedia.",
    };
  }

  const slotSpan = calculateSlotSpan(totalDurationMinutes, settings.slot_interval_minutes);
  const startMin = parseTimeToMinutes(matched.slot_time);
  const endMin = parseTimeToMinutes(matched.end_time);

  const list = demoBookingsByDate.get(params.date) ?? [];
  list.push({ date: params.date, startMin, endMin });
  demoBookingsByDate.set(params.date, list);

  const dateStamp = params.date.replace(/-/g, "").slice(2);
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const bookingCode = `BK-${dateStamp}-${suffix}`;

  return {
    ok: true,
    bookingCode,
    endTime: matched.end_time,
    slotSpan,
    totalDurationMinutes,
  };
}
