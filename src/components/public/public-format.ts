import { formatIDR } from "@/lib/money";

export function formatServicePrice(
  price: number,
  isStartingPrice: boolean,
): string {
  if (!Number.isFinite(price) || price <= 0) {
    return "[HARGA RESMI KLINIK]";
  }
  const formatted = formatIDR(price);
  return isStartingPrice ? `Mulai dari ${formatted}` : formatted;
}

export function resolveSafeImageUrl(
  url: string | null | undefined,
  fallback: string = "/images/facial.jpg",
): string {
  if (!url) return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith("/")) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:" &&
      parsed.hostname.endsWith(".supabase.co") &&
      parsed.pathname.startsWith("/storage/v1/object/public/")
    ) {
      return trimmed;
    }
  } catch {
    return fallback;
  }

  return fallback;
}

export function addDaysToIsoDate(dateStr: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const next = new Date(Date.UTC(year, month - 1, day + days, 12, 0, 0));
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, "0");
  const d = String(next.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatShortDateID(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const anchor = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(anchor);
}
