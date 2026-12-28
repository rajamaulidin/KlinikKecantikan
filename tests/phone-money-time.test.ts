import { describe, expect, it } from "vitest";
import {
  calculateCashChange,
  calculateInvoiceTotals,
  formatIDR,
} from "@/lib/money";
import {
  formatDisplayPhone,
  isValidPhoneID,
  normalizePhoneID,
} from "@/lib/phone";
import {
  addMinutesToTime,
  calculateSlotSpan,
  clampRemainingCapacity,
  formatClinicDateID,
  getClinicDateParts,
  getClinicDayUtcRange,
  getTimezoneShortLabel,
  isDateWithinBookingWindow,
} from "@/lib/time";

describe("phone utilities (Indonesian normalization)", () => {
  it("normalizes common Indonesian phone formats to canonical 62...", () => {
    expect(normalizePhoneID("0812-3456-7890")).toBe("6281234567890");
    expect(normalizePhoneID("+62 812 3456 7890")).toBe("6281234567890");
    expect(normalizePhoneID("81234567890")).toBe("6281234567890");
    expect(normalizePhoneID("6281234567890")).toBe("6281234567890");
    expect(normalizePhoneID("0062 813-6060-6252")).toBe("6281360606252");
    expect(normalizePhoneID("62081360606252")).toBe("6281360606252");
  });

  it("rejects too-short, too-long, non-numeric, or non-Indonesian numbers", () => {
    expect(() => normalizePhoneID("12345")).toThrow();
    expect(() => normalizePhoneID("081234")).toThrow();
    expect(() => normalizePhoneID("628123456789012345")).toThrow();
    expect(() => normalizePhoneID("0812abcd5678")).toThrow();
    expect(() => normalizePhoneID("   ")).toThrow();
    expect(isValidPhoneID("0813-6060-6252")).toBe(true);
    expect(isValidPhoneID("12345")).toBe(false);
  });

  it("formats normalized Indonesian numbers cleanly for display", () => {
    expect(formatDisplayPhone("081360606252")).toBe("+62 813-6060-6252");
    expect(formatDisplayPhone("+62 812 3456 7890")).toBe("+62 812-3456-7890");
  });
});

describe("money utilities (IDR formatting, invoice totals, cash change)", () => {
  it("formats Rupiah values deterministically", () => {
    expect(formatIDR(0)).toBe("Rp 0");
    expect(formatIDR(175000)).toBe("Rp 175.000");
    expect(formatIDR(1250000)).toBe("Rp 1.250.000");
    expect(formatIDR(-25000)).toBe("-Rp 25.000");
  });

  it("calculates invoice totals with flat amount discount and clamps total >= 0", () => {
    const res = calculateInvoiceTotals(
      [
        { unitPrice: 150000, qty: 1 },
        { unitPrice: 85000, qty: 2 },
      ],
      "amount",
      20000,
    );
    expect(res).toEqual({
      subtotal: 320000,
      discountAmount: 20000,
      totalAmount: 300000,
    });

    const clamped = calculateInvoiceTotals(
      [{ unitPrice: 100000, qty: 1 }],
      "amount",
      250000,
    );
    expect(clamped).toEqual({
      subtotal: 100000,
      discountAmount: 100000,
      totalAmount: 0,
    });
  });

  it("calculates percentage discount rounded to integer Rupiah and handles zero-price package redemptions", () => {
    const pct = calculateInvoiceTotals(
      [
        { unitPrice: 185000, qty: 1 },
        { unitPrice: 0, qty: 1 }, // package_redemption item
      ],
      "percent",
      15,
    );
    expect(pct).toEqual({
      subtotal: 185000,
      discountAmount: 27750,
      totalAmount: 157250,
    });

    const rounded = calculateInvoiceTotals(
      [{ unitPrice: 99999, qty: 1 }],
      "percent",
      10,
    );
    expect(rounded.discountAmount).toBe(10000);
    expect(rounded.totalAmount).toBe(89999);

    const over100 = calculateInvoiceTotals(
      [{ unitPrice: 120000, qty: 1 }],
      "percent",
      150,
    );
    expect(over100.discountAmount).toBe(120000);
    expect(over100.totalAmount).toBe(0);
  });

  it("calculates cash change accurately for tunai payments", () => {
    expect(calculateCashChange(175000, 200000)).toEqual({
      changeAmount: 25000,
      isInsufficient: false,
    });
    expect(calculateCashChange(175000, 175000)).toEqual({
      changeAmount: 0,
      isInsufficient: false,
    });
    expect(calculateCashChange(175000, 100000)).toEqual({
      changeAmount: null,
      isInsufficient: true,
    });
    expect(calculateCashChange(175000, null)).toEqual({
      changeAmount: null,
      isInsufficient: false,
    });
    expect(calculateCashChange(175000, undefined)).toEqual({
      changeAmount: null,
      isInsufficient: false,
    });
  });
});

describe("time & slot utilities (multi-slot span and clinic timezone boundaries)", () => {
  it("computes multi-slot spans properly", () => {
    expect(calculateSlotSpan(90, 60)).toBe(2);
    expect(calculateSlotSpan(60, 60)).toBe(1);
    expect(calculateSlotSpan(0, 60)).toBe(1);
    expect(calculateSlotSpan(125, 60)).toBe(3);
    expect(calculateSlotSpan(45, 30)).toBe(2);
    expect(() => calculateSlotSpan(60, 0)).toThrow();
  });

  it("adds minutes cleanly to HH:MM strings", () => {
    expect(addMinutesToTime("09:30", 90)).toBe("11:00");
    expect(addMinutesToTime("16:30", 90)).toBe("18:00");
    expect(addMinutesToTime("10:00", 60)).toBe("11:00");
  });

  it("handles cross-day midnight boundary in WIB (Asia/Jakarta), WITA, and WIT", () => {
    // 17:15 UTC on 2026-12-27 is 00:15 WIB on 2026-12-28 (Review Focus #3)
    expect(getClinicDateParts("2026-12-27T17:15:00Z", "Asia/Jakarta")).toEqual({
      date: "2026-12-28",
      time: "00:15",
    });

    // Exact midnight WIB: 17:00 UTC -> 00:00 WIB next day (never "24:00")
    expect(getClinicDateParts("2026-12-27T17:00:00Z", "Asia/Jakarta")).toEqual({
      date: "2026-12-28",
      time: "00:00",
    });

    // 16:30 UTC on 2026-12-27 is 23:30 WIB on 2026-12-27
    expect(getClinicDateParts("2026-12-27T16:30:00Z", "Asia/Jakarta")).toEqual({
      date: "2026-12-27",
      time: "23:30",
    });

    // WITA (UTC+8) and WIT (UTC+9)
    expect(getClinicDateParts("2026-12-27T16:15:00Z", "Asia/Makassar")).toEqual({
      date: "2026-12-28",
      time: "00:15",
    });
    expect(getClinicDateParts("2026-12-27T15:15:00Z", "Asia/Jayapura")).toEqual({
      date: "2026-12-28",
      time: "00:15",
    });
  });

  it("computes exact UTC ISO ranges for a clinic-local reporting day", () => {
    const range = getClinicDayUtcRange("2026-12-28", "Asia/Jakarta");
    expect(range.startIso).toBe("2026-12-27T17:00:00.000Z");
    expect(range.nextDayStartIso).toBe("2026-12-28T17:00:00.000Z");
    expect(range.endIso).toBe("2026-12-28T16:59:59.999Z");
  });

  it("validates booking date windows using clinic-local today across midnight", () => {
    // At 2026-12-27T17:15:00Z, clinic local date in WIB is already 2026-12-28.
    const nowUtc = new Date("2026-12-27T17:15:00Z");
    expect(
      isDateWithinBookingWindow("2026-12-27", 30, "Asia/Jakarta", nowUtc),
    ).toBe(false);
    expect(
      isDateWithinBookingWindow("2026-12-28", 30, "Asia/Jakarta", nowUtc),
    ).toBe(true);
    expect(
      isDateWithinBookingWindow("2027-01-27", 30, "Asia/Jakarta", nowUtc),
    ).toBe(true);
    expect(
      isDateWithinBookingWindow("2027-01-28", 30, "Asia/Jakarta", nowUtc),
    ).toBe(false);
  });

  it("clamps negative remaining capacity to 0 and formats labels", () => {
    expect(clampRemainingCapacity(-2)).toBe(0);
    expect(clampRemainingCapacity(0)).toBe(0);
    expect(clampRemainingCapacity(3)).toBe(3);
    expect(clampRemainingCapacity(Number.NaN)).toBe(0);

    expect(getTimezoneShortLabel("Asia/Jakarta")).toBe("WIB");
    expect(getTimezoneShortLabel("Asia/Makassar")).toBe("WITA");
    expect(getTimezoneShortLabel("Asia/Jayapura")).toBe("WIT");
    expect(formatClinicDateID("2026-12-28")).toContain("2026");
  });
});
