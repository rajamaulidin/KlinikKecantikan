import { beforeEach, describe, expect, it } from "vitest";
import {
  checkHoneypotAndRateLimit,
  extractClientIp,
  resetRateLimitStore,
} from "@/lib/rate-limit";
import {
  addonProductSchema,
  clinicSettingsSchema,
  createBookingSchema,
  packageTemplateSchema,
  rescheduleSchema,
  saveInvoiceSchema,
  serviceSchema,
} from "@/lib/validation";
import {
  buildBookingWhatsAppUrl,
  buildReceiptWhatsAppUrl,
} from "@/lib/whatsapp";

const SAMPLE_UUID_1 = "11111111-1111-4111-8111-111111111111";
const SAMPLE_UUID_2 = "22222222-2222-4222-8222-222222222222";

describe("WhatsApp link builders", () => {
  it("builds normalized wa.me booking URLs for every status template without em-dashes", () => {
    const confirmedUrl = buildBookingWhatsAppUrl({
      phone: "0812-3456-7890",
      template: "confirmed",
      clinicName: "Xavier Aesthetic Skin Clinic & Spa Center",
      bookingCode: "BK-261228-0001",
      patientName: "Aisyah",
      date: "2026-12-28",
      time: "10:00",
      endTime: "11:30",
      treatments: ["Facial Relaksasi", "LED Light Therapy"],
    });

    expect(confirmedUrl.startsWith("https://wa.me/6281234567890?text=")).toBe(
      true,
    );
    const decoded = decodeURIComponent(confirmedUrl.split("?text=")[1]);
    expect(decoded).toContain("DIKONFIRMASI");
    expect(decoded).toContain("BK-261228-0001");
    expect(decoded).toContain("Aisyah");
    expect(decoded).toContain("10:00 - 11:30 WIB");
    expect(decoded).toContain("Facial Relaksasi, LED Light Therapy");
    expect(decoded).not.toContain("\u2014");

    const pendingUrl = buildBookingWhatsAppUrl({
      phone: "+62 813-6060-6252",
      template: "pending",
      clinicName: "Xavier Aesthetic Skin Clinic & Spa Center",
      bookingCode: "BK-261228-0001",
      patientName: "Aisyah",
      date: "2026-12-28",
      time: "10:00",
    });
    expect(pendingUrl.startsWith("https://wa.me/6281360606252?text=")).toBe(
      true,
    );
    expect(decodeURIComponent(pendingUrl.split("?text=")[1])).toContain(
      "Menunggu Konfirmasi Admin",
    );

    const rescheduledUrl = buildBookingWhatsAppUrl({
      phone: "81234567890",
      template: "rescheduled",
      clinicName: "Xavier Aesthetic",
      bookingCode: "BK-261228-0001",
      date: "2026-12-29",
      time: "14:00",
    });
    expect(decodeURIComponent(rescheduledUrl.split("?text=")[1])).toContain(
      "Jadwal Baru",
    );

    const cancelledUrl = buildBookingWhatsAppUrl({
      phone: "081234567890",
      template: "cancelled",
      clinicName: "Xavier Aesthetic",
      bookingCode: "BK-261228-0001",
    });
    expect(decodeURIComponent(cancelledUrl.split("?text=")[1])).toContain(
      "dibatalkan",
    );

    const inquiryUrl = buildBookingWhatsAppUrl({
      phone: "6281360606252",
      template: "inquiry",
      clinicName: "Xavier Aesthetic",
      treatments: ["Mesoglow Facial"],
    });
    expect(decodeURIComponent(inquiryUrl.split("?text=")[1])).toContain(
      "Mesoglow Facial",
    );
  });

  it("builds formatted digital receipt URL with package redemption note and cash change", () => {
    const receiptUrl = buildReceiptWhatsAppUrl({
      clinicName: "Xavier Aesthetic Skin Clinic & Spa Center",
      clinicAddress: "Jl. Teuku Iskandar, Lambhuk, Banda Aceh",
      patientPhone: "0812-3456-7890",
      patientName: "Nadia",
      invoiceNumber: "INV-261228-0003",
      paidAt: "2026-12-28 11:35 WIB",
      items: [
        {
          name: "Facial Glowing (Sesi Paket)",
          qty: 1,
          lineTotal: 0,
          note: "Pakai Kuota Paket - sisa 4 sesi",
        },
        {
          name: "Sunscreen SPF 50",
          qty: 1,
          lineTotal: 145000,
        },
      ],
      subtotal: 145000,
      discountAmount: 15000,
      totalAmount: 130000,
      paymentMethod: "Tunai",
      cashReceived: 150000,
      changeAmount: 20000,
      footer: "Terima kasih telah berkunjung.",
    });

    expect(receiptUrl.startsWith("https://wa.me/6281234567890?text=")).toBe(
      true,
    );
    const decoded = decodeURIComponent(receiptUrl.split("?text=")[1]);
    expect(decoded).toContain("INV-261228-0003");
    expect(decoded).toContain("Pakai Kuota Paket - sisa 4 sesi");
    expect(decoded).toContain("Rp 145.000");
    expect(decoded).toContain("Diskon: -Rp 15.000");
    expect(decoded).toContain("Total Bayar: Rp 130.000");
    expect(decoded).toContain("Uang Bayar: Rp 150.000");
    expect(decoded).toContain("Kembalian: Rp 20.000");
    expect(decoded).toContain("Terima kasih telah berkunjung.");
  });

  it("omits discount and cash lines when not applicable (QRIS / no discount)", () => {
    const url = buildReceiptWhatsAppUrl({
      clinicName: "Xavier Aesthetic",
      patientPhone: "+62 812 9999 0000",
      patientName: "Siti",
      invoiceNumber: "INV-261228-0004",
      paidAt: "2026-12-28 15:00 WIB",
      items: [{ name: "LED Light Therapy", qty: 1, lineTotal: 120000 }],
      subtotal: 120000,
      discountAmount: 0,
      totalAmount: 120000,
      paymentMethod: "QRIS",
      cashReceived: null,
      changeAmount: null,
      footer: "Terima kasih.",
    });

    const decoded = decodeURIComponent(url.split("?text=")[1]);
    expect(decoded).not.toContain("Diskon:");
    expect(decoded).not.toContain("Uang Bayar:");
    expect(decoded).not.toContain("Kembalian:");
  });
});

describe("Zod validation schemas", () => {
  it("validates booking payloads and rejects empty items or invalid phone/qty", () => {
    const valid = createBookingSchema.safeParse({
      date: "2026-12-28",
      slotTime: "10:00",
      patientName: "Rahma Putri",
      patientPhone: "0812-3456-7890",
      notes: "Kulit sensitif",
      visitType: "first_visit",
      items: [{ serviceId: SAMPLE_UUID_1, qty: 1 }],
    });
    expect(valid.success).toBe(true);

    expect(
      createBookingSchema.safeParse({
        date: "2026-12-28",
        slotTime: "10:00",
        patientName: "Rahma",
        patientPhone: "081234567890",
        items: [],
      }).success,
    ).toBe(false);

    expect(
      createBookingSchema.safeParse({
        date: "2026-12-28",
        slotTime: "10:00",
        patientName: "Rahma",
        patientPhone: "12345",
        items: [{ serviceId: SAMPLE_UUID_1, qty: 1 }],
      }).success,
    ).toBe(false);

    expect(
      createBookingSchema.safeParse({
        date: "2026-12-28",
        slotTime: "10:00",
        patientName: "Rahma",
        patientPhone: "081234567890",
        items: [{ serviceId: SAMPLE_UUID_1, qty: -1 }],
      }).success,
    ).toBe(false);
  });

  it("validates invoice payloads and rejects negative price, >100% discount, or paid without method", () => {
    const validPaid = saveInvoiceSchema.safeParse({
      invoiceId: SAMPLE_UUID_1,
      items: [
        {
          sourceType: "package_redemption",
          sourceId: SAMPLE_UUID_2,
          itemName: "Facial Glowing (Paket)",
          unitPrice: 0,
          qty: 1,
        },
        {
          sourceType: "addon",
          sourceId: SAMPLE_UUID_2,
          itemName: "Facial Wash Gentle",
          unitPrice: 95000,
          qty: 1,
        },
      ],
      discountType: "percent",
      discountValue: 10,
      paymentMethod: "tunai",
      cashReceived: 100000,
      notes: null,
      targetStatus: "paid",
    });
    expect(validPaid.success).toBe(true);

    // Negative unit price rejected
    expect(
      saveInvoiceSchema.safeParse({
        invoiceId: SAMPLE_UUID_1,
        items: [
          {
            sourceType: "custom",
            itemName: "Biaya",
            unitPrice: -5000,
            qty: 1,
          },
        ],
        discountType: "none",
        discountValue: 0,
        paymentMethod: "tunai",
        targetStatus: "unpaid",
      }).success,
    ).toBe(false);

    // Percent discount > 100 rejected
    expect(
      saveInvoiceSchema.safeParse({
        invoiceId: SAMPLE_UUID_1,
        items: [
          { sourceType: "custom", itemName: "Facial", unitPrice: 100000, qty: 1 },
        ],
        discountType: "percent",
        discountValue: 120,
        paymentMethod: "qris",
        targetStatus: "paid",
      }).success,
    ).toBe(false);

    // Marking paid without paymentMethod rejected
    expect(
      saveInvoiceSchema.safeParse({
        invoiceId: SAMPLE_UUID_1,
        items: [
          { sourceType: "custom", itemName: "Facial", unitPrice: 100000, qty: 1 },
        ],
        discountType: "none",
        discountValue: 0,
        paymentMethod: null,
        targetStatus: "paid",
      }).success,
    ).toBe(false);
  });

  it("validates reschedule, catalog, addon stock, package template, and clinic settings schemas", () => {
    expect(
      rescheduleSchema.safeParse({
        bookingId: SAMPLE_UUID_1,
        newDate: "2026-12-30",
        newSlotTime: "14:00",
      }).success,
    ).toBe(true);

    expect(
      serviceSchema.safeParse({
        name: "Mesoglow Facial",
        slug: "mesoglow-facial",
        durationMinutes: 60,
        price: 250000,
        isStartingPrice: true,
      }).success,
    ).toBe(true);

    // trackStock=true without stockQty rejected
    expect(
      addonProductSchema.safeParse({
        name: "Serum Niacinamide",
        defaultPrice: 135000,
        trackStock: true,
        stockQty: null,
      }).success,
    ).toBe(false);

    expect(
      addonProductSchema.safeParse({
        name: "Serum Niacinamide",
        defaultPrice: 135000,
        trackStock: true,
        stockQty: 12,
        lowStockThreshold: 5,
      }).success,
    ).toBe(true);

    expect(
      packageTemplateSchema.safeParse({
        name: "Paket 5x Facial Glowing",
        totalSessions: 5,
        price: 650000,
        validityDays: 180,
      }).success,
    ).toBe(true);

    // Valid clinic settings with lunch break
    expect(
      clinicSettingsSchema.safeParse({
        timezone: "Asia/Jakarta",
        weeklyHours: {
          mon: {
            is_open: true,
            open_time: "09:30",
            close_time: "18:00",
            break_start: "12:00",
            break_end: "13:00",
          },
          sun: {
            is_open: true,
            open_time: "09:30",
            close_time: "17:00",
          },
        },
        slotIntervalMinutes: 60,
        defaultSlotCapacity: 2,
        minLeadTimeMinutes: 60,
        maxAdvanceDays: 30,
        defaultReceiptWidth: 58,
      }).success,
    ).toBe(true);

    // Invalid break outside operating hours rejected
    expect(
      clinicSettingsSchema.safeParse({
        timezone: "Asia/Jakarta",
        weeklyHours: {
          mon: {
            is_open: true,
            open_time: "09:30",
            close_time: "18:00",
            break_start: "17:30",
            break_end: "18:30",
          },
        },
        slotIntervalMinutes: 60,
        defaultSlotCapacity: 2,
        minLeadTimeMinutes: 60,
        maxAdvanceDays: 30,
        defaultReceiptWidth: 80,
      }).success,
    ).toBe(false);
  });
});

describe("anti-spam honeypot & sliding-window rate limiter", () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  it("blocks requests immediately when honeypot field is filled", () => {
    const result = checkHoneypotAndRateLimit("203.0.113.10", "http://spam.bot");
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("honeypot");
  });

  it("allows up to 5 requests per minute per IP and blocks bursts", () => {
    const baseTime = 1_700_000_000_000;
    for (let i = 0; i < 5; i++) {
      const res = checkHoneypotAndRateLimit("203.0.113.11", "", {
        nowMs: baseTime + i * 1_000,
      });
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(4 - i);
    }

    // 6th request within 60s window is rejected
    const blocked = checkHoneypotAndRateLimit("203.0.113.11", undefined, {
      nowMs: baseTime + 10_000,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe("rate_limit");
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // A separate IP is unaffected
    const otherIp = checkHoneypotAndRateLimit("203.0.113.12", undefined, {
      nowMs: baseTime + 10_000,
    });
    expect(otherIp.allowed).toBe(true);

    // After the 60s sliding window passes, original IP is allowed again
    const afterWindow = checkHoneypotAndRateLimit("203.0.113.11", undefined, {
      nowMs: baseTime + 61_000,
    });
    expect(afterWindow.allowed).toBe(true);
  });

  it("extracts client IP safely from proxy headers", () => {
    const headers = new Headers({
      "x-forwarded-for": "198.51.100.2, 10.0.0.1",
    });
    expect(extractClientIp(headers)).toBe("198.51.100.2");
  });
});
