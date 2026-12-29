"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  MessageCircle,
  RefreshCw,
} from "lucide-react";
import { clinicConfig } from "@/config/clinic";
import type {
  AvailableSlot,
  ClinicSettings,
  ClosedDate,
  VisitType,
} from "@/lib/types";
import { isValidPhoneID } from "@/lib/phone";
import {
  formatClinicDateID,
  getTimezoneShortLabel,
  parseTimeToMinutes,
} from "@/lib/time";
import { buildBookingWhatsAppUrl } from "@/lib/whatsapp";
import { startGlobalLoading } from "@/lib/tab-loading";
import { getDayOfWeekKey } from "./demo-data";
import {
  computeCartSummary,
  type SelectedServiceEntry,
} from "./BookingCartDrawer";
import { addDaysToIsoDate, formatShortDateID } from "./public-format";

interface BookingFormProps {
  selectedEntries: SelectedServiceEntry[];
  settings: ClinicSettings;
  closedDates: ClosedDate[];
  initialTodayDate: string;
  initialNowTime?: string;
  isDemoMode?: boolean;
  idPrefix?: string;
}

interface BookingConfirmation {
  bookingCode: string;
  date: string;
  slotTime: string;
  endTime: string;
  slotSpan: number;
  totalDurationMinutes: number;
  patientName: string;
  treatments: string[];
  isDemo: boolean;
}

function findInitialOpenDate(
  todayDate: string,
  settings: ClinicSettings,
  closedDates: ClosedDate[],
  nowTime?: string,
): string {
  const closedSet = new Set(closedDates.map((d) => d.closed_date));
  const limit = Math.min(14, Math.max(1, settings.max_advance_days));
  for (let offset = 0; offset <= limit; offset += 1) {
    const candidate = addDaysToIsoDate(todayDate, offset);
    if (closedSet.has(candidate)) continue;
    const dayKey = getDayOfWeekKey(candidate);
    const schedule = dayKey ? settings.weekly_hours[dayKey] : null;
    if (!schedule?.is_open || !schedule.open_time || !schedule.close_time) {
      continue;
    }

    if (offset === 0 && nowTime) {
      try {
        const nowMin = parseTimeToMinutes(nowTime);
        const closeMin = parseTimeToMinutes(schedule.close_time);
        const earliestMin = nowMin + settings.min_lead_time_minutes;
        if (earliestMin + settings.slot_interval_minutes > closeMin) {
          continue;
        }
      } catch {
        // Fall through to returning today
      }
    }

    return candidate;
  }
  return todayDate;
}

export function BookingForm({
  selectedEntries,
  settings,
  closedDates,
  initialTodayDate,
  initialNowTime,
  isDemoMode = false,
  idPrefix = "booking",
}: BookingFormProps) {
  const tzLabel = getTimezoneShortLabel(settings.timezone);
  const maxDate = useMemo(
    () => addDaysToIsoDate(initialTodayDate, settings.max_advance_days),
    [initialTodayDate, settings.max_advance_days],
  );

  const closedDateMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const item of closedDates) {
      map.set(item.closed_date, item.reason);
    }
    return map;
  }, [closedDates]);

  const summary = useMemo(
    () => computeCartSummary(selectedEntries, settings.slot_interval_minutes),
    [selectedEntries, settings.slot_interval_minutes],
  );

  const [date, setDate] = useState<string>(() =>
    findInitialOpenDate(initialTodayDate, settings, closedDates, initialNowTime),
  );
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState<boolean>(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [slotRefreshKey, setSlotRefreshKey] = useState<number>(0);
  const [selectedSlot, setSelectedSlot] = useState<string>("");

  const [patientName, setPatientName] = useState<string>("");
  const [patientPhone, setPatientPhone] = useState<string>("");
  const [visitType, setVisitType] = useState<VisitType | "">("first_visit");
  const [notes, setNotes] = useState<string>("");
  const [website, setWebsite] = useState<string>("");

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [confirmation, setConfirmation] = useState<BookingConfirmation | null>(
    null,
  );
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  const dateClosedReason = useMemo(() => {
    if (!date) return null;
    if (closedDateMap.has(date)) {
      const reason = closedDateMap.get(date);
      return reason
        ? `Klinik tutup pada tanggal ini (${reason}). Silakan pilih tanggal lain.`
        : "Klinik tutup pada tanggal yang dipilih. Silakan pilih tanggal lain.";
    }
    const dayKey = getDayOfWeekKey(date);
    if (dayKey && settings.weekly_hours[dayKey] && !settings.weekly_hours[dayKey].is_open) {
      return "Klinik tidak beroperasi pada hari tersebut. Silakan pilih tanggal lain.";
    }
    return null;
  }, [date, closedDateMap, settings.weekly_hours]);

  const quickDates = useMemo(() => {
    return [0, 1, 2]
      .filter((offset) => offset <= settings.max_advance_days)
      .map((offset) => {
        const value = addDaysToIsoDate(initialTodayDate, offset);
        const dayKey = getDayOfWeekKey(value);
        const isClosed =
          closedDateMap.has(value) ||
          Boolean(dayKey && settings.weekly_hours[dayKey] && !settings.weekly_hours[dayKey].is_open);
        const label =
          offset === 0 ? "Hari Ini" : offset === 1 ? "Besok" : formatShortDateID(value);
        return { value, label, isClosed };
      });
  }, [initialTodayDate, settings.max_advance_days, settings.weekly_hours, closedDateMap]);

  useEffect(() => {
    if (!date || summary.totalDurationMinutes < 1 || dateClosedReason) {
      setSlots([]);
      setSlotsError(null);
      setSlotsLoading(false);
      setSelectedSlot("");
      return;
    }

    const controller = new AbortController();

    async function fetchSlots() {
      setSlotsLoading(true);
      setSlotsError(null);
      try {
        const query = new URLSearchParams({
          date,
          duration: String(summary.totalDurationMinutes),
        });
        const response = await fetch(`/api/slots?${query.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json()) as {
          slots?: AvailableSlot[];
          message?: string;
        };

        if (!response.ok) {
          throw new Error(
            payload.message ?? "Gagal memuat slot tersedia. Silakan coba lagi.",
          );
        }

        const loadedSlots = Array.isArray(payload.slots) ? payload.slots : [];
        setSlots(loadedSlots);
        setSelectedSlot((current) => {
          const stillAvailable = loadedSlots.some(
            (slot) => slot.slot_time === current && slot.remaining_capacity > 0,
          );
          return stillAvailable ? current : "";
        });
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        const msg =
          err instanceof Error
            ? err.message
            : "Tidak dapat memeriksa ketersediaan jadwal saat ini.";
        setSlotsError(msg);
        setSlots([]);
        setSelectedSlot("");
      } finally {
        if (!controller.signal.aborted) {
          setSlotsLoading(false);
        }
      }
    }

    void fetchSlots();
    return () => controller.abort();
  }, [date, summary.totalDurationMinutes, dateClosedReason, slotRefreshKey]);

  const availableSlotCount = useMemo(
    () => slots.filter((slot) => slot.remaining_capacity > 0).length,
    [slots],
  );

  async function handleCopyBookingCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const nextErrors: Record<string, string> = {};

    if (selectedEntries.length === 0) {
      nextErrors.items = "Pilih minimal 1 perawatan sebelum mengirim reservasi.";
    }
    if (!date) {
      nextErrors.date = "Pilih tanggal kunjungan terlebih dahulu.";
    } else if (dateClosedReason) {
      nextErrors.date = dateClosedReason;
    }
    if (!selectedSlot) {
      nextErrors.slotTime = "Pilih salah satu slot jam mulai yang tersedia.";
    }
    if (patientName.trim().length < 2) {
      nextErrors.patientName = "Masukkan nama lengkap Anda (minimal 2 karakter).";
    }
    if (!patientPhone.trim()) {
      nextErrors.patientPhone = "Nomor WhatsApp wajib diisi.";
    } else if (!isValidPhoneID(patientPhone)) {
      nextErrors.patientPhone =
        "Format nomor WhatsApp Indonesia tidak valid (contoh: 0812xxxxxxxx).";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    const stopLoading = startGlobalLoading("Mengirim Reservasi...");

    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          slotTime: selectedSlot,
          patientName: patientName.trim(),
          patientPhone: patientPhone.trim(),
          visitType: visitType || null,
          notes: notes.trim() || null,
          items: selectedEntries.map((entry) => ({
            serviceId: entry.service.id,
            qty: entry.qty,
          })),
          website,
        }),
      });

      const payload = (await response.json()) as {
        bookingCode?: string;
        endTime?: string;
        slotSpan?: number;
        totalDurationMinutes?: number;
        demo?: boolean;
        error?: string;
        message?: string;
        fieldErrors?: Record<string, string>;
      };

      if (!response.ok) {
        if (payload.fieldErrors) {
          setFieldErrors(payload.fieldErrors);
        }
        setFormError(
          payload.message ??
            "Reservasi tidak dapat diproses saat ini. Silakan coba lagi.",
        );
        if (response.status === 409 || payload.error === "SLOT_FULL") {
          setSelectedSlot("");
          setSlotRefreshKey((prev) => prev + 1);
        }
        return;
      }

      if (!payload.bookingCode || !payload.endTime) {
        setFormError("Respons server tidak lengkap. Silakan coba lagi.");
        return;
      }

      const treatmentNames = selectedEntries.map((entry) =>
        entry.qty > 1
          ? `${entry.service.name} (${entry.qty}x)`
          : entry.service.name,
      );

      setConfirmation({
        bookingCode: payload.bookingCode,
        date,
        slotTime: selectedSlot,
        endTime: payload.endTime,
        slotSpan: payload.slotSpan ?? summary.slotSpan,
        totalDurationMinutes:
          payload.totalDurationMinutes ?? summary.totalDurationMinutes,
        patientName: patientName.trim(),
        treatments: treatmentNames,
        isDemo: Boolean(payload.demo || isDemoMode),
      });
    } catch {
      setFormError(
        "Koneksi terputus saat mengirim reservasi. Periksa jaringan Anda lalu coba lagi.",
      );
    } finally {
      stopLoading();
      setSubmitting(false);
    }
  }

  if (confirmation) {
    const formattedDate = formatClinicDateID(confirmation.date);
    const waReminderUrl = buildBookingWhatsAppUrl({
      phone: clinicConfig.whatsappNumber,
      template: "pending",
      clinicName: clinicConfig.name,
      bookingCode: confirmation.bookingCode,
      patientName: confirmation.patientName,
      date: formattedDate,
      time: confirmation.slotTime,
      endTime: confirmation.endTime,
      timezoneLabel: tzLabel,
      treatments: confirmation.treatments,
    });

    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-[10px] border border-border bg-white p-5 text-ink shadow-[0_10px_26px_var(--shadow-brand)] sm:p-6"
      >
        <div className="flex items-start gap-3">
          <CheckCircle2
            className="mt-0.5 h-6 w-6 shrink-0 text-ok-text"
            aria-hidden="true"
          />
          <div>
            <h3 className="font-display text-2xl font-normal text-emerald-deep">
              Permintaan Jadwal Terkirim
            </h3>
            <p className="mt-1 text-sm text-ink-muted">
              Simpan kode booking di bawah sebagai referensi kunjungan Anda.
            </p>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-ok-border bg-ok-bg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-ok-text">
                Kode Booking
              </div>
              <div className="mt-0.5 font-mono text-xl font-bold tracking-wide text-ok-text">
                {confirmation.bookingCode}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyBookingCode(confirmation.bookingCode)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-ok-border bg-white px-3 text-sm font-semibold text-ok-text hover:bg-surface-alt"
            >
              {copiedCode ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Tersalin</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Salin Kode</span>
                </>
              )}
            </button>
          </div>

          <div className="mt-3 inline-flex items-center rounded border border-ok-border bg-white px-2.5 py-1 text-xs font-semibold text-ok-text">
            Status: Menunggu Konfirmasi Admin
          </div>
        </div>

        <dl className="mt-4 divide-y divide-border text-sm">
          <div className="flex flex-wrap justify-between gap-2 py-2.5">
            <dt className="text-ink-muted">Nama Pasien</dt>
            <dd className="font-semibold text-ink">{confirmation.patientName}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2 py-2.5">
            <dt className="text-ink-muted">Tanggal</dt>
            <dd className="font-semibold text-ink">{formattedDate}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2 py-2.5">
            <dt className="text-ink-muted">Jadwal Terkunci</dt>
            <dd className="font-semibold text-ink">
              {confirmation.slotTime} - {confirmation.endTime} {tzLabel} (
              {confirmation.slotSpan} slot, {confirmation.totalDurationMinutes}{" "}
              menit)
            </dd>
          </div>
          <div className="flex flex-col gap-1 py-2.5">
            <dt className="text-ink-muted">Perawatan Dipilih</dt>
            <dd className="font-semibold text-ink">
              {confirmation.treatments.join(", ")}
            </dd>
          </div>
        </dl>

        <p className="mt-3 text-xs leading-relaxed text-ink-muted">
          Pembayaran dilakukan langsung di klinik tanpa uang muka online. Jika
          saat konsultasi ada tambahan tindakan atau produk skincare, admin akan
          menyesuaikannya di struk Anda.
        </p>

        {confirmation.isDemo && (
          <p className="mt-2 rounded-md border border-border bg-surface-alt px-3 py-2 text-xs text-ink-muted">
            Mode preview lokal aktif: jadwal ini dicatat sementara pada sesi
            preview sebelum proyek terhubung ke database Supabase klinik.
          </p>
        )}

        <div className="mt-5 flex flex-col gap-2.5">
          <a
            href={waReminderUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[var(--btn-radius)] border border-emerald bg-emerald px-5 text-[0.9375rem] font-semibold text-white no-underline transition-colors hover:bg-emerald-hover"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            <span>Kirim Pengingat ke WhatsApp Klinik</span>
          </a>
          <button
            type="button"
            onClick={() => {
              setConfirmation(null);
              setSelectedSlot("");
              setNotes("");
              setSlotRefreshKey((prev) => prev + 1);
            }}
            className="inline-flex min-h-[46px] w-full items-center justify-center rounded-[var(--btn-radius)] border border-emerald-deep bg-white px-5 text-[0.9375rem] font-semibold text-emerald-deep transition-colors hover:bg-surface-alt"
          >
            Buat Reservasi Lain
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-[10px] border border-border bg-white p-5 text-ink shadow-[0_10px_26px_var(--shadow-brand)] sm:p-6">
      <h3 className="font-display text-[1.35rem] font-normal text-emerald-deep">
        Formulir Reservasi Jadwal
      </h3>
      <p className="mt-1 text-sm text-ink-muted">
        Status awal setelah dikirim adalah{" "}
        <strong className="font-semibold text-ink">
          Menunggu Konfirmasi Admin
        </strong>
        .
      </p>

      {isDemoMode && (
        <div className="mt-3 rounded-md border border-border bg-surface-alt px-3 py-2 text-xs text-ink-muted">
          Preview lokal: ketersediaan slot dihitung otomatis dari jam
          operasional klinik.
        </div>
      )}

      {fieldErrors.items && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-md border border-danger/40 bg-danger-bg px-3 py-2.5 text-sm text-danger"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{fieldErrors.items}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
        {/* Hidden anti-spam honeypot */}
        <div aria-hidden="true" className="sr-only">
          <label htmlFor={`${idPrefix}-website`}>Situs web</label>
          <input
            id={`${idPrefix}-website`}
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </div>

        {/* Date Picker + Quick Date Chips */}
        <div>
          <label
            htmlFor={`${idPrefix}-date`}
            className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-ink"
          >
            <Calendar className="h-4 w-4 text-emerald" aria-hidden="true" />
            <span>Tanggal kunjungan</span>
          </label>
          <div className="mb-2 flex flex-wrap gap-2">
            {quickDates.map((item) => {
              const active = date === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  disabled={item.isClosed}
                  aria-pressed={active}
                  onClick={() => {
                    setDate(item.value);
                    setFieldErrors((prev) => ({ ...prev, date: "" }));
                  }}
                  className={
                    active
                      ? "min-h-[44px] rounded-md border border-emerald-deep bg-emerald-deep px-3 text-xs font-semibold text-white sm:text-sm"
                      : "min-h-[44px] rounded-md border border-border-strong bg-white px-3 text-xs font-medium text-ink hover:bg-surface-alt sm:text-sm"
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <input
            id={`${idPrefix}-date`}
            type="date"
            min={initialTodayDate}
            max={maxDate}
            value={date}
            required
            onChange={(event) => {
              setDate(event.target.value);
              setFieldErrors((prev) => ({ ...prev, date: "" }));
            }}
            className="min-h-[44px] w-full rounded-md border border-border-strong bg-white px-3 py-2 text-[0.95rem] text-ink"
          />
          {dateClosedReason && (
            <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
              {dateClosedReason}
            </p>
          )}
          {!dateClosedReason && fieldErrors.date && (
            <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
              {fieldErrors.date}
            </p>
          )}
        </div>

        {/* Multi-Slot Picker */}
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              <Clock className="h-4 w-4 text-emerald" aria-hidden="true" />
              <span>Slot jam mulai ({tzLabel})</span>
            </span>
            {summary.totalDurationMinutes > 0 && (
              <span className="text-xs font-medium text-gold-text">
                Estimasi {summary.totalDurationMinutes} mnt ({summary.slotSpan}{" "}
                slot berurutan)
              </span>
            )}
          </div>

          {summary.totalDurationMinutes < 1 ? (
            <div className="rounded-md border border-dashed border-border-strong bg-surface p-3.5 text-sm text-ink-muted">
              Pilih minimal 1 perawatan untuk melihat slot jam yang tersedia.
            </div>
          ) : dateClosedReason ? (
            <div className="rounded-md border border-dashed border-border-strong bg-surface p-3.5 text-sm text-ink-muted">
              Tidak ada jadwal pada tanggal libur/tutup.
            </div>
          ) : slotsLoading ? (
            <div
              role="status"
              className="flex min-h-[72px] items-center justify-center gap-2 rounded-md border border-border bg-surface p-4 text-sm text-ink-muted"
            >
              <Loader2 className="h-4 w-4 animate-spin text-emerald" aria-hidden="true" />
              <span>Memeriksa ketersediaan slot...</span>
            </div>
          ) : slotsError ? (
            <div
              role="alert"
              className="rounded-md border border-danger/40 bg-danger-bg p-3.5 text-sm text-danger"
            >
              <p>{slotsError}</p>
              <button
                type="button"
                onClick={() => setSlotRefreshKey((prev) => prev + 1)}
                className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-danger bg-white px-3 text-xs font-semibold text-danger hover:bg-danger-bg"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Coba Muat Ulang Slot</span>
              </button>
            </div>
          ) : slots.length === 0 || availableSlotCount === 0 ? (
            <div className="rounded-md border border-dashed border-border-strong bg-surface p-3.5 text-sm text-ink-muted">
              <p>
                Semua slot pada tanggal{" "}
                <strong className="text-ink">{formatClinicDateID(date)}</strong>{" "}
                sudah penuh atau melewati batas waktu pemesanan. Silakan pilih
                tanggal lain.
              </p>
              {date === initialTodayDate && settings.max_advance_days >= 1 && (
                <button
                  type="button"
                  onClick={() => setDate(addDaysToIsoDate(initialTodayDate, 1))}
                  className="mt-2.5 inline-flex min-h-[44px] items-center rounded-md border border-emerald-deep bg-white px-3.5 text-xs font-semibold text-emerald-deep hover:bg-surface-alt"
                >
                  Lihat Slot untuk Besok
                </button>
              )}
            </div>
          ) : (
            <div
              role="group"
              aria-label={`Pilihan slot jam mulai ${tzLabel}`}
              className="grid grid-cols-2 gap-2 sm:grid-cols-3"
            >
              {slots.map((slot) => {
                const isFull = slot.remaining_capacity < 1;
                const isSelected = selectedSlot === slot.slot_time;
                return (
                  <button
                    key={slot.slot_time}
                    type="button"
                    disabled={isFull}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedSlot(slot.slot_time);
                      setFieldErrors((prev) => ({ ...prev, slotTime: "" }));
                    }}
                    className={
                      isSelected
                        ? "flex min-h-[52px] flex-col items-start justify-center rounded-md border border-emerald-deep bg-emerald-deep px-2.5 py-2 text-left text-white"
                        : isFull
                          ? "flex min-h-[52px] flex-col items-start justify-center rounded-md border border-border bg-surface-alt px-2.5 py-2 text-left text-ink-muted"
                          : "flex min-h-[52px] flex-col items-start justify-center rounded-md border border-border-strong bg-white px-2.5 py-2 text-left text-ink transition-colors hover:border-emerald hover:bg-surface-alt"
                    }
                  >
                    <span className="text-xs font-semibold sm:text-sm">
                      {slot.slot_time} - {slot.end_time}
                    </span>
                    <span
                      className={
                        isSelected
                          ? "text-[0.75rem] text-on-dark-muted"
                          : "text-[0.75rem] text-ink-muted"
                      }
                    >
                      {isFull ? "Penuh" : `Sisa ${slot.remaining_capacity} slot`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {fieldErrors.slotTime && (
            <p role="alert" className="mt-1.5 text-xs font-medium text-danger">
              {fieldErrors.slotTime}
            </p>
          )}
        </div>

        {/* Patient Name */}
        <div>
          <label
            htmlFor={`${idPrefix}-name`}
            className="mb-1 block text-sm font-semibold text-ink"
          >
            Nama lengkap
          </label>
          <input
            id={`${idPrefix}-name`}
            type="text"
            autoComplete="name"
            required
            placeholder="Masukkan nama Anda"
            value={patientName}
            onChange={(event) => {
              setPatientName(event.target.value);
              setFieldErrors((prev) => ({ ...prev, patientName: "" }));
            }}
            className="min-h-[44px] w-full rounded-md border border-border-strong bg-white px-3 py-2 text-[0.95rem] text-ink"
          />
          {fieldErrors.patientName && (
            <p role="alert" className="mt-1 text-xs font-medium text-danger">
              {fieldErrors.patientName}
            </p>
          )}
        </div>

        {/* WhatsApp Phone */}
        <div>
          <label
            htmlFor={`${idPrefix}-phone`}
            className="mb-1 block text-sm font-semibold text-ink"
          >
            Nomor WhatsApp aktif
          </label>
          <input
            id={`${idPrefix}-phone`}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            placeholder="Contoh: 0812xxxxxxxx"
            value={patientPhone}
            onChange={(event) => {
              setPatientPhone(event.target.value);
              setFieldErrors((prev) => ({ ...prev, patientPhone: "" }));
            }}
            className="min-h-[44px] w-full rounded-md border border-border-strong bg-white px-3 py-2 text-[0.95rem] text-ink"
          />
          {fieldErrors.patientPhone && (
            <p role="alert" className="mt-1 text-xs font-medium text-danger">
              {fieldErrors.patientPhone}
            </p>
          )}
        </div>

        {/* Visit Type */}
        <fieldset>
          <legend className="mb-1.5 text-sm font-semibold text-ink">
            Informasi kunjungan (opsional)
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: "first_visit", label: "Kunjungan Pertama" },
                { value: "returning", label: "Sudah Pernah Datang" },
              ] as const
            ).map((option) => {
              const active = visitType === option.value;
              return (
                <label
                  key={option.value}
                  htmlFor={`${idPrefix}-visit-${option.value}`}
                  className={
                    active
                      ? "flex min-h-[44px] items-center gap-2 rounded-md border border-emerald-deep bg-brand-tint px-3 py-2 text-xs font-semibold text-emerald-deep sm:text-sm"
                      : "flex min-h-[44px] items-center gap-2 rounded-md border border-border-strong bg-white px-3 py-2 text-xs font-medium text-ink hover:bg-surface-alt sm:text-sm"
                  }
                >
                  <input
                    id={`${idPrefix}-visit-${option.value}`}
                    type="radio"
                    name={`${idPrefix}-visit-type`}
                    value={option.value}
                    checked={active}
                    onChange={() => setVisitType(option.value)}
                    className="h-4 w-4 accent-[var(--emerald)]"
                  />
                  <span>{option.label}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* Notes */}
        <div>
          <label
            htmlFor={`${idPrefix}-notes`}
            className="mb-1 block text-sm font-semibold text-ink"
          >
            Catatan atau keluhan kulit (opsional)
          </label>
          <textarea
            id={`${idPrefix}-notes`}
            rows={2}
            maxLength={500}
            placeholder="Ceritakan singkat kondisi kulit atau kebutuhan perawatan Anda"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="w-full rounded-md border border-border-strong bg-white px-3 py-2 text-[0.95rem] text-ink"
          />
        </div>

        {formError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger/40 bg-danger-bg px-3 py-2.5 text-sm text-danger"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}

        <button
          type="submit"
          aria-busy={submitting}
          disabled={submitting || selectedEntries.length === 0}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--btn-radius)] border border-emerald bg-emerald px-5 text-[0.9375rem] font-semibold text-white transition-all hover:border-emerald-hover hover:bg-emerald-hover active:translate-y-px"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Mengirim Permintaan Jadwal...</span>
            </>
          ) : (
            <span>Kirim Permintaan Jadwal</span>
          )}
        </button>
      </form>
    </div>
  );
}
