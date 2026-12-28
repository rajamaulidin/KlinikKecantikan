-- ============================================================================
-- Klinik Kecantikan White-Label v1: Schema, Constraints, Indexes, RLS, Realtime
-- Scope: Single-location v1, single Admin role, all-in Rupiah pricing
-- Explicitly excluded: komisi dokter/terapis, multi-branch, PPN/tax, EMR/RME
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Enum Types
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'booking_status') THEN
    CREATE TYPE public.booking_status AS ENUM (
      'pending',
      'confirmed',
      'completed',
      'cancelled'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_status') THEN
    CREATE TYPE public.payment_status AS ENUM (
      'unpaid',
      'paid',
      'void'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_method') THEN
    CREATE TYPE public.payment_method AS ENUM (
      'tunai',
      'qris',
      'transfer'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'discount_type') THEN
    CREATE TYPE public.discount_type AS ENUM (
      'none',
      'amount',
      'percent'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'invoice_item_source_type') THEN
    CREATE TYPE public.invoice_item_source_type AS ENUM (
      'service',
      'addon',
      'package_purchase',
      'package_redemption',
      'custom'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'patient_package_status') THEN
    CREATE TYPE public.patient_package_status AS ENUM (
      'active',
      'completed',
      'expired',
      'void'
    );
  END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- 2. Shared Timestamp Trigger Helper
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. Core Tables (Spec 6.5 & Task 4)
-- ----------------------------------------------------------------------------

-- 3.1 Clinic operational settings (singleton row for single-location v1)
CREATE TABLE IF NOT EXISTS public.clinic_settings (
  id uuid PRIMARY KEY DEFAULT '00000000-0000-4000-8000-000000000001'::uuid
    CHECK (id = '00000000-0000-4000-8000-000000000001'::uuid),
  timezone text NOT NULL DEFAULT 'Asia/Jakarta'
    CHECK (timezone IN ('Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura')),
  weekly_hours jsonb NOT NULL DEFAULT '{
    "mon": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": null, "break_end": null},
    "tue": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": null, "break_end": null},
    "wed": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": null, "break_end": null},
    "thu": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": null, "break_end": null},
    "fri": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": "12:00", "break_end": "13:30"},
    "sat": {"is_open": true, "open_time": "09:30", "close_time": "18:00", "break_start": null, "break_end": null},
    "sun": {"is_open": true, "open_time": "09:30", "close_time": "17:00", "break_start": null, "break_end": null}
  }'::jsonb,
  slot_interval_minutes integer NOT NULL DEFAULT 30
    CHECK (slot_interval_minutes BETWEEN 15 AND 240),
  default_slot_capacity integer NOT NULL DEFAULT 2
    CHECK (default_slot_capacity >= 1),
  min_lead_time_minutes integer NOT NULL DEFAULT 60
    CHECK (min_lead_time_minutes >= 0),
  max_advance_days integer NOT NULL DEFAULT 30
    CHECK (max_advance_days BETWEEN 1 AND 365),
  promo_banner_enabled boolean NOT NULL DEFAULT false,
  promo_banner_text text,
  default_receipt_width smallint NOT NULL DEFAULT 58
    CHECK (default_receipt_width IN (58, 80)),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.2 Special closed dates / holidays
CREATE TABLE IF NOT EXISTS public.closed_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  closed_date date NOT NULL UNIQUE,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3.3 Service categories
CREATE TABLE IF NOT EXISTS public.service_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.4 Treatment services catalog
CREATE TABLE IF NOT EXISTS public.services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid REFERENCES public.service_categories(id) ON DELETE SET NULL,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 15 AND 480),
  price integer NOT NULL CHECK (price >= 0),
  is_starting_price boolean NOT NULL DEFAULT false,
  image_url text,
  is_featured boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.5 Cashier add-on skincare products with simple stock tracking
CREATE TABLE IF NOT EXISTS public.addon_products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  default_price integer NOT NULL CHECK (default_price >= 0),
  track_stock boolean NOT NULL DEFAULT true,
  stock_qty integer CHECK (stock_qty IS NULL OR stock_qty >= 0),
  low_stock_threshold integer NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT addon_products_tracked_stock_nonneg
    CHECK (NOT track_stock OR (stock_qty IS NOT NULL AND stock_qty >= 0))
);

-- 3.6 Multi-session treatment package templates
CREATE TABLE IF NOT EXISTS public.package_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  total_sessions integer NOT NULL CHECK (total_sessions >= 1),
  price integer NOT NULL CHECK (price >= 0),
  validity_days integer CHECK (validity_days IS NULL OR validity_days >= 1),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.7 Public clinic doctor / therapist profiles
CREATE TABLE IF NOT EXISTS public.staff_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  role_title text NOT NULL,
  bio text,
  photo_url text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.8 Online bookings (duration-locked multi-slot reservations)
CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_code text NOT NULL UNIQUE,
  booking_date date NOT NULL,
  slot_time text NOT NULL CHECK (slot_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  total_duration_minutes integer NOT NULL CHECK (total_duration_minutes >= 1),
  slot_span integer NOT NULL DEFAULT 1 CHECK (slot_span >= 1),
  end_time text NOT NULL CHECK (end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND end_time > slot_time),
  status public.booking_status NOT NULL DEFAULT 'pending',
  patient_name text NOT NULL CHECK (char_length(trim(patient_name)) >= 2),
  patient_phone text NOT NULL CHECK (patient_phone ~ '^62[0-9]{8,13}$'),
  notes text,
  visit_type text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.9 Snapshot of services chosen at booking time
CREATE TABLE IF NOT EXISTS public.booking_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  service_name text NOT NULL,
  unit_price integer NOT NULL CHECK (unit_price >= 0),
  duration_minutes integer NOT NULL CHECK (duration_minutes >= 1),
  qty integer NOT NULL DEFAULT 1 CHECK (qty >= 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3.10 Flexible cashier invoices / thermal receipts (all-in prices, invoice-level discount only)
CREATE TABLE IF NOT EXISTS public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number text NOT NULL UNIQUE,
  booking_id uuid UNIQUE REFERENCES public.bookings(id) ON DELETE SET NULL,
  patient_name text NOT NULL,
  patient_phone text NOT NULL CHECK (patient_phone ~ '^62[0-9]{8,13}$'),
  discount_type public.discount_type NOT NULL DEFAULT 'none',
  discount_value numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  subtotal integer NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_amount integer NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  total_amount integer NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  payment_method public.payment_method,
  cash_received integer CHECK (cash_received IS NULL OR cash_received >= 0),
  change_amount integer CHECK (change_amount IS NULL OR change_amount >= 0),
  payment_status public.payment_status NOT NULL DEFAULT 'unpaid',
  paid_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invoices_discount_percent_bound
    CHECK (discount_type <> 'percent' OR discount_value <= 100),
  CONSTRAINT invoices_paid_requires_paid_at
    CHECK (payment_status <> 'paid' OR paid_at IS NOT NULL),
  CONSTRAINT invoices_paid_requires_payment_method
    CHECK (payment_status <> 'paid' OR payment_method IS NOT NULL)
);

-- 3.11 Flexible invoice line items
CREATE TABLE IF NOT EXISTS public.invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  source_type public.invoice_item_source_type NOT NULL,
  source_id uuid,
  item_name text NOT NULL,
  unit_price integer NOT NULL CHECK (unit_price >= 0),
  qty integer NOT NULL DEFAULT 1 CHECK (qty >= 1),
  line_total integer NOT NULL CHECK (line_total >= 0),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3.12 Patient owned multi-session packages (keyed by normalized Indonesian phone 62...)
CREATE TABLE IF NOT EXISTS public.patient_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_phone text NOT NULL CHECK (patient_phone ~ '^62[0-9]{8,13}$'),
  patient_name text NOT NULL,
  package_template_id uuid REFERENCES public.package_templates(id) ON DELETE SET NULL,
  package_name text NOT NULL,
  service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
  total_sessions integer NOT NULL CHECK (total_sessions >= 1),
  remaining_sessions integer NOT NULL CHECK (remaining_sessions >= 0),
  expires_at timestamptz,
  purchased_invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL,
  purchased_invoice_item_id uuid REFERENCES public.invoice_items(id) ON DELETE SET NULL,
  status public.patient_package_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patient_packages_remaining_lte_total
    CHECK (remaining_sessions <= total_sessions)
);

-- 3.13 Audit ledger for package session redemptions and reversals
CREATE TABLE IF NOT EXISTS public.package_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_package_id uuid NOT NULL REFERENCES public.patient_packages(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
  invoice_item_id uuid REFERENCES public.invoice_items(id) ON DELETE SET NULL,
  sessions_delta integer NOT NULL CHECK (sessions_delta <> 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 4. Updated-At Triggers
-- ----------------------------------------------------------------------------

DROP TRIGGER IF EXISTS trg_clinic_settings_updated_at ON public.clinic_settings;
CREATE TRIGGER trg_clinic_settings_updated_at
  BEFORE UPDATE ON public.clinic_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_service_categories_updated_at ON public.service_categories;
CREATE TRIGGER trg_service_categories_updated_at
  BEFORE UPDATE ON public.service_categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_services_updated_at ON public.services;
CREATE TRIGGER trg_services_updated_at
  BEFORE UPDATE ON public.services
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_addon_products_updated_at ON public.addon_products;
CREATE TRIGGER trg_addon_products_updated_at
  BEFORE UPDATE ON public.addon_products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_package_templates_updated_at ON public.package_templates;
CREATE TRIGGER trg_package_templates_updated_at
  BEFORE UPDATE ON public.package_templates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_staff_profiles_updated_at ON public.staff_profiles;
CREATE TRIGGER trg_staff_profiles_updated_at
  BEFORE UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_bookings_updated_at ON public.bookings;
CREATE TRIGGER trg_bookings_updated_at
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_invoices_updated_at ON public.invoices;
CREATE TRIGGER trg_invoices_updated_at
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_patient_packages_updated_at ON public.patient_packages;
CREATE TRIGGER trg_patient_packages_updated_at
  BEFORE UPDATE ON public.patient_packages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Indexes for Scheduling, Reporting, and Package Lookups
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_bookings_date_slot_end_status
  ON public.bookings (booking_date, slot_time, end_time, status);

CREATE INDEX IF NOT EXISTS idx_bookings_status_date
  ON public.bookings (status, booking_date);

CREATE INDEX IF NOT EXISTS idx_bookings_patient_phone
  ON public.bookings (patient_phone);

CREATE INDEX IF NOT EXISTS idx_booking_items_booking_id
  ON public.booking_items (booking_id);

CREATE INDEX IF NOT EXISTS idx_invoices_payment_status_paid_at
  ON public.invoices (payment_status, paid_at);

CREATE INDEX IF NOT EXISTS idx_invoices_patient_phone
  ON public.invoices (patient_phone);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id
  ON public.invoice_items (invoice_id);

CREATE INDEX IF NOT EXISTS idx_patient_packages_phone_status
  ON public.patient_packages (patient_phone, status);

CREATE INDEX IF NOT EXISTS idx_patient_packages_purchased_invoice
  ON public.patient_packages (purchased_invoice_id);

CREATE INDEX IF NOT EXISTS idx_package_redemptions_pkg_invoice
  ON public.package_redemptions (patient_package_id, invoice_id);

CREATE INDEX IF NOT EXISTS idx_services_category_active
  ON public.services (category_id, is_active, sort_order);

-- ----------------------------------------------------------------------------
-- 6. Row Level Security (RLS) & Strict Role Grants
-- ----------------------------------------------------------------------------

ALTER TABLE public.clinic_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.closed_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addon_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.package_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.package_redemptions ENABLE ROW LEVEL SECURITY;

-- Defense-in-depth privilege restriction for anon on sensitive/internal tables
REVOKE ALL ON public.addon_products FROM anon;
REVOKE ALL ON public.package_templates FROM anon;
REVOKE ALL ON public.bookings FROM anon;
REVOKE ALL ON public.booking_items FROM anon;
REVOKE ALL ON public.invoices FROM anon;
REVOKE ALL ON public.invoice_items FROM anon;
REVOKE ALL ON public.patient_packages FROM anon;
REVOKE ALL ON public.package_redemptions FROM anon;

REVOKE INSERT, UPDATE, DELETE ON public.clinic_settings FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.closed_dates FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.service_categories FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.services FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.staff_profiles FROM anon;

GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT ON public.clinic_settings TO anon;
GRANT SELECT ON public.closed_dates TO anon;
GRANT SELECT ON public.service_categories TO anon;
GRANT SELECT ON public.services TO anon;
GRANT SELECT ON public.staff_profiles TO anon;

-- Explicit table privileges for authenticated admin (required when Supabase auto-grant is disabled)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.clinic_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.closed_dates TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.service_categories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.services TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.addon_products TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.package_templates TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bookings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.booking_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.invoices TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.invoice_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.patient_packages TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.package_redemptions TO authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- Public (anon) read-only policies strictly scoped to active public catalog/settings
DROP POLICY IF EXISTS clinic_settings_anon_select ON public.clinic_settings;
CREATE POLICY clinic_settings_anon_select
  ON public.clinic_settings
  FOR SELECT
  TO anon
  USING (true);

DROP POLICY IF EXISTS closed_dates_anon_select ON public.closed_dates;
CREATE POLICY closed_dates_anon_select
  ON public.closed_dates
  FOR SELECT
  TO anon
  USING (true);

DROP POLICY IF EXISTS service_categories_anon_select ON public.service_categories;
CREATE POLICY service_categories_anon_select
  ON public.service_categories
  FOR SELECT
  TO anon
  USING (is_active = true);

DROP POLICY IF EXISTS services_anon_select ON public.services;
CREATE POLICY services_anon_select
  ON public.services
  FOR SELECT
  TO anon
  USING (is_active = true);

DROP POLICY IF EXISTS staff_profiles_anon_select ON public.staff_profiles;
CREATE POLICY staff_profiles_anon_select
  ON public.staff_profiles
  FOR SELECT
  TO anon
  USING (is_active = true);

-- Authenticated admin full access policies (single Admin role in v1)
DROP POLICY IF EXISTS clinic_settings_admin_all ON public.clinic_settings;
CREATE POLICY clinic_settings_admin_all
  ON public.clinic_settings
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS closed_dates_admin_all ON public.closed_dates;
CREATE POLICY closed_dates_admin_all
  ON public.closed_dates
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS service_categories_admin_all ON public.service_categories;
CREATE POLICY service_categories_admin_all
  ON public.service_categories
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS services_admin_all ON public.services;
CREATE POLICY services_admin_all
  ON public.services
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS addon_products_admin_all ON public.addon_products;
CREATE POLICY addon_products_admin_all
  ON public.addon_products
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS package_templates_admin_all ON public.package_templates;
CREATE POLICY package_templates_admin_all
  ON public.package_templates
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS staff_profiles_admin_all ON public.staff_profiles;
CREATE POLICY staff_profiles_admin_all
  ON public.staff_profiles
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS bookings_admin_all ON public.bookings;
CREATE POLICY bookings_admin_all
  ON public.bookings
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS booking_items_admin_all ON public.booking_items;
CREATE POLICY booking_items_admin_all
  ON public.booking_items
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS invoices_admin_all ON public.invoices;
CREATE POLICY invoices_admin_all
  ON public.invoices
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS invoice_items_admin_all ON public.invoice_items;
CREATE POLICY invoice_items_admin_all
  ON public.invoice_items
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS patient_packages_admin_all ON public.patient_packages;
CREATE POLICY patient_packages_admin_all
  ON public.patient_packages
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS package_redemptions_admin_all ON public.package_redemptions;
CREATE POLICY package_redemptions_admin_all
  ON public.package_redemptions
  FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

-- ----------------------------------------------------------------------------
-- 7. Supabase Realtime Publication for Real-Time Admin Booking Inbox
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'bookings'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.bookings;
    END IF;
  END IF;
END
$$;
