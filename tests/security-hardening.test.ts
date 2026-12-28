import { describe, expect, it } from "vitest";
import {
  extensionForVerifiedMime,
  inspectImageMagicBytes,
} from "../src/lib/file-upload";
import {
  createBookingSchema,
  isSafeMediaUrl,
  sanitizeTextInput,
} from "../src/lib/validation";

describe("Security Hardening: Image Magic Bytes & Polyglot Scan", () => {
  it("accepts valid JPEG, PNG, and WebP headers", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);

    expect(inspectImageMagicBytes(jpeg)).toBe("image/jpeg");
    expect(inspectImageMagicBytes(png)).toBe("image/png");
    expect(inspectImageMagicBytes(webp)).toBe("image/webp");
    expect(extensionForVerifiedMime("image/jpeg")).toBe("jpg");
    expect(extensionForVerifiedMime("image/png")).toBe("png");
    expect(extensionForVerifiedMime("image/webp")).toBe("webp");
  });

  it("rejects spoofed HTML/SVG/script files pretending to be images", () => {
    const svg = new TextEncoder().encode("<svg onload=alert(1)></svg>");
    const html = new TextEncoder().encode("<!DOCTYPE html><script>alert(1)</script>");
    const polyglotJpeg = new Uint8Array([
      0xff,
      0xd8,
      0xff,
      0xe0,
      ...new TextEncoder().encode("<script>alert(1)</script>"),
    ]);

    expect(inspectImageMagicBytes(svg)).toBeNull();
    expect(inspectImageMagicBytes(html)).toBeNull();
    expect(inspectImageMagicBytes(polyglotJpeg)).toBeNull();
  });
});

describe("Security Hardening: Input Sanitization & Safe Media URLs", () => {
  it("strips ASCII control characters", () => {
    expect(sanitizeTextInput("  Siti\u0000\u0007 Rahma  ")).toBe("Siti Rahma");
  });

  it("allows only local paths or HTTPS Supabase Storage public URLs", () => {
    expect(isSafeMediaUrl("/images/facial.jpg")).toBe(true);
    expect(
      isSafeMediaUrl(
        "https://uondqoklqqneuiwfdhts.supabase.co/storage/v1/object/public/clinic-media/services/a.jpg",
      ),
    ).toBe(true);

    expect(isSafeMediaUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeMediaUrl("data:image/svg+xml,<svg/>")).toBe(false);
    expect(isSafeMediaUrl("//evil.example/a.jpg")).toBe(false);
    expect(isSafeMediaUrl("/images/../secret.txt")).toBe(false);
    expect(isSafeMediaUrl("https://evil.example/img.jpg")).toBe(false);
  });

  it("caps booking items array to prevent oversized collection abuse", () => {
    const validId = "00000000-0000-4000-8000-000000000001";
    const oversizedItems = Array.from({ length: 21 }, () => ({
      serviceId: validId,
      qty: 1,
    }));

    const parsed = createBookingSchema.safeParse({
      date: "2026-12-30",
      slotTime: "10:00",
      patientName: "Aisyah",
      patientPhone: "081234567890",
      items: oversizedItems,
    });

    expect(parsed.success).toBe(false);
  });
});
