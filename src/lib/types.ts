import type { ClinicTimezone } from "@/config/clinic";

export type { ClinicTimezone };

export type DayOfWeekKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export type ReceiptWidth = 58 | 80;

export type BookingStatus = "pending" | "confirmed" | "completed" | "cancelled";

export type VisitType = "first_visit" | "returning";

export type DiscountType = "none" | "amount" | "percent";

export type PaymentMethod = "tunai" | "qris" | "transfer";

export type PaymentStatus = "unpaid" | "paid" | "void";

export type InvoiceItemSourceType =
  | "service"
  | "addon"
  | "package_purchase"
  | "package_redemption"
  | "custom";

export type PatientPackageStatus = "active" | "completed" | "expired" | "void";

export interface DaySchedule {
  is_open: boolean;
  open_time: string | null;
  close_time: string | null;
  break_start?: string | null;
  break_end?: string | null;
}

export type WeeklyHours = Record<DayOfWeekKey, DaySchedule> &
  Record<string, DaySchedule>;

export interface ClinicSettings {
  id: string;
  timezone: ClinicTimezone;
  weekly_hours: WeeklyHours;
  slot_interval_minutes: number;
  default_slot_capacity: number;
  min_lead_time_minutes: number;
  max_advance_days: number;
  promo_banner_enabled: boolean;
  promo_banner_text: string | null;
  default_receipt_width: ReceiptWidth;
  created_at: string;
  updated_at: string;
}

export interface ClosedDate {
  id: string;
  closed_date: string;
  reason: string | null;
  created_at: string;
}

export interface ServiceCategory {
  id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Service {
  id: string;
  category_id: string | null;
  name: string;
  slug: string;
  description: string | null;
  duration_minutes: number;
  price: number;
  is_starting_price: boolean;
  image_url: string | null;
  is_featured: boolean;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface AddonProduct {
  id: string;
  name: string;
  description: string | null;
  default_price: number;
  track_stock: boolean;
  stock_qty: number | null;
  low_stock_threshold: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PackageTemplate {
  id: string;
  name: string;
  description: string | null;
  service_id: string | null;
  total_sessions: number;
  price: number;
  validity_days: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PatientPackage {
  id: string;
  patient_phone: string;
  patient_name: string;
  package_template_id: string | null;
  package_name: string;
  service_id: string | null;
  total_sessions: number;
  remaining_sessions: number;
  expires_at: string | null;
  purchased_invoice_id: string | null;
  purchased_invoice_item_id: string | null;
  status: PatientPackageStatus;
  created_at: string;
  updated_at: string;
}

export interface PackageRedemption {
  id: string;
  patient_package_id: string;
  invoice_id: string;
  invoice_item_id: string | null;
  sessions_delta: number;
  created_at: string;
}

export interface StaffProfile {
  id: string;
  name: string;
  role_title: string;
  bio: string | null;
  photo_url: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Booking {
  id: string;
  booking_code: string;
  booking_date: string;
  slot_time: string;
  total_duration_minutes: number;
  slot_span: number;
  end_time: string;
  status: BookingStatus;
  patient_name: string;
  patient_phone: string;
  notes: string | null;
  visit_type: VisitType | string | null;
  created_at: string;
  updated_at: string;
}

export interface BookingItem {
  id: string;
  booking_id: string;
  service_id: string | null;
  service_name: string;
  unit_price: number;
  duration_minutes: number;
  qty: number;
  created_at: string;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  booking_id: string | null;
  patient_name: string;
  patient_phone: string;
  discount_type: DiscountType;
  discount_value: number;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  payment_method: PaymentMethod | null;
  cash_received: number | null;
  change_amount: number | null;
  payment_status: PaymentStatus;
  paid_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  source_type: InvoiceItemSourceType;
  source_id: string | null;
  item_name: string;
  unit_price: number;
  qty: number;
  line_total: number;
  sort_order: number;
  created_at: string;
}

export interface BookingWithItems extends Booking {
  booking_items: BookingItem[];
}

export interface InvoiceWithItems extends Invoice {
  invoice_items: InvoiceItem[];
}

/* RPC input & output contracts matching supabase/migrations/0002_rpc_functions.sql */

export interface AvailableSlot {
  slot_time: string;
  end_time: string;
  remaining_capacity: number;
}

export interface CreateBookingRpcItem {
  service_id: string;
  qty: number;
}

export interface CreateBookingRpcParams {
  p_date: string;
  p_slot_time: string;
  p_patient_name: string;
  p_patient_phone: string;
  p_notes?: string | null;
  p_visit_type?: string | null;
  p_items: CreateBookingRpcItem[];
}

export interface CreateBookingRpcResult {
  booking_id: string;
  booking_code: string;
  end_time: string;
  slot_span: number;
  total_duration_minutes: number;
}

export interface RescheduleBookingRpcParams {
  p_booking_id: string;
  p_new_date: string;
  p_new_slot_time: string;
}

export interface RescheduleBookingRpcResult {
  booking_id: string;
  booking_code: string;
  booking_date: string;
  slot_time: string;
  end_time: string;
  slot_span: number;
}

export interface CancelBookingSafeRpcParams {
  p_booking_id: string;
}

export interface CancelBookingSafeRpcResult {
  booking_id: string;
  booking_code: string;
  status: "cancelled";
}

export interface EnsureInvoiceRpcParams {
  p_booking_id: string;
}

export interface EnsureInvoiceRpcResult {
  invoice_id: string;
  invoice_number: string;
  payment_status: PaymentStatus;
  created: boolean;
}

export interface SaveInvoiceRpcItem {
  source_type: InvoiceItemSourceType;
  source_id?: string | null;
  item_name: string;
  unit_price: number;
  qty: number;
}

export interface SaveInvoiceRpcParams {
  p_invoice_id: string;
  p_items: SaveInvoiceRpcItem[];
  p_discount_type: DiscountType;
  p_discount_value: number;
  p_payment_method: PaymentMethod | null;
  p_cash_received: number | null;
  p_notes: string | null;
  p_target_status: PaymentStatus;
  p_paid_at_override?: string | null;
}

export interface SaveInvoiceRpcResult {
  invoice_id: string;
  invoice_number: string;
  payment_status: PaymentStatus;
  subtotal: number;
  discount_amount: number;
  total_amount: number;
  payment_method: PaymentMethod | null;
  cash_received: number | null;
  change_amount: number | null;
  paid_at: string | null;
}

export interface CheckScheduleConflictsRpcParams {
  p_closed_date?: string | null;
  p_weekly_hours?: Partial<WeeklyHours> | null;
  p_capacity?: number | null;
}

export interface ScheduleConflictBooking {
  booking_id: string;
  booking_code: string;
  booking_date: string;
  slot_time: string;
  end_time: string;
  patient_name: string;
  patient_phone: string;
  status: BookingStatus;
  conflict_reason: string;
}
