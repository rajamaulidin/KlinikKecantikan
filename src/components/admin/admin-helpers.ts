import type {
  BookingStatus,
  ClinicSettings,
  DayOfWeekKey,
  PaymentMethod,
  PaymentStatus,
  WeeklyHours,
} from "@/lib/types";

export const CLINIC_SETTINGS_SINGLETON_ID =
  "00000000-0000-4000-8000-000000000001";

export function isSupabaseEnvConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim(),
  );
}

export const BOOKING_STATUS_META: Record<
  BookingStatus,
  { label: string; badgeClass: string; shortLabel: string }
> = {
  pending: {
    label: "Menunggu Konfirmasi",
    shortLabel: "Menunggu",
    badgeClass:
      "bg-[#FEF7E6] text-[var(--gold-text)] border border-[#D9B675]",
  },
  confirmed: {
    label: "Dikonfirmasi",
    shortLabel: "Dikonfirmasi",
    badgeClass:
      "bg-[var(--ok-bg)] text-[var(--ok-text)] border border-[var(--ok-border)]",
  },
  completed: {
    label: "Selesai",
    shortLabel: "Selesai",
    badgeClass:
      "bg-[var(--surface-alt)] text-[var(--ink)] border border-[var(--border-strong)]",
  },
  cancelled: {
    label: "Dibatalkan",
    shortLabel: "Dibatalkan",
    badgeClass:
      "bg-[var(--error-bg)] text-[var(--error)] border border-[#E5B2B2]",
  },
};

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; badgeClass: string }
> = {
  unpaid: {
    label: "Belum Bayar",
    badgeClass:
      "bg-[#FEF7E6] text-[var(--gold-text)] border border-[#D9B675]",
  },
  paid: {
    label: "Lunas",
    badgeClass:
      "bg-[var(--ok-bg)] text-[var(--ok-text)] border border-[var(--ok-border)]",
  },
  void: {
    label: "Void",
    badgeClass:
      "bg-[var(--error-bg)] text-[var(--error)] border border-[#E5B2B2]",
  },
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  tunai: "Tunai",
  qris: "QRIS",
  transfer: "Transfer Bank",
};

export const DAY_OF_WEEK_LIST: Array<{ key: DayOfWeekKey; label: string }> = [
  { key: "mon", label: "Senin" },
  { key: "tue", label: "Selasa" },
  { key: "wed", label: "Rabu" },
  { key: "thu", label: "Kamis" },
  { key: "fri", label: "Jumat" },
  { key: "sat", label: "Sabtu" },
  { key: "sun", label: "Minggu" },
];

export const DEFAULT_WEEKLY_HOURS: WeeklyHours = {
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
};

export const DEFAULT_CLINIC_SETTINGS: ClinicSettings = {
  id: CLINIC_SETTINGS_SINGLETON_ID,
  timezone: "Asia/Jakarta",
  weekly_hours: DEFAULT_WEEKLY_HOURS,
  slot_interval_minutes: 30,
  default_slot_capacity: 2,
  min_lead_time_minutes: 60,
  max_advance_days: 30,
  promo_banner_enabled: false,
  promo_banner_text: null,
  default_receipt_width: 58,
  created_at: "",
  updated_at: "",
};

export function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = Date.UTC(y, m - 1, d + deltaDays);
  const next = new Date(utc);
  return [
    next.getUTCFullYear(),
    String(next.getUTCMonth() + 1).padStart(2, "0"),
    String(next.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

export function getMonthRangeForDate(isoDate: string): {
  startDate: string;
  endDate: string;
  label: string;
} {
  const [y, m] = isoDate.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const monthPadded = String(m).padStart(2, "0");
  const anchor = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0));
  const label = new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(anchor);

  return {
    startDate: `${y}-${monthPadded}-01`,
    endDate: `${y}-${monthPadded}-${String(lastDay).padStart(2, "0")}`,
    label,
  };
}

export function slugifyIndonesian(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export function mapRpcError(error: unknown): {
  code: string;
  message: string;
} {
  const rawMessage =
    typeof error === "string"
      ? error
      : error &&
          typeof error === "object" &&
          "message" in error &&
          typeof (error as { message: unknown }).message === "string"
        ? (error as { message: string }).message
        : "Terjadi kendala saat memproses permintaan. Silakan coba lagi.";

  const knownCodes = [
    "INVOICE_PAID_MUST_VOID",
    "PACKAGE_ALREADY_USED",
    "INSUFFICIENT_STOCK",
    "INSUFFICIENT_PACKAGE_SESSIONS",
    "INSUFFICIENT_CASH",
    "PACKAGE_EXPIRED",
    "PACKAGE_NOT_ACTIVE",
    "INVOICE_VOID_IMMUTABLE",
    "INVALID_STATUS_TRANSITION",
    "SLOT_FULL",
    "DATE_CLOSED",
    "INVALID_SLOT",
    "BOOKING_NOT_FOUND",
    "INVOICE_NOT_FOUND",
    "UNAUTHORIZED",
  ];

  for (const code of knownCodes) {
    if (rawMessage.includes(code)) {
      const idx = rawMessage.indexOf(`${code}:`);
      const cleaned =
        idx >= 0
          ? rawMessage.slice(idx + code.length + 1).trim()
          : rawMessage;
      return { code, message: cleaned || rawMessage };
    }
  }

  return {
    code: "UNKNOWN",
    message:
      "Terjadi kendala saat memproses permintaan. Silakan coba lagi beberapa saat.",
  };
}

export function escapeCsvCell(
  value: string | number | null | undefined,
): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
