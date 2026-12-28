const MIN_PHONE_DIGITS = 10;
const MAX_PHONE_DIGITS = 15;

/**
 * Normalizes Indonesian phone/WhatsApp inputs to canonical `62...` digits.
 * Examples:
 * - "0812-3456-7890" -> "6281234567890"
 * - "+62 812 3456 7890" -> "6281234567890"
 * - "81234567890" -> "6281234567890"
 * - "6281234567890" -> "6281234567890"
 */
export function normalizePhoneID(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /[a-zA-Z]/.test(trimmed)) {
    throw new Error("Nomor WhatsApp tidak valid.");
  }

  let digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    throw new Error("Nomor WhatsApp wajib diisi.");
  }

  if (digits.startsWith("0062")) {
    digits = `62${digits.slice(4)}`;
  } else if (digits.startsWith("620")) {
    digits = `62${digits.slice(3)}`;
  } else if (digits.startsWith("62")) {
    // Already has Indonesia country code.
  } else if (digits.startsWith("0")) {
    digits = `62${digits.slice(1)}`;
  } else if (digits.startsWith("8")) {
    digits = `62${digits}`;
  } else {
    throw new Error("Nomor WhatsApp harus menggunakan kode Indonesia (08 atau 62).");
  }

  if (digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS) {
    throw new Error(
      `Panjang nomor WhatsApp tidak valid (${MIN_PHONE_DIGITS}-${MAX_PHONE_DIGITS} digit).`,
    );
  }

  return digits;
}

export function isValidPhoneID(raw: string): boolean {
  try {
    normalizePhoneID(raw);
    return true;
  } catch {
    return false;
  }
}

/**
 * Formats a normalized Indonesian number into human-readable `+62 812-3456-7890`.
 */
export function formatDisplayPhone(raw: string): string {
  let normalized: string;
  try {
    normalized = normalizePhoneID(raw);
  } catch {
    return raw.trim();
  }

  const local = normalized.slice(2);
  if (local.length <= 7) {
    return `+62 ${local}`;
  }

  const part1 = local.slice(0, 3);
  const part2 = local.slice(3, 7);
  const part3 = local.slice(7);
  return `+62 ${part1}-${part2}-${part3}`;
}
