"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Calendar, Clock, Loader2, RefreshCw, X } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { startGlobalLoading } from "@/lib/tab-loading";
import {
  formatClinicDateID,
  getTimezoneShortLabel,
  parseTimeToMinutes,
} from "@/lib/time";
import type {
  AvailableSlot,
  BookingWithItems,
  RescheduleBookingRpcResult,
} from "@/lib/types";
import { mapRpcError } from "./admin-helpers";

interface RescheduleDialogProps {
  booking: BookingWithItems;
  timezone: string;
  todayIso: string;
  onClose: () => void;
  onSuccess: (updated: RescheduleBookingRpcResult) => void;
}

export function RescheduleDialog({
  booking,
  timezone,
  todayIso,
  onClose,
  onSuccess,
}: RescheduleDialogProps) {
  const [selectedDate, setSelectedDate] = useState(
    booking.booking_date >= todayIso ? booking.booking_date : todayIso,
  );
  const [slots, setSlots] = useState<AvailableSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [selectedSlotTime, setSelectedSlotTime] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const tzLabel = getTimezoneShortLabel(timezone);

  const loadSlots = useCallback(
    async (dateStr: string) => {
      if (!dateStr) return;
      setLoadingSlots(true);
      setSlotsError(null);
      setSelectedSlotTime("");

      try {
        const params = new URLSearchParams({
          date: dateStr,
          duration: String(booking.total_duration_minutes),
        });
        const response = await fetch(`/api/slots?${params.toString()}`, {
          cache: "no-store",
        });
        const payload = (await response.json()) as {
          slots?: AvailableSlot[];
          error?: string;
          message?: string;
        };

        if (!response.ok) {
          throw new Error(
            payload.message ||
              payload.error ||
              "Gagal memuat daftar slot jadwal.",
          );
        }

        setSlots(Array.isArray(payload.slots) ? payload.slots : []);
      } catch (err) {
        setSlots([]);
        setSlotsError(
          err instanceof Error
            ? err.message
            : "Tidak dapat memuat ketersediaan slot. Periksa koneksi Anda.",
        );
      } finally {
        setLoadingSlots(false);
      }
    },
    [booking.total_duration_minutes],
  );

  useEffect(() => {
    void loadSlots(selectedDate);
  }, [selectedDate, loadSlots]);

  useEffect(() => {
    dateInputRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, submitting]);

  const overlapsCurrentBooking = (slot: AvailableSlot): boolean => {
    if (selectedDate !== booking.booking_date) return false;
    try {
      const sStart = parseTimeToMinutes(slot.slot_time);
      const sEnd = parseTimeToMinutes(slot.end_time);
      const bStart = parseTimeToMinutes(booking.slot_time);
      const bEnd = parseTimeToMinutes(booking.end_time);
      return sStart < bEnd && sEnd > bStart;
    } catch {
      return false;
    }
  };

  const handleConfirm = async () => {
    if (!selectedDate || !selectedSlotTime) {
      setSubmitError("Pilih tanggal dan jam tujuan terlebih dahulu.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    const stopLoading = startGlobalLoading("Mengubah Jadwal...");
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase.rpc("reschedule_booking_atomic", {
        p_booking_id: booking.id,
        p_new_date: selectedDate,
        p_new_slot_time: selectedSlotTime,
      });

      if (error) {
        const mapped = mapRpcError(error);
        setSubmitError(mapped.message);
        if (mapped.code === "SLOT_FULL") {
          void loadSlots(selectedDate);
        }
        return;
      }

      onSuccess(data as RescheduleBookingRpcResult);
    } catch (err) {
      setSubmitError(mapRpcError(err).message);
    } finally {
      stopLoading();
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reschedule-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[6px] border border-[var(--border)] bg-white p-5 shadow-xl sm:p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div>
            <h2
              id="reschedule-dialog-title"
              className="font-display text-lg font-semibold text-[var(--ink)]"
            >
              Ubah Jadwal Reservasi
            </h2>
            <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
              <span className="font-semibold text-[var(--ink)]">
                {booking.booking_code}
              </span>{" "}
              ({booking.patient_name})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup dialog ubah jadwal"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[4px] text-[var(--ink-muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--ink)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-3.5 text-sm">
          <p className="font-medium text-[var(--ink)]">Jadwal saat ini:</p>
          <p className="mt-1 text-[var(--ink-muted)]">
            {formatClinicDateID(booking.booking_date)}, pukul{" "}
            <span className="font-semibold tabular-nums text-[var(--ink)]">
              {booking.slot_time} - {booking.end_time} {tzLabel}
            </span>{" "}
            ({booking.total_duration_minutes} menit)
          </p>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="reschedule-date"
              className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-[var(--ink)]"
            >
              <Calendar className="h-4 w-4 text-[var(--emerald)]" aria-hidden="true" />
              <span>Tanggal Baru</span>
            </label>
            <input
              ref={dateInputRef}
              id="reschedule-date"
              type="date"
              min={todayIso}
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 py-2 text-sm text-[var(--ink)]"
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--ink)]">
                <Clock className="h-4 w-4 text-[var(--emerald)]" aria-hidden="true" />
                <span>
                  Pilih Slot Baru ({booking.total_duration_minutes} menit)
                </span>
              </span>
              <button
                type="button"
                onClick={() => void loadSlots(selectedDate)}
                disabled={loadingSlots}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-[4px] px-2 text-xs font-medium text-[var(--emerald)] hover:bg-[var(--surface-alt)]"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingSlots ? "animate-spin" : ""}`}
                  aria-hidden="true"
                />
                <span>Segarkan</span>
              </button>
            </div>

            {loadingSlots ? (
              <div className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-4 text-center text-sm text-[var(--ink-muted)]">
                Memeriksa ketersediaan slot pada tanggal terpilih...
              </div>
            ) : slotsError ? (
              <div
                role="alert"
                className="rounded-[4px] border border-[#E5B2B2] bg-[var(--error-bg)] p-3.5 text-sm text-[var(--error)]"
              >
                <p>{slotsError}</p>
                <button
                  type="button"
                  onClick={() => void loadSlots(selectedDate)}
                  className="mt-2 inline-flex min-h-[44px] items-center rounded-[4px] border border-[#E5B2B2] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--error)] hover:bg-[var(--error-bg)]"
                >
                  Coba Muat Ulang Slot
                </button>
              </div>
            ) : slots.length === 0 ? (
              <div className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--ink-muted)]">
                Tidak ada slot yang tersedia pada tanggal ini (klinik tutup, di
                luar jendela pemesanan, atau durasi melebihi jam tersisa).
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {slots.map((slot) => {
                  const isSameAsCurrent =
                    selectedDate === booking.booking_date &&
                    slot.slot_time === booking.slot_time;
                  const overlapsSelf = overlapsCurrentBooking(slot);
                  const isSelectable =
                    !isSameAsCurrent &&
                    (slot.remaining_capacity > 0 || overlapsSelf);
                  const isSelected = selectedSlotTime === slot.slot_time;

                  return (
                    <button
                      key={slot.slot_time}
                      type="button"
                      disabled={!isSelectable}
                      onClick={() => {
                        setSelectedSlotTime(slot.slot_time);
                        setSubmitError(null);
                      }}
                      className={`flex min-h-[54px] flex-col items-start justify-center rounded-[4px] border px-3 py-2 text-left transition-colors ${
                        isSelected
                          ? "border-[var(--emerald)] bg-[var(--emerald)] text-white"
                          : isSelectable
                            ? "border-[var(--border-strong)] bg-white text-[var(--ink)] hover:border-[var(--emerald)] hover:bg-[var(--brand-tint)]"
                            : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]"
                      }`}
                    >
                      <span className="text-sm font-semibold tabular-nums">
                        {slot.slot_time} - {slot.end_time}
                      </span>
                      <span
                        className={`text-[11px] ${
                          isSelected ? "text-white/90" : "text-[var(--ink-muted)]"
                        }`}
                      >
                        {isSameAsCurrent
                          ? "Jadwal saat ini"
                          : slot.remaining_capacity > 0
                            ? `Sisa ${slot.remaining_capacity} slot`
                            : overlapsSelf
                              ? "Geser dari slot aktif"
                              : "Penuh"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[4px] border border-[#E5B2B2] bg-[var(--error-bg)] p-3 text-sm text-[var(--error)]"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{submitError}</span>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 border-t border-[var(--border)] pt-4 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="min-h-[44px] rounded-[4px] border border-[var(--border-strong)] bg-white px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            aria-busy={submitting}
            disabled={submitting || !selectedSlotTime}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[4px] bg-[var(--emerald)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--emerald-hover)]"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>{submitting ? "Menyimpan Jadwal..." : "Simpan Jadwal Baru"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
