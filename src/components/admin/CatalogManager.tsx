"use client";

import Image from "next/image";
import { FormEvent, useMemo, useState } from "react";
import { fromZonedTime } from "date-fns-tz";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  ImagePlus,
  Loader2,
  Minus,
  Package,
  Plus,
  RefreshCw,
  Search,
  ClipboardList,
  Tag,
  Upload,
  Users,
  X,
} from "lucide-react";
import {
  ALLOWED_IMAGE_MIME,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_DIMENSION,
  extensionForVerifiedMime,
  inspectImageMagicBytes,
  type VerifiedImageMime,
} from "@/lib/file-upload";
import { formatIDR } from "@/lib/money";
import { formatDisplayPhone, normalizePhoneID } from "@/lib/phone";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { startGlobalLoading } from "@/lib/tab-loading";
import { getClinicDateParts } from "@/lib/time";
import type {
  AddonProduct,
  PackageTemplate,
  PatientPackage,
  PatientPackageStatus,
  Service,
  ServiceCategory,
  StaffProfile,
} from "@/lib/types";
import {
  addonProductSchema,
  packageTemplateSchema,
  serviceSchema,
  staffProfileSchema,
} from "@/lib/validation";
import { mapRpcError, slugifyIndonesian } from "./admin-helpers";

interface CatalogManagerProps {
  initialCategories: ServiceCategory[];
  initialServices: Service[];
  initialAddons: AddonProduct[];
  initialPackageTemplates: PackageTemplate[];
  initialPatientPackages: PatientPackage[];
  initialStaff: StaffProfile[];
  timezone: string;
  initialError?: string | null;
}

type CatalogTab = "services" | "addons" | "packages" | "staff";

const PATIENT_PACKAGE_STATUS_META: Record<
  PatientPackageStatus,
  { label: string; badgeClass: string }
> = {
  active: {
    label: "Aktif",
    badgeClass:
      "bg-[var(--ok-bg)] text-[var(--ok-text)] border border-[var(--ok-border)]",
  },
  completed: {
    label: "Selesai",
    badgeClass:
      "bg-[var(--surface-alt)] text-[var(--ink)] border border-[var(--border-strong)]",
  },
  expired: {
    label: "Kedaluwarsa",
    badgeClass:
      "bg-[#FEF7E6] text-[var(--gold-text)] border border-[#D9B675]",
  },
  void: {
    label: "Void",
    badgeClass:
      "bg-[var(--error-bg)] text-[var(--error)] border border-[#E5B2B2]",
  },
};

function canRenderWithNextImage(url: string | null | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.endsWith(".supabase.co") &&
      parsed.pathname.startsWith("/storage/v1/object/public/")
    );
  } catch {
    return false;
  }
}

async function sanitizeImageToBlob(
  file: File,
  verifiedMime: VerifiedImageMime,
): Promise<Blob> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    return file;
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(
      "File tidak dapat dibaca sebagai gambar yang valid. Gunakan file JPG, PNG, atau WebP asli.",
    );
  }

  try {
    if (
      bitmap.width < 1 ||
      bitmap.height < 1 ||
      bitmap.width > MAX_IMAGE_DIMENSION ||
      bitmap.height > MAX_IMAGE_DIMENSION
    ) {
      throw new Error(
        `Dimensi gambar maksimal ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION} piksel.`,
      );
    }

    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return file;
    }
    ctx.drawImage(bitmap, 0, 0);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, verifiedMime, 0.9);
    });
    if (!blob || blob.size > MAX_IMAGE_BYTES) {
      throw new Error(
        "Ukuran hasil gambar melebihi 2 MB. Kompres gambar terlebih dahulu.",
      );
    }
    return blob;
  } finally {
    bitmap.close();
  }
}

async function uploadClinicMediaFile(
  file: File,
  folder: "services" | "staff",
): Promise<string> {
  if (!ALLOWED_IMAGE_MIME.has(file.type)) {
    throw new Error(
      "Format gambar harus JPEG, PNG, atau WebP.",
    );
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    throw new Error(
      "Ukuran gambar maksimal 2 MB. Kompres gambar terlebih dahulu.",
    );
  }

  const headerSlice = new Uint8Array(await file.slice(0, 512).arrayBuffer());
  const verifiedMime = inspectImageMagicBytes(headerSlice);
  if (!verifiedMime) {
    throw new Error(
      "Isi file tidak cocok dengan format gambar JPEG, PNG, atau WebP yang aman.",
    );
  }

  const cleanBlob = await sanitizeImageToBlob(file, verifiedMime);
  const ext = extensionForVerifiedMime(verifiedMime);
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const supabase = createSupabaseBrowserClient();

  const { error } = await supabase.storage
    .from("clinic-media")
    .upload(path, cleanBlob, {
      cacheControl: "3600",
      upsert: false,
      contentType: verifiedMime,
    });

  if (error) {
    if (error.message.toLowerCase().includes("bucket")) {
      throw new Error(
        "Bucket Supabase Storage 'clinic-media' belum dibuat. Buat bucket publik 'clinic-media' di menu Storage Supabase atau masukkan URL gambar lokal.",
      );
    }
    throw new Error("Gagal mengunggah gambar. Pastikan izin Storage aktif lalu coba lagi.");
  }

  const { data } = supabase.storage.from("clinic-media").getPublicUrl(path);
  return data.publicUrl;
}

export function CatalogManager({
  initialCategories,
  initialServices,
  initialAddons,
  initialPackageTemplates,
  initialPatientPackages,
  initialStaff,
  timezone,
  initialError = null,
}: CatalogManagerProps) {
  const [activeTab, setActiveTab] = useState<CatalogTab>("services");

  const [categories, setCategories] =
    useState<ServiceCategory[]>(initialCategories);
  const [services, setServices] = useState<Service[]>(initialServices);
  const [addons, setAddons] = useState<AddonProduct[]>(initialAddons);
  const [templates, setTemplates] = useState<PackageTemplate[]>(
    initialPackageTemplates,
  );
  const [patientPackages, setPatientPackages] = useState<PatientPackage[]>(
    initialPatientPackages,
  );
  const [staffList, setStaffList] = useState<StaffProfile[]>(initialStaff);

  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(
    initialError ? { type: "error", message: initialError } : null,
  );

  // Category quick form
  const [newCategoryName, setNewCategoryName] = useState("");
  const [savingCategory, setSavingCategory] = useState(false);

  // Service form state
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [svcCategoryId, setSvcCategoryId] = useState<string>("");
  const [svcName, setSvcName] = useState("");
  const [svcSlug, setSvcSlug] = useState("");
  const [svcDescription, setSvcDescription] = useState("");
  const [svcDuration, setSvcDuration] = useState("60");
  const [svcPrice, setSvcPrice] = useState("");
  const [svcStartingPrice, setSvcStartingPrice] = useState(false);
  const [svcImageUrl, setSvcImageUrl] = useState("");
  const [svcFeatured, setSvcFeatured] = useState(false);
  const [svcActive, setSvcActive] = useState(true);
  const [svcSortOrder, setSvcSortOrder] = useState("0");
  const [uploadingSvcImage, setUploadingSvcImage] = useState(false);
  const [savingService, setSavingService] = useState(false);

  // Addon form state
  const [editingAddonId, setEditingAddonId] = useState<string | null>(null);
  const [addonName, setAddonName] = useState("");
  const [addonDescription, setAddonDescription] = useState("");
  const [addonPrice, setAddonPrice] = useState("");
  const [addonTrackStock, setAddonTrackStock] = useState(true);
  const [addonStockQty, setAddonStockQty] = useState("10");
  const [addonLowThreshold, setAddonLowThreshold] = useState("5");
  const [addonActive, setAddonActive] = useState(true);
  const [savingAddon, setSavingAddon] = useState(false);
  const [busyStockId, setBusyStockId] = useState<string | null>(null);

  // Package template form state
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(
    null,
  );
  const [tplName, setTplName] = useState("");
  const [tplDescription, setTplDescription] = useState("");
  const [tplServiceId, setTplServiceId] = useState("");
  const [tplSessions, setTplSessions] = useState("5");
  const [tplPrice, setTplPrice] = useState("");
  const [tplValidityDays, setTplValidityDays] = useState("180");
  const [tplActive, setTplActive] = useState(true);
  const [savingTemplate, setSavingTemplate] = useState(false);

  // Patient package search & manual add state
  const [pkgSearch, setPkgSearch] = useState("");
  const [ppPatientName, setPpPatientName] = useState("");
  const [ppPatientPhone, setPpPatientPhone] = useState("");
  const [ppTemplateId, setPpTemplateId] = useState("");
  const [ppPackageName, setPpPackageName] = useState("");
  const [ppTotalSessions, setPpTotalSessions] = useState("5");
  const [ppRemainingSessions, setPpRemainingSessions] = useState("5");
  const [ppExpiresDate, setPpExpiresDate] = useState("");
  const [savingPatientPkg, setSavingPatientPkg] = useState(false);

  // Staff profile form state
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [staffName, setStaffName] = useState("");
  const [staffRole, setStaffRole] = useState("");
  const [staffBio, setStaffBio] = useState("");
  const [staffPhotoUrl, setStaffPhotoUrl] = useState("");
  const [staffSortOrder, setStaffSortOrder] = useState("0");
  const [staffActive, setStaffActive] = useState(true);
  const [uploadingStaffPhoto, setUploadingStaffPhoto] = useState(false);
  const [savingStaff, setSavingStaff] = useState(false);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.id, c.name);
    return map;
  }, [categories]);

  const lowStockAddons = useMemo(
    () =>
      addons.filter(
        (a) =>
          a.is_active &&
          a.track_stock &&
          (a.stock_qty ?? 0) <= a.low_stock_threshold,
      ),
    [addons],
  );

  const filteredPatientPackages = useMemo(() => {
    const raw = pkgSearch.trim().toLowerCase();
    if (!raw) return patientPackages;

    let normalizedQuery = "";
    try {
      normalizedQuery = normalizePhoneID(raw);
    } catch {
      const digits = raw.replace(/\D/g, "");
      normalizedQuery =
        digits.startsWith("0") && digits.length >= 4
          ? `62${digits.slice(1)}`
          : digits;
    }

    return patientPackages.filter((pp) => {
      if (
        pp.patient_name.toLowerCase().includes(raw) ||
        pp.package_name.toLowerCase().includes(raw) ||
        pp.patient_phone.includes(raw)
      ) {
        return true;
      }
      if (normalizedQuery && pp.patient_phone.includes(normalizedQuery)) {
        return true;
      }
      return false;
    });
  }, [patientPackages, pkgSearch]);

  const reloadAll = async () => {
    setLoading(true);
    setNotice(null);
    const stopLoading = startGlobalLoading("Memuat Katalog & Stok...");
    try {
      const supabase = createSupabaseBrowserClient();
      const [catRes, svcRes, addonRes, tplRes, ppRes, staffRes] =
        await Promise.all([
          supabase
            .from("service_categories")
            .select("*")
            .order("sort_order", { ascending: true })
            .order("name", { ascending: true }),
          supabase
            .from("services")
            .select("*")
            .order("sort_order", { ascending: true })
            .order("name", { ascending: true }),
          supabase
            .from("addon_products")
            .select("*")
            .order("name", { ascending: true }),
          supabase
            .from("package_templates")
            .select("*")
            .order("name", { ascending: true }),
          supabase
            .from("patient_packages")
            .select("*")
            .order("created_at", { ascending: false })
            .limit(200),
          supabase
            .from("staff_profiles")
            .select("*")
            .order("sort_order", { ascending: true })
            .order("name", { ascending: true }),
        ]);

      if (catRes.data) setCategories(catRes.data as ServiceCategory[]);
      if (svcRes.data) setServices(svcRes.data as Service[]);
      if (addonRes.data) setAddons(addonRes.data as AddonProduct[]);
      if (tplRes.data) setTemplates(tplRes.data as PackageTemplate[]);
      if (ppRes.data) setPatientPackages(ppRes.data as PatientPackage[]);
      if (staffRes.data) setStaffList(staffRes.data as StaffProfile[]);
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      stopLoading();
      setLoading(false);
    }
  };

  /* -------------------- Categories & Services -------------------- */

  const handleAddCategory = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = newCategoryName.trim();
    if (trimmed.length < 2) {
      setNotice({ type: "error", message: "Nama kategori minimal 2 karakter." });
      return;
    }

    setSavingCategory(true);
    setNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase
        .from("service_categories")
        .insert({
          name: trimmed,
          sort_order: categories.length,
          is_active: true,
        })
        .select("*")
        .single();

      if (error) throw error;
      setCategories((prev) => [...prev, data as ServiceCategory]);
      setNewCategoryName("");
      setNotice({
        type: "success",
        message: `Kategori "${trimmed}" ditambahkan.`,
      });
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      setSavingCategory(false);
    }
  };

  const handleToggleCategory = async (cat: ServiceCategory) => {
    setNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase
        .from("service_categories")
        .update({ is_active: !cat.is_active })
        .eq("id", cat.id);
      if (error) throw error;
      setCategories((prev) =>
        prev.map((c) =>
          c.id === cat.id ? { ...c, is_active: !cat.is_active } : c,
        ),
      );
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    }
  };

  const resetServiceForm = () => {
    setEditingServiceId(null);
    setSvcCategoryId("");
    setSvcName("");
    setSvcSlug("");
    setSvcDescription("");
    setSvcDuration("60");
    setSvcPrice("");
    setSvcStartingPrice(false);
    setSvcImageUrl("");
    setSvcFeatured(false);
    setSvcActive(true);
    setSvcSortOrder("0");
  };

  const startEditService = (svc: Service) => {
    setEditingServiceId(svc.id);
    setSvcCategoryId(svc.category_id ?? "");
    setSvcName(svc.name);
    setSvcSlug(svc.slug);
    setSvcDescription(svc.description ?? "");
    setSvcDuration(String(svc.duration_minutes));
    setSvcPrice(String(svc.price));
    setSvcStartingPrice(svc.is_starting_price);
    setSvcImageUrl(svc.image_url ?? "");
    setSvcFeatured(svc.is_featured);
    setSvcActive(svc.is_active);
    setSvcSortOrder(String(svc.sort_order));
    setNotice(null);
  };

  const handleServiceImageUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingSvcImage(true);
    setNotice(null);
    try {
      const url = await uploadClinicMediaFile(file, "services");
      setSvcImageUrl(url);
      setNotice({
        type: "success",
        message: "Foto perawatan berhasil diunggah ke Supabase Storage.",
      });
    } catch (err) {
      setNotice({
        type: "error",
        message: err instanceof Error ? err.message : "Gagal mengunggah foto.",
      });
    } finally {
      setUploadingSvcImage(false);
    }
  };

  const handleSaveService = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);

    const parsed = serviceSchema.safeParse({
      categoryId: svcCategoryId || null,
      name: svcName,
      slug: svcSlug || slugifyIndonesian(svcName),
      description: svcDescription || null,
      durationMinutes: Number(svcDuration),
      price: Number(svcPrice),
      isStartingPrice: svcStartingPrice,
      imageUrl: svcImageUrl || null,
      isFeatured: svcFeatured,
      isActive: svcActive,
      sortOrder: Number(svcSortOrder) || 0,
    });

    if (!parsed.success) {
      setNotice({
        type: "error",
        message: parsed.error.issues[0]?.message || "Input perawatan tidak valid.",
      });
      return;
    }

    setSavingService(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const dbPayload = {
        category_id: parsed.data.categoryId ?? null,
        name: parsed.data.name,
        slug: parsed.data.slug,
        description: parsed.data.description ?? null,
        duration_minutes: parsed.data.durationMinutes,
        price: parsed.data.price,
        is_starting_price: parsed.data.isStartingPrice,
        image_url: parsed.data.imageUrl ?? null,
        is_featured: parsed.data.isFeatured,
        is_active: parsed.data.isActive,
        sort_order: parsed.data.sortOrder,
      };

      if (editingServiceId) {
        const { data, error } = await supabase
          .from("services")
          .update(dbPayload)
          .eq("id", editingServiceId)
          .select("*")
          .single();
        if (error) throw error;
        setServices((prev) =>
          prev.map((s) => (s.id === editingServiceId ? (data as Service) : s)),
        );
        setNotice({
          type: "success",
          message: `Perawatan "${parsed.data.name}" diperbarui.`,
        });
      } else {
        const { data, error } = await supabase
          .from("services")
          .insert(dbPayload)
          .select("*")
          .single();
        if (error) throw error;
        setServices((prev) => [...prev, data as Service]);
        setNotice({
          type: "success",
          message: `Perawatan "${parsed.data.name}" ditambahkan.`,
        });
      }

      resetServiceForm();
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      setSavingService(false);
    }
  };

  const handleToggleServiceActive = async (svc: Service) => {
    setNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase
        .from("services")
        .update({ is_active: !svc.is_active })
        .eq("id", svc.id);
      if (error) throw error;
      setServices((prev) =>
        prev.map((s) =>
          s.id === svc.id ? { ...s, is_active: !svc.is_active } : s,
        ),
      );
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    }
  };

  /* -------------------- Addon Products & Stock -------------------- */

  const resetAddonForm = () => {
    setEditingAddonId(null);
    setAddonName("");
    setAddonDescription("");
    setAddonPrice("");
    setAddonTrackStock(true);
    setAddonStockQty("10");
    setAddonLowThreshold("5");
    setAddonActive(true);
  };

  const startEditAddon = (addon: AddonProduct) => {
    setEditingAddonId(addon.id);
    setAddonName(addon.name);
    setAddonDescription(addon.description ?? "");
    setAddonPrice(String(addon.default_price));
    setAddonTrackStock(addon.track_stock);
    setAddonStockQty(addon.stock_qty !== null ? String(addon.stock_qty) : "0");
    setAddonLowThreshold(String(addon.low_stock_threshold));
    setAddonActive(addon.is_active);
    setNotice(null);
  };

  const handleSaveAddon = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);

    const parsed = addonProductSchema.safeParse({
      name: addonName,
      description: addonDescription || null,
      defaultPrice: Number(addonPrice),
      trackStock: addonTrackStock,
      stockQty: addonTrackStock ? Number(addonStockQty) : null,
      lowStockThreshold: Number(addonLowThreshold) || 0,
      isActive: addonActive,
    });

    if (!parsed.success) {
      setNotice({
        type: "error",
        message: parsed.error.issues[0]?.message || "Input produk tidak valid.",
      });
      return;
    }

    setSavingAddon(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const dbPayload = {
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        default_price: parsed.data.defaultPrice,
        track_stock: parsed.data.trackStock,
        stock_qty: parsed.data.trackStock ? parsed.data.stockQty : null,
        low_stock_threshold: parsed.data.lowStockThreshold,
        is_active: parsed.data.isActive,
      };

      if (editingAddonId) {
        const { data, error } = await supabase
          .from("addon_products")
          .update(dbPayload)
          .eq("id", editingAddonId)
          .select("*")
          .single();
        if (error) throw error;
        setAddons((prev) =>
          prev.map((a) =>
            a.id === editingAddonId ? (data as AddonProduct) : a,
          ),
        );
        setNotice({
          type: "success",
          message: `Produk "${parsed.data.name}" diperbarui.`,
        });
      } else {
        const { data, error } = await supabase
          .from("addon_products")
          .insert(dbPayload)
          .select("*")
          .single();
        if (error) throw error;
        setAddons((prev) => [...prev, data as AddonProduct]);
        setNotice({
          type: "success",
          message: `Produk "${parsed.data.name}" ditambahkan.`,
        });
      }

      resetAddonForm();
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      setSavingAddon(false);
    }
  };

  const handleAdjustStock = async (addon: AddonProduct, delta: number) => {
    if (!addon.track_stock) return;
    const nextQty = Math.max(0, (addon.stock_qty ?? 0) + delta);
    setBusyStockId(addon.id);
    setNotice(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase
        .from("addon_products")
        .update({ stock_qty: nextQty })
        .eq("id", addon.id);
      if (error) throw error;
      setAddons((prev) =>
        prev.map((a) => (a.id === addon.id ? { ...a, stock_qty: nextQty } : a)),
      );
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      setBusyStockId(null);
    }
  };

  /* -------------------- Package Templates & Patient Packages -------------------- */

  const resetTemplateForm = () => {
    setEditingTemplateId(null);
    setTplName("");
    setTplDescription("");
    setTplServiceId("");
    setTplSessions("5");
    setTplPrice("");
    setTplValidityDays("180");
    setTplActive(true);
  };

  const startEditTemplate = (tpl: PackageTemplate) => {
    setEditingTemplateId(tpl.id);
    setTplName(tpl.name);
    setTplDescription(tpl.description ?? "");
    setTplServiceId(tpl.service_id ?? "");
    setTplSessions(String(tpl.total_sessions));
    setTplPrice(String(tpl.price));
    setTplValidityDays(
      tpl.validity_days !== null ? String(tpl.validity_days) : "",
    );
    setTplActive(tpl.is_active);
    setNotice(null);
  };

  const handleSaveTemplate = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);

    const parsed = packageTemplateSchema.safeParse({
      name: tplName,
      description: tplDescription || null,
      serviceId: tplServiceId || null,
      totalSessions: Number(tplSessions),
      price: Number(tplPrice),
      validityDays: tplValidityDays.trim() ? Number(tplValidityDays) : null,
      isActive: tplActive,
    });

    if (!parsed.success) {
      setNotice({
        type: "error",
        message:
          parsed.error.issues[0]?.message || "Input template paket tidak valid.",
      });
      return;
    }

    setSavingTemplate(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const dbPayload = {
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        service_id: parsed.data.serviceId ?? null,
        total_sessions: parsed.data.totalSessions,
        price: parsed.data.price,
        validity_days: parsed.data.validityDays ?? null,
        is_active: parsed.data.isActive,
      };

      if (editingTemplateId) {
        const { data, error } = await supabase
          .from("package_templates")
          .update(dbPayload)
          .eq("id", editingTemplateId)
          .select("*")
          .single();
        if (error) throw error;
        setTemplates((prev) =>
          prev.map((t) =>
            t.id === editingTemplateId ? (data as PackageTemplate) : t,
          ),
        );
        setNotice({
          type: "success",
          message: `Template paket "${parsed.data.name}" diperbarui.`,
        });
      } else {
        const { data, error } = await supabase
          .from("package_templates")
          .insert(dbPayload)
          .select("*")
          .single();
        if (error) throw error;
        setTemplates((prev) => [...prev, data as PackageTemplate]);
        setNotice({
          type: "success",
          message: `Template paket "${parsed.data.name}" ditambahkan.`,
        });
      }

      resetTemplateForm();
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleAddPatientPackage = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);

    let normalizedPhone: string;
    try {
      normalizedPhone = normalizePhoneID(ppPatientPhone);
    } catch (err) {
      setNotice({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Nomor WhatsApp pasien tidak valid.",
      });
      return;
    }

    const cleanName = ppPatientName.trim();
    const cleanPkgName = ppPackageName.trim();
    const total = Math.round(Number(ppTotalSessions));
    const remaining = Math.round(Number(ppRemainingSessions));

    if (cleanName.length < 2) {
      setNotice({ type: "error", message: "Nama pasien minimal 2 karakter." });
      return;
    }
    if (cleanPkgName.length < 2) {
      setNotice({ type: "error", message: "Nama paket pasien wajib diisi." });
      return;
    }
    if (!Number.isFinite(total) || total < 1) {
      setNotice({ type: "error", message: "Total sesi minimal 1." });
      return;
    }
    if (
      !Number.isFinite(remaining) ||
      remaining < 0 ||
      remaining > total
    ) {
      setNotice({
        type: "error",
        message: `Sisa sesi harus antara 0 sampai ${total}.`,
      });
      return;
    }

    const selectedTpl = templates.find((t) => t.id === ppTemplateId) ?? null;

    setSavingPatientPkg(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error } = await supabase
        .from("patient_packages")
        .insert({
          patient_phone: normalizedPhone,
          patient_name: cleanName,
          package_template_id: selectedTpl?.id ?? null,
          package_name: cleanPkgName,
          service_id: selectedTpl?.service_id ?? null,
          total_sessions: total,
          remaining_sessions: remaining,
          expires_at: ppExpiresDate
            ? fromZonedTime(`${ppExpiresDate}T23:59:59`, timezone).toISOString()
            : null,
          status: remaining === 0 ? "completed" : "active",
        })
        .select("*")
        .single();

      if (error) throw error;

      setPatientPackages((prev) => [data as PatientPackage, ...prev]);
      setPpPatientName("");
      setPpPatientPhone("");
      setPpTemplateId("");
      setPpPackageName("");
      setPpTotalSessions("5");
      setPpRemainingSessions("5");
      setPpExpiresDate("");
      setNotice({
        type: "success",
        message: `Paket "${cleanPkgName}" atas nama ${cleanName} (${formatDisplayPhone(normalizedPhone)}) berhasil dicatat.`,
      });
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      setSavingPatientPkg(false);
    }
  };

  /* -------------------- Staff Profiles -------------------- */

  const resetStaffForm = () => {
    setEditingStaffId(null);
    setStaffName("");
    setStaffRole("");
    setStaffBio("");
    setStaffPhotoUrl("");
    setStaffSortOrder("0");
    setStaffActive(true);
  };

  const startEditStaff = (member: StaffProfile) => {
    setEditingStaffId(member.id);
    setStaffName(member.name);
    setStaffRole(member.role_title);
    setStaffBio(member.bio ?? "");
    setStaffPhotoUrl(member.photo_url ?? "");
    setStaffSortOrder(String(member.sort_order));
    setStaffActive(member.is_active);
    setNotice(null);
  };

  const handleStaffPhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadingStaffPhoto(true);
    setNotice(null);
    try {
      const url = await uploadClinicMediaFile(file, "staff");
      setStaffPhotoUrl(url);
      setNotice({
        type: "success",
        message: "Foto tim berhasil diunggah ke Supabase Storage.",
      });
    } catch (err) {
      setNotice({
        type: "error",
        message: err instanceof Error ? err.message : "Gagal mengunggah foto.",
      });
    } finally {
      setUploadingStaffPhoto(false);
    }
  };

  const handleSaveStaff = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);

    const parsed = staffProfileSchema.safeParse({
      name: staffName,
      roleTitle: staffRole,
      bio: staffBio || null,
      photoUrl: staffPhotoUrl || null,
      sortOrder: Number(staffSortOrder) || 0,
      isActive: staffActive,
    });

    if (!parsed.success) {
      setNotice({
        type: "error",
        message: parsed.error.issues[0]?.message || "Input profil tim tidak valid.",
      });
      return;
    }

    setSavingStaff(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const dbPayload = {
        name: parsed.data.name,
        role_title: parsed.data.roleTitle,
        bio: parsed.data.bio ?? null,
        photo_url: parsed.data.photoUrl ?? null,
        sort_order: parsed.data.sortOrder,
        is_active: parsed.data.isActive,
      };

      if (editingStaffId) {
        const { data, error } = await supabase
          .from("staff_profiles")
          .update(dbPayload)
          .eq("id", editingStaffId)
          .select("*")
          .single();
        if (error) throw error;
        setStaffList((prev) =>
          prev.map((m) =>
            m.id === editingStaffId ? (data as StaffProfile) : m,
          ),
        );
        setNotice({
          type: "success",
          message: `Profil tim "${parsed.data.name}" diperbarui.`,
        });
      } else {
        const { data, error } = await supabase
          .from("staff_profiles")
          .insert(dbPayload)
          .select("*")
          .single();
        if (error) throw error;
        setStaffList((prev) => [...prev, data as StaffProfile]);
        setNotice({
          type: "success",
          message: `Profil tim "${parsed.data.name}" ditambahkan.`,
        });
      }

      resetStaffForm();
    } catch (err) {
      setNotice({ type: "error", message: mapRpcError(err).message });
    } finally {
      setSavingStaff(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[var(--ink)] sm:text-3xl">
            Katalog, Stok & Paket
          </h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            Kelola daftar perawatan, stok produk skincare kasir, template &
            kuota paket multi-sesi pasien, serta profil tim klinik.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void reloadAll()}
          aria-busy={loading}
          disabled={loading}
          className="inline-flex min-h-[44px] items-center gap-2 self-start rounded-[4px] border border-[var(--border-strong)] bg-white px-4 text-sm font-medium text-[var(--ink)] transition-all hover:bg-[var(--surface-alt)] sm:self-auto"
        >
          <RefreshCw
            className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>{loading ? "Memuat..." : "Muat Ulang Data"}</span>
        </button>
      </div>

      {/* Low-stock alert strip */}
      {lowStockAddons.length > 0 && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-[6px] border border-[#D9B675] bg-[#FEF7E6] p-4 text-sm text-[var(--gold-text)] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold">
                {lowStockAddons.length} produk skincare stok menipis atau habis
              </p>
              <p className="text-xs text-[var(--ink)]">
                {lowStockAddons
                  .map((a) => `${a.name} (sisa ${a.stock_qty ?? 0})`)
                  .join(", ")}
              </p>
            </div>
          </div>
          {activeTab !== "addons" && (
            <button
              type="button"
              onClick={() => setActiveTab("addons")}
              className="min-h-[44px] shrink-0 rounded-[4px] border border-[#D9B675] bg-white px-3.5 text-xs font-semibold text-[var(--gold-text)] hover:bg-[#FFFBF0]"
            >
              Lihat Stok Produk
            </button>
          )}
        </div>
      )}

      {/* Feedback notice */}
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

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Bagian katalog klinik"
        className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3"
      >
        {(
          [
            {
              key: "services",
              label: `Perawatan (${services.length})`,
              icon: ClipboardList,
            },
            {
              key: "addons",
              label: `Produk & Stok (${addons.length})`,
              icon: Package,
            },
            {
              key: "packages",
              label: `Paket Multi-Sesi (${templates.length})`,
              icon: Tag,
            },
            {
              key: "staff",
              label: `Tim Dokter/Terapis (${staffList.length})`,
              icon: Users,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-[4px] border px-4 text-sm font-semibold transition-colors ${
                active
                  ? "border-[var(--emerald)] bg-[var(--emerald)] text-white"
                  : "border-[var(--border)] bg-white text-[var(--ink)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-alt)]"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 1: PERAWATAN ==================== */}
      {activeTab === "services" && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Form Column */}
          <div className="space-y-5 lg:col-span-5">
            {/* Categories quick manager */}
            <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                Kategori Perawatan
              </h2>
              <form
                onSubmit={(e) => void handleAddCategory(e)}
                className="mt-3 flex gap-2"
              >
                <label htmlFor="new-cat-name" className="sr-only">
                  Nama kategori baru
                </label>
                <input
                  id="new-cat-name"
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Tambah kategori (mis. Facial)"
                  className="min-h-[44px] flex-1 rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                />
                <button
                  type="submit"
                  aria-busy={savingCategory}
                  disabled={savingCategory}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-[4px] bg-[var(--emerald)] px-3.5 text-sm font-semibold text-white transition-all hover:bg-[var(--emerald-hover)]"
                >
                  {savingCategory ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{savingCategory ? "Menambah..." : "Tambah"}</span>
                </button>
              </form>

              {categories.length === 0 ? (
                <p className="mt-3 text-xs text-[var(--ink-muted)]">
                  Belum ada kategori. Tambahkan kategori agar layanan lebih rapi.
                </p>
              ) : (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {categories.map((cat) => (
                    <li key={cat.id}>
                      <button
                        type="button"
                        onClick={() => void handleToggleCategory(cat)}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] border px-2.5 text-xs font-medium ${
                          cat.is_active
                            ? "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]"
                            : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] line-through"
                        }`}
                        title="Klik untuk aktif/nonaktifkan kategori"
                      >
                        <span>{cat.name}</span>
                        <span>({cat.is_active ? "Aktif" : "Nonaktif"})</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Service CRUD Form */}
            <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                  {editingServiceId
                    ? "Ubah Data Perawatan"
                    : "Tambah Perawatan Baru"}
                </h2>
                {editingServiceId && (
                  <button
                    type="button"
                    onClick={resetServiceForm}
                    className="min-h-[36px] rounded-[4px] px-2 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-alt)]"
                  >
                    Batal Ubah
                  </button>
                )}
              </div>

              <form
                onSubmit={(e) => void handleSaveService(e)}
                className="mt-4 space-y-3.5"
              >
                <div>
                  <label
                    htmlFor="svc-category"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Kategori
                  </label>
                  <select
                    id="svc-category"
                    value={svcCategoryId}
                    onChange={(e) => setSvcCategoryId(e.target.value)}
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  >
                    <option value="">Tanpa kategori</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="svc-name"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Nama Perawatan
                  </label>
                  <input
                    id="svc-name"
                    type="text"
                    required
                    value={svcName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSvcName(val);
                      if (!editingServiceId) {
                        setSvcSlug(slugifyIndonesian(val));
                      }
                    }}
                    placeholder="Contoh: Facial Glowing Muslimah"
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="svc-slug"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Slug URL
                  </label>
                  <input
                    id="svc-slug"
                    type="text"
                    required
                    value={svcSlug}
                    onChange={(e) => setSvcSlug(e.target.value)}
                    placeholder="facial-glowing-muslimah"
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 font-mono text-xs text-[var(--ink)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="svc-duration"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Durasi (menit)
                    </label>
                    <input
                      id="svc-duration"
                      type="number"
                      min={15}
                      max={480}
                      step={15}
                      required
                      value={svcDuration}
                      onChange={(e) => setSvcDuration(e.target.value)}
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="svc-price"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Harga All-In (Rp)
                    </label>
                    <input
                      id="svc-price"
                      type="number"
                      min={0}
                      step={5000}
                      required
                      value={svcPrice}
                      onChange={(e) => setSvcPrice(e.target.value)}
                      placeholder="175000"
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="svc-desc"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Deskripsi Singkat
                  </label>
                  <textarea
                    id="svc-desc"
                    rows={2}
                    value={svcDescription}
                    onChange={(e) => setSvcDescription(e.target.value)}
                    placeholder="Manfaat utama dan tahapan singkat perawatan"
                    className="w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 py-2 text-sm text-[var(--ink)]"
                  />
                </div>

                {/* Image upload + URL */}
                <div className="space-y-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-3">
                  <label
                    htmlFor="svc-image-url"
                    className="block text-xs font-medium text-[var(--ink)]"
                  >
                    Foto Perawatan (maks. 2 MB: JPEG, PNG, WebP)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[var(--emerald)] bg-white px-3 text-xs font-semibold text-[var(--emerald-deep)] hover:bg-[var(--brand-tint)]">
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {uploadingSvcImage
                          ? "Mengunggah..."
                          : "Unggah ke clinic-media"}
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={uploadingSvcImage}
                        onChange={(e) =>
                          void handleServiceImageUpload(e.target.files?.[0])
                        }
                        className="sr-only"
                      />
                    </label>
                    {svcImageUrl && (
                      <button
                        type="button"
                        onClick={() => setSvcImageUrl("")}
                        className="min-h-[44px] rounded-[4px] px-2 text-xs text-[var(--error)] hover:bg-[var(--error-bg)]"
                      >
                        Hapus URL
                      </button>
                    )}
                  </div>
                  <input
                    id="svc-image-url"
                    type="text"
                    value={svcImageUrl}
                    onChange={(e) => setSvcImageUrl(e.target.value)}
                    placeholder="/images/facial.jpg atau URL Supabase Storage"
                    className="min-h-[40px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-xs text-[var(--ink)]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex min-h-[44px] items-center gap-2 rounded-[4px] border border-[var(--border)] px-3 text-xs font-medium text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={svcStartingPrice}
                      onChange={(e) => setSvcStartingPrice(e.target.checked)}
                      className="h-4 w-4 accent-[var(--emerald)]"
                    />
                    <span>Harga &ldquo;Mulai dari&rdquo;</span>
                  </label>
                  <label className="flex min-h-[44px] items-center gap-2 rounded-[4px] border border-[var(--border)] px-3 text-xs font-medium text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={svcFeatured}
                      onChange={(e) => setSvcFeatured(e.target.checked)}
                      className="h-4 w-4 accent-[var(--emerald)]"
                    />
                    <span>Tampil Unggulan</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="flex min-h-[44px] items-center gap-2 rounded-[4px] border border-[var(--border)] px-3 text-xs font-medium text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={svcActive}
                      onChange={(e) => setSvcActive(e.target.checked)}
                      className="h-4 w-4 accent-[var(--emerald)]"
                    />
                    <span>Status Aktif</span>
                  </label>
                  <div>
                    <label
                      htmlFor="svc-sort"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Urutan Tampil
                    </label>
                    <input
                      id="svc-sort"
                      type="number"
                      min={0}
                      value={svcSortOrder}
                      onChange={(e) => setSvcSortOrder(e.target.value)}
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  aria-busy={savingService}
                  disabled={savingService || uploadingSvcImage}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[4px] bg-[var(--emerald)] px-4 text-sm font-semibold text-white transition-all hover:bg-[var(--emerald-hover)]"
                >
                  {savingService && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>
                    {savingService
                      ? "Menyimpan..."
                      : editingServiceId
                        ? "Simpan Perubahan Perawatan"
                        : "Simpan Perawatan Baru"}
                  </span>
                </button>
              </form>
            </section>
          </div>

          {/* Services List Column */}
          <div className="lg:col-span-7">
            <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                Daftar Perawatan ({services.length})
              </h2>

              {services.length === 0 ? (
                <p className="mt-4 rounded-[4px] bg-[var(--surface)] p-6 text-center text-sm text-[var(--ink-muted)]">
                  Belum ada layanan perawatan terdaftar. Tambahkan layanan
                  pertama melalui formulir di sebelah kiri.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-[var(--border)]">
                  {services.map((svc) => (
                    <div
                      key={svc.id}
                      className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[4px] border border-[var(--border)] bg-[var(--surface)]">
                          {canRenderWithNextImage(svc.image_url) ? (
                            <Image
                              src={svc.image_url}
                              alt={svc.name}
                              width={56}
                              height={56}
                              className="h-14 w-14 object-cover"
                            />
                          ) : (
                            <ImagePlus
                              className="h-5 w-5 text-[var(--ink-muted)]"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-[var(--ink)]">
                              {svc.name}
                            </p>
                            {svc.is_featured && (
                              <span className="rounded-[3px] bg-[#FEF7E6] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--gold-text)]">
                                Unggulan
                              </span>
                            )}
                            {!svc.is_active && (
                              <span className="rounded-[3px] bg-[var(--surface-alt)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]">
                                Nonaktif
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                            {svc.category_id
                              ? categoryNameMap.get(svc.category_id) || "Umum"
                              : "Tanpa kategori"}{" "}
                            | {svc.duration_minutes} menit |{" "}
                            <strong className="tabular-nums text-[var(--ink)]">
                              {svc.is_starting_price ? "Mulai dari " : ""}
                              {formatIDR(svc.price)}
                            </strong>
                          </p>
                          {svc.description && (
                            <p className="mt-0.5 line-clamp-2 text-xs text-[var(--ink-muted)]">
                              {svc.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => startEditService(svc)}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Ubah</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleServiceActive(svc)}
                          className="min-h-[44px] rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                        >
                          {svc.is_active ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: PRODUK & STOK ==================== */}
      {activeTab === "addons" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                  {editingAddonId
                    ? "Ubah Produk Skincare"
                    : "Tambah Produk / Add-on"}
                </h2>
                {editingAddonId && (
                  <button
                    type="button"
                    onClick={resetAddonForm}
                    className="min-h-[36px] rounded-[4px] px-2 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-alt)]"
                  >
                    Batal Ubah
                  </button>
                )}
              </div>

              <form
                onSubmit={(e) => void handleSaveAddon(e)}
                className="mt-4 space-y-3.5"
              >
                <div>
                  <label
                    htmlFor="addon-name"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Nama Produk
                  </label>
                  <input
                    id="addon-name"
                    type="text"
                    required
                    value={addonName}
                    onChange={(e) => setAddonName(e.target.value)}
                    placeholder="Contoh: Sunscreen SPF 50+ 30ml"
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="addon-price"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Harga Default (Rp)
                  </label>
                  <input
                    id="addon-price"
                    type="number"
                    min={0}
                    step={5000}
                    required
                    value={addonPrice}
                    onChange={(e) => setAddonPrice(e.target.value)}
                    placeholder="125000"
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="addon-desc"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Keterangan Singkat (opsional)
                  </label>
                  <textarea
                    id="addon-desc"
                    rows={2}
                    value={addonDescription}
                    onChange={(e) => setAddonDescription(e.target.value)}
                    className="w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 py-2 text-sm text-[var(--ink)]"
                  />
                </div>

                <label className="flex min-h-[44px] items-center gap-2.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-medium text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={addonTrackStock}
                    onChange={(e) => setAddonTrackStock(e.target.checked)}
                    className="h-4 w-4 accent-[var(--emerald)]"
                  />
                  <span>Lacak stok otomatis saat struk Lunas / Void</span>
                </label>

                {addonTrackStock && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="addon-stock"
                        className="mb-1 block text-xs font-medium text-[var(--ink)]"
                      >
                        Jumlah Stok Saat Ini
                      </label>
                      <input
                        id="addon-stock"
                        type="number"
                        min={0}
                        required
                        value={addonStockQty}
                        onChange={(e) => setAddonStockQty(e.target.value)}
                        className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="addon-threshold"
                        className="mb-1 block text-xs font-medium text-[var(--ink)]"
                      >
                        Batas Peringatan Menipis
                      </label>
                      <input
                        id="addon-threshold"
                        type="number"
                        min={0}
                        required
                        value={addonLowThreshold}
                        onChange={(e) => setAddonLowThreshold(e.target.value)}
                        className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                      />
                    </div>
                  </div>
                )}

                <label className="flex min-h-[44px] items-center gap-2.5 rounded-[4px] border border-[var(--border)] px-3 text-xs font-medium text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={addonActive}
                    onChange={(e) => setAddonActive(e.target.checked)}
                    className="h-4 w-4 accent-[var(--emerald)]"
                  />
                  <span>Produk Aktif di Kasir</span>
                </label>

                <button
                  type="submit"
                  aria-busy={savingAddon}
                  disabled={savingAddon}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[4px] bg-[var(--emerald)] px-4 text-sm font-semibold text-white transition-all hover:bg-[var(--emerald-hover)]"
                >
                  {savingAddon && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>
                    {savingAddon
                      ? "Menyimpan..."
                      : editingAddonId
                        ? "Simpan Perubahan Produk"
                        : "Simpan Produk Baru"}
                  </span>
                </button>
              </form>
            </section>
          </div>

          <div className="lg:col-span-7">
            <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                Stok Produk Skincare ({addons.length})
              </h2>

              {addons.length === 0 ? (
                <p className="mt-4 rounded-[4px] bg-[var(--surface)] p-6 text-center text-sm text-[var(--ink-muted)]">
                  Belum ada produk skincare kasir. Tambahkan produk di formulir
                  sebelah kiri.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-[var(--border)]">
                  {addons.map((addon) => {
                    const qty = addon.stock_qty ?? 0;
                    const isOut = addon.track_stock && qty <= 0;
                    const isLow =
                      addon.track_stock && qty <= addon.low_stock_threshold;

                    return (
                      <div
                        key={addon.id}
                        className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-[var(--ink)]">
                              {addon.name}
                            </p>
                            {isOut ? (
                              <span className="inline-flex items-center gap-1 rounded-[3px] border border-[#E5B2B2] bg-[var(--error-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--error)]">
                                <AlertCircle
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                Stok Habis
                              </span>
                            ) : isLow ? (
                              <span className="inline-flex items-center gap-1 rounded-[3px] border border-[#D9B675] bg-[#FEF7E6] px-2 py-0.5 text-xs font-semibold text-[var(--gold-text)]">
                                <AlertTriangle
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                Stok Menipis
                              </span>
                            ) : null}
                            {!addon.is_active && (
                              <span className="rounded-[3px] bg-[var(--surface-alt)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                                Nonaktif
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                            Harga:{" "}
                            <strong className="tabular-nums text-[var(--ink)]">
                              {formatIDR(addon.default_price)}
                            </strong>{" "}
                            |{" "}
                            {addon.track_stock
                              ? `Stok: ${qty} (batas peringatan: ${addon.low_stock_threshold})`
                              : "Pelacakan stok nonaktif"}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {addon.track_stock && (
                            <div className="inline-flex items-center rounded-[4px] border border-[var(--border-strong)] bg-white">
                              <button
                                type="button"
                                disabled={busyStockId === addon.id || qty <= 0}
                                onClick={() => void handleAdjustStock(addon, -1)}
                                aria-label={`Kurangi stok ${addon.name}`}
                                className="flex h-11 w-11 items-center justify-center text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                              >
                                <Minus className="h-4 w-4" aria-hidden="true" />
                              </button>
                              <span className="min-w-[44px] px-2 text-center text-sm font-bold tabular-nums text-[var(--ink)]">
                                {qty}
                              </span>
                              <button
                                type="button"
                                disabled={busyStockId === addon.id}
                                onClick={() => void handleAdjustStock(addon, 1)}
                                aria-label={`Tambah 1 stok ${addon.name}`}
                                className="flex h-11 w-11 items-center justify-center text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                              >
                                <Plus className="h-4 w-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={busyStockId === addon.id}
                                onClick={() => void handleAdjustStock(addon, 5)}
                                className="min-h-[44px] border-l border-[var(--border)] px-2.5 text-xs font-semibold text-[var(--emerald-deep)] hover:bg-[var(--brand-tint)]"
                              >
                                +5
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => startEditAddon(addon)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)]"
                          >
                            <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Ubah</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: PAKET MULTI-SESI ==================== */}
      {activeTab === "packages" && (
        <div className="space-y-6">
          {/* Part A: Package Templates */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                  {editingTemplateId
                    ? "Ubah Template Paket"
                    : "Tambah Template Paket Multi-Sesi"}
                </h2>
                {editingTemplateId && (
                  <button
                    type="button"
                    onClick={resetTemplateForm}
                    className="min-h-[36px] rounded-[4px] px-2 text-xs text-[var(--ink-muted)] hover:bg-[var(--surface-alt)]"
                  >
                    Batal Ubah
                  </button>
                )}
              </div>

              <form
                onSubmit={(e) => void handleSaveTemplate(e)}
                className="mt-4 space-y-3"
              >
                <div>
                  <label
                    htmlFor="tpl-name"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Nama Paket
                  </label>
                  <input
                    id="tpl-name"
                    type="text"
                    required
                    value={tplName}
                    onChange={(e) => setTplName(e.target.value)}
                    placeholder="Contoh: Paket 5x Facial Glowing"
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="tpl-service"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Terkait Perawatan (opsional)
                  </label>
                  <select
                    id="tpl-service"
                    value={tplServiceId}
                    onChange={(e) => setTplServiceId(e.target.value)}
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  >
                    <option value="">Berlaku umum / fleksibel</option>
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor="tpl-sessions"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Total Sesi
                    </label>
                    <input
                      id="tpl-sessions"
                      type="number"
                      min={2}
                      max={100}
                      required
                      value={tplSessions}
                      onChange={(e) => setTplSessions(e.target.value)}
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tpl-price"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Harga Paket
                    </label>
                    <input
                      id="tpl-price"
                      type="number"
                      min={0}
                      step={10000}
                      required
                      value={tplPrice}
                      onChange={(e) => setTplPrice(e.target.value)}
                      placeholder="750000"
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tpl-validity"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Masa (hari)
                    </label>
                    <input
                      id="tpl-validity"
                      type="number"
                      min={1}
                      value={tplValidityDays}
                      onChange={(e) => setTplValidityDays(e.target.value)}
                      placeholder="180"
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="tpl-desc"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Catatan Paket (opsional)
                  </label>
                  <input
                    id="tpl-desc"
                    type="text"
                    value={tplDescription}
                    onChange={(e) => setTplDescription(e.target.value)}
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  />
                </div>

                <label className="flex min-h-[44px] items-center gap-2 rounded-[4px] border border-[var(--border)] px-3 text-xs font-medium text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={tplActive}
                    onChange={(e) => setTplActive(e.target.checked)}
                    className="h-4 w-4 accent-[var(--emerald)]"
                  />
                  <span>Template Aktif untuk Pembelian Kasir</span>
                </label>

                <button
                  type="submit"
                  disabled={savingTemplate}
                  className="min-h-[44px] w-full rounded-[4px] bg-[var(--emerald)] px-4 text-sm font-semibold text-white hover:bg-[var(--emerald-hover)]"
                >
                  {savingTemplate
                    ? "Menyimpan..."
                    : editingTemplateId
                      ? "Simpan Perubahan Template"
                      : "Simpan Template Paket"}
                </button>
              </form>
            </section>

            <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5 lg:col-span-7">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                Template Paket Multi-Sesi ({templates.length})
              </h2>

              {templates.length === 0 ? (
                <p className="mt-4 rounded-[4px] bg-[var(--surface)] p-6 text-center text-sm text-[var(--ink-muted)]">
                  Belum ada template paket. Buat paket seperti &ldquo;Paket 5x
                  Facial Glowing&rdquo; agar bisa dijual di kasir.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-[var(--border)]">
                  {templates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-[var(--ink)]">
                            {tpl.name}
                          </p>
                          {!tpl.is_active && (
                            <span className="rounded-[3px] bg-[var(--surface-alt)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                              Nonaktif
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                          <strong className="tabular-nums text-[var(--ink)]">
                            {tpl.total_sessions} sesi
                          </strong>{" "}
                          |{" "}
                          <strong className="tabular-nums text-[var(--emerald-deep)]">
                            {formatIDR(tpl.price)}
                          </strong>
                          {tpl.validity_days
                            ? ` | Berlaku ${tpl.validity_days} hari`
                            : " | Tanpa batas waktu"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => startEditTemplate(tpl)}
                        className="inline-flex min-h-[44px] items-center gap-1 self-start rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] sm:self-auto"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Ubah</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Part B: Patient Packages Lookup & Manual Add */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5 lg:col-span-5">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                Catat Paket Pasien Manual
              </h2>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                Untuk migrasi pasien lama yang sudah punya sisa sesi sebelum
                menggunakan kasir online. Pembelian baru otomatis dibuat saat
                struk Lunas.
              </p>

              <form
                onSubmit={(e) => void handleAddPatientPackage(e)}
                className="mt-4 space-y-3"
              >
                <div>
                  <label
                    htmlFor="pp-name"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Nama Pasien
                  </label>
                  <input
                    id="pp-name"
                    type="text"
                    required
                    value={ppPatientName}
                    onChange={(e) => setPpPatientName(e.target.value)}
                    placeholder="Nama lengkap pasien"
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pp-phone"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Nomor WhatsApp Pasien
                  </label>
                  <input
                    id="pp-phone"
                    type="tel"
                    required
                    value={ppPatientPhone}
                    onChange={(e) => setPpPatientPhone(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pp-tpl"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Pilih dari Template (opsional)
                  </label>
                  <select
                    id="pp-tpl"
                    value={ppTemplateId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setPpTemplateId(id);
                      const found = templates.find((t) => t.id === id);
                      if (found) {
                        setPpPackageName(found.name);
                        setPpTotalSessions(String(found.total_sessions));
                        setPpRemainingSessions(String(found.total_sessions));
                      }
                    }}
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  >
                    <option value="">Isi manual</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.total_sessions} sesi)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pp-pkg-name"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Nama Paket Pasien
                  </label>
                  <input
                    id="pp-pkg-name"
                    type="text"
                    required
                    value={ppPackageName}
                    onChange={(e) => setPpPackageName(e.target.value)}
                    placeholder="Paket 5x Facial Glowing"
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label
                      htmlFor="pp-total"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Total Sesi
                    </label>
                    <input
                      id="pp-total"
                      type="number"
                      min={1}
                      required
                      value={ppTotalSessions}
                      onChange={(e) => setPpTotalSessions(e.target.value)}
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pp-remaining"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Sisa Sesi
                    </label>
                    <input
                      id="pp-remaining"
                      type="number"
                      min={0}
                      required
                      value={ppRemainingSessions}
                      onChange={(e) => setPpRemainingSessions(e.target.value)}
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pp-exp"
                      className="mb-1 block text-xs font-medium text-[var(--ink)]"
                    >
                      Berlaku s.d.
                    </label>
                    <input
                      id="pp-exp"
                      type="date"
                      value={ppExpiresDate}
                      onChange={(e) => setPpExpiresDate(e.target.value)}
                      className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-2 text-xs text-[var(--ink)]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingPatientPkg}
                  className="min-h-[44px] w-full rounded-[4px] bg-[var(--emerald)] px-4 text-sm font-semibold text-white hover:bg-[var(--emerald-hover)]"
                >
                  {savingPatientPkg ? "Menyimpan..." : "Simpan Kuota Paket Pasien"}
                </button>
              </form>
            </section>

            <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5 lg:col-span-7">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                  Kepemilikan Paket Pasien ({filteredPatientPackages.length})
                </h2>

                <div className="relative w-full sm:max-w-xs">
                  <label htmlFor="pp-search" className="sr-only">
                    Cari paket pasien berdasarkan no HP atau nama
                  </label>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    id="pp-search"
                    type="search"
                    value={pkgSearch}
                    onChange={(e) => setPkgSearch(e.target.value)}
                    placeholder="Cari no HP (08...) atau nama..."
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white pl-9 pr-3 text-sm text-[var(--ink)]"
                  />
                </div>
              </div>

              {filteredPatientPackages.length === 0 ? (
                <p className="mt-4 rounded-[4px] bg-[var(--surface)] p-6 text-center text-sm text-[var(--ink-muted)]">
                  {pkgSearch
                    ? "Tidak ada paket pasien yang cocok dengan pencarian."
                    : "Belum ada catatan paket multi-sesi pasien."}
                </p>
              ) : (
                <div className="mt-3 divide-y divide-[var(--border)]">
                  {filteredPatientPackages.map((pp) => {
                    const meta = PATIENT_PACKAGE_STATUS_META[pp.status];
                    return (
                      <div
                        key={pp.id}
                        className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-[var(--ink)]">
                              {pp.patient_name}
                            </p>
                            <span
                              className={`rounded-[3px] px-2 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                            {formatDisplayPhone(pp.patient_phone)} |{" "}
                            <strong className="text-[var(--ink)]">
                              {pp.package_name}
                            </strong>
                          </p>
                          {pp.expires_at && (
                            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                              Berlaku s.d.{" "}
                              {getClinicDateParts(pp.expires_at, timezone).date}
                            </p>
                          )}
                        </div>

                        <div className="rounded-[4px] border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-right">
                          <span className="block text-[11px] text-[var(--ink-muted)]">
                            Sisa Kuota
                          </span>
                          <span className="text-sm font-bold tabular-nums text-[var(--emerald-deep)]">
                            {pp.remaining_sessions} / {pp.total_sessions} sesi
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: TIM DOKTER / TERAPIS ==================== */}
      {activeTab === "staff" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                {editingStaffId
                  ? "Ubah Profil Tim"
                  : "Tambah Dokter / Terapis"}
              </h2>
              {editingStaffId && (
                <button
                  type="button"
                  onClick={resetStaffForm}
                  className="min-h-[36px] rounded-[4px] px-2 text-xs text-[var(--ink-muted)] hover:bg-[var(--surface-alt)]"
                >
                  Batal Ubah
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => void handleSaveStaff(e)}
              className="mt-4 space-y-3.5"
            >
              <div>
                <label
                  htmlFor="staff-name"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Nama Lengkap & Gelar
                </label>
                <input
                  id="staff-name"
                  type="text"
                  required
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Contoh: dr. Nama Dokter Estetika"
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="staff-role"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Jabatan / Spesialisasi
                </label>
                <input
                  id="staff-role"
                  type="text"
                  required
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value)}
                  placeholder="Contoh: Dokter Estetika / Terapis Senior"
                  className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm text-[var(--ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="staff-bio"
                  className="mb-1 block text-xs font-medium text-[var(--ink)]"
                >
                  Bio Singkat (tampil di halaman publik)
                </label>
                <textarea
                  id="staff-bio"
                  rows={3}
                  value={staffBio}
                  onChange={(e) => setStaffBio(e.target.value)}
                  placeholder="Pengalaman singkat atau fokus perawatan"
                  className="w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 py-2 text-sm text-[var(--ink)]"
                />
              </div>

              <div className="space-y-2 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] p-3">
                <label
                  htmlFor="staff-photo-url"
                  className="block text-xs font-medium text-[var(--ink)]"
                >
                  Foto Profil (maks. 2 MB: JPEG, PNG, WebP)
                </label>
                <label className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[var(--emerald)] bg-white px-3 text-xs font-semibold text-[var(--emerald-deep)] hover:bg-[var(--brand-tint)]">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {uploadingStaffPhoto
                      ? "Mengunggah..."
                      : "Unggah Foto ke clinic-media"}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingStaffPhoto}
                    onChange={(e) =>
                      void handleStaffPhotoUpload(e.target.files?.[0])
                    }
                    className="sr-only"
                  />
                </label>
                <input
                  id="staff-photo-url"
                  type="text"
                  value={staffPhotoUrl}
                  onChange={(e) => setStaffPhotoUrl(e.target.value)}
                  placeholder="URL foto opsional"
                  className="min-h-[40px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-xs text-[var(--ink)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="flex min-h-[44px] items-center gap-2 rounded-[4px] border border-[var(--border)] px-3 text-xs font-medium text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={staffActive}
                    onChange={(e) => setStaffActive(e.target.checked)}
                    className="h-4 w-4 accent-[var(--emerald)]"
                  />
                  <span>Tampil di Situs</span>
                </label>
                <div>
                  <label
                    htmlFor="staff-sort"
                    className="mb-1 block text-xs font-medium text-[var(--ink)]"
                  >
                    Urutan
                  </label>
                  <input
                    id="staff-sort"
                    type="number"
                    min={0}
                    value={staffSortOrder}
                    onChange={(e) => setStaffSortOrder(e.target.value)}
                    className="min-h-[44px] w-full rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-sm tabular-nums text-[var(--ink)]"
                  />
                </div>
              </div>

              <button
                type="submit"
                aria-busy={savingStaff}
                disabled={savingStaff || uploadingStaffPhoto}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[4px] bg-[var(--emerald)] px-4 text-sm font-semibold text-white transition-all hover:bg-[var(--emerald-hover)]"
              >
                {savingStaff && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                <span>
                  {savingStaff
                    ? "Menyimpan..."
                    : editingStaffId
                      ? "Simpan Perubahan Profil"
                      : "Simpan Profil Tim"}
                </span>
              </button>
            </form>
          </section>

          <section className="rounded-[6px] border border-[var(--border)] bg-white p-4 sm:p-5 lg:col-span-7">
            <h2 className="font-display text-base font-semibold text-[var(--ink)]">
              Daftar Tim Klinik ({staffList.length})
            </h2>

            {staffList.length === 0 ? (
              <p className="mt-4 rounded-[4px] bg-[var(--surface)] p-6 text-center text-sm text-[var(--ink-muted)]">
                Belum ada profil dokter atau terapis yang ditambahkan.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[var(--border)]">
                {staffList.map((member) => (
                  <div
                    key={member.id}
                    className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface-alt)] text-sm font-semibold text-[var(--emerald-deep)]">
                        {canRenderWithNextImage(member.photo_url) ? (
                          <Image
                            src={member.photo_url}
                            alt={member.name}
                            width={48}
                            height={48}
                            className="h-12 w-12 object-cover"
                          />
                        ) : (
                          <span>
                            {member.name
                              .split(" ")
                              .slice(0, 2)
                              .map((w) => w[0]?.toUpperCase() ?? "")
                              .join("")}
                          </span>
                        )}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-[var(--ink)]">
                            {member.name}
                          </p>
                          {!member.is_active && (
                            <span className="rounded-[3px] bg-[var(--surface-alt)] px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                              Disembunyikan
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-[var(--emerald-deep)]">
                          {member.role_title}
                        </p>
                        {member.bio && (
                          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                            {member.bio}
                          </p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => startEditStaff(member)}
                      className="inline-flex min-h-[44px] items-center gap-1 self-start rounded-[4px] border border-[var(--border-strong)] bg-white px-3 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-alt)] sm:self-auto"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ubah</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
