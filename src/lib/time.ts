import { fromZonedTime } from "date-fns-tz";

const TIME_PATTERN = /^(\d{2}):(\d{2})(?::\d{2})?$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface ClinicDateParts {
  date: string;
  time: string;
}

export interface ClinicDayUtcRange {
  startIso: string;
  endIso: string;
  nextDayStartIso: string;
}

export function calculateSlotSpan(
  totalDurationMinutes: number,
  intervalMinutes: number,
): number {
  if (!Number.isFinite(intervalMinutes) || intervalMinutes <= 0) {
    throw new Error("Interval slot harus lebih besar dari 0 menit.");
  }
  if (!Number.isFinite(totalDurationMinutes) || totalDurationMinutes <= 0) {
    return 1;
  }
  return Math.max(1, Math.ceil(totalDurationMinutes / intervalMinutes));
}

export function parseTimeToMinutes(hhmm: string): number {
  const match = TIME_PATTERN.exec(hhmm.trim());
  if (!match) {
    throw new Error(`Format jam tidak valid: "${hhmm}" (gunakan HH:MM).`);
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error(`Nilai jam di luar rentang 00:00-23:59: "${hhmm}".`);
  }
  return hours * 60 + minutes;
}

export function minutesToTime(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function addMinutesToTime(hhmm: string, minutes: number): string {
  const start = parseTimeToMinutes(hhmm);
  return minutesToTime(start + minutes);
}

/**
 * Converts an ISO timestamp or Date to clinic-local `{ date: "YYYY-MM-DD", time: "HH:MM" }`.
 * Safe across midnight boundaries regardless of host/server UTC timezone.
 */
export function getClinicDateParts(
  isoTimestamp: string | Date,
  timezone: string = "Asia/Jakarta",
): ClinicDateParts {
  const dateObj =
    typeof isoTimestamp === "string" ? new Date(isoTimestamp) : isoTimestamp;
  if (Number.isNaN(dateObj.getTime())) {
    throw new Error(`Timestamp tidak valid: "${String(isoTimestamp)}".`);
  }

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(dateObj);
  const getPart = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? "";

  const year = getPart("year");
  const month = getPart("month");
  const day = getPart("day");
  const rawHour = getPart("hour");
  const hour = rawHour === "24" ? "00" : rawHour;
  const minute = getPart("minute");

  return {
    date: `${year}-${month}-${day}`,
    time: `${hour}:${minute}`,
  };
}

export function getClinicNow(
  timezone: string = "Asia/Jakarta",
  now: Date = new Date(),
): ClinicDateParts {
  return getClinicDateParts(now, timezone);
}

function parseIsoDateToUtcMs(dateStr: string): number {
  const match = DATE_PATTERN.exec(dateStr.trim());
  if (!match) {
    throw new Error(`Format tanggal tidak valid: "${dateStr}" (gunakan YYYY-MM-DD).`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Tanggal kalender tidak valid: "${dateStr}".`);
  }
  return utc;
}

/**
 * Checks whether a clinic-local calendar date `YYYY-MM-DD` falls within `[today, today + maxAdvanceDays]`.
 */
export function isDateWithinBookingWindow(
  targetDate: string,
  maxAdvanceDays: number,
  timezone: string = "Asia/Jakarta",
  now: Date = new Date(),
): boolean {
  const todayStr = getClinicDateParts(now, timezone).date;
  const todayMs = parseIsoDateToUtcMs(todayStr);
  const targetMs = parseIsoDateToUtcMs(targetDate);
  const diffDays = Math.round((targetMs - todayMs) / 86_400_000);
  return diffDays >= 0 && diffDays <= Math.max(0, Math.floor(maxAdvanceDays));
}

/**
 * Returns exact UTC ISO boundaries covering a clinic-local day `YYYY-MM-DD`.
 * Used by revenue reports so late-night/post-midnight WIB transactions land on the exact clinic day.
 */
export function getClinicDayUtcRange(
  dateStr: string,
  timezone: string = "Asia/Jakarta",
): ClinicDayUtcRange {
  const baseMs = parseIsoDateToUtcMs(dateStr);
  const nextDateObj = new Date(baseMs + 86_400_000);
  const nextDateStr = [
    nextDateObj.getUTCFullYear(),
    String(nextDateObj.getUTCMonth() + 1).padStart(2, "0"),
    String(nextDateObj.getUTCDate()).padStart(2, "0"),
  ].join("-");

  const startDate = fromZonedTime(`${dateStr}T00:00:00.000`, timezone);
  const nextDayStart = fromZonedTime(`${nextDateStr}T00:00:00.000`, timezone);
  const endDate = new Date(nextDayStart.getTime() - 1);

  return {
    startIso: startDate.toISOString(),
    endIso: endDate.toISOString(),
    nextDayStartIso: nextDayStart.toISOString(),
  };
}

export function clampRemainingCapacity(raw: number): number {
  if (!Number.isFinite(raw)) {
    return 0;
  }
  return Math.max(0, Math.floor(raw));
}

export function getTimezoneShortLabel(timezone: string): string {
  switch (timezone) {
    case "Asia/Jakarta":
      return "WIB";
    case "Asia/Makassar":
      return "WITA";
    case "Asia/Jayapura":
      return "WIT";
    default:
      return timezone;
  }
}

export function formatClinicDateID(dateStr: string): string {
  const utcMs = parseIsoDateToUtcMs(dateStr);
  // Anchor at 12:00 UTC so formatting in UTC never shifts calendar day.
  const anchor = new Date(utcMs + 12 * 3_600_000);
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(anchor);
}
