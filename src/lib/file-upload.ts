export type VerifiedImageMime = "image/jpeg" | "image/png" | "image/webp";

export const ALLOWED_IMAGE_MIME = new Set<string>([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 4096;

const SUSPICIOUS_PAYLOAD_MARKERS = [
  "<script",
  "<svg",
  "<!doctype",
  "<html",
  "<?php",
  "javascript:",
];

/**
 * Inspects binary magic bytes of an uploaded image and scans initial bytes
 * for script/HTML/SVG polyglot markers.
 */
export function inspectImageMagicBytes(
  bytes: Uint8Array,
): VerifiedImageMime | null {
  if (bytes.length < 12) return null;

  let detected: VerifiedImageMime | null = null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    detected = "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    !detected &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    detected = "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    !detected &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    detected = "image/webp";
  }

  if (!detected) return null;

  // Basic polyglot marker check on inspected slice
  const asciiProbe = Array.from(bytes)
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : " "))
    .join("")
    .toLowerCase();

  for (const marker of SUSPICIOUS_PAYLOAD_MARKERS) {
    if (asciiProbe.includes(marker)) {
      return null;
    }
  }

  return detected;
}

export function extensionForVerifiedMime(mime: VerifiedImageMime): string {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}
