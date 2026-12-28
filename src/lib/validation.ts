import { z } from "zod";
import { isValidPhoneID } from "./phone";
import { parseTimeToMinutes } from "./time";

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CONTROL_CHARS_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function sanitizeTextInput(value: string): string {
  return value.replace(CONTROL_CHARS_REGEX, "").trim();
}

export function isSafeMediaUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//") && !trimmed.includes("..");
  }
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.endsWith(".supabase.co") &&
      parsed.pathname.startsWith("/storage/v1/object/public/")
    );
  } catch {
    return false;
  }
}

const safeMediaUrlSchema = z
  .string()
  .trim()
  .max(500, "URL gambar maksimal 500 karakter.")
  .refine(isSafeMediaUrl, {
    message:
      "URL gambar harus berupa path lokal (/images/...) atau HTTPS dari Supabase Storage.",
  })
  .nullable()
  .optional();

const phoneSchema = z
  .string()
  .trim()
  .min(1, "Nomor WhatsApp wajib diisi.")
  .refine(isValidPhoneID, {
    message: "Format nomor WhatsApp Indonesia tidak valid (contoh: 0812xxxxxxxx).",
  });

const dateStringSchema = z
  .string()
  .regex(DATE_REGEX, "Format tanggal harus YYYY-MM-DD.");

const timeStringSchema = z
  .string()
  .regex(TIME_REGEX, "Format jam harus HH:MM.");

export const slotsQuerySchema = z.object({
  date: dateStringSchema,
  duration: z.coerce
    .number()
    .int("Durasi harus berupa angka bulat.")
    .min(1, "Durasi minimal 1 menit.")
    .max(480, "Durasi maksimal 480 menit."),
});

export const createBookingItemSchema = z.object({
  serviceId: z.string().uuid("ID perawatan tidak valid."),
  qty: z
    .number()
    .int("Jumlah harus berupa angka bulat.")
    .min(1, "Jumlah minimal 1.")
    .max(10, "Jumlah maksimal 10 per perawatan."),
});

export const createBookingSchema = z.object({
  date: dateStringSchema,
  slotTime: timeStringSchema,
  patientName: z
    .string()
    .transform(sanitizeTextInput)
    .pipe(
      z
        .string()
        .min(2, "Nama lengkap minimal 2 karakter.")
        .max(120, "Nama lengkap maksimal 120 karakter."),
    ),
  patientPhone: phoneSchema,
  notes: z
    .string()
    .transform(sanitizeTextInput)
    .pipe(z.string().max(500, "Catatan maksimal 500 karakter."))
    .nullable()
    .optional(),
  visitType: z.enum(["first_visit", "returning"]).nullable().optional(),
  items: z
    .array(createBookingItemSchema)
    .min(1, "Pilih minimal 1 perawatan untuk reservasi.")
    .max(20, "Maksimal 20 item perawatan per reservasi."),
  website: z.string().max(200).optional(),
});

export const rescheduleSchema = z.object({
  bookingId: z.string().uuid("ID booking tidak valid."),
  newDate: dateStringSchema,
  newSlotTime: timeStringSchema,
});

export const invoiceItemInputSchema = z.object({
  id: z.string().uuid().optional(),
  sourceType: z.enum([
    "service",
    "addon",
    "package_purchase",
    "package_redemption",
    "custom",
  ]),
  sourceId: z.string().uuid().nullable().optional(),
  itemName: z
    .string()
    .trim()
    .min(1, "Nama item wajib diisi.")
    .max(160, "Nama item maksimal 160 karakter."),
  unitPrice: z
    .number()
    .finite("Harga satuan tidak valid.")
    .min(0, "Harga satuan tidak boleh negatif."),
  qty: z
    .number()
    .int("Jumlah harus berupa angka bulat.")
    .min(1, "Jumlah minimal 1.")
    .max(100, "Jumlah maksimal 100."),
});

export const saveInvoiceSchema = z
  .object({
    invoiceId: z.string().uuid("ID invoice tidak valid."),
    items: z
      .array(invoiceItemInputSchema)
      .min(1, "Invoice harus memiliki minimal 1 item."),
    discountType: z.enum(["none", "amount", "percent"]),
    discountValue: z
      .number()
      .finite("Nilai diskon tidak valid.")
      .min(0, "Diskon tidak boleh negatif."),
    paymentMethod: z.enum(["tunai", "qris", "transfer"]).nullable(),
    cashReceived: z
      .number()
      .finite("Uang bayar tidak valid.")
      .min(0, "Uang bayar tidak boleh negatif.")
      .nullable()
      .optional(),
    notes: z.string().trim().max(500, "Catatan maksimal 500 karakter.").nullable().optional(),
    targetStatus: z.enum(["unpaid", "paid", "void"]),
    paidAtOverride: z.string().datetime().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.discountType === "percent" && data.discountValue > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountValue"],
        message: "Diskon persentase maksimal 100%.",
      });
    }
    if (data.targetStatus === "paid" && !data.paymentMethod) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["paymentMethod"],
        message: "Pilih metode pembayaran sebelum menandai Lunas.",
      });
    }
  });

export const serviceSchema = z.object({
  categoryId: z.string().uuid("Kategori tidak valid.").nullable().optional(),
  name: z
    .string()
    .trim()
    .min(2, "Nama perawatan minimal 2 karakter.")
    .max(120, "Nama perawatan maksimal 120 karakter."),
  slug: z
    .string()
    .trim()
    .min(2, "Slug minimal 2 karakter.")
    .max(140, "Slug maksimal 140 karakter.")
    .regex(SLUG_REGEX, "Slug hanya boleh berisi huruf kecil, angka, dan tanda hubung."),
  description: z.string().trim().max(1000).nullable().optional(),
  durationMinutes: z
    .number()
    .int("Durasi harus berupa angka bulat.")
    .min(15, "Durasi minimal 15 menit.")
    .max(480, "Durasi maksimal 480 menit."),
  price: z
    .number()
    .int("Harga harus berupa angka bulat.")
    .min(0, "Harga tidak boleh negatif."),
  isStartingPrice: z.boolean().default(false),
  imageUrl: safeMediaUrlSchema,
  isFeatured: z.boolean().default(false),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
});

export const addonProductSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Nama produk minimal 2 karakter.")
      .max(120, "Nama produk maksimal 120 karakter."),
    description: z.string().trim().max(600).nullable().optional(),
    defaultPrice: z
      .number()
      .int("Harga harus berupa angka bulat.")
      .min(0, "Harga tidak boleh negatif."),
    trackStock: z.boolean().default(false),
    stockQty: z
      .number()
      .int("Stok harus berupa angka bulat.")
      .min(0, "Stok tidak boleh negatif.")
      .nullable()
      .optional(),
    lowStockThreshold: z
      .number()
      .int("Batas stok menipis harus berupa angka bulat.")
      .min(0, "Batas stok menipis tidak boleh negatif.")
      .default(5),
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.trackStock && (data.stockQty === null || data.stockQty === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["stockQty"],
        message: "Jumlah stok wajib diisi saat pelacakan stok aktif.",
      });
    }
  });

export const packageTemplateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama paket minimal 2 karakter.")
    .max(120, "Nama paket maksimal 120 karakter."),
  description: z.string().trim().max(600).nullable().optional(),
  serviceId: z.string().uuid("ID perawatan tidak valid.").nullable().optional(),
  totalSessions: z
    .number()
    .int("Jumlah sesi harus berupa angka bulat.")
    .min(2, "Paket multi-sesi minimal 2 sesi.")
    .max(100, "Jumlah sesi maksimal 100."),
  price: z
    .number()
    .int("Harga paket harus berupa angka bulat.")
    .min(0, "Harga paket tidak boleh negatif."),
  validityDays: z
    .number()
    .int("Masa berlaku harus berupa angka bulat.")
    .min(1, "Masa berlaku minimal 1 hari.")
    .max(3650, "Masa berlaku maksimal 3650 hari.")
    .nullable()
    .optional(),
  isActive: z.boolean().default(true),
});

export const dayScheduleSchema = z
  .object({
    is_open: z.boolean(),
    open_time: timeStringSchema.nullable(),
    close_time: timeStringSchema.nullable(),
    break_start: timeStringSchema.nullable().optional(),
    break_end: timeStringSchema.nullable().optional(),
  })
  .superRefine((day, ctx) => {
    if (!day.is_open) return;

    if (!day.open_time || !day.close_time) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["open_time"],
        message: "Jam buka dan jam tutup wajib diisi untuk hari buka.",
      });
      return;
    }

    const openMin = parseTimeToMinutes(day.open_time);
    const closeMin = parseTimeToMinutes(day.close_time);
    if (openMin >= closeMin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["close_time"],
        message: "Jam tutup harus lebih lambat daripada jam buka.",
      });
    }

    const hasBreakStart = Boolean(day.break_start);
    const hasBreakEnd = Boolean(day.break_end);
    if (hasBreakStart !== hasBreakEnd) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["break_start"],
        message: "Jam mulai dan selesai istirahat harus diisi berpasangan.",
      });
    } else if (day.break_start && day.break_end) {
      const breakStartMin = parseTimeToMinutes(day.break_start);
      const breakEndMin = parseTimeToMinutes(day.break_end);
      if (breakStartMin >= breakEndMin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["break_end"],
          message: "Jam selesai istirahat harus setelah jam mulai istirahat.",
        });
      }
      if (breakStartMin <= openMin || breakEndMin >= closeMin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["break_start"],
          message: "Jam istirahat harus berada di dalam jam operasional.",
        });
      }
    }
  });

export const clinicSettingsSchema = z.object({
  timezone: z.enum(["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"]),
  weeklyHours: z.record(z.string(), dayScheduleSchema),
  slotIntervalMinutes: z.number().int().min(15).max(240),
  defaultSlotCapacity: z.number().int().min(1).max(50),
  minLeadTimeMinutes: z.number().int().min(0).max(10080),
  maxAdvanceDays: z.number().int().min(1).max(365),
  promoBannerEnabled: z.boolean().default(false),
  promoBannerText: z.string().trim().max(240).nullable().optional(),
  defaultReceiptWidth: z.union([z.literal(58), z.literal(80)]),
});

export const staffProfileSchema = z.object({
  name: z.string().transform(sanitizeTextInput).pipe(z.string().min(2).max(120)),
  roleTitle: z.string().transform(sanitizeTextInput).pipe(z.string().min(2).max(120)),
  bio: z
    .string()
    .transform(sanitizeTextInput)
    .pipe(z.string().max(600))
    .nullable()
    .optional(),
  photoUrl: safeMediaUrlSchema,
  sortOrder: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
});

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type RescheduleInput = z.infer<typeof rescheduleSchema>;
export type SaveInvoiceInput = z.infer<typeof saveInvoiceSchema>;
export type ServiceInput = z.infer<typeof serviceSchema>;
export type AddonProductInput = z.infer<typeof addonProductSchema>;
export type PackageTemplateInput = z.infer<typeof packageTemplateSchema>;
export type ClinicSettingsInput = z.infer<typeof clinicSettingsSchema>;
export type StaffProfileInput = z.infer<typeof staffProfileSchema>;
