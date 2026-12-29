"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Receipt,
  RefreshCw,
  Search,
  Trash2,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from "lucide-react";
import { clinicConfig } from "@/config/clinic";
import { formatIDR } from "@/lib/money";
import { formatDisplayPhone } from "@/lib/phone";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  formatClinicDateID,
  getClinicNow,
  getTimezoneShortLabel,
} from "@/lib/time";
import type {
  Booking,
  BookingStatus,
  BookingWithItems,
  PaymentStatus,
  RescheduleBookingRpcResult,
} from "@/lib/types";
import { buildBookingWhatsAppUrl } from "@/lib/whatsapp";
import { startGlobalLoading } from "@/lib/tab-loading";
import {
  BOOKING_STATUS_META,
  PAYMENT_STATUS_META,
  addDaysToIsoDate,
  mapRpcError,
} from "./admin-helpers";
import { RescheduleDialog } from "./RescheduleDialog";

export interface LinkedInvoiceSummary {
  id: string;
  booking_id: string;
  invoice_number: string;
  payment_status: PaymentStatus;
  total_amount: number;
}

interface BookingsRealtimeTableProps {
  initialBookings: BookingWithItems[];
  initialInvoicesByBooking: Record<string, LinkedInvoiceSummary>;
  timezone: string;
  initialError?: string | null;
}

type StatusFilter = "all" | BookingStatus;
type DatePreset = "today" | "tomorrow" | "all" | "custom";

interface FeedbackNotice {
  type: "success" | "error";
  message: string;
  actionHref?: string;
  actionLabel?: string;
  externalHref?: string;
  externalLabel?: string;
}

function playNotificationChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.12, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        now + startOffset + duration,
      );
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration);
    };

    playTone(587.33, 0, 0.18);
    playTone(880, 0.14, 0.28);

    window.setTimeout(() => {
      void ctx.close();
    }, 650);
  } catch {
    // Ignore autoplay restriction or missing Web Audio API
  }
}

export function BookingsRealtimeTable({
  initialBookings,
  initialInvoicesByBooking,
  timezone,
  initialError = null,
}: BookingsRealtimeTableProps) {
  const todayIso = useMemo(() => getClinicNow(timezone).date, [timezone]);
  const tomorrowIso = useMemo(() => addDaysToIsoDate(todayIso, 1), [todayIso]);
  const tzLabel = getTimezoneShortLabel(timezone);

  const [bookings, setBookings] = useState<BookingWithItems[]>(initialBookings);
  const [invoicesByBooking, setInvoicesByBooking] = useState<
    Record<string, LinkedInvoiceSummary>
  >(initialInvoicesByBooking);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [datePreset, setDatePreset] = useState<DatePreset>("all");
  const [customDate, setCustomDate] = useState<string>(todayIso);
  const [searchQuery, setSearchQuery] = useState("");

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(initialError);
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    "confirmed" | "completed" | "cancel" | "delete" | null
  >(null);
  const [openingInvoiceId, setOpeningInvoiceId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] =
    useState<BookingWithItems | null>(null);
  const [rescheduledIds, setRescheduledIds] = useState<Set<string>>(
    () => new Set(),
  );

  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  soundEnabledRef.current = soundEnabled;

  const [realtimeStatus, setRealtimeStatus] = useState<
    "connecting" | "connected" | "disconnected"
  >("connecting");
  const [newBookingBanner, setNewBookingBanner] = useState<{
    bookingId: string;
    bookingCode: string;
    patientName: string;
    date: string;
    slotTime: string;
  } | null>(null);
  const [newBookingIds, setNewBookingIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [feedback, setFeedback] = useState<FeedbackNotice | null>(null);

  const fetchAllBookings = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const stopLoading = startGlobalLoading("Memuat Reservasi...");
    try {
      const supabase = createSupabaseBrowserClient();
      const [bookingsRes, invoicesRes] = await Promise.all([
        supabase
          .from("bookings")
          .select("*, booking_items(*)")
          .order("booking_date", { ascending: false })
          .order("slot_time", { ascending: true })
          .limit(300),
        supabase
          .from("invoices")
          .select("id, booking_id, invoice_number, payment_status, total_amount")
          .not("booking_id", "is", null)
          .limit(500),
      ]);

      if (bookingsRes.error) {
        throw bookingsRes.error;
      }

      const nextBookings = (bookingsRes.data ?? []) as BookingWithItems[];
      setBookings(nextBookings);

      if (!invoicesRes.error && invoicesRes.data) {
        const map: Record<string, LinkedInvoiceSummary> = {};
        for (const inv of invoicesRes.data as LinkedInvoiceSummary[]) {
          if (inv.booking_id) {
            map[inv.booking_id] = inv;
          }
        }
        setInvoicesByBooking(map);
      }
    } catch (err) {
      setLoadError(mapRpcError(err).message);
    } finally {
      stopLoading();
      setLoading(false);
    }
  }, []);

  const fetchSingleBooking = useCallback(async (bookingId: string) => {
    try {
      const supabase = createSupabaseBrowserClient();
      const { data } = await supabase
        .from("bookings")
        .select("*, booking_items(*)")
        .eq("id", bookingId)
        .maybeSingle();

      if (data) {
        const row = data as BookingWithItems;
        setBookings((prev) => {
          const exists = prev.some((b) => b.id === row.id);
          if (exists) {
            return prev.map((b) => (b.id === row.id ? row : b));
          }
          return [row, ...prev];
        });
      }
    } catch {
      // Fallback safely; user can refresh manually
    }
  }, []);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    const channel = supabase
      .channel("admin-bookings-inbox")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "bookings" },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const inserted = payload.new as Booking;
            setNewBookingIds((prev) => {
              const next = new Set(prev);
              next.add(inserted.id);
              return next;
            });
            setNewBookingBanner({
              bookingId: inserted.id,
              bookingCode: inserted.booking_code,
              patientName: inserted.patient_name,
              date: inserted.booking_date,
              slotTime: inserted.slot_time,
            });
            if (soundEnabledRef.current) {
              playNotificationChime();
            }
            void fetchSingleBooking(inserted.id);
          } else if (payload.eventType === "UPDATE") {
            const updated = payload.new as Booking;
            setBookings((prev) =>
              prev.map((item) =>
                item.id === updated.id
                  ? { ...item, ...updated }
                  : item,
              ),
            );
          } else if (payload.eventType === "DELETE") {
            const removed = payload.old as { id?: string };
            if (removed?.id) {
              setBookings((prev) => prev.filter((item) => item.id !== removed.id));
            }
          }
        },
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setRealtimeStatus("connected");
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          setRealtimeStatus("disconnected");
        } else {
          setRealtimeStatus("connecting");
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [fetchSingleBooking]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: bookings.length,
      pending: 0,
      confirmed: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const b of bookings) {
      counts[b.status] += 1;
    }
    return counts;
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    const rawSearch = searchQuery.trim().toLowerCase();
    const digitsSearch = searchQuery.replace(/\D/g, "");
    const normalizedSearchDigits =
      digitsSearch.startsWith("0") && digitsSearch.length >= 4
        ? `62${digitsSearch.slice(1)}`
        : digitsSearch;

    return bookings
      .filter((b) => {
        if (statusFilter !== "all" && b.status !== statusFilter) {
          return false;
        }
        if (datePreset === "today" && b.booking_date !== todayIso) {
          return false;
        }
        if (datePreset === "tomorrow" && b.booking_date !== tomorrowIso) {
          return false;
        }
        if (
          datePreset === "custom" &&
          customDate &&
          b.booking_date !== customDate
        ) {
          return false;
        }
        if (rawSearch) {
          const matchesText =
            b.patient_name.toLowerCase().includes(rawSearch) ||
            b.booking_code.toLowerCase().includes(rawSearch) ||
            b.patient_phone.toLowerCase().includes(rawSearch);
          const matchesDigits =
            normalizedSearchDigits.length > 0 &&
            b.patient_phone.includes(normalizedSearchDigits);
          if (!matchesText && !matchesDigits) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        // Pending bookings first when viewing all, then by date & slot_time
        if (a.booking_date !== b.booking_date) {
          return datePreset === "all"
            ? b.booking_date.localeCompare(a.booking_date)
            : a.booking_date.localeCompare(b.booking_date);
        }
        return a.slot_time.localeCompare(b.slot_time);
      });
  }, [
    bookings,
    statusFilter,
    datePreset,
    customDate,
    searchQuery,
    todayIso,
    tomorrowIso,
  ]);

  const handleUpdateStatus = async (
    booking: BookingWithItems,
    nextStatus: "confirmed" | "completed",
  ) => {
    setBusyBookingId(booking.id);
    setBusyAction(nextStatus);
    setFeedback(null);
    const stopLoading = startGlobalLoading(
      nextStatus === "confirmed"
        ? "Mengonfirmasi Jadwal..."
        : "Menyelesaikan Jadwal...",
    );
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase
        .from("bookings")
        .update({ status: nextStatus })
        .eq("id", booking.id);

      if (error) {
        throw error;
      }

      setBookings((prev) =>
        prev.map((item) =>
          item.id === booking.id ? { ...item, status: nextStatus } : item,
        ),
      );
      setNewBookingIds((prev) => {
        if (!prev.has(booking.id)) return prev;
        const next = new Set(prev);
        next.delete(booking.id);
        return next;
      });

      const waUrl = buildWhatsAppForBooking(
        { ...booking, status: nextStatus },
        false,
      );

      setFeedback({
        type: "success",
        message:
          nextStatus === "confirmed"
            ? `Reservasi ${booking.booking_code} (${booking.patient_name}) telah dikonfirmasi.`
            : `Reservasi ${booking.booking_code} (${booking.patient_name}) ditandai selesai.`,
        externalHref: nextStatus === "confirmed" ? waUrl ?? undefined : undefined,
        externalLabel:
          nextStatus === "confirmed"
            ? "Kirim Konfirmasi ke WA Pasien"
            : undefined,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: mapRpcError(err).message,
      });
    } finally {
      stopLoading();
      setBusyBookingId(null);
      setBusyAction(null);
    }
  };

  const handleCancelSafe = async (booking: BookingWithItems) => {
    setBusyBookingId(booking.id);
    setBusyAction("cancel");
    setConfirmCancelId(null);
    setFeedback(null);
    const stopLoading = startGlobalLoading("Membatalkan Reservasi...");

    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("cancel_booking_safe", {
        p_booking_id: booking.id,
      });

      if (error) {
        const mapped = mapRpcError(error);
        if (mapped.code === "INVOICE_PAID_MUST_VOID") {
          setFeedback({
            type: "error",
            message: mapped.message,
            actionHref: `/admin/invoices/${booking.id}`,
            actionLabel: "Buka Struk untuk Void",
          });
        } else {
          setFeedback({
            type: "error",
            message: mapped.message,
          });
        }
        return;
      }

      setBookings((prev) =>
        prev.map((item) =>
          item.id === booking.id ? { ...item, status: "cancelled" } : item,
        ),
      );
      setInvoicesByBooking((prev) => {
        const existing = prev[booking.id];
        if (!existing || existing.payment_status !== "unpaid") return prev;
        return {
          ...prev,
          [booking.id]: { ...existing, payment_status: "void" },
        };
      });

      const waUrl = buildWhatsAppForBooking(
        { ...booking, status: "cancelled" },
        false,
      );

      setFeedback({
        type: "success",
        message: `Reservasi ${booking.booking_code} (${booking.patient_name}) dibatalkan dan slot kembali terbuka.`,
        externalHref: waUrl ?? undefined,
        externalLabel: "Kabari Pembatalan via WA",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: mapRpcError(err).message,
      });
    } finally {
      stopLoading();
      setBusyBookingId(null);
      setBusyAction(null);
    }
  };

  const handleDeleteBooking = async (booking: BookingWithItems) => {
    setBusyBookingId(booking.id);
    setBusyAction("delete");
    setConfirmDeleteId(null);
    setFeedback(null);
    const stopLoading = startGlobalLoading("Menghapus Reservasi...");

    try {
      const supabase = createSupabaseBrowserClient();

      // Check authoritative invoice state before deleting
      const { data: linkedInvoice, error: invCheckError } = await supabase
        .from("invoices")
        .select("id, invoice_number, payment_status")
        .eq("booking_id", booking.id)
        .maybeSingle();

      if (invCheckError) {
        throw invCheckError;
      }

      if (linkedInvoice?.payment_status === "paid") {
        setFeedback({
          type: "error",
          message: `Struk ${linkedInvoice.invoice_number} berstatus Lunas. Lakukan Void struk terlebih dahulu sebelum menghapus reservasi ${booking.booking_code}.`,
          actionHref: `/admin/invoices/${booking.id}`,
          actionLabel: "Buka Struk untuk Void",
        });
        return;
      }

      // Remove unfinalized unpaid draft invoice safely (guarded against race to paid)
      if (linkedInvoice?.payment_status === "unpaid") {
        const { data: deletedDraft, error: invDeleteError } = await supabase
          .from("invoices")
          .delete()
          .eq("id", linkedInvoice.id)
          .eq("payment_status", "unpaid")
          .select("id");

        if (invDeleteError) {
          throw invDeleteError;
        }

        if (!deletedDraft || deletedDraft.length === 0) {
          setFeedback({
            type: "error",
            message: `Status struk ${linkedInvoice.invoice_number} baru saja berubah. Muat ulang halaman lalu periksa kembali sebelum menghapus.`,
            actionHref: `/admin/invoices/${booking.id}`,
            actionLabel: "Buka Struk",
          });
          return;
        }
      }

      // Void invoices are preserved as audit archive (ON DELETE SET NULL detaches booking_id).
      // booking_items are deleted automatically via ON DELETE CASCADE.
      const { error: deleteError } = await supabase
        .from("bookings")
        .delete()
        .eq("id", booking.id);

      if (deleteError) {
        throw deleteError;
      }

      setBookings((prev) => prev.filter((item) => item.id !== booking.id));
      setInvoicesByBooking((prev) => {
        if (!prev[booking.id]) return prev;
        const next = { ...prev };
        delete next[booking.id];
        return next;
      });
      setNewBookingIds((prev) => {
        if (!prev.has(booking.id)) return prev;
        const next = new Set(prev);
        next.delete(booking.id);
        return next;
      });
      setRescheduledIds((prev) => {
        if (!prev.has(booking.id)) return prev;
        const next = new Set(prev);
        next.delete(booking.id);
        return next;
      });

      setFeedback({
        type: "success",
        message: `Reservasi ${booking.booking_code} (${booking.patient_name}) dihapus permanen dan slot kembali terbuka.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: mapRpcError(err).message,
      });
    } finally {
      stopLoading();
      setBusyBookingId(null);
      setBusyAction(null);
    }
  };

  const handleRescheduleSuccess = (updated: RescheduleBookingRpcResult) => {
    const targetBooking = rescheduleTarget;
    setRescheduleTarget(null);

    setBookings((prev) =>
      prev.map((item) =>
        item.id === updated.booking_id
          ? {
              ...item,
              booking_date: updated.booking_date,
              slot_time: updated.slot_time,
              end_time: updated.end_time,
              slot_span: updated.slot_span,
            }
          : item,
      ),
    );
    setRescheduledIds((prev) => {
      const next = new Set(prev);
      next.add(updated.booking_id);
      return next;
    });

    const waUrl = targetBooking
      ? buildWhatsAppForBooking(
          {
            ...targetBooking,
            booking_date: updated.booking_date,
            slot_time: updated.slot_time,
            end_time: updated.end_time,
          },
          true,
        )
      : null;

    setFeedback({
      type: "success",
      message: `Jadwal ${updated.booking_code} dipindahkan ke ${formatClinicDateID(updated.booking_date)} pukul ${updated.slot_time} - ${updated.end_time} ${tzLabel}.`,
      externalHref: waUrl ?? undefined,
      externalLabel: "Kirim Info Jadwal Baru via WA",
    });
  };

  const buildWhatsAppForBooking = (
    booking: BookingWithItems,
    isRescheduled: boolean,
  ): string | null => {
    try {
      const template =
        booking.status === "cancelled"
          ? "cancelled"
          : isRescheduled
            ? "rescheduled"
            : "confirmed";

      return buildBookingWhatsAppUrl({
        phone: booking.patient_phone,
        template,
        clinicName: clinicConfig.name,
        bookingCode: booking.booking_code,
        patientName: booking.patient_name,
        date: formatClinicDateID(booking.booking_date),
        time: booking.slot_time,
        endTime: booking.end_time,
        timezoneLabel: tzLabel,
        treatments: booking.booking_items.map((item) =>
          item.qty > 1 ? `${item.service_name} (${item.qty}x)` : item.service_name,
        ),
      });
    } catch {
      return null;
    }
  };

  const resetFilters = () => {
    setStatusFilter("all");
    setDatePreset("all");
    setSearchQuery("");
  };

  const hasActiveFilter =
    statusFilter !== "all" ||
    datePreset !== "all" ||
    searchQuery.trim().length > 0;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Page header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
            Booking Masuk
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Antrean reservasi pasien secara real-time ({tzLabel}). Konfirmasi
            jadwal, ubah slot, atau buka kasir struk langsung dari baris pasien.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-[4px] border px-3 text-xs font-semibold ${
              realtimeStatus === "connected"
                ? "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]"
                : "border-[var(--border)] bg-white text-[var(--ink)]"
            }`}
            title="Status koneksi pembaruan langsung"
          >
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                realtimeStatus === "connected"
                  ? "bg-[var(--ok-text)]"
                  : realtimeStatus === "connecting"
                    ? "bg-[var(--gold-fill)]"
                    : "bg-[var(--error)]"
              }`}
              aria-hidden="true"
            />
            <span>
              {realtimeStatus === "connected"
                ? "Live Terhubung"
                : realtimeStatus === "connecting"
                  ? "Menyambung..."
                  : "Live Terputus"}
            </span>
          </span>

          <button
            type="button"
            aria-pressed={soundEnabled}
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) {
                playNotificationChime();
              }
            }}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-[4px] border px-3.5 text-sm font-medium transition-colors ${
              soundEnabled
                ? "border-[var(--emerald)] bg-[var(--brand-tint)] text-[var(--emerald-deep)]"
                : "border-[var(--border-strong)] bg-white text-[var(--ink-muted)] hover:bg-[var(--surface-alt)]"
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{soundEnabled ? "Suara Aktif" : "Suara Senyap"}</span>
          </button>

          <button
            type="button"
            onClick={() => void fetchAllBookings()}
            aria-busy={loading}
            disabled={loading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] border border-[var(--border-strong)] bg-white px-3.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
          >
            <RefreshCw
              className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{loading ? "Memuat..." : "Muat Ulang"}</span>
          </button>
        </div>
      </div>

      {/* Live incoming booking banner */}
      {newBookingBanner && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-3 rounded-[6px] border border-[var(--emerald)] bg-[var(--brand-tint)] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <Bell
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--emerald-deep)]"
              aria-hidden="true"
            />
            <div className="text-sm text-[var(--ink)]">
              <p className="font-semibold text-[var(--emerald-deep)]">
                Reservasi baru masuk: {newBookingBanner.bookingCode}
              </p>
              <p className="text-[var(--ink-muted)]">
                Pasien <strong>{newBookingBanner.patientName}</strong> untuk{" "}
                {formatClinicDateID(newBookingBanner.date)} pukul{" "}
                {newBookingBanner.slotTime} {tzLabel}.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setStatusFilter("pending");
                setDatePreset("all");
                setSearchQuery(newBookingBanner.bookingCode);
                setNewBookingBanner(null);
              }}
              className="min-h-[44px] rounded-[4px] bg-[var(--emerald)] px-3.5 text-sm font-semibold text-white hover:bg-[var(--emerald-hover)]"
            >
              Tampilkan
            </button>
            <button
              type="button"
              onClick={() => setNewBookingBanner(null)}
              aria-label="Tutup pemberitahuan booking baru"
              className="flex h-11 w-11 items-center justify-center rounded-[4px] text-[var(--emerald-deep)] hover:bg-white/60"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Action feedback toast/banner */}
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`flex flex-col gap-3 rounded-[6px] border p-4 sm:flex-row sm:items-center sm:justify-between ${
            feedback.type === "error"
              ? "border-[#E5B2B2] bg-[var(--error-bg)] text-[var(--error)]"
              : "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]"
          }`}
        >
          <div className="flex items-start gap-2.5 text-sm">
            {feedback.type === "error" ? (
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
            <span>{feedback.message}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {feedback.actionHref && feedback.actionLabel && (
              <Link
                href={feedback.actionHref}
                className="inline-flex min-h-[44px] items-center rounded-[4px] bg-[var(--error)] px-3.5 text-sm font-semibold text-white hover:opacity-95"
              >
                {feedback.actionLabel}
              </Link>
            )}
            {feedback.externalHref && feedback.externalLabel && (
              <a
                href={feedback.externalHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] bg-[var(--emerald)] px-3.5 text-sm font-semibold text-white hover:bg-[var(--emerald-hover)]"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                <span>{feedback.externalLabel}</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Tutup pesan"
              className="flex h-11 w-11 items-center justify-center rounded-[4px] hover:bg-black/5"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Filter toolbar */}
      <section
        aria-label="Filter daftar reservasi"
        className="space-y-3 rounded-[6px] border border-[var(--border)] bg-white p-4"
      >
        {/* Status filter pills */}
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Filter status booking"
        >
          {(
            [
              { key: "all", label: "Semua" },
              { key: "pending", label: "Menunggu Konfirmasi" },
              { key: "confirmed", label: "Dikonfirmasi" },
              { key: "completed", label: "Selesai" },
              { key: "cancelled", label: "Dibatalkan" },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(tab.key)}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-[4px] border px-3.5 text-sm font-medium transition-colors ${
                  active
                    ? "border-[var(--emerald)] bg-[var(--emerald)] text-white"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-alt)]"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-[3px] px-1.5 py-0.5 text-xs tabular-nums ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-white text-[var(--ink-muted)]"
                  }`}
                >
                  {statusCounts[tab.key]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Date presets + Search */}
        <div className="flex flex-col gap-3 border-t border-[var(--border)] pt-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "today", label: "Hari Ini" },
                { key: "tomorrow", label: "Besok" },
                { key: "all", label: "Semua Tanggal" },
                { key: "custom", label: "Pilih Tanggal" },
              ] as const
            ).map((preset) => {
              const active = datePreset === preset.key;
              return (
                <button
                  key={preset.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDatePreset(preset.key)}
                  className={`min-h-[44px] rounded-[4px] border px-3 text-sm font-medium transition-colors ${
                    active
                      ? "border-[var(--emerald-deep)] bg-[var(--brand-tint)] text-[var(--emerald-deep)]"
                      : "border-[var(--border)] bg-white text-[var(--ink-muted)] hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}

            {datePreset === "custom" && (
              <div className="flex items-center gap-2">
                <label htmlFor="booking-filter-date" className="sr-only">
                  Tanggal khusus
                </label>
                <input
                  id="booking-filter-date"
                  type="date"
                  value={customDate}
                  onChange={(e) => setCustomDate(e.target.value)}
                  className="min-h-[44px] rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                />
              </div>
            )}
          </div>

          <div className="relative w-full md:max-w-xs">
            <label htmlFor="booking-search" className="sr-only">
              Cari nama pasien, kode booking, atau nomor HP
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              id="booking-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, kode BK, atau no HP..."
              className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white pl-9 pr-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75"
            />
          </div>
        </div>
      </section>

      {/* Error State (R-27) */}
      {loadError && (
        <div
          role="alert"
          className="rounded-[6px] border border-[#E5B2B2] bg-[var(--error-bg)] p-5 text-sm text-[var(--error)]"
        >
          <p className="font-semibold">Gagal memuat daftar reservasi</p>
          <p className="mt-1">{loadError}</p>
          <button
            type="button"
            onClick={() => void fetchAllBookings()}
            className="mt-3 inline-flex min-h-[44px] items-center rounded-[4px] bg-[var(--error)] px-4 text-sm font-semibold text-white"
          >
            Coba Muat Ulang
          </button>
        </div>
      )}

      {/* Loading State (R-27) */}
      {loading && bookings.length === 0 ? (
        <div className="rounded-[6px] border border-[var(--border)] bg-white p-10 text-center text-sm text-[var(--ink-muted)]">
          Memuat daftar reservasi pasien...
        </div>
      ) : filteredBookings.length === 0 ? (
        /* Empty State (R-27) */
        <div className="rounded-[6px] border border-[var(--border)] bg-white p-10 text-center">
          <p className="font-display text-lg font-semibold text-[var(--ink)]">
            {hasActiveFilter
              ? "Tidak ada reservasi yang cocok dengan filter"
              : "Belum ada reservasi masuk"}
          </p>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--ink-muted)]">
            {hasActiveFilter
              ? "Ubah filter status, pilih tanggal lain, atau hapus kata kunci pencarian untuk melihat jadwal lainnya."
              : "Booking baru dari halaman reservasi publik akan langsung tampil di sini secara otomatis tanpa perlu refresh."}
          </p>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 inline-flex min-h-[44px] items-center rounded-[4px] border border-[var(--border-strong)] bg-white px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
            >
              Reset Semua Filter
            </button>
          )}
        </div>
      ) : (
        /* Bookings list: mobile-first cards + desktop structured table */
        <div className="space-y-3">
          <p className="text-xs text-[var(--ink-muted)]">
            Menampilkan{" "}
            <strong className="tabular-nums text-[var(--ink)]">
              {filteredBookings.length}
            </strong>{" "}
            dari{" "}
            <strong className="tabular-nums text-[var(--ink)]">
              {bookings.length}
            </strong>{" "}
            reservasi.
          </p>

          <div className="space-y-3">
            {filteredBookings.map((booking) => {
              const statusMeta = BOOKING_STATUS_META[booking.status];
              const invoiceSummary = invoicesByBooking[booking.id];
              const isBusy = busyBookingId === booking.id;
              const isNew = newBookingIds.has(booking.id);
              const isActive =
                booking.status === "pending" || booking.status === "confirmed";
              const waUrl = buildWhatsAppForBooking(
                booking,
                rescheduledIds.has(booking.id),
              );

              return (
                <article
                  key={booking.id}
                  className={`rounded-[6px] border bg-white p-4 transition-colors sm:p-5 ${
                    isNew
                      ? "border-[var(--emerald)] bg-[var(--brand-tint)]/50"
                      : "border-[var(--border)]"
                  }`}
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    {/* Left: Schedule, Patient, Services */}
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-[var(--ink)]">
                          {booking.booking_code}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-[3px] px-2 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                        {isNew && (
                          <span className="inline-flex items-center rounded-[3px] bg-[var(--emerald)] px-2 py-0.5 text-xs font-semibold text-white">
                            Baru Masuk
                          </span>
                        )}
                        {invoiceSummary && (
                          <span
                            className={`inline-flex items-center rounded-[3px] px-2 py-0.5 text-xs font-medium ${
                              PAYMENT_STATUS_META[invoiceSummary.payment_status]
                                .badgeClass
                            }`}
                          >
                            Struk {invoiceSummary.invoice_number}:{" "}
                            {
                              PAYMENT_STATUS_META[invoiceSummary.payment_status]
                                .label
                            }
                            {invoiceSummary.payment_status === "paid"
                              ? ` (${formatIDR(invoiceSummary.total_amount)})`
                              : ""}
                          </span>
                        )}
                      </div>

                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">
                            Jadwal Kunjungan
                          </p>
                          <p className="mt-0.5 text-sm font-semibold text-[var(--ink)]">
                            {formatClinicDateID(booking.booking_date)}
                          </p>
                          <p className="text-sm tabular-nums text-[var(--emerald-deep)]">
                            {booking.slot_time} - {booking.end_time} {tzLabel} (
                            {booking.total_duration_minutes} menit)
                          </p>
                        </div>

                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">
                            Data Pasien
                          </p>
                          <p className="mt-0.5 text-sm font-semibold text-[var(--ink)]">
                            {booking.patient_name}
                          </p>
                          <p className="text-sm tabular-nums text-[var(--ink-muted)]">
                            {formatDisplayPhone(booking.patient_phone)}
                          </p>
                          {booking.visit_type && (
                            <p className="mt-0.5 text-xs text-[var(--gold-text)]">
                              {booking.visit_type === "first_visit"
                                ? "Kunjungan Pertama"
                                : booking.visit_type === "returning"
                                  ? "Pasien Lama"
                                  : booking.visit_type}
                            </p>
                          )}
                        </div>

                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">
                            Perawatan Dipilih
                          </p>
                          {booking.booking_items.length > 0 ? (
                            <ul className="mt-0.5 space-y-0.5 text-sm text-[var(--ink)]">
                              {booking.booking_items.map((item) => (
                                <li key={item.id}>
                                  {item.service_name}
                                  {item.qty > 1 ? ` (${item.qty}x)` : ""}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
                              Tidak ada rincian layanan
                            </p>
                          )}
                        </div>
                      </div>

                      {booking.notes && (
                        <p className="rounded-[4px] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink-muted)]">
                          <strong className="text-[var(--ink)]">
                            Catatan pasien:
                          </strong>{" "}
                          {booking.notes}
                        </p>
                      )}
                    </div>

                    {/* Right: Quick actions */}
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3 lg:w-72 lg:shrink-0 lg:justify-end lg:border-t-0 lg:pt-0">
                      {booking.status === "pending" && (
                        <button
                          type="button"
                          aria-busy={isBusy && busyAction === "confirmed"}
                          disabled={isBusy}
                          onClick={() =>
                            void handleUpdateStatus(booking, "confirmed")
                          }
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] bg-[var(--emerald)] px-3 text-sm font-semibold text-white transition-all hover:bg-[var(--emerald-hover)]"
                        >
                          {isBusy && busyAction === "confirmed" ? (
                            <Loader2
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Check className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>
                            {isBusy && busyAction === "confirmed"
                              ? "Mengonfirmasi..."
                              : "Konfirmasi"}
                          </span>
                        </button>
                      )}

                      {isActive && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setRescheduleTarget(booking)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                        >
                          <CalendarClock
                            className="h-4 w-4"
                            aria-hidden="true"
                          />
                          <span>Reschedule</span>
                        </button>
                      )}

                      {isActive && (
                        <button
                          type="button"
                          aria-busy={isBusy && busyAction === "completed"}
                          disabled={isBusy}
                          onClick={() =>
                            void handleUpdateStatus(booking, "completed")
                          }
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm font-medium text-[var(--ink)] transition-all hover:bg-[var(--surface-alt)]"
                        >
                          {isBusy && busyAction === "completed" ? (
                            <Loader2
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <CheckCircle2
                              className="h-4 w-4"
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            {isBusy && busyAction === "completed"
                              ? "Menyelesaikan..."
                              : "Selesai"}
                          </span>
                        </button>
                      )}

                      <Link
                        href={`/admin/invoices/${booking.id}`}
                        aria-busy={openingInvoiceId === booking.id || undefined}
                        onClick={() => setOpeningInvoiceId(booking.id)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] bg-[var(--gold-fill)] px-3 text-sm font-semibold text-[var(--ink)] transition-all hover:brightness-95"
                      >
                        {openingInvoiceId === booking.id ? (
                          <Loader2
                            className="h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Receipt className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>
                          {openingInvoiceId === booking.id
                            ? "Membuka Struk..."
                            : "Buka Struk"}
                        </span>
                      </Link>

                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[var(--emerald)] bg-white px-3 text-sm font-medium text-[var(--emerald-deep)] hover:bg-[var(--brand-tint)]"
                        >
                          <MessageCircle
                            className="h-4 w-4"
                            aria-hidden="true"
                          />
                          <span>Hubungi WA</span>
                        </a>
                      )}

                      {isActive &&
                        (confirmCancelId === booking.id ? (
                          <div className="flex items-center gap-1.5 rounded-[4px] border border-[#E5B2B2] bg-[var(--error-bg)] p-1">
                            <button
                              type="button"
                              aria-busy={isBusy && busyAction === "cancel"}
                              disabled={isBusy}
                              onClick={() => void handleCancelSafe(booking)}
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[3px] bg-[var(--error)] px-2.5 text-xs font-semibold text-white"
                            >
                              {isBusy && busyAction === "cancel" && (
                                <Loader2
                                  className="h-3.5 w-3.5 animate-spin"
                                  aria-hidden="true"
                                />
                              )}
                              <span>
                                {isBusy && busyAction === "cancel"
                                  ? "Membatalkan..."
                                  : "Ya, Batalkan"}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmCancelId(null)}
                              className="min-h-[38px] rounded-[3px] bg-white px-2.5 text-xs font-medium text-[var(--ink)]"
                            >
                              Tidak
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              setConfirmCancelId(booking.id);
                            }}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[#E5B2B2] bg-white px-3 text-sm font-medium text-[var(--error)] hover:bg-[var(--error-bg)]"
                          >
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                            <span>Batalkan</span>
                          </button>
                        ))}

                      {confirmDeleteId === booking.id ? (
                        <div className="flex items-center gap-1.5 rounded-[4px] border border-[#E5B2B2] bg-[var(--error-bg)] p-1">
                          <button
                            type="button"
                            aria-busy={isBusy && busyAction === "delete"}
                            disabled={isBusy}
                            onClick={() => void handleDeleteBooking(booking)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[3px] bg-[var(--error)] px-2.5 text-xs font-semibold text-white"
                          >
                            {isBusy && busyAction === "delete" && (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            )}
                            <span>
                              {isBusy && busyAction === "delete"
                                ? "Menghapus..."
                                : "Ya, Hapus"}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[38px] rounded-[3px] bg-white px-2.5 text-xs font-medium text-[var(--ink)]"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            if (invoiceSummary?.payment_status === "paid") {
                              setFeedback({
                                type: "error",
                                message: `Struk ${invoiceSummary.invoice_number} berstatus Lunas. Lakukan Void struk terlebih dahulu sebelum menghapus reservasi ${booking.booking_code}.`,
                                actionHref: `/admin/invoices/${booking.id}`,
                                actionLabel: "Buka Struk untuk Void",
                              });
                              return;
                            }
                            setConfirmCancelId(null);
                            setConfirmDeleteId(booking.id);
                          }}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm font-medium text-[var(--error)] transition-colors hover:border-[#E5B2B2] hover:bg-[var(--error-bg)]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {rescheduleTarget && (
        <RescheduleDialog
          booking={rescheduleTarget}
          timezone={timezone}
          todayIso={todayIso}
          onClose={() => setRescheduleTarget(null)}
          onSuccess={handleRescheduleSuccess}
        />
      )}
    </div>
  );
}
