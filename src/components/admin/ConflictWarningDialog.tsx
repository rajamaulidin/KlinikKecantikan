"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, Loader2, MessageCircle, X } from "lucide-react";
import { clinicConfig } from "@/config/clinic";
import { formatDisplayPhone } from "@/lib/phone";
import { formatClinicDateID, getTimezoneShortLabel } from "@/lib/time";
import type { ScheduleConflictBooking } from "@/lib/types";
import { buildBookingWhatsAppUrl } from "@/lib/whatsapp";
import { BOOKING_STATUS_META } from "./admin-helpers";

interface ConflictWarningDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  conflicts: ScheduleConflictBooking[];
  timezone: string;
  saving: boolean;
  onCancel: () => void;
  onProceed: () => void;
}

export function ConflictWarningDialog({
  title,
  description,
  confirmLabel,
  conflicts,
  timezone,
  saving,
  onCancel,
  onProceed,
}: ConflictWarningDialogProps) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const tzLabel = getTimezoneShortLabel(timezone);

  useEffect(() => {
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) {
        onCancel();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onCancel, saving]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
          onCancel();
        }
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-[6px] border border-[var(--border)] bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] p-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FEF7E6] text-[var(--gold-text)]">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="conflict-dialog-title"
                className="font-display text-lg font-semibold text-[var(--ink)]"
              >
                {title}
              </h2>
              <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
                {description}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            aria-label="Tutup dialog peringatan konflik"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[4px] text-[var(--ink-muted)] hover:bg-[var(--surface-alt)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-5">
          <div className="rounded-[4px] border border-[#D9B675] bg-[#FEF7E6] p-3.5 text-xs text-[var(--gold-text)]">
            <strong>Penting:</strong> Menyimpan perubahan jadwal{" "}
            <strong>tidak akan membatalkan booking secara otomatis</strong>.
            Silakan hubungi pasien di bawah ini melalui WhatsApp untuk
            penjadwalan ulang agar layanan tetap nyaman.
          </div>

          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
            {conflicts.length} Booking Aktif Terdampak
          </p>

          <ul className="space-y-2.5">
            {conflicts.map((item) => {
              let waUrl: string | null = null;
              try {
                waUrl = buildBookingWhatsAppUrl({
                  phone: item.patient_phone,
                  template: "rescheduled",
                  clinicName: clinicConfig.name,
                  bookingCode: item.booking_code,
                  patientName: item.patient_name,
                  date: formatClinicDateID(item.booking_date),
                  time: item.slot_time,
                  endTime: item.end_time,
                  timezoneLabel: tzLabel,
                });
              } catch {
                waUrl = null;
              }

              const statusMeta =
                BOOKING_STATUS_META[item.status] ?? BOOKING_STATUS_META.pending;

              return (
                <li
                  key={item.booking_id}
                  className="flex flex-col gap-3 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[var(--ink)]">
                        {item.booking_code}
                      </span>
                      <span
                        className={`rounded-[3px] px-2 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>
                    <p className="font-semibold text-[var(--ink)]">
                      {item.patient_name}{" "}
                      <span className="font-normal text-[var(--ink-muted)]">
                        ({formatDisplayPhone(item.patient_phone)})
                      </span>
                    </p>
                    <p className="text-xs text-[var(--ink-muted)]">
                      {formatClinicDateID(item.booking_date)}, pukul{" "}
                      <span className="font-semibold tabular-nums text-[var(--ink)]">
                        {item.slot_time} - {item.end_time} {tzLabel}
                      </span>
                    </p>
                    <p className="text-xs font-medium text-[var(--error)]">
                      Dampak: {item.conflict_reason}
                    </p>
                  </div>

                  {waUrl && (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[4px] border border-[var(--emerald)] bg-white px-3.5 text-xs font-semibold text-[var(--emerald-deep)] hover:bg-[var(--brand-tint)]"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      <span>Hubungi WA</span>
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-[var(--border)] p-5 sm:flex-row sm:justify-end">
          <button
            ref={cancelButtonRef}
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="min-h-[44px] rounded-[4px] border border-[var(--border-strong)] bg-white px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
          >
            Batal & Tinjau Ulang
          </button>
          <button
            type="button"
            aria-busy={saving}
            disabled={saving}
            onClick={onProceed}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[4px] bg-[var(--emerald)] px-4 text-sm font-semibold text-white hover:bg-[var(--emerald-hover)]"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>{saving ? "Menyimpan..." : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
