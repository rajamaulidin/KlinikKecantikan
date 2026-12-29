"use client";

import { FormEvent, useState } from "react";
import {
  AlertCircle,
  CalendarOff,
  CheckCircle2,
  Clock,
  Loader2,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { startGlobalLoading } from "@/lib/tab-loading";
import { formatClinicDateID, getClinicNow } from "@/lib/time";
import type {
  ClinicSettings,
  ClinicTimezone,
  ClosedDate,
  DayOfWeekKey,
  DaySchedule,
  ReceiptWidth,
  ScheduleConflictBooking,
  WeeklyHours,
} from "@/lib/types";
import { clinicSettingsSchema } from "@/lib/validation";
import {
  CLINIC_SETTINGS_SINGLETON_ID,
  DAY_OF_WEEK_LIST,
  DEFAULT_WEEKLY_HOURS,
  mapRpcError,
} from "./admin-helpers";
import { ConflictWarningDialog } from "./ConflictWarningDialog";

interface SettingsManagerProps {
  initialSettings: ClinicSettings;
  initialClosedDates: ClosedDate[];
  initialError?: string | null;
}

type PendingConflictAction =
  | { type: "save_settings" }
  | { type: "add_closed_date"; date: string; reason: string | null };

function normalizeWeeklyHours(raw: WeeklyHours | null | undefined): WeeklyHours {
  const result: WeeklyHours = { ...DEFAULT_WEEKLY_HOURS };
  if (!raw) return result;
  for (const { key } of DAY_OF_WEEK_LIST) {
    const existing = raw[key];
    if (existing) {
      result[key] = {
        is_open: Boolean(existing.is_open),
        open_time: existing.open_time ?? "09:30",
        close_time: existing.close_time ?? "18:00",
        break_start: existing.break_start ?? null,
        break_end: existing.break_end ?? null,
      };
    }
  }
  return result;
}

export function SettingsManager({
  initialSettings,
  initialClosedDates,
  initialError = null,
}: SettingsManagerProps) {
  const [timezone, setTimezone] = useState<ClinicTimezone>(
    initialSettings.timezone,
  );
  const [weeklyHours, setWeeklyHours] = useState<WeeklyHours>(() =>
    normalizeWeeklyHours(initialSettings.weekly_hours),
  );
  const [slotInterval, setSlotInterval] = useState<string>(
    String(initialSettings.slot_interval_minutes),
  );
  const [defaultCapacity, setDefaultCapacity] = useState<string>(
    String(initialSettings.default_slot_capacity),
  );
  const [minLeadTime, setMinLeadTime] = useState<string>(
    String(initialSettings.min_lead_time_minutes),
  );
  const [maxAdvanceDays, setMaxAdvanceDays] = useState<string>(
    String(initialSettings.max_advance_days),
  );
  const [promoEnabled, setPromoEnabled] = useState<boolean>(
    initialSettings.promo_banner_enabled,
  );
  const [promoText, setPromoText] = useState<string>(
    initialSettings.promo_banner_text ?? "",
  );
  const [receiptWidth, setReceiptWidth] = useState<ReceiptWidth>(
    initialSettings.default_receipt_width === 80 ? 80 : 58,
  );

  // Closed dates state
  const [closedDates, setClosedDates] =
    useState<ClosedDate[]>(initialClosedDates);
  const [newClosedDate, setNewClosedDate] = useState<string>(() =>
    getClinicNow(initialSettings.timezone).date,
  );
  const [newClosedReason, setNewClosedReason] = useState<string>("");
  const [busyClosedId, setBusyClosedId] = useState<string | null>(null);

  // Saving & conflict modal state
  const [checkingOrSaving, setCheckingOrSaving] = useState(false);
  const [conflicts, setConflicts] = useState<ScheduleConflictBooking[]>([]);
  const [pendingAction, setPendingAction] =
    useState<PendingConflictAction | null>(null);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(
    initialError ? { type: "error", message: initialError } : null,
  );

  const updateDay = (key: DayOfWeekKey, patch: Partial<DaySchedule>) => {
    setWeeklyHours((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        ...patch,
      },
    }));
  };

  const buildValidatedSettingsPayload = () => {
    const cleanedHours: WeeklyHours = { ...weeklyHours };
    for (const { key } of DAY_OF_WEEK_LIST) {
      const d = weeklyHours[key];
      cleanedHours[key] = d.is_open
        ? {
            is_open: true,
            open_time: d.open_time || "09:30",
            close_time: d.close_time || "18:00",
            break_start: d.break_start || null,
            break_end: d.break_end || null,
          }
        : {
            is_open: false,
            open_time: null,
            close_time: null,
            break_start: null,
            break_end: null,
          };
    }

    return clinicSettingsSchema.safeParse({
      timezone,
      weeklyHours: cleanedHours,
      slotIntervalMinutes: Number(slotInterval),
      defaultSlotCapacity: Number(defaultCapacity),
      minLeadTimeMinutes: Number(minLeadTime),
      maxAdvanceDays: Number(maxAdvanceDays),
      promoBannerEnabled: promoEnabled,
      promoBannerText: promoText.trim() || null,
      defaultReceiptWidth: receiptWidth,
    });
  };

  const persistSettings = async () => {
    const parsed = buildValidatedSettingsPayload();
    if (!parsed.success) {
      setNotice({
        type: "error",
        message:
          parsed.error.issues[0]?.message ||
          "Periksa kembali pengaturan jadwal klinik.",
      });
      return;
    }

    setCheckingOrSaving(true);
    setNotice(null);
    const stopLoading = startGlobalLoading("Menyimpan Pengaturan...");
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.from("clinic_settings").upsert(
        {
          id: CLINIC_SETTINGS_SINGLETON_ID,
          timezone: parsed.data.timezone,
          weekly_hours: parsed.data.weeklyHours,
          slot_interval_minutes: parsed.data.slotIntervalMinutes,
          default_slot_capacity: parsed.data.defaultSlotCapacity,
          min_lead_time_minutes: parsed.data.minLeadTimeMinutes,
          max_advance_days: parsed.data.maxAdvanceDays,
          promo_banner_enabled: parsed.data.promoBannerEnabled,
          promo_banner_text: parsed.data.promoBannerText ?? null,
          default_receipt_width: parsed.data.defaultReceiptWidth,
        },
        { onConflict: "id" },
      );

      if (error) throw error;

      setConflicts([]);
      setPendingAction(null);
      setNotice({
        type: "success",
        message:
          "Pengaturan jadwal, kapasitas, promo, dan default struk berhasil disimpan.",
      });
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      stopLoading();
      setCheckingOrSaving(false);
    }
  };

  const handleSubmitSettings = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);

    const parsed = buildValidatedSettingsPayload();
    if (!parsed.success) {
      setNotice({
        type: "error",
        message:
          parsed.error.issues[0]?.message ||
          "Periksa kembali format jam buka, jam istirahat, dan kapasitas.",
      });
      return;
    }

    setCheckingOrSaving(true);
    const stopLoading = startGlobalLoading("Memeriksa Konflik Jadwal...");
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.rpc("check_schedule_conflicts", {
        p_closed_date: null,
        p_weekly_hours: parsed.data.weeklyHours,
        p_capacity: parsed.data.defaultSlotCapacity,
      });

      if (error) throw error;

      const foundConflicts = (data ?? []) as ScheduleConflictBooking[];
      if (foundConflicts.length > 0) {
        setConflicts(foundConflicts);
        setPendingAction({ type: "save_settings" });
        setCheckingOrSaving(false);
        return;
      }

      await persistSettings();
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
      setCheckingOrSaving(false);
    } finally {
      stopLoading();
    }
  };

  const persistClosedDate = async (dateStr: string, reason: string | null) => {
    setCheckingOrSaving(true);
    setNotice(null);
    const stopLoading = startGlobalLoading("Menyimpan Tanggal Tutup...");
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase
        .from("closed_dates")
        .insert({
          closed_date: dateStr,
          reason,
        })
        .select("*")
        .single();

      if (error) throw error;

      setClosedDates((prev) =>
        [...prev, data as ClosedDate].sort((a, b) =>
          a.closed_date.localeCompare(b.closed_date),
        ),
      );
      setNewClosedReason("");
      setConflicts([]);
      setPendingAction(null);
      setNotice({
        type: "success",
        message: `Tanggal tutup khusus ${formatClinicDateID(dateStr)} berhasil disimpan.`,
      });
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      stopLoading();
      setCheckingOrSaving(false);
    }
  };

  const handleAddClosedDate = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);

    if (!newClosedDate) {
      setNotice({ type: "error", message: "Pilih tanggal tutup terlebih dahulu." });
      return;
    }

    if (closedDates.some((cd) => cd.closed_date === newClosedDate)) {
      setNotice({
        type: "error",
        message: "Tanggal tersebut sudah ada di daftar tutup khusus.",
      });
      return;
    }

    setCheckingOrSaving(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.rpc("check_schedule_conflicts", {
        p_closed_date: newClosedDate,
        p_weekly_hours: null,
        p_capacity: null,
      });

      if (error) throw error;

      const foundConflicts = (data ?? []) as ScheduleConflictBooking[];
      const reasonClean = newClosedReason.trim() || null;

      if (foundConflicts.length > 0) {
        setConflicts(foundConflicts);
        setPendingAction({
          type: "add_closed_date",
          date: newClosedDate,
          reason: reasonClean,
        });
        setCheckingOrSaving(false);
        return;
      }

      await persistClosedDate(newClosedDate, reasonClean);
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
      setCheckingOrSaving(false);
    }
  };

  const handleDeleteClosedDate = async (closed: ClosedDate) => {
    setBusyClosedId(closed.id);
    setNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase
        .from("closed_dates")
        .delete()
        .eq("id", closed.id);
      if (error) throw error;

      setClosedDates((prev) => prev.filter((item) => item.id !== closed.id));
      setNotice({
        type: "success",
        message: `Tanggal tutup ${formatClinicDateID(closed.closed_date)} dihapus.`,
      });
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      setBusyClosedId(null);
    }
  };

  const handleConfirmConflictProceed = () => {
    if (!pendingAction) return;
    if (pendingAction.type === "save_settings") {
      void persistSettings();
    } else {
      void persistClosedDate(pendingAction.date, pendingAction.reason);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
          Pengaturan Jadwal & Operasional
        </h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">
          Atur zona waktu klinik, jam buka mingguan beserta jam istirahat,
          kapasitas slot, tanggal libur khusus, banner promo, dan ukuran struk
          bawaan.
        </p>
      </div>

      {notice && (
        <div
          role={notice.type === "error" ? "alert" : "status"}
          className={`flex items-start justify-between gap-3 rounded-[6px] border p-4 text-sm ${
            notice.type === "error"
              ? "border-[#E5B2B2] bg-[var(--error-bg)] text-[var(--error)]"
              : "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]"
          }`}
        >
          <div className="flex items-start gap-2.5">
            {notice.type === "error" ? (
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
            )}
            <span>{notice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Tutup pemberitahuan"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[4px] hover:bg-black/5"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Main Clinic Settings Form */}
        <form
          onSubmit={(e) => void handleSubmitSettings(e)}
          className="space-y-6 lg:col-span-8"
        >
          {/* Weekly Operating Hours */}
          <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-[var(--emerald)]" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
                Jam Operasional Mingguan
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Booking multi-perawatan tidak akan diperbolehkan memotong jam
              istirahat atau melewati jam tutup.
            </p>

            <div className="mt-4 divide-y divide-[var(--border)]">
              {DAY_OF_WEEK_LIST.map(({ key, label }) => {
                const day = weeklyHours[key];
                const hasBreak = Boolean(day.break_start || day.break_end);

                return (
                  <div key={key} className="space-y-3 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="flex min-h-[44px] items-center gap-2.5 text-sm font-semibold text-[var(--ink)]">
                        <input
                          type="checkbox"
                          checked={day.is_open}
                          onChange={(e) =>
                            updateDay(key, {
                              is_open: e.target.checked,
                              open_time: day.open_time || "09:30",
                              close_time: day.close_time || "18:00",
                            })
                          }
                          className="h-4 w-4 accent-[var(--emerald)]"
                        />
                        <span className="w-16">{label}</span>
                        <span
                          className={`rounded-[3px] px-2 py-0.5 text-xs font-medium ${
                            day.is_open
                              ? "bg-[var(--ok-bg)] text-[var(--ok-text)]"
                              : "bg-[var(--surface-alt)] text-[var(--ink-muted)]"
                          }`}
                        >
                          {day.is_open ? "Buka" : "Tutup"}
                        </span>
                      </label>

                      {day.is_open && (
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1.5">
                            <label
                              htmlFor={`open-${key}`}
                              className="text-xs text-[var(--ink-muted)]"
                            >
                              Buka
                            </label>
                            <input
                              id={`open-${key}`}
                              type="time"
                              required
                              value={day.open_time ?? "09:30"}
                              onChange={(e) =>
                                updateDay(key, { open_time: e.target.value })
                              }
                              className="min-h-[44px] rounded-[4px] border border-[var(--border-strong)] bg-white px-2.5 text-sm tabular-nums text-[var(--ink)]"
                            />
                          </div>

                          <span className="text-xs text-[var(--ink-muted)]">
                            s.d.
                          </span>

                          <div className="flex items-center gap-1.5">
                            <label
                              htmlFor={`close-${key}`}
                              className="text-xs text-[var(--ink-muted)]"
                            >
                              Tutup
                            </label>
                            <input
                              id={`close-${key}`}
                              type="time"
                              required
                              value={day.close_time ?? "18:00"}
                              onChange={(e) =>
                                updateDay(key, { close_time: e.target.value })
                              }
                              className="min-h-[44px] rounded-[4px] border border-[var(--border-strong)] bg-white px-2.5 text-sm tabular-nums text-[var(--ink)]"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {day.is_open && (
                      <div className="flex flex-wrap items-center gap-3 pl-6">
                        <label className="flex min-h-[40px] items-center gap-2 text-xs font-medium text-[var(--ink-muted)]">
                          <input
                            type="checkbox"
                            checked={hasBreak}
                            onChange={(e) =>
                              updateDay(key, {
                                break_start: e.target.checked ? "12:00" : null,
                                break_end: e.target.checked ? "13:30" : null,
                              })
                            }
                            className="h-4 w-4 accent-[var(--emerald)]"
                          />
                          <span>Ada jam istirahat</span>
                        </label>

                        {hasBreak && (
                          <div className="flex flex-wrap items-center gap-2">
                            <label
                              htmlFor={`break-start-${key}`}
                              className="sr-only"
                            >
                              Mulai istirahat {label}
                            </label>
                            <input
                              id={`break-start-${key}`}
                              type="time"
                              value={day.break_start ?? "12:00"}
                              onChange={(e) =>
                                updateDay(key, { break_start: e.target.value })
                              }
                              className="min-h-[40px] rounded-[4px] border border-[var(--border-strong)] bg-white px-2 text-xs tabular-nums text-[var(--ink)]"
                            />
                            <span className="text-xs text-[var(--ink-muted)]">
                              s.d.
                            </span>
                            <label
                              htmlFor={`break-end-${key}`}
                              className="sr-only"
                            >
                              Selesai istirahat {label}
                            </label>
                            <input
                              id={`break-end-${key}`}
                              type="time"
                              value={day.break_end ?? "13:30"}
                              onChange={(e) =>
                                updateDay(key, { break_end: e.target.value })
                              }
                              className="min-h-[40px] rounded-[4px] border border-[var(--border-strong)] bg-white px-2 text-xs tabular-nums text-[var(--ink)]"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Slot Capacity, Timezone, Receipt & Promo */}
          <section className="space-y-4 rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
            <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
              Aturan Slot, Zona Waktu & Struk
            </h2>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="setting-timezone"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Zona Waktu Klinik
                </label>
                <select
                  id="setting-timezone"
                  value={timezone}
                  onChange={(e) =>
                    setTimezone(e.target.value as ClinicTimezone)
                  }
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                >
                  <option value="Asia/Jakarta">
                    Asia/Jakarta (WIB - Aceh & Sumatra)
                  </option>
                  <option value="Asia/Makassar">Asia/Makassar (WITA)</option>
                  <option value="Asia/Jayapura">Asia/Jayapura (WIT)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="setting-interval"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Interval Slot (menit)
                </label>
                <input
                  id="setting-interval"
                  type="number"
                  min={15}
                  max={240}
                  step={15}
                  required
                  value={slotInterval}
                  onChange={(e) => setSlotInterval(e.target.value)}
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="setting-capacity"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Kapasitas Pasien per Slot
                </label>
                <input
                  id="setting-capacity"
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={defaultCapacity}
                  onChange={(e) => setDefaultCapacity(e.target.value)}
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="setting-lead-time"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Jeda Minimal Booking Hari Ini (menit)
                </label>
                <input
                  id="setting-lead-time"
                  type="number"
                  min={0}
                  max={10080}
                  required
                  value={minLeadTime}
                  onChange={(e) => setMinLeadTime(e.target.value)}
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="setting-max-advance"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Batas Maksimal Booking ke Depan (hari)
                </label>
                <input
                  id="setting-max-advance"
                  type="number"
                  min={1}
                  max={365}
                  required
                  value={maxAdvanceDays}
                  onChange={(e) => setMaxAdvanceDays(e.target.value)}
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                />
              </div>

              <div>
                <span className="mb-1 block text-xs font-medium text-[var(--ink)]">
                  Lebar Kertas Struk Thermal Default
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {([58, 80] as const).map((size) => (
                    <button
                      key={size}
                      type="button"
                      aria-pressed={receiptWidth === size}
                      onClick={() => setReceiptWidth(size)}
                      className={`min-h-[44px] rounded-[4px] border text-sm font-semibold transition-colors ${
                        receiptWidth === size
                          ? "border-[var(--emerald)] bg-[var(--brand-tint)] text-[var(--emerald-deep)]"
                          : "border-[var(--border-strong)] bg-white text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                      }`}
                    >
                      {size}mm
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Promo Banner */}
            <div className="space-y-3 border-t border-[var(--border)] pt-4">
              <label className="flex min-h-[44px] items-center gap-2.5 text-sm font-medium text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={promoEnabled}
                  onChange={(e) => setPromoEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[var(--emerald)]"
                />
                <span>Tampilkan banner promo / pengumuman di halaman publik</span>
              </label>

              <div>
                <label
                  htmlFor="setting-promo-text"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Teks Promo / Pengumuman (maks. 240 karakter)
                </label>
                <input
                  id="setting-promo-text"
                  type="text"
                  maxLength={240}
                  value={promoText}
                  onChange={(e) => setPromoText(e.target.value)}
                  placeholder="Contoh: Gratis konsultasi awal untuk kunjungan pertama bulan ini"
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                />
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                aria-busy={checkingOrSaving}
                disabled={checkingOrSaving}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--emerald)] px-5 text-sm font-semibold text-white transition-all hover:bg-[var(--emerald-hover)]"
              >
                {checkingOrSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {checkingOrSaving
                    ? "Memeriksa Konflik & Menyimpan..."
                    : "Periksa Konflik & Simpan Pengaturan"}
                </span>
              </button>
            </div>
          </section>
        </form>

        {/* Special Closed Dates Sidebar */}
        <div className="lg:col-span-4">
          <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <CalendarOff
                className="h-5 w-5 text-[var(--emerald)]"
                aria-hidden="true"
              />
              <h2 className="font-display text-lg font-semibold text-[var(--ink)]">
                Tanggal Tutup Khusus
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Tambahkan hari libur nasional, cuti bersama, atau penutupan
              mendadak klinik.
            </p>

            <form
              onSubmit={(e) => void handleAddClosedDate(e)}
              className="mt-4 space-y-3"
            >
              <div>
                <label
                  htmlFor="closed-date-input"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Tanggal Tutup
                </label>
                <input
                  id="closed-date-input"
                  type="date"
                  required
                  value={newClosedDate}
                  onChange={(e) => setNewClosedDate(e.target.value)}
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="closed-reason-input"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Alasan (opsional)
                </label>
                <input
                  id="closed-reason-input"
                  type="text"
                  maxLength={140}
                  value={newClosedReason}
                  onChange={(e) => setNewClosedReason(e.target.value)}
                  placeholder="Contoh: Libur Hari Raya"
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                />
              </div>

              <button
                type="submit"
                aria-busy={checkingOrSaving}
                disabled={checkingOrSaving}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[4px] border border-[var(--emerald)] bg-white px-4 text-sm font-semibold text-[var(--emerald-deep)] transition-all hover:bg-[var(--brand-tint)]"
              >
                {checkingOrSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {checkingOrSaving ? "Memproses..." : "Tambah Tanggal Tutup"}
                </span>
              </button>
            </form>

            <div className="mt-5 border-t border-[var(--border)] pt-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                Daftar Tanggal Tutup ({closedDates.length})
              </p>

              {closedDates.length === 0 ? (
                <p className="mt-3 rounded-[4px] bg-[var(--surface)] p-4 text-center text-xs text-[var(--ink-muted)]">
                  Belum ada tanggal tutup khusus yang terdaftar.
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {closedDates.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--ink)]">
                          {formatClinicDateID(item.closed_date)}
                        </p>
                        {item.reason && (
                          <p className="truncate text-xs text-[var(--ink-muted)]">
                            {item.reason}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busyClosedId === item.id}
                        onClick={() => void handleDeleteClosedDate(item)}
                        aria-label={`Hapus tanggal tutup ${item.closed_date}`}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[4px] text-[var(--error)] hover:bg-[var(--error-bg)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>

      {pendingAction && conflicts.length > 0 && (
        <ConflictWarningDialog
          title={
            pendingAction.type === "save_settings"
              ? "Perubahan Jadwal Berdampak pada Booking Aktif"
              : `Ada Booking Aktif pada ${formatClinicDateID(pendingAction.date)}`
          }
          description="Periksa daftar pasien terdampak di bawah ini sebelum melanjutkan penyimpanan."
          confirmLabel={
            pendingAction.type === "save_settings"
              ? "Tetap Simpan Pengaturan"
              : "Tetap Tambah Tanggal Tutup"
          }
          conflicts={conflicts}
          timezone={timezone}
          saving={checkingOrSaving}
          onCancel={() => {
            setPendingAction(null);
            setConflicts([]);
          }}
          onProceed={handleConfirmConflictProceed}
        />
      )}
    </div>
  );
}
