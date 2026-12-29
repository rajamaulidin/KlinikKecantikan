"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { fromZonedTime } from "date-fns-tz";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Edit3,
  Loader2,
  Minus,
  PackageCheck,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import {
  calculateCashChange,
  calculateInvoiceTotals,
  formatIDR,
} from "@/lib/money";
import { formatDisplayPhone } from "@/lib/phone";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { startGlobalLoading } from "@/lib/tab-loading";
import {
  formatClinicDateID,
  getClinicDateParts,
  getTimezoneShortLabel,
} from "@/lib/time";
import type {
  AddonProduct,
  Booking,
  DiscountType,
  Invoice,
  InvoiceItem,
  InvoiceItemSourceType,
  PackageTemplate,
  PatientPackage,
  PaymentMethod,
  PaymentStatus,
  ReceiptWidth,
  SaveInvoiceRpcItem,
  Service,
} from "@/lib/types";
import {
  BOOKING_STATUS_META,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_META,
  mapRpcError,
} from "./admin-helpers";
import { ThermalReceipt, type ReceiptDisplayItem } from "./ThermalReceipt";

interface EditableLineItem {
  localId: string;
  source_type: InvoiceItemSourceType;
  source_id: string | null;
  item_name: string;
  unit_price: number;
  qty: number;
}

interface InvoiceEditorProps {
  initialInvoice: Invoice;
  initialItems: InvoiceItem[];
  initialBooking: Booking | null;
  initialServices: Service[];
  initialAddons: AddonProduct[];
  initialPackageTemplates: PackageTemplate[];
  initialPatientPackages: PatientPackage[];
  timezone: string;
  defaultReceiptWidth: ReceiptWidth;
}

type AddTab =
  | "service"
  | "addon"
  | "package_purchase"
  | "package_redemption"
  | "custom";

const SOURCE_TYPE_LABELS: Record<InvoiceItemSourceType, string> = {
  service: "Perawatan",
  addon: "Produk Skincare",
  package_purchase: "Beli Paket",
  package_redemption: "Potong Sisa Sesi",
  custom: "Item Custom",
};

function toEditableItems(rows: InvoiceItem[]): EditableLineItem[] {
  return rows.map((row) => ({
    localId: row.id,
    source_type: row.source_type,
    source_id: row.source_id,
    item_name: row.item_name,
    unit_price: row.unit_price,
    qty: row.qty,
  }));
}

function toLocalDateTimeInputValue(
  isoString: string | null,
  timezone: string,
): string {
  if (!isoString) return "";
  try {
    const parts = getClinicDateParts(isoString, timezone);
    return `${parts.date}T${parts.time}`;
  } catch {
    return "";
  }
}

export function InvoiceEditor({
  initialInvoice,
  initialItems,
  initialBooking,
  initialServices,
  initialAddons,
  initialPackageTemplates,
  initialPatientPackages,
  timezone,
  defaultReceiptWidth,
}: InvoiceEditorProps) {
  const tzLabel = getTimezoneShortLabel(timezone);

  const [invoice, setInvoice] = useState<Invoice>(initialInvoice);
  const [savedItems, setSavedItems] = useState<InvoiceItem[]>(initialItems);
  const [booking, setBooking] = useState<Booking | null>(initialBooking);
  const [addons, setAddons] = useState<AddonProduct[]>(initialAddons);
  const [patientPackages, setPatientPackages] = useState<PatientPackage[]>(
    initialPatientPackages,
  );

  // Editable draft form state
  const [items, setItems] = useState<EditableLineItem[]>(() =>
    toEditableItems(initialItems),
  );
  const [discountType, setDiscountType] = useState<DiscountType>(
    initialInvoice.discount_type,
  );
  const [discountValue, setDiscountValue] = useState<number>(
    Number(initialInvoice.discount_value) || 0,
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    initialInvoice.payment_method ?? "tunai",
  );
  const [cashReceivedInput, setCashReceivedInput] = useState<string>(
    initialInvoice.cash_received !== null
      ? String(initialInvoice.cash_received)
      : "",
  );
  const [notes, setNotes] = useState<string>(initialInvoice.notes ?? "");

  // Paid invoice reopen correction state
  const [isEditingPaid, setIsEditingPaid] = useState(false);
  const [overridePaidAt, setOverridePaidAt] = useState(false);
  const [manualPaidAtLocal, setManualPaidAtLocal] = useState<string>(() =>
    toLocalDateTimeInputValue(initialInvoice.paid_at, timezone),
  );

  // Quick-add state
  const [addTab, setAddTab] = useState<AddTab>("service");
  const [catalogSearch, setCatalogSearch] = useState("");
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [customQty, setCustomQty] = useState("1");

  // Save / void / feedback state
  const [savingAction, setSavingAction] = useState<
    "draft" | "paid" | "void" | null
  >(null);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const isLocked =
    invoice.payment_status === "void" ||
    (invoice.payment_status === "paid" && !isEditingPaid);

  const addonMap = useMemo(() => {
    const map = new Map<string, AddonProduct>();
    for (const addon of addons) {
      map.set(addon.id, addon);
    }
    return map;
  }, [addons]);

  const patientPackageMap = useMemo(() => {
    const map = new Map<string, PatientPackage>();
    for (const pkg of patientPackages) {
      map.set(pkg.id, pkg);
    }
    return map;
  }, [patientPackages]);

  // Existing quantities committed when invoice is already paid (used to compute live delta warnings accurately)
  const committedAddonQty = useMemo(() => {
    const map = new Map<string, number>();
    if (invoice.payment_status !== "paid") return map;
    for (const row of savedItems) {
      if (row.source_type === "addon" && row.source_id) {
        map.set(row.source_id, (map.get(row.source_id) ?? 0) + row.qty);
      }
    }
    return map;
  }, [invoice.payment_status, savedItems]);

  const committedRedemptionQty = useMemo(() => {
    const map = new Map<string, number>();
    if (invoice.payment_status !== "paid") return map;
    for (const row of savedItems) {
      if (row.source_type === "package_redemption" && row.source_id) {
        map.set(row.source_id, (map.get(row.source_id) ?? 0) + row.qty);
      }
    }
    return map;
  }, [invoice.payment_status, savedItems]);

  const totals = useMemo(
    () =>
      calculateInvoiceTotals(
        items.map((item) => ({
          unitPrice: item.source_type === "package_redemption" ? 0 : item.unit_price,
          qty: item.qty,
        })),
        discountType,
        discountValue,
      ),
    [items, discountType, discountValue],
  );

  const parsedCashReceived = useMemo(() => {
    if (paymentMethod !== "tunai") return null;
    const trimmed = cashReceivedInput.trim();
    if (trimmed === "") return null;
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0 ? Math.round(num) : null;
  }, [paymentMethod, cashReceivedInput]);

  const cashResult = useMemo(
    () => calculateCashChange(totals.totalAmount, parsedCashReceived),
    [totals.totalAmount, parsedCashReceived],
  );

  const activeRedeemablePackages = useMemo(() => {
    const nowMs = Date.now();
    return patientPackages.filter((pkg) => {
      if (pkg.status === "void" || pkg.status === "expired") return false;
      if (pkg.expires_at && new Date(pkg.expires_at).getTime() < nowMs) {
        return false;
      }
      const alreadyCommitted = committedRedemptionQty.get(pkg.id) ?? 0;
      return pkg.remaining_sessions + alreadyCommitted > 0;
    });
  }, [patientPackages, committedRedemptionQty]);

  const markDirty = () => {
    setHasUnsavedChanges(true);
    setSuccessMessage(null);
  };

  const addOrIncrementItem = (
    newItem: Omit<EditableLineItem, "localId">,
  ) => {
    if (isLocked) return;
    setErrorMessage(null);
    markDirty();

    setItems((prev) => {
      if (newItem.source_id) {
        const existingIndex = prev.findIndex(
          (row) =>
            row.source_type === newItem.source_type &&
            row.source_id === newItem.source_id,
        );
        if (existingIndex >= 0) {
          return prev.map((row, index) =>
            index === existingIndex
              ? { ...row, qty: row.qty + newItem.qty }
              : row,
          );
        }
      }
      return [
        ...prev,
        {
          ...newItem,
          localId: `${newItem.source_type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        },
      ];
    });
  };

  const handleAddCustomItem = () => {
    const trimmedName = customName.trim();
    const price = Math.round(Number(customPrice || "0"));
    const qty = Math.round(Number(customQty || "1"));

    if (!trimmedName) {
      setErrorMessage("Nama item custom wajib diisi.");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setErrorMessage("Harga item custom tidak boleh negatif.");
      return;
    }
    if (!Number.isFinite(qty) || qty < 1) {
      setErrorMessage("Jumlah item custom minimal 1.");
      return;
    }

    addOrIncrementItem({
      source_type: "custom",
      source_id: null,
      item_name: trimmedName,
      unit_price: price,
      qty,
    });

    setCustomName("");
    setCustomPrice("");
    setCustomQty("1");
  };

  const updateItem = (
    localId: string,
    patch: Partial<Pick<EditableLineItem, "item_name" | "unit_price" | "qty">>,
  ) => {
    if (isLocked) return;
    markDirty();
    setItems((prev) =>
      prev.map((row) => {
        if (row.localId !== localId) return row;
        const nextQty =
          patch.qty !== undefined
            ? Math.max(1, Math.min(999, Math.round(patch.qty) || 1))
            : row.qty;
        const nextPrice =
          row.source_type === "package_redemption"
            ? 0
            : patch.unit_price !== undefined
              ? Math.max(0, Math.round(patch.unit_price) || 0)
              : row.unit_price;
        return {
          ...row,
          item_name: patch.item_name ?? row.item_name,
          qty: nextQty,
          unit_price: nextPrice,
        };
      }),
    );
  };

  const removeItem = (localId: string) => {
    if (isLocked) return;
    markDirty();
    setItems((prev) => prev.filter((row) => row.localId !== localId));
  };

  const refreshServerState = async (invoiceId: string) => {
    const supabase = createSupabaseBrowserClient();
    const [invRes, itemsRes, addonsRes, pkgsRes, bookingRes] = await Promise.all([
      supabase.from("invoices").select("*").eq("id", invoiceId).single(),
      supabase
        .from("invoice_items")
        .select("*")
        .eq("invoice_id", invoiceId)
        .order("sort_order", { ascending: true }),
      supabase
        .from("addon_products")
        .select("*")
        .eq("is_active", true)
        .order("name", { ascending: true }),
      supabase
        .from("patient_packages")
        .select("*")
        .eq("patient_phone", invoice.patient_phone)
        .order("created_at", { ascending: false }),
      invoice.booking_id
        ? supabase
            .from("bookings")
            .select("*")
            .eq("id", invoice.booking_id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    if (invRes.data) {
      const nextInv = invRes.data as Invoice;
      setInvoice(nextInv);
      setDiscountType(nextInv.discount_type);
      setDiscountValue(Number(nextInv.discount_value) || 0);
      setPaymentMethod(nextInv.payment_method ?? "tunai");
      setCashReceivedInput(
        nextInv.cash_received !== null ? String(nextInv.cash_received) : "",
      );
      setNotes(nextInv.notes ?? "");
      setManualPaidAtLocal(
        toLocalDateTimeInputValue(nextInv.paid_at, timezone),
      );
    }

    if (itemsRes.data) {
      const nextItems = itemsRes.data as InvoiceItem[];
      setSavedItems(nextItems);
      setItems(toEditableItems(nextItems));
    }

    if (addonsRes.data) {
      setAddons(addonsRes.data as AddonProduct[]);
    }
    if (pkgsRes.data) {
      setPatientPackages(pkgsRes.data as PatientPackage[]);
    }
    if (bookingRes.data) {
      setBooking(bookingRes.data as Booking);
    }
  };

  const handleSave = async (targetStatus: PaymentStatus) => {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (targetStatus !== "void" && items.length === 0) {
      setErrorMessage("Tambahkan minimal 1 item ke dalam struk.");
      return;
    }

    if (targetStatus === "paid") {
      if (!paymentMethod) {
        setErrorMessage(
          "Pilih metode pembayaran (Tunai, QRIS, atau Transfer) terlebih dahulu.",
        );
        return;
      }
      if (paymentMethod === "tunai" && cashResult.isInsufficient) {
        setErrorMessage(
          `Uang bayar (${formatIDR(parsedCashReceived ?? 0)}) kurang dari total tagihan (${formatIDR(totals.totalAmount)}).`,
        );
        return;
      }
    }

    let paidAtOverrideIso: string | null = null;
    if (
      targetStatus === "paid" &&
      invoice.payment_status === "paid" &&
      overridePaidAt
    ) {
      if (!manualPaidAtLocal) {
        setErrorMessage(
          "Isi tanggal dan jam pembayaran manual atau matikan opsi ubah waktu pembayaran.",
        );
        return;
      }
      try {
        paidAtOverrideIso = fromZonedTime(
          manualPaidAtLocal,
          timezone,
        ).toISOString();
      } catch {
        setErrorMessage("Format waktu pembayaran manual tidak valid.");
        return;
      }
    }

    const rpcItems: SaveInvoiceRpcItem[] = items.map((row) => ({
      source_type: row.source_type,
      source_id: row.source_id,
      item_name: row.item_name.trim(),
      unit_price:
        row.source_type === "package_redemption"
          ? 0
          : Math.max(0, Math.round(row.unit_price)),
      qty: Math.max(1, Math.round(row.qty)),
    }));

    setSavingAction(
      targetStatus === "unpaid"
        ? "draft"
        : targetStatus === "paid"
          ? "paid"
          : "void",
    );
    const stopLoading = startGlobalLoading(
      targetStatus === "unpaid"
        ? "Menyimpan Draf Struk..."
        : targetStatus === "paid"
          ? "Memproses Pembayaran..."
          : "Memproses Void Struk...",
    );

    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.rpc("save_invoice_atomic", {
        p_invoice_id: invoice.id,
        p_items: rpcItems,
        p_discount_type: discountType,
        p_discount_value: discountType === "none" ? 0 : discountValue,
        p_payment_method: paymentMethod,
        p_cash_received: paymentMethod === "tunai" ? parsedCashReceived : null,
        p_notes: notes.trim() || null,
        p_target_status: targetStatus,
        p_paid_at_override: paidAtOverrideIso,
      });

      if (error) {
        const mapped = mapRpcError(error);
        setErrorMessage(mapped.message);
        return;
      }

      await refreshServerState(invoice.id);
      setHasUnsavedChanges(false);
      setIsEditingPaid(false);
      setOverridePaidAt(false);
      setConfirmVoid(false);

      if (targetStatus === "unpaid") {
        setSuccessMessage("Draf struk berhasil disimpan.");
      } else if (targetStatus === "paid") {
        setSuccessMessage(
          invoice.payment_status === "paid"
            ? "Koreksi struk Lunas disimpan. Stok, kuota paket, dan catatan pembayaran telah diperbarui."
            : "Pembayaran ditandai Lunas. Status booking otomatis Selesai, stok produk dan kuota paket telah diperbarui.",
        );
      } else {
        setSuccessMessage(
          "Struk berhasil di-Void. Stok produk dan pemakaian sesi paket telah dikembalikan.",
        );
      }
    } catch (err) {
      setErrorMessage(mapRpcError(err).message);
    } finally {
      stopLoading();
      setSavingAction(null);
    }
  };

  const handleCancelEditPaid = () => {
    setItems(toEditableItems(savedItems));
    setDiscountType(invoice.discount_type);
    setDiscountValue(Number(invoice.discount_value) || 0);
    setPaymentMethod(invoice.payment_method ?? "tunai");
    setCashReceivedInput(
      invoice.cash_received !== null ? String(invoice.cash_received) : "",
    );
    setNotes(invoice.notes ?? "");
    setIsEditingPaid(false);
    setOverridePaidAt(false);
    setHasUnsavedChanges(false);
    setErrorMessage(null);
  };

  // Build receipt display items including remaining package session note
  const receiptItems: ReceiptDisplayItem[] = useMemo(() => {
    return items.map((row) => {
      const unitPrice =
        row.source_type === "package_redemption" ? 0 : row.unit_price;
      let packageRemainingNote: string | undefined;

      if (row.source_type === "package_redemption" && row.source_id) {
        const pkg = patientPackageMap.get(row.source_id);
        if (pkg) {
          const committed = committedRedemptionQty.get(pkg.id) ?? 0;
          const projectedRemaining =
            invoice.payment_status === "paid" && !hasUnsavedChanges
              ? pkg.remaining_sessions
              : Math.max(0, pkg.remaining_sessions + committed - row.qty);
          packageRemainingNote = `Pakai Kuota Paket (sisa ${projectedRemaining})`;
        } else {
          packageRemainingNote = "Pakai Kuota Paket";
        }
      }

      return {
        id: row.localId,
        source_type: row.source_type,
        source_id: row.source_id,
        item_name: row.item_name,
        unit_price: unitPrice,
        qty: row.qty,
        line_total: unitPrice * row.qty,
        packageRemainingNote,
      };
    });
  }, [
    items,
    patientPackageMap,
    committedRedemptionQty,
    invoice.payment_status,
    hasUnsavedChanges,
  ]);

  const filteredServices = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return initialServices;
    return initialServices.filter((s) => s.name.toLowerCase().includes(q));
  }, [initialServices, catalogSearch]);

  const filteredAddons = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return addons;
    return addons.filter((a) => a.name.toLowerCase().includes(q));
  }, [addons, catalogSearch]);

  const filteredTemplates = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return initialPackageTemplates;
    return initialPackageTemplates.filter((p) =>
      p.name.toLowerCase().includes(q),
    );
  }, [initialPackageTemplates, catalogSearch]);

  const originalPaidAtLabel = useMemo(() => {
    if (!invoice.paid_at) return null;
    try {
      const p = getClinicDateParts(invoice.paid_at, timezone);
      return `${p.date} ${p.time} ${tzLabel}`;
    } catch {
      return invoice.paid_at;
    }
  }, [invoice.paid_at, timezone, tzLabel]);

  return (
    <div className="mx-auto max-w-7xl space-y-5 print:m-0 print:max-w-none print:space-y-0">
      {/* Header - hidden on print */}
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/admin"
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-[var(--emerald)] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Kembali ke Booking Masuk</span>
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-semibold text-[var(--ink)]">
              Kasir & Struk {invoice.invoice_number}
            </h1>
            <span
              className={`inline-flex items-center rounded-[3px] px-2.5 py-0.5 text-xs font-semibold ${
                PAYMENT_STATUS_META[invoice.payment_status].badgeClass
              }`}
            >
              {PAYMENT_STATUS_META[invoice.payment_status].label}
            </span>
          </div>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Pasien <strong>{invoice.patient_name}</strong> (
            {formatDisplayPhone(invoice.patient_phone)})
            {booking
              ? ` | Booking ${booking.booking_code} (${formatClinicDateID(booking.booking_date)}, ${booking.slot_time} ${tzLabel}, status: ${BOOKING_STATUS_META[booking.status].label})`
              : ""}
          </p>
        </div>
      </div>

      {/* Feedback alerts - hidden on print */}
      {errorMessage && (
        <div
          role="alert"
          className="no-print flex items-start gap-2.5 rounded-[6px] border border-[#E5B2B2] bg-[var(--error-bg)] p-4 text-sm text-[var(--error)]"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="no-print flex items-start gap-2.5 rounded-[6px] border border-[var(--ok-border)] bg-[var(--ok-bg)] p-4 text-sm text-[var(--ok-text)]"
        >
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0"
            aria-hidden="true"
          />
          <span>{successMessage}</span>
        </div>
      )}

      {/* Main 2-column grid */}
      <div className="grid gap-6 lg:grid-cols-12 print:block">
        {/* Left column: Flexible Invoice Editor (hidden in print) */}
        <div className="no-print space-y-5 lg:col-span-7 xl:col-span-8">
          {/* Status lock banners */}
          {invoice.payment_status === "paid" && !isEditingPaid && (
            <div className="flex flex-col gap-3 rounded-[6px] border border-[var(--ok-border)] bg-[var(--ok-bg)] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-[var(--ok-text)]">
                <p className="font-semibold">
                  Struk ini berstatus Lunas ({originalPaidAtLabel}).
                </p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  Anda tetap dapat membuka ulang untuk koreksi item/diskon
                  dengan mempertahankan waktu pembayaran asli, atau melakukan
                  Void jika transaksi dibatalkan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsEditingPaid(true);
                  setErrorMessage(null);
                  setSuccessMessage(null);
                }}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-[4px] border border-[var(--emerald)] bg-white px-3.5 text-sm font-semibold text-[var(--emerald-deep)] hover:bg-[var(--surface-alt)]"
              >
                <Edit3 className="h-4 w-4" aria-hidden="true" />
                <span>Buka Ulang Koreksi</span>
              </button>
            </div>
          )}

          {invoice.payment_status === "void" && (
            <div className="rounded-[6px] border border-[#E5B2B2] bg-[var(--error-bg)] p-4 text-sm text-[var(--error)]">
              <p className="font-semibold">Struk Berstatus Void</p>
              <p className="mt-0.5">
                Struk yang sudah di-Void bersifat arsip audit dan tidak dapat
                diaktifkan kembali. Stok produk serta sesi paket dari struk ini
                sudah dikembalikan.
              </p>
            </div>
          )}

          {/* Quick-Add Catalog Panel */}
          {!isLocked && (
            <section
              aria-label="Tambah item ke struk"
              className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5"
            >
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                Tambah Item ke Struk
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                Tambahkan perawatan ekstra, produk skincare, pembelian paket,
                pemotongan kuota paket pasien, atau biaya custom.
              </p>

              <div
                className="mt-3 flex flex-wrap gap-1.5 border-b border-[var(--border)] pb-3"
                role="tablist"
                aria-label="Kategori tambah item"
              >
                {(
                  [
                    { key: "service", label: "Perawatan" },
                    { key: "addon", label: "Produk Skincare" },
                    { key: "package_purchase", label: "Beli Paket" },
                    {
                      key: "package_redemption",
                      label: `Potong Sisa Sesi (${activeRedeemablePackages.length})`,
                    },
                    { key: "custom", label: "Item Custom" },
                  ] as const
                ).map((tab) => {
                  const active = addTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setAddTab(tab.key);
                        setCatalogSearch("");
                      }}
                      className={`min-h-[44px] rounded-[4px] border px-3 text-xs font-semibold transition-colors sm:text-sm ${
                        active
                          ? "border-[var(--emerald)] bg-[var(--emerald)] text-white"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {(addTab === "service" ||
                addTab === "addon" ||
                addTab === "package_purchase") && (
                <div className="mt-3">
                  <label htmlFor="invoice-catalog-search" className="sr-only">
                    Cari item katalog
                  </label>
                  <input
                    id="invoice-catalog-search"
                    type="search"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Cari nama item..."
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  />
                </div>
              )}

              {/* Tab: Services */}
              {addTab === "service" && (
                <div className="mt-3 grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-2">
                  {filteredServices.length === 0 ? (
                    <p className="col-span-full py-4 text-center text-sm text-[var(--ink-muted)]">
                      Tidak ada perawatan aktif yang cocok.
                    </p>
                  ) : (
                    filteredServices.map((svc) => (
                      <button
                        key={svc.id}
                        type="button"
                        onClick={() =>
                          addOrIncrementItem({
                            source_type: "service",
                            source_id: svc.id,
                            item_name: svc.name,
                            unit_price: svc.price,
                            qty: 1,
                          })
                        }
                        className="flex min-h-[54px] items-center justify-between gap-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left hover:border-[var(--emerald)] hover:bg-[var(--brand-tint)]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[var(--ink)]">
                            {svc.name}
                          </p>
                          <p className="text-xs text-[var(--ink-muted)]">
                            {svc.duration_minutes} menit |{" "}
                            <span className="tabular-nums font-medium text-[var(--ink)]">
                              {formatIDR(svc.price)}
                            </span>
                          </p>
                        </div>
                        <Plus
                          className="h-4 w-4 shrink-0 text-[var(--emerald)]"
                          aria-hidden="true"
                        />
                      </button>
                    ))
                  )}
                </div>
              )}

              {/* Tab: Skincare Add-on Products */}
              {addTab === "addon" && (
                <div className="mt-3 grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-2">
                  {filteredAddons.length === 0 ? (
                    <p className="col-span-full py-4 text-center text-sm text-[var(--ink-muted)]">
                      Tidak ada produk skincare aktif. Tambahkan melalui menu
                      Katalog & Stok.
                    </p>
                  ) : (
                    filteredAddons.map((addon) => {
                      const stockQty = addon.stock_qty ?? 0;
                      const isLowStock =
                        addon.track_stock &&
                        stockQty <= addon.low_stock_threshold;
                      const isOut = addon.track_stock && stockQty <= 0;

                      return (
                        <button
                          key={addon.id}
                          type="button"
                          onClick={() =>
                            addOrIncrementItem({
                              source_type: "addon",
                              source_id: addon.id,
                              item_name: addon.name,
                              unit_price: addon.default_price,
                              qty: 1,
                            })
                          }
                          className="flex min-h-[60px] items-center justify-between gap-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left hover:border-[var(--emerald)] hover:bg-[var(--brand-tint)]"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-[var(--ink)]">
                              {addon.name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="font-medium tabular-nums text-[var(--ink)]">
                                {formatIDR(addon.default_price)}
                              </span>
                              {addon.track_stock ? (
                                <span
                                  className={`rounded-[3px] px-1.5 py-0.5 text-[11px] font-semibold ${
                                    isOut
                                      ? "bg-[var(--error-bg)] text-[var(--error)]"
                                      : isLowStock
                                        ? "bg-[#FEF7E6] text-[var(--gold-text)]"
                                        : "bg-[var(--ok-bg)] text-[var(--ok-text)]"
                                  }`}
                                >
                                  {isOut
                                    ? "Stok Habis (0)"
                                    : isLowStock
                                      ? `Menipis: ${stockQty}`
                                      : `Stok: ${stockQty}`}
                                </span>
                              ) : (
                                <span className="text-[var(--ink-muted)]">
                                  Stok bebas
                                </span>
                              )}
                            </div>
                          </div>
                          <Plus
                            className="h-4 w-4 shrink-0 text-[var(--emerald)]"
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {/* Tab: Package Purchase */}
              {addTab === "package_purchase" && (
                <div className="mt-3 grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-2">
                  {filteredTemplates.length === 0 ? (
                    <p className="col-span-full py-4 text-center text-sm text-[var(--ink-muted)]">
                      Belum ada template paket multi-sesi aktif.
                    </p>
                  ) : (
                    filteredTemplates.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() =>
                          addOrIncrementItem({
                            source_type: "package_purchase",
                            source_id: tpl.id,
                            item_name: tpl.name,
                            unit_price: tpl.price,
                            qty: 1,
                          })
                        }
                        className="flex min-h-[60px] items-center justify-between gap-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left hover:border-[var(--emerald)] hover:bg-[var(--ok-bg)]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[var(--ink)]">
                            {tpl.name}
                          </p>
                          <p className="text-xs text-[var(--ink-muted)]">
                            {tpl.total_sessions} sesi
                            {tpl.validity_days
                              ? ` | Berlaku ${tpl.validity_days} hari`
                              : ""}{" "}
                            |{" "}
                            <span className="font-semibold tabular-nums text-[var(--ink)]">
                              {formatIDR(tpl.price)}
                            </span>
                          </p>
                        </div>
                        <Plus
                          className="h-4 w-4 shrink-0 text-[var(--emerald)]"
                          aria-hidden="true"
                        />
                      </button>
                    ))
                  )}
                </div>
              )}

              {/* Tab: Package Redemption */}
              {addTab === "package_redemption" && (
                <div className="mt-3 space-y-2">
                  {activeRedeemablePackages.length === 0 ? (
                    <div className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm text-[var(--ink-muted)]">
                      Pasien ({formatDisplayPhone(invoice.patient_phone)}) belum
                      memiliki paket multi-sesi aktif dengan sisa kuota. Anda
                      dapat menjual paket baru di tab <strong>Beli Paket</strong>{" "}
                      atau menambahkan manual di menu{" "}
                      <strong>Katalog & Stok</strong>.
                    </div>
                  ) : (
                    activeRedeemablePackages.map((pkg) => {
                      const alreadyInList = items
                        .filter(
                          (row) =>
                            row.source_type === "package_redemption" &&
                            row.source_id === pkg.id,
                        )
                        .reduce((sum, r) => sum + r.qty, 0);
                      const effectiveAvailable =
                        pkg.remaining_sessions +
                        (committedRedemptionQty.get(pkg.id) ?? 0);

                      return (
                        <button
                          key={pkg.id}
                          type="button"
                          disabled={alreadyInList >= effectiveAvailable}
                          onClick={() =>
                            addOrIncrementItem({
                              source_type: "package_redemption",
                              source_id: pkg.id,
                              item_name: pkg.package_name,
                              unit_price: 0,
                              qty: 1,
                            })
                          }
                          className="flex min-h-[60px] w-full items-center justify-between gap-3 rounded-[4px] border border-[var(--emerald)]/40 bg-[var(--brand-tint)]/70 px-3.5 py-2.5 text-left hover:border-[var(--emerald)] hover:bg-[var(--brand-tint)]"
                        >
                          <div className="min-w-0">
                            <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--emerald-deep)]">
                              <PackageCheck
                                className="h-4 w-4 shrink-0"
                                aria-hidden="true"
                              />
                              <span className="truncate">{pkg.package_name}</span>
                            </p>
                            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                              Sisa kuota:{" "}
                              <strong className="tabular-nums text-[var(--ink)]">
                                {effectiveAvailable} / {pkg.total_sessions} sesi
                              </strong>
                              {pkg.expires_at
                                ? ` | Exp: ${getClinicDateParts(pkg.expires_at, timezone).date}`
                                : ""}{" "}
                              | Harga satuan: <strong>Rp 0</strong>
                            </p>
                          </div>
                          <span className="shrink-0 rounded-[4px] bg-[var(--emerald)] px-3 py-1.5 text-xs font-semibold text-white">
                            Potong 1 Sesi
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {/* Tab: Custom Item */}
              {addTab === "custom" && (
                <div className="mt-3 grid gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <label
                      htmlFor="custom-item-name"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Nama Item / Tindakan Custom
                    </label>
                    <input
                      id="custom-item-name"
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="Contoh: Masker Collagen Tambahan"
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="custom-item-price"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Harga Satuan (Rp)
                    </label>
                    <input
                      id="custom-item-price"
                      type="number"
                      min={0}
                      step={1000}
                      value={customPrice}
                      onChange={(e) => setCustomPrice(e.target.value)}
                      placeholder="50000"
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="custom-item-qty"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Jumlah
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="custom-item-qty"
                        type="number"
                        min={1}
                        max={100}
                        value={customQty}
                        onChange={(e) => setCustomQty(e.target.value)}
                        className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomItem}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[4px] bg-[var(--emerald)] px-3.5 text-sm font-semibold text-white hover:bg-[var(--emerald-hover)]"
                      >
                        Tambah
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Invoice Line Items */}
          <section
            aria-label="Daftar item pada struk"
            className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                Rincian Item Struk ({items.length})
              </h2>
              <span className="text-xs text-[var(--ink-muted)]">
                Harga all-in (diskon level struk)
              </span>
            </div>

            {items.length === 0 ? (
              <div className="mt-3 rounded-[4px] border border-dashed border-[var(--border-strong)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--ink-muted)]">
                Belum ada item di struk ini. Tambahkan item dari panel di atas.
              </div>
            ) : (
              <div className="mt-3 divide-y divide-[var(--border)]">
                {items.map((item) => {
                  const isRedemption =
                    item.source_type === "package_redemption";
                  const lineTotal = (isRedemption ? 0 : item.unit_price) * item.qty;

                  // Check addon stock warning
                  let stockWarning: string | null = null;
                  if (item.source_type === "addon" && item.source_id) {
                    const addon = addonMap.get(item.source_id);
                    if (addon?.track_stock) {
                      const committed = committedAddonQty.get(addon.id) ?? 0;
                      const maxAvailable = (addon.stock_qty ?? 0) + committed;
                      if (item.qty > maxAvailable) {
                        stockWarning = `Melebihi stok tersedia (${maxAvailable})`;
                      } else if (
                        maxAvailable - item.qty <=
                        addon.low_stock_threshold
                      ) {
                        stockWarning = `Sisa stok setelah transaksi: ${maxAvailable - item.qty}`;
                      }
                    }
                  }

                  return (
                    <div
                      key={item.localId}
                      className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-[3px] bg-[var(--surface-alt)] px-2 py-0.5 text-[11px] font-semibold text-[var(--ink-muted)]">
                            {SOURCE_TYPE_LABELS[item.source_type]}
                          </span>
                          {stockWarning && (
                            <span className="inline-flex items-center gap-1 rounded-[3px] bg-[#FEF7E6] px-2 py-0.5 text-[11px] font-semibold text-[var(--gold-text)]">
                              <AlertTriangle
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              {stockWarning}
                            </span>
                          )}
                        </div>

                        {isLocked || isRedemption ? (
                          <p className="text-sm font-medium text-[var(--ink)]">
                            {item.item_name}
                          </p>
                        ) : (
                          <div>
                            <label
                              htmlFor={`item-name-${item.localId}`}
                              className="sr-only"
                            >
                              Nama item
                            </label>
                            <input
                              id={`item-name-${item.localId}`}
                              type="text"
                              value={item.item_name}
                              onChange={(e) =>
                                updateItem(item.localId, {
                                  item_name: e.target.value,
                                })
                              }
                              className="min-h-[40px] w-full rounded-[4px] border border-[var(--border)] bg-white px-2.5 text-sm font-medium text-[var(--ink)]"
                            />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        {/* Qty stepper */}
                        <div className="inline-flex items-center rounded-[4px] border border-[var(--border-strong)] bg-white">
                          <button
                            type="button"
                            disabled={isLocked || item.qty <= 1}
                            onClick={() =>
                              updateItem(item.localId, { qty: item.qty - 1 })
                            }
                            aria-label={`Kurangi jumlah ${item.item_name}`}
                            className="flex h-10 w-10 items-center justify-center text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <label
                            htmlFor={`item-qty-${item.localId}`}
                            className="sr-only"
                          >
                            Jumlah {item.item_name}
                          </label>
                          <input
                            id={`item-qty-${item.localId}`}
                            type="number"
                            min={1}
                            max={999}
                            disabled={isLocked}
                            value={item.qty}
                            onChange={(e) =>
                              updateItem(item.localId, {
                                qty: Number(e.target.value),
                              })
                            }
                            className="h-10 w-12 border-x border-[var(--border)] text-center text-sm font-semibold tabular-nums text-[var(--ink)]"
                          />
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() =>
                              updateItem(item.localId, { qty: item.qty + 1 })
                            }
                            aria-label={`Tambah jumlah ${item.item_name}`}
                            className="flex h-10 w-10 items-center justify-center text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>

                        {/* Unit price */}
                        <div className="w-32">
                          <label
                            htmlFor={`item-price-${item.localId}`}
                            className="sr-only"
                          >
                            Harga satuan {item.item_name}
                          </label>
                          <input
                            id={`item-price-${item.localId}`}
                            type="number"
                            min={0}
                            step={1000}
                            disabled={isLocked || isRedemption}
                            value={isRedemption ? 0 : item.unit_price}
                            onChange={(e) =>
                              updateItem(item.localId, {
                                unit_price: Number(e.target.value),
                              })
                            }
                            className="min-h-[40px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-2.5 text-right text-sm tabular-nums text-[var(--ink)]"
                          />
                        </div>

                        <div className="w-28 text-right text-sm font-semibold tabular-nums text-[var(--ink)]">
                          {formatIDR(lineTotal)}
                        </div>

                        {!isLocked && (
                          <button
                            type="button"
                            onClick={() => removeItem(item.localId)}
                            aria-label={`Hapus ${item.item_name}`}
                            className="flex h-11 w-11 items-center justify-center rounded-[4px] text-[var(--error)] hover:bg-[var(--error-bg)]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Discount, Payment & Notes */}
          <section
            aria-label="Diskon dan pembayaran"
            className="space-y-5 rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5"
          >
            {/* Invoice-level discount */}
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                Diskon Level Struk & Pembayaran
              </h2>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-[var(--ink)]">
                    Jenis Diskon
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { key: "none", label: "Tidak Ada" },
                        { key: "amount", label: "Nominal (Rp)" },
                        { key: "percent", label: "Persen (%)" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={isLocked}
                        aria-pressed={discountType === opt.key}
                        onClick={() => {
                          setDiscountType(opt.key);
                          if (opt.key === "none") setDiscountValue(0);
                          markDirty();
                        }}
                        className={`min-h-[44px] rounded-[4px] border px-2 text-xs font-semibold transition-colors ${
                          discountType === opt.key
                            ? "border-[var(--emerald)] bg-[var(--emerald)] text-white"
                            : "border-[var(--border-strong)] bg-white text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {discountType !== "none" && (
                  <div>
                    <label
                      htmlFor="invoice-discount-value"
                      className="mb-1.5 block text-xs font-medium text-[var(--ink)]"
                    >
                      {discountType === "amount"
                        ? "Potongan Nominal (Rp)"
                        : "Potongan Persen (0 - 100%)"}
                    </label>
                    <input
                      id="invoice-discount-value"
                      type="number"
                      min={0}
                      max={discountType === "percent" ? 100 : undefined}
                      disabled={isLocked}
                      value={discountValue}
                      onChange={(e) => {
                        setDiscountValue(Math.max(0, Number(e.target.value) || 0));
                        markDirty();
                      }}
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Payment method */}
            <div>
              <span className="mb-1.5 block text-xs font-medium text-[var(--ink)]">
                Metode Pembayaran
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(["tunai", "qris", "transfer"] as const).map((method) => (
                  <button
                    key={method}
                    type="button"
                    disabled={isLocked}
                    aria-pressed={paymentMethod === method}
                    onClick={() => {
                      setPaymentMethod(method);
                      markDirty();
                    }}
                    className={`min-h-[44px] rounded-[4px] border px-3 text-sm font-semibold transition-colors ${
                      paymentMethod === method
                        ? "border-[var(--emerald)] bg-[var(--brand-tint)] text-[var(--emerald-deep)]"
                        : "border-[var(--border-strong)] bg-white text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                    }`}
                  >
                    {PAYMENT_METHOD_LABELS[method]}
                  </button>
                ))}
              </div>
            </div>

            {/* Tunai Cash & Change */}
            {paymentMethod === "tunai" && (
              <div className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="invoice-cash-received"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Uang Bayar Tunai (Rp, opsional)
                    </label>
                    <input
                      id="invoice-cash-received"
                      type="number"
                      min={0}
                      step={1000}
                      disabled={isLocked}
                      value={cashReceivedInput}
                      onChange={(e) => {
                        setCashReceivedInput(e.target.value);
                        markDirty();
                      }}
                      placeholder={String(totals.totalAmount)}
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                    {!isLocked && totals.totalAmount > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCashReceivedInput(String(totals.totalAmount));
                            markDirty();
                          }}
                          className="min-h-[36px] rounded-[4px] border border-[var(--border-strong)] bg-white px-2.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                        >
                          Uang Pas
                        </button>
                        {[50000, 100000].map((step) => {
                          const suggested =
                            Math.ceil(totals.totalAmount / step) * step;
                          if (suggested <= totals.totalAmount) return null;
                          return (
                            <button
                              key={step}
                              type="button"
                              onClick={() => {
                                setCashReceivedInput(String(suggested));
                                markDirty();
                              }}
                              className="min-h-[36px] rounded-[4px] border border-[var(--border-strong)] bg-white px-2.5 text-xs font-medium tabular-nums text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                            >
                              {formatIDR(suggested)}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col justify-center rounded-[4px] border border-[var(--border)] bg-white px-4 py-3">
                    <span className="text-xs text-[var(--ink-muted)]">
                      Kembalian Otomatis
                    </span>
                    {cashResult.isInsufficient ? (
                      <p className="mt-0.5 text-sm font-semibold text-[var(--error)]">
                        Uang bayar kurang{" "}
                        {formatIDR(
                          totals.totalAmount - (parsedCashReceived ?? 0),
                        )}
                      </p>
                    ) : cashResult.changeAmount !== null ? (
                      <p className="mt-0.5 text-lg font-bold tabular-nums text-[var(--emerald-deep)]">
                        {formatIDR(cashResult.changeAmount)}
                      </p>
                    ) : (
                      <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
                        Isi uang bayar untuk hitung kembalian
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Notes */}
            <div>
              <label
                htmlFor="invoice-notes"
                className="mb-1 block text-xs font-medium text-[var(--ink)]"
              >
                Catatan Struk (opsional)
              </label>
              <textarea
                id="invoice-notes"
                rows={2}
                disabled={isLocked}
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  markDirty();
                }}
                placeholder="Contoh: Kontrol ulang disarankan 2 minggu lagi"
                className="w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 py-2 text-sm text-[var(--ink)]"
              />
            </div>

            {/* Paid-at preservation box when reopening a paid invoice */}
            {invoice.payment_status === "paid" && isEditingPaid && (
              <div className="space-y-3 rounded-[4px] border border-[#D9B675] bg-[#FEF7E6] p-3.5 text-sm">
                <p className="font-semibold text-[var(--gold-text)]">
                  Mode Koreksi Struk Lunas
                </p>
                <p className="text-xs text-[var(--ink)]">
                  Secara default, waktu pembayaran asli (
                  <strong>{originalPaidAtLabel}</strong>) tetap dipertahankan
                  agar rekap omzet tidak berpindah tanggal/bulan.
                </p>
                <label className="flex min-h-[44px] items-center gap-2.5 text-xs font-medium text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={overridePaidAt}
                    onChange={(e) => setOverridePaidAt(e.target.checked)}
                    className="h-4 w-4 accent-[var(--emerald)]"
                  />
                  <span>
                    Ubah waktu pembayaran (paid_at) secara manual ({tzLabel})
                  </span>
                </label>

                {overridePaidAt && (
                  <div>
                    <label
                      htmlFor="manual-paid-at"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Waktu Pembayaran Baru ({tzLabel})
                    </label>
                    <input
                      id="manual-paid-at"
                      type="datetime-local"
                      value={manualPaidAtLocal}
                      onChange={(e) => setManualPaidAtLocal(e.target.value)}
                      className="min-h-[44px] rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Totals Summary Strip */}
            <div className="space-y-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
              <div className="flex justify-between text-[var(--ink-muted)]">
                <span>Subtotal</span>
                <span className="tabular-nums font-medium text-[var(--ink)]">
                  {formatIDR(totals.subtotal)}
                </span>
              </div>
              {totals.discountAmount > 0 && (
                <div className="flex justify-between text-[var(--gold-text)]">
                  <span>
                    Diskon{" "}
                    {discountType === "percent" ? `(${discountValue}%)` : ""}
                  </span>
                  <span className="tabular-nums font-medium">
                    -{formatIDR(totals.discountAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-[var(--border)] pt-2 text-base font-bold text-[var(--ink)]">
                <span>Total Bayar (All-In)</span>
                <span className="tabular-nums text-[var(--emerald-deep)]">
                  {formatIDR(totals.totalAmount)}
                </span>
              </div>
            </div>

            {/* Save / Finalize / Void buttons */}
            {invoice.payment_status !== "void" && (
              <div className="flex flex-col gap-3 border-t border-[var(--border)] pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-2">
                  {invoice.payment_status === "unpaid" && (
                    <>
                      <button
                        type="button"
                        aria-busy={savingAction === "draft"}
                        disabled={savingAction !== null}
                        onClick={() => void handleSave("unpaid")}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] border border-[var(--border-strong)] bg-white px-4 text-sm font-semibold text-[var(--ink)] transition-all hover:bg-[var(--surface-alt)]"
                      >
                        {savingAction === "draft" ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Save className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>
                          {savingAction === "draft"
                            ? "Menyimpan..."
                            : "Simpan Draf"}
                        </span>
                      </button>

                      <button
                        type="button"
                        aria-busy={savingAction === "paid"}
                        disabled={savingAction !== null}
                        onClick={() => void handleSave("paid")}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--emerald)] px-5 text-sm font-semibold text-white transition-all hover:bg-[var(--emerald-hover)]"
                      >
                        {savingAction === "paid" ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>
                          {savingAction === "paid"
                            ? "Memproses..."
                            : "Tandai Lunas"}
                        </span>
                      </button>
                    </>
                  )}

                  {invoice.payment_status === "paid" && isEditingPaid && (
                    <>
                      <button
                        type="button"
                        aria-busy={savingAction === "paid"}
                        disabled={savingAction !== null}
                        onClick={() => void handleSave("paid")}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-[4px] bg-[var(--emerald)] px-5 text-sm font-semibold text-white transition-all hover:bg-[var(--emerald-hover)]"
                      >
                        {savingAction === "paid" ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Save className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>
                          {savingAction === "paid"
                            ? "Menyimpan Koreksi..."
                            : "Simpan Koreksi (Tetap Lunas)"}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={savingAction !== null}
                        onClick={handleCancelEditPaid}
                        className="inline-flex min-h-[44px] items-center rounded-[4px] border border-[var(--border-strong)] bg-white px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                      >
                        Batal Koreksi
                      </button>
                    </>
                  )}
                </div>

                {/* Void confirmation */}
                {confirmVoid ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-[4px] border border-[#E5B2B2] bg-[var(--error-bg)] p-2">
                    <span className="px-1 text-xs font-medium text-[var(--error)]">
                      Yakin Void struk ini?
                    </span>
                    <button
                      type="button"
                      aria-busy={savingAction === "void"}
                      disabled={savingAction !== null}
                      onClick={() => void handleSave("void")}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[4px] bg-[var(--error)] px-3 text-xs font-semibold text-white"
                    >
                      {savingAction === "void" && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      )}
                      <span>
                        {savingAction === "void" ? "Memproses..." : "Ya, Void"}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={savingAction !== null}
                      onClick={() => setConfirmVoid(false)}
                      className="min-h-[40px] rounded-[4px] bg-white px-3 text-xs font-medium text-[var(--ink)]"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={savingAction !== null}
                    onClick={() => setConfirmVoid(true)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[#E5B2B2] bg-white px-4 text-sm font-medium text-[var(--error)] hover:bg-[var(--error-bg)]"
                  >
                    <Ban className="h-4 w-4" aria-hidden="true" />
                    <span>Void Struk</span>
                  </button>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right column: Thermal Receipt Preview + Print Surface */}
        <div className="lg:sticky lg:top-6 lg:col-span-5 lg:self-start xl:col-span-4 print:static print:m-0 print:p-0">
          <ThermalReceipt
            invoiceNumber={invoice.invoice_number}
            bookingCode={booking?.booking_code ?? null}
            patientName={invoice.patient_name}
            patientPhone={invoice.patient_phone}
            paymentStatus={invoice.payment_status}
            paidAt={invoice.paid_at}
            createdAt={invoice.created_at}
            timezone={timezone}
            items={receiptItems}
            subtotal={totals.subtotal}
            discountType={discountType}
            discountValue={discountValue}
            discountAmount={totals.discountAmount}
            totalAmount={totals.totalAmount}
            paymentMethod={paymentMethod}
            cashReceived={parsedCashReceived}
            changeAmount={cashResult.changeAmount}
            notes={notes}
            defaultWidth={defaultReceiptWidth}
            hasUnsavedChanges={hasUnsavedChanges}
          />
        </div>
      </div>
    </div>
  );
}
