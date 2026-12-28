-- ============================================================================
-- Klinik Kecantikan White-Label v1: Atomic PostgreSQL RPC Functions
-- All 7 RPCs run SECURITY DEFINER with fixed search_path = public and
-- explicit REVOKE ALL FROM PUBLIC before narrow role grants.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Internal Pure Helpers (not granted to PUBLIC or anon)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public._normalize_phone_id(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_digits text;
BEGIN
  v_digits := regexp_replace(coalesce(p_raw, ''), '[^0-9]', '', 'g');

  IF v_digits = '' THEN
    RAISE EXCEPTION 'INVALID_PHONE: Nomor WhatsApp wajib diisi.' USING ERRCODE = '22023';
  END IF;

  IF left(v_digits, 1) = '0' THEN
    v_digits := '62' || substr(v_digits, 2);
  ELSIF left(v_digits, 1) = '8' THEN
    v_digits := '62' || v_digits;
  END IF;

  IF v_digits !~ '^62[0-9]{8,13}$' THEN
    RAISE EXCEPTION 'INVALID_PHONE: Format nomor WhatsApp Indonesia tidak valid.' USING ERRCODE = '22023';
  END IF;

  RETURN v_digits;
END;
$$;

REVOKE ALL ON FUNCTION public._normalize_phone_id(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public._time_to_minutes(p_hhmm text)
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_clean text;
BEGIN
  v_clean := trim(coalesce(p_hhmm, ''));
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;

  IF v_clean !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' THEN
    RETURN NULL;
  END IF;

  RETURN split_part(v_clean, ':', 1)::int * 60 + split_part(v_clean, ':', 2)::int;
END;
$$;

REVOKE ALL ON FUNCTION public._time_to_minutes(text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public._minutes_to_hhmm(p_minutes integer)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
BEGIN
  IF p_minutes IS NULL OR p_minutes < 0 OR p_minutes >= 1440 THEN
    RETURN NULL;
  END IF;
  RETURN lpad((p_minutes / 60)::text, 2, '0') || ':' || lpad((p_minutes % 60)::text, 2, '0');
END;
$$;

REVOKE ALL ON FUNCTION public._minutes_to_hhmm(integer) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public._get_day_hours(p_weekly_hours jsonb, p_date date)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_dow integer;
  v_short text;
  v_long text;
BEGIN
  IF p_weekly_hours IS NULL OR p_date IS NULL THEN
    RETURN NULL;
  END IF;

  v_dow := EXTRACT(DOW FROM p_date)::int;
  v_short := CASE v_dow
    WHEN 0 THEN 'sun'
    WHEN 1 THEN 'mon'
    WHEN 2 THEN 'tue'
    WHEN 3 THEN 'wed'
    WHEN 4 THEN 'thu'
    WHEN 5 THEN 'fri'
    WHEN 6 THEN 'sat'
  END;
  v_long := CASE v_dow
    WHEN 0 THEN 'sunday'
    WHEN 1 THEN 'monday'
    WHEN 2 THEN 'tuesday'
    WHEN 3 THEN 'wednesday'
    WHEN 4 THEN 'thursday'
    WHEN 5 THEN 'friday'
    WHEN 6 THEN 'saturday'
  END;

  RETURN COALESCE(
    p_weekly_hours -> v_short,
    p_weekly_hours -> v_long,
    p_weekly_hours -> (v_dow::text)
  );
END;
$$;

REVOKE ALL ON FUNCTION public._get_day_hours(jsonb, date) FROM PUBLIC;

-- Shared internal slot generator & capacity calculator used by both
-- get_available_slots, create_booking_atomic, and reschedule_booking_atomic.
CREATE OR REPLACE FUNCTION public._compute_slot_availability(
  p_date date,
  p_duration_minutes integer,
  p_exclude_booking_id uuid DEFAULT NULL
)
RETURNS TABLE(
  slot_time text,
  end_time text,
  remaining_capacity integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.clinic_settings%ROWTYPE;
  v_now_local timestamp;
  v_today_local date;
  v_earliest_start_local timestamp;
  v_day jsonb;
  v_is_open boolean;
  v_open_min integer;
  v_close_min integer;
  v_break_start_min integer;
  v_break_end_min integer;
  v_has_break boolean;
  v_interval integer;
  v_slot_span integer;
  v_span_minutes integer;
  v_cursor integer;
  v_candidate_end integer;
  v_candidate_ts timestamp;
  v_sub_idx integer;
  v_sub_start integer;
  v_sub_end integer;
  v_used integer;
  v_min_remaining integer;
BEGIN
  IF p_date IS NULL OR p_duration_minutes IS NULL OR p_duration_minutes < 1 THEN
    RETURN;
  END IF;

  SELECT * INTO v_settings
  FROM public.clinic_settings
  ORDER BY id ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_now_local := now() AT TIME ZONE v_settings.timezone;
  v_today_local := v_now_local::date;
  v_earliest_start_local := v_now_local + make_interval(mins => v_settings.min_lead_time_minutes);

  IF p_date < v_today_local OR p_date > (v_today_local + v_settings.max_advance_days) THEN
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.closed_dates cd WHERE cd.closed_date = p_date) THEN
    RETURN;
  END IF;

  v_day := public._get_day_hours(v_settings.weekly_hours, p_date);
  IF v_day IS NULL THEN
    RETURN;
  END IF;

  v_is_open := COALESCE(
    (v_day ->> 'is_open')::boolean,
    NOT COALESCE((v_day ->> 'closed')::boolean, false),
    false
  );
  IF NOT v_is_open THEN
    RETURN;
  END IF;

  v_open_min := public._time_to_minutes(COALESCE(v_day ->> 'open_time', v_day ->> 'open'));
  v_close_min := public._time_to_minutes(COALESCE(v_day ->> 'close_time', v_day ->> 'close'));
  IF v_open_min IS NULL OR v_close_min IS NULL OR v_close_min <= v_open_min THEN
    RETURN;
  END IF;

  v_break_start_min := public._time_to_minutes(v_day ->> 'break_start');
  v_break_end_min := public._time_to_minutes(v_day ->> 'break_end');
  v_has_break := (v_break_start_min IS NOT NULL AND v_break_end_min IS NOT NULL AND v_break_end_min > v_break_start_min);

  v_interval := v_settings.slot_interval_minutes;
  v_slot_span := GREATEST(1, CEIL(p_duration_minutes::numeric / v_interval::numeric)::int);
  v_span_minutes := v_slot_span * v_interval;

  v_cursor := v_open_min;
  WHILE (v_cursor + v_span_minutes) <= v_close_min LOOP
    -- If cursor starts inside break window, advance cleanly to break end
    IF v_has_break AND v_cursor >= v_break_start_min AND v_cursor < v_break_end_min THEN
      v_cursor := v_break_end_min;
      CONTINUE;
    END IF;

    v_candidate_end := v_cursor + v_span_minutes;

    -- Skip slots whose multi-slot span crosses into the break window
    IF v_has_break AND v_cursor < v_break_end_min AND v_candidate_end > v_break_start_min THEN
      v_cursor := v_break_end_min;
      CONTINUE;
    END IF;

    v_candidate_ts := p_date::timestamp + make_interval(mins => v_cursor);
    IF v_candidate_ts >= v_earliest_start_local THEN
      v_min_remaining := v_settings.default_slot_capacity;

      FOR v_sub_idx IN 0..(v_slot_span - 1) LOOP
        v_sub_start := v_cursor + (v_sub_idx * v_interval);
        v_sub_end := v_sub_start + v_interval;

        SELECT COUNT(*)::int INTO v_used
        FROM public.bookings b
        WHERE b.booking_date = p_date
          AND b.status IN ('pending', 'confirmed')
          AND (p_exclude_booking_id IS NULL OR b.id <> p_exclude_booking_id)
          AND public._time_to_minutes(b.slot_time) < v_sub_end
          AND public._time_to_minutes(b.end_time) > v_sub_start;

        v_min_remaining := LEAST(v_min_remaining, v_settings.default_slot_capacity - v_used);
      END LOOP;

      slot_time := public._minutes_to_hhmm(v_cursor);
      end_time := public._minutes_to_hhmm(v_candidate_end);
      remaining_capacity := GREATEST(0, v_min_remaining);
      RETURN NEXT;
    END IF;

    v_cursor := v_cursor + v_interval;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public._compute_slot_availability(date, integer, uuid) FROM PUBLIC;

-- ----------------------------------------------------------------------------
-- RPC 1: get_available_slots (anon, authenticated)
-- Returns only aggregated (slot_time, end_time, remaining_capacity) without
-- exposing any bookings rows or patient PII.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_available_slots(
  p_date date,
  p_duration_minutes integer
)
RETURNS TABLE(
  slot_time text,
  end_time text,
  remaining_capacity integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  SELECT s.slot_time, s.end_time, s.remaining_capacity
  FROM public._compute_slot_availability(p_date, p_duration_minutes, NULL) AS s;
END;
$$;

REVOKE ALL ON FUNCTION public.get_available_slots(date, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_available_slots(date, integer) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- RPC 2: create_booking_atomic (anon, authenticated)
-- Serializes concurrent bookings on p_date via pg_advisory_xact_lock, resolves
-- authoritative service prices/durations on server, validates contiguous slots,
-- and raises DATE_CLOSED / INVALID_SLOT / SLOT_FULL cleanly.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_booking_atomic(
  p_date date,
  p_slot_time text,
  p_patient_name text,
  p_patient_phone text,
  p_notes text DEFAULT NULL,
  p_visit_type text DEFAULT NULL,
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.clinic_settings%ROWTYPE;
  v_now_local timestamp;
  v_today_local date;
  v_day jsonb;
  v_is_open boolean;
  v_slot_min integer;
  v_slot_hhmm text;
  v_phone text;
  v_clean_name text;
  v_item jsonb;
  v_service_id uuid;
  v_qty integer;
  v_svc public.services%ROWTYPE;
  v_total_duration integer := 0;
  v_slot_span integer;
  v_matched_end text;
  v_matched_remaining integer;
  v_booking_id uuid;
  v_booking_code text;
  v_attempts integer := 0;
BEGIN
  v_clean_name := trim(coalesce(p_patient_name, ''));
  IF char_length(v_clean_name) < 2 THEN
    RAISE EXCEPTION 'INVALID_PATIENT_NAME: Nama lengkap minimal 2 karakter.' USING ERRCODE = '22023';
  END IF;

  v_phone := public._normalize_phone_id(p_patient_phone);

  v_slot_min := public._time_to_minutes(p_slot_time);
  IF p_date IS NULL OR v_slot_min IS NULL THEN
    RAISE EXCEPTION 'INVALID_SLOT: Tanggal atau jam mulai tidak valid.' USING ERRCODE = '22023';
  END IF;
  v_slot_hhmm := public._minutes_to_hhmm(v_slot_min);

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) < 1 THEN
    RAISE EXCEPTION 'INVALID_ITEMS: Pilih minimal 1 layanan perawatan.' USING ERRCODE = '22023';
  END IF;

  -- Server-side authoritative duration & price lookup
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    BEGIN
      v_service_id := (v_item ->> 'service_id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'INVALID_SERVICE: ID layanan tidak valid.' USING ERRCODE = '22023';
    END;

    v_qty := COALESCE((v_item ->> 'qty')::int, 1);
    IF v_qty < 1 OR v_qty > 20 THEN
      RAISE EXCEPTION 'INVALID_ITEMS: Jumlah layanan tidak valid.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_svc
    FROM public.services s
    WHERE s.id = v_service_id
      AND s.is_active = true;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'INVALID_SERVICE: Layanan tidak ditemukan atau tidak aktif.' USING ERRCODE = 'P0002';
    END IF;

    v_total_duration := v_total_duration + (v_svc.duration_minutes * v_qty);
  END LOOP;

  -- Serialize all concurrent booking/reschedule operations for this date
  PERFORM pg_advisory_xact_lock(hashtext(p_date::text));

  SELECT * INTO v_settings
  FROM public.clinic_settings
  ORDER BY id ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SETTINGS_NOT_FOUND: Pengaturan klinik belum tersedia.' USING ERRCODE = 'P0002';
  END IF;

  v_now_local := now() AT TIME ZONE v_settings.timezone;
  v_today_local := v_now_local::date;

  -- Explicit DATE_CLOSED classification before slot check
  IF EXISTS (SELECT 1 FROM public.closed_dates cd WHERE cd.closed_date = p_date) THEN
    RAISE EXCEPTION 'DATE_CLOSED: Klinik tutup pada tanggal yang dipilih.' USING ERRCODE = 'P0001';
  END IF;

  v_day := public._get_day_hours(v_settings.weekly_hours, p_date);
  v_is_open := COALESCE(
    (v_day ->> 'is_open')::boolean,
    NOT COALESCE((v_day ->> 'closed')::boolean, false),
    false
  );
  IF v_day IS NULL OR NOT v_is_open THEN
    RAISE EXCEPTION 'DATE_CLOSED: Klinik tidak beroperasi pada hari tersebut.' USING ERRCODE = 'P0001';
  END IF;

  IF p_date < v_today_local OR p_date > (v_today_local + v_settings.max_advance_days) THEN
    RAISE EXCEPTION 'INVALID_SLOT: Tanggal di luar jendela pemesanan klinik.' USING ERRCODE = 'P0001';
  END IF;

  SELECT s.end_time, s.remaining_capacity
  INTO v_matched_end, v_matched_remaining
  FROM public._compute_slot_availability(p_date, v_total_duration, NULL) AS s
  WHERE s.slot_time = v_slot_hhmm;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_SLOT: Jam yang dipilih di luar operasional, memotong jam istirahat, atau melewati batas waktu pemesanan.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_matched_remaining < 1 THEN
    RAISE EXCEPTION 'SLOT_FULL: Kapasitas slot pada jam tersebut sudah penuh. Silakan pilih jam lain.'
      USING ERRCODE = 'P0001';
  END IF;

  v_slot_span := GREATEST(1, CEIL(v_total_duration::numeric / v_settings.slot_interval_minutes::numeric)::int);

  LOOP
    v_attempts := v_attempts + 1;
    v_booking_code := 'BK-' || to_char(p_date, 'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 4));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.booking_code = v_booking_code);
    IF v_attempts >= 10 THEN
      v_booking_code := 'BK-' || to_char(p_date, 'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
      EXIT;
    END IF;
  END LOOP;

  INSERT INTO public.bookings (
    booking_code,
    booking_date,
    slot_time,
    total_duration_minutes,
    slot_span,
    end_time,
    status,
    patient_name,
    patient_phone,
    notes,
    visit_type
  )
  VALUES (
    v_booking_code,
    p_date,
    v_slot_hhmm,
    v_total_duration,
    v_slot_span,
    v_matched_end,
    'pending',
    v_clean_name,
    v_phone,
    NULLIF(trim(coalesce(p_notes, '')), ''),
    NULLIF(trim(coalesce(p_visit_type, '')), '')
  )
  RETURNING id INTO v_booking_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_service_id := (v_item ->> 'service_id')::uuid;
    v_qty := COALESCE((v_item ->> 'qty')::int, 1);

    SELECT * INTO v_svc
    FROM public.services s
    WHERE s.id = v_service_id
      AND s.is_active = true;

    INSERT INTO public.booking_items (
      booking_id,
      service_id,
      service_name,
      unit_price,
      duration_minutes,
      qty
    )
    VALUES (
      v_booking_id,
      v_svc.id,
      v_svc.name,
      v_svc.price,
      v_svc.duration_minutes,
      v_qty
    );
  END LOOP;

  RETURN jsonb_build_object(
    'booking_id', v_booking_id,
    'booking_code', v_booking_code,
    'end_time', v_matched_end,
    'slot_span', v_slot_span,
    'total_duration_minutes', v_total_duration
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_booking_atomic(date, text, text, text, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_booking_atomic(date, text, text, text, text, text, jsonb) TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- RPC 3: reschedule_booking_atomic (authenticated admin only)
-- Acquires per-date advisory lock, validates contiguous slot excluding self.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.reschedule_booking_atomic(
  p_booking_id uuid,
  p_new_date date,
  p_new_slot_time text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.clinic_settings%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_now_local timestamp;
  v_today_local date;
  v_day jsonb;
  v_is_open boolean;
  v_slot_min integer;
  v_slot_hhmm text;
  v_matched_end text;
  v_matched_remaining integer;
  v_slot_span integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Akses khusus admin klinik.' USING ERRCODE = '42501';
  END IF;

  v_slot_min := public._time_to_minutes(p_new_slot_time);
  IF p_booking_id IS NULL OR p_new_date IS NULL OR v_slot_min IS NULL THEN
    RAISE EXCEPTION 'INVALID_SLOT: Parameter jadwal baru tidak valid.' USING ERRCODE = '22023';
  END IF;
  v_slot_hhmm := public._minutes_to_hhmm(v_slot_min);

  -- Acquire target date advisory lock to serialize against concurrent bookings
  PERFORM pg_advisory_xact_lock(hashtext(p_new_date::text));

  SELECT * INTO v_booking
  FROM public.bookings b
  WHERE b.id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND: Data reservasi tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  IF v_booking.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'INVALID_BOOKING_STATUS: Reservasi berstatus % tidak dapat dijadwalkan ulang.', v_booking.status
      USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_settings
  FROM public.clinic_settings
  ORDER BY id ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SETTINGS_NOT_FOUND: Pengaturan klinik belum tersedia.' USING ERRCODE = 'P0002';
  END IF;

  v_now_local := now() AT TIME ZONE v_settings.timezone;
  v_today_local := v_now_local::date;

  IF EXISTS (SELECT 1 FROM public.closed_dates cd WHERE cd.closed_date = p_new_date) THEN
    RAISE EXCEPTION 'DATE_CLOSED: Klinik tutup pada tanggal tujuan.' USING ERRCODE = 'P0001';
  END IF;

  v_day := public._get_day_hours(v_settings.weekly_hours, p_new_date);
  v_is_open := COALESCE(
    (v_day ->> 'is_open')::boolean,
    NOT COALESCE((v_day ->> 'closed')::boolean, false),
    false
  );
  IF v_day IS NULL OR NOT v_is_open THEN
    RAISE EXCEPTION 'DATE_CLOSED: Klinik tidak beroperasi pada hari tujuan.' USING ERRCODE = 'P0001';
  END IF;

  IF p_new_date < v_today_local OR p_new_date > (v_today_local + v_settings.max_advance_days) THEN
    RAISE EXCEPTION 'INVALID_SLOT: Tanggal tujuan di luar jendela jadwal klinik.' USING ERRCODE = 'P0001';
  END IF;

  SELECT s.end_time, s.remaining_capacity
  INTO v_matched_end, v_matched_remaining
  FROM public._compute_slot_availability(p_new_date, v_booking.total_duration_minutes, p_booking_id) AS s
  WHERE s.slot_time = v_slot_hhmm;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_SLOT: Jam tujuan di luar operasional, memotong jam istirahat, atau melewati batas waktu pemesanan.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_matched_remaining < 1 THEN
    RAISE EXCEPTION 'SLOT_FULL: Kapasitas slot pada jadwal tujuan sudah penuh.' USING ERRCODE = 'P0001';
  END IF;

  v_slot_span := GREATEST(1, CEIL(v_booking.total_duration_minutes::numeric / v_settings.slot_interval_minutes::numeric)::int);

  UPDATE public.bookings
  SET booking_date = p_new_date,
      slot_time = v_slot_hhmm,
      slot_span = v_slot_span,
      end_time = v_matched_end,
      updated_at = now()
  WHERE id = p_booking_id;

  RETURN jsonb_build_object(
    'booking_id', p_booking_id,
    'booking_code', v_booking.booking_code,
    'booking_date', p_new_date,
    'slot_time', v_slot_hhmm,
    'end_time', v_matched_end,
    'slot_span', v_slot_span
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reschedule_booking_atomic(uuid, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reschedule_booking_atomic(uuid, date, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- RPC 4: cancel_booking_safe (authenticated admin only)
-- Blocks cancelling any booking whose linked invoice is paid.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.cancel_booking_safe(
  p_booking_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Akses khusus admin klinik.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings b
  WHERE b.id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND: Data reservasi tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_invoice
  FROM public.invoices inv
  WHERE inv.booking_id = p_booking_id
  FOR UPDATE;

  IF FOUND AND v_invoice.payment_status = 'paid' THEN
    RAISE EXCEPTION 'INVOICE_PAID_MUST_VOID: Struk % berstatus Lunas. Ubah struk menjadi Void terlebih dahulu sebelum membatalkan reservasi.',
      v_invoice.invoice_number
      USING ERRCODE = 'P0001';
  END IF;

  IF FOUND AND v_invoice.payment_status = 'unpaid' THEN
    UPDATE public.invoices
    SET payment_status = 'void',
        updated_at = now()
    WHERE id = v_invoice.id;
  END IF;

  UPDATE public.bookings
  SET status = 'cancelled',
      updated_at = now()
  WHERE id = p_booking_id;

  RETURN jsonb_build_object(
    'booking_id', p_booking_id,
    'booking_code', v_booking.booking_code,
    'status', 'cancelled'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_booking_safe(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_booking_safe(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- RPC 5: ensure_invoice_for_booking (authenticated admin only)
-- Idempotently creates a draft invoice by snapshotting booking_items.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ensure_invoice_for_booking(
  p_booking_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_invoice public.invoices%ROWTYPE;
  v_timezone text := 'Asia/Jakarta';
  v_invoice_number text;
  v_subtotal integer := 0;
  v_invoice_id uuid;
  v_attempts integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Akses khusus admin klinik.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings b
  WHERE b.id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'BOOKING_NOT_FOUND: Data reservasi tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_invoice
  FROM public.invoices inv
  WHERE inv.booking_id = p_booking_id;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'invoice_id', v_invoice.id,
      'invoice_number', v_invoice.invoice_number,
      'payment_status', v_invoice.payment_status,
      'created', false
    );
  END IF;

  SELECT cs.timezone INTO v_timezone
  FROM public.clinic_settings cs
  ORDER BY cs.id ASC
  LIMIT 1;
  v_timezone := COALESCE(v_timezone, 'Asia/Jakarta');

  SELECT COALESCE(SUM(bi.unit_price * bi.qty), 0)::int INTO v_subtotal
  FROM public.booking_items bi
  WHERE bi.booking_id = p_booking_id;

  LOOP
    v_attempts := v_attempts + 1;
    v_invoice_number := 'INV-' || to_char(now() AT TIME ZONE v_timezone, 'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 4));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.invoices inv WHERE inv.invoice_number = v_invoice_number);
    IF v_attempts >= 10 THEN
      v_invoice_number := 'INV-' || to_char(now() AT TIME ZONE v_timezone, 'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
      EXIT;
    END IF;
  END LOOP;

  INSERT INTO public.invoices (
    invoice_number,
    booking_id,
    patient_name,
    patient_phone,
    discount_type,
    discount_value,
    subtotal,
    discount_amount,
    total_amount,
    payment_method,
    payment_status
  )
  VALUES (
    v_invoice_number,
    p_booking_id,
    v_booking.patient_name,
    v_booking.patient_phone,
    'none',
    0,
    v_subtotal,
    0,
    v_subtotal,
    'tunai',
    'unpaid'
  )
  RETURNING id INTO v_invoice_id;

  INSERT INTO public.invoice_items (
    invoice_id,
    source_type,
    source_id,
    item_name,
    unit_price,
    qty,
    line_total,
    sort_order
  )
  SELECT
    v_invoice_id,
    'service'::public.invoice_item_source_type,
    bi.service_id,
    bi.service_name,
    bi.unit_price,
    bi.qty,
    bi.unit_price * bi.qty,
    ROW_NUMBER() OVER (ORDER BY bi.created_at, bi.id) - 1
  FROM public.booking_items bi
  WHERE bi.booking_id = p_booking_id;

  RETURN jsonb_build_object(
    'invoice_id', v_invoice_id,
    'invoice_number', v_invoice_number,
    'payment_status', 'unpaid',
    'created', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_invoice_for_booking(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_invoice_for_booking(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- RPC 6: save_invoice_atomic (authenticated admin only)
-- Server recalculates all totals & cash change, preserves original paid_at on
-- reopened paid invoices unless p_paid_at_override is provided, applies exact
-- atomic deltas for skincare stock & package redemptions/purchases, completes
-- linked booking when paid, and reverses/guards properly on void.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_invoice_atomic(
  p_invoice_id uuid,
  p_items jsonb,
  p_discount_type text DEFAULT 'none',
  p_discount_value numeric DEFAULT 0,
  p_payment_method text DEFAULT NULL,
  p_cash_received numeric DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_target_status text DEFAULT 'unpaid',
  p_paid_at_override timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_old_status public.payment_status;
  v_target_status public.payment_status;
  v_discount_type public.discount_type;
  v_payment_method public.payment_method;
  v_discount_value numeric(12,2);
  v_subtotal integer := 0;
  v_discount_amount integer := 0;
  v_total_amount integer := 0;
  v_cash_received integer := NULL;
  v_change_amount integer := NULL;
  v_new_paid_at timestamptz;
  v_item jsonb;
  v_idx integer := 0;
  v_source_type public.invoice_item_source_type;
  v_source_id uuid;
  v_item_name text;
  v_unit_price integer;
  v_qty integer;
  v_line_total integer;
  v_rec record;
  v_addon public.addon_products%ROWTYPE;
  v_pkg public.patient_packages%ROWTYPE;
  v_tpl public.package_templates%ROWTYPE;
  v_next_stock integer;
  v_next_remaining integer;
  v_used_sessions integer;
  v_new_total_sessions integer;
  v_new_item_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Akses khusus admin klinik.' USING ERRCODE = '42501';
  END IF;

  -- Validate enum inputs before casting
  IF p_target_status NOT IN ('unpaid', 'paid', 'void') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_STATUS: Status pembayaran tidak valid.' USING ERRCODE = '22023';
  END IF;
  IF p_discount_type NOT IN ('none', 'amount', 'percent') THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT_TYPE: Jenis diskon tidak valid.' USING ERRCODE = '22023';
  END IF;
  IF p_target_status = 'paid' AND (p_payment_method IS NULL OR p_payment_method NOT IN ('tunai', 'qris', 'transfer')) THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_METHOD: Pilih metode pembayaran (Tunai, QRIS, atau Transfer) sebelum menandai Lunas.'
      USING ERRCODE = '22023';
  END IF;
  IF p_payment_method IS NOT NULL AND p_payment_method NOT IN ('tunai', 'qris', 'transfer') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_METHOD: Metode pembayaran tidak valid.' USING ERRCODE = '22023';
  END IF;

  v_target_status := p_target_status::public.payment_status;
  v_discount_type := p_discount_type::public.discount_type;
  v_payment_method := CASE
    WHEN p_payment_method IS NOT NULL THEN p_payment_method::public.payment_method
    ELSE NULL
  END;

  -- Lock invoice header row to serialize concurrent edits on this invoice
  SELECT * INTO v_invoice
  FROM public.invoices inv
  WHERE inv.id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVOICE_NOT_FOUND: Data struk tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  v_old_status := v_invoice.payment_status;

  -- State machine guard
  IF v_old_status = 'void' AND v_target_status <> 'void' THEN
    RAISE EXCEPTION 'INVOICE_VOID_IMMUTABLE: Struk yang sudah di-Void tidak dapat diaktifkan kembali.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_old_status = 'paid' AND v_target_status = 'unpaid' THEN
    RAISE EXCEPTION 'INVALID_STATUS_TRANSITION: Struk Lunas hanya dapat dikoreksi tetap sebagai Lunas atau diubah ke Void.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Idempotent no-op when already void
  IF v_old_status = 'void' AND v_target_status = 'void' THEN
    RETURN jsonb_build_object(
      'invoice_id', v_invoice.id,
      'invoice_number', v_invoice.invoice_number,
      'payment_status', v_invoice.payment_status,
      'subtotal', v_invoice.subtotal,
      'discount_amount', v_invoice.discount_amount,
      'total_amount', v_invoice.total_amount,
      'payment_method', v_invoice.payment_method,
      'cash_received', v_invoice.cash_received,
      'change_amount', v_invoice.change_amount,
      'paid_at', v_invoice.paid_at
    );
  END IF;

  -- --------------------------------------------------------------------------
  -- Branch A: Transition to VOID (from unpaid or paid)
  -- --------------------------------------------------------------------------
  IF v_target_status = 'void' THEN
    IF v_old_status = 'paid' THEN
      -- Lock purchased packages from this invoice and guard against PACKAGE_ALREADY_USED
      FOR v_pkg IN
        SELECT *
        FROM public.patient_packages pp
        WHERE pp.purchased_invoice_id = p_invoice_id
          AND pp.status <> 'void'
        ORDER BY pp.id
        FOR UPDATE
      LOOP
        IF EXISTS (
          SELECT 1
          FROM public.package_redemptions pr
          JOIN public.invoices other_inv ON other_inv.id = pr.invoice_id
          WHERE pr.patient_package_id = v_pkg.id
            AND other_inv.id <> p_invoice_id
            AND other_inv.payment_status <> 'void'
          GROUP BY other_inv.id
          HAVING COALESCE(-SUM(pr.sessions_delta), 0) > 0
        ) OR (
          v_pkg.remaining_sessions < v_pkg.total_sessions
          AND NOT EXISTS (
            SELECT 1
            FROM public.package_redemptions pr
            WHERE pr.patient_package_id = v_pkg.id
              AND pr.invoice_id = p_invoice_id
          )
        ) THEN
          RAISE EXCEPTION 'PACKAGE_ALREADY_USED: Struk tidak dapat di-Void karena paket "%" yang dibeli sudah dipakai pada kunjungan lain.',
            v_pkg.package_name
            USING ERRCODE = 'P0001';
        END IF;
      END LOOP;

      -- Reverse tracked addon product stock deducted by this paid invoice
      FOR v_rec IN
        SELECT ii.source_id AS addon_id, SUM(ii.qty)::int AS old_qty
        FROM public.invoice_items ii
        WHERE ii.invoice_id = p_invoice_id
          AND ii.source_type = 'addon'
          AND ii.source_id IS NOT NULL
        GROUP BY ii.source_id
        ORDER BY ii.source_id
      LOOP
        SELECT * INTO v_addon
        FROM public.addon_products ap
        WHERE ap.id = v_rec.addon_id
        FOR UPDATE;

        IF FOUND AND v_addon.track_stock THEN
          UPDATE public.addon_products
          SET stock_qty = COALESCE(stock_qty, 0) + v_rec.old_qty,
              updated_at = now()
          WHERE id = v_addon.id;
        END IF;
      END LOOP;

      -- Reverse net package redemptions applied by this paid invoice
      FOR v_rec IN
        SELECT pr.patient_package_id AS pkg_id, COALESCE(-SUM(pr.sessions_delta), 0)::int AS net_redeemed
        FROM public.package_redemptions pr
        WHERE pr.invoice_id = p_invoice_id
        GROUP BY pr.patient_package_id
        HAVING COALESCE(-SUM(pr.sessions_delta), 0) > 0
        ORDER BY pr.patient_package_id
      LOOP
        SELECT * INTO v_pkg
        FROM public.patient_packages pp
        WHERE pp.id = v_rec.pkg_id
        FOR UPDATE;

        IF FOUND THEN
          v_next_remaining := LEAST(v_pkg.total_sessions, v_pkg.remaining_sessions + v_rec.net_redeemed);
          UPDATE public.patient_packages
          SET remaining_sessions = v_next_remaining,
              status = CASE
                WHEN status = 'completed' AND v_next_remaining > 0 THEN 'active'::public.patient_package_status
                ELSE status
              END,
              updated_at = now()
          WHERE id = v_pkg.id;

          INSERT INTO public.package_redemptions (
            patient_package_id,
            invoice_id,
            invoice_item_id,
            sessions_delta
          )
          VALUES (
            v_pkg.id,
            p_invoice_id,
            NULL,
            v_rec.net_redeemed
          );
        END IF;
      END LOOP;

      -- Void all patient_packages created by this invoice
      UPDATE public.patient_packages
      SET status = 'void',
          remaining_sessions = 0,
          updated_at = now()
      WHERE purchased_invoice_id = p_invoice_id
        AND status <> 'void';

      -- Allow cancelling or re-handling the linked booking by moving completed -> confirmed
      IF v_invoice.booking_id IS NOT NULL THEN
        UPDATE public.bookings
        SET status = 'confirmed',
            updated_at = now()
        WHERE id = v_invoice.booking_id
          AND status = 'completed';
      END IF;
    END IF;

    UPDATE public.invoices
    SET payment_status = 'void',
        notes = COALESCE(NULLIF(trim(coalesce(p_notes, '')), ''), notes),
        updated_at = now()
    WHERE id = p_invoice_id
    RETURNING * INTO v_invoice;

    RETURN jsonb_build_object(
      'invoice_id', v_invoice.id,
      'invoice_number', v_invoice.invoice_number,
      'payment_status', v_invoice.payment_status,
      'subtotal', v_invoice.subtotal,
      'discount_amount', v_invoice.discount_amount,
      'total_amount', v_invoice.total_amount,
      'payment_method', v_invoice.payment_method,
      'cash_received', v_invoice.cash_received,
      'change_amount', v_invoice.change_amount,
      'paid_at', v_invoice.paid_at
    );
  END IF;

  -- --------------------------------------------------------------------------
  -- Branch B: Save draft (unpaid -> unpaid) or Finalize/Correct (unpaid/paid -> paid)
  -- --------------------------------------------------------------------------

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_ITEMS: Daftar item struk harus berupa array.' USING ERRCODE = '22023';
  END IF;

  IF v_target_status = 'paid' AND jsonb_array_length(p_items) < 1 THEN
    RAISE EXCEPTION 'INVALID_ITEMS: Struk Lunas wajib memiliki minimal 1 item.' USING ERRCODE = '22023';
  END IF;

  -- Stage normalized incoming items in a transaction-scoped temp table
  CREATE TEMP TABLE IF NOT EXISTS _tmp_new_invoice_items (
    sort_order integer NOT NULL,
    source_type public.invoice_item_source_type NOT NULL,
    source_id uuid,
    item_name text NOT NULL,
    unit_price integer NOT NULL,
    qty integer NOT NULL,
    line_total integer NOT NULL
  ) ON COMMIT DROP;
  TRUNCATE TABLE _tmp_new_invoice_items;

  v_idx := 0;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF COALESCE(v_item ->> 'source_type', '') NOT IN ('service', 'addon', 'package_purchase', 'package_redemption', 'custom') THEN
      RAISE EXCEPTION 'INVALID_ITEM_SOURCE_TYPE: Jenis item struk tidak valid.' USING ERRCODE = '22023';
    END IF;
    v_source_type := (v_item ->> 'source_type')::public.invoice_item_source_type;

    IF NULLIF(trim(coalesce(v_item ->> 'source_id', '')), '') IS NOT NULL THEN
      BEGIN
        v_source_id := (v_item ->> 'source_id')::uuid;
      EXCEPTION WHEN invalid_text_representation THEN
        RAISE EXCEPTION 'INVALID_ITEM_SOURCE_ID: Referensi ID item tidak valid.' USING ERRCODE = '22023';
      END;
    ELSE
      v_source_id := NULL;
    END IF;

    v_item_name := trim(coalesce(v_item ->> 'item_name', v_item ->> 'name', ''));
    IF v_item_name = '' THEN
      RAISE EXCEPTION 'INVALID_ITEM_NAME: Nama item struk wajib diisi.' USING ERRCODE = '22023';
    END IF;

    v_qty := COALESCE((v_item ->> 'qty')::int, 1);
    IF v_qty < 1 OR v_qty > 999 THEN
      RAISE EXCEPTION 'INVALID_ITEM_QTY: Jumlah item harus minimal 1.' USING ERRCODE = '22023';
    END IF;

    IF v_source_type = 'package_redemption' THEN
      v_unit_price := 0;
      IF v_source_id IS NULL THEN
        RAISE EXCEPTION 'INVALID_PACKAGE_REDEMPTION: Item potong sesi paket wajib menyertakan ID paket pasien.'
          USING ERRCODE = '22023';
      END IF;
    ELSE
      v_unit_price := ROUND(COALESCE((v_item ->> 'unit_price')::numeric, 0))::int;
      IF v_unit_price < 0 THEN
        RAISE EXCEPTION 'INVALID_ITEM_PRICE: Harga satuan tidak boleh negatif.' USING ERRCODE = '22023';
      END IF;
    END IF;

    IF v_source_type = 'package_purchase' AND v_source_id IS NULL THEN
      RAISE EXCEPTION 'INVALID_PACKAGE_PURCHASE: Pembelian paket wajib menyertakan ID template paket.'
        USING ERRCODE = '22023';
    END IF;

    v_line_total := v_unit_price * v_qty;
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO _tmp_new_invoice_items (sort_order, source_type, source_id, item_name, unit_price, qty, line_total)
    VALUES (v_idx, v_source_type, v_source_id, v_item_name, v_unit_price, v_qty, v_line_total);

    v_idx := v_idx + 1;
  END LOOP;

  -- Server-side invoice-level discount & total recalculation (all-in, no PPN/tax)
  v_discount_value := COALESCE(p_discount_value, 0);
  IF v_discount_value < 0 THEN
    RAISE EXCEPTION 'INVALID_DISCOUNT: Nilai diskon tidak boleh negatif.' USING ERRCODE = '22023';
  END IF;

  IF v_discount_type = 'none' THEN
    v_discount_value := 0;
    v_discount_amount := 0;
  ELSIF v_discount_type = 'amount' THEN
    v_discount_amount := LEAST(v_subtotal, ROUND(v_discount_value)::int);
  ELSIF v_discount_type = 'percent' THEN
    IF v_discount_value > 100 THEN
      RAISE EXCEPTION 'INVALID_DISCOUNT: Diskon persentase maksimal 100%%.' USING ERRCODE = '22023';
    END IF;
    v_discount_amount := LEAST(v_subtotal, ROUND(v_subtotal * (v_discount_value / 100.0))::int);
  END IF;

  v_total_amount := GREATEST(0, v_subtotal - v_discount_amount);

  -- Server-side cash received & change calculation (for Tunai)
  IF v_payment_method = 'tunai' AND p_cash_received IS NOT NULL THEN
    v_cash_received := ROUND(p_cash_received)::int;
    IF v_cash_received < 0 THEN
      RAISE EXCEPTION 'INVALID_CASH_AMOUNT: Uang bayar tidak boleh negatif.' USING ERRCODE = '22023';
    END IF;
    IF v_target_status = 'paid' AND v_cash_received < v_total_amount THEN
      RAISE EXCEPTION 'INSUFFICIENT_CASH: Uang bayar (Rp %) kurang dari total tagihan (Rp %).',
        v_cash_received, v_total_amount
        USING ERRCODE = 'P0001';
    END IF;
    v_change_amount := GREATEST(0, v_cash_received - v_total_amount);
  ELSE
    v_cash_received := NULL;
    v_change_amount := NULL;
  END IF;

  -- Apply stock & package deltas ONLY when target status is 'paid'
  IF v_target_status = 'paid' THEN
    -- Preserve original paid_at when reopening a paid invoice unless explicitly overridden
    IF v_old_status = 'paid' THEN
      v_new_paid_at := COALESCE(p_paid_at_override, v_invoice.paid_at, now());
    ELSE
      v_new_paid_at := COALESCE(p_paid_at_override, now());
    END IF;

    -- 1) Atomic skincare addon stock delta (old_qty is 0 if transitioning from unpaid)
    FOR v_rec IN
      WITH old_addons AS (
        SELECT ii.source_id AS addon_id, SUM(ii.qty)::int AS qty
        FROM public.invoice_items ii
        WHERE v_old_status = 'paid'
          AND ii.invoice_id = p_invoice_id
          AND ii.source_type = 'addon'
          AND ii.source_id IS NOT NULL
        GROUP BY ii.source_id
      ),
      new_addons AS (
        SELECT ni.source_id AS addon_id, SUM(ni.qty)::int AS qty
        FROM _tmp_new_invoice_items ni
        WHERE ni.source_type = 'addon'
          AND ni.source_id IS NOT NULL
        GROUP BY ni.source_id
      )
      SELECT
        COALESCE(n.addon_id, o.addon_id) AS addon_id,
        (COALESCE(n.qty, 0) - COALESCE(o.qty, 0))::int AS delta_qty
      FROM old_addons o
      FULL OUTER JOIN new_addons n ON n.addon_id = o.addon_id
      WHERE COALESCE(n.qty, 0) <> COALESCE(o.qty, 0)
      ORDER BY COALESCE(n.addon_id, o.addon_id)
    LOOP
      SELECT * INTO v_addon
      FROM public.addon_products ap
      WHERE ap.id = v_rec.addon_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'ADDON_NOT_FOUND: Produk add-on tidak ditemukan.' USING ERRCODE = 'P0002';
      END IF;

      IF v_addon.track_stock THEN
        v_next_stock := COALESCE(v_addon.stock_qty, 0) - v_rec.delta_qty;
        IF v_next_stock < 0 THEN
          RAISE EXCEPTION 'INSUFFICIENT_STOCK: Stok produk "%" tidak mencukupi (tersisa %, dibutuhkan tambahan %).',
            v_addon.name, COALESCE(v_addon.stock_qty, 0), v_rec.delta_qty
            USING ERRCODE = 'P0001';
        END IF;

        UPDATE public.addon_products
        SET stock_qty = v_next_stock,
            updated_at = now()
        WHERE id = v_addon.id;
      END IF;
    END LOOP;

    -- 2) Atomic package purchase creation / adjustment delta
    FOR v_rec IN
      WITH old_purchases AS (
        SELECT pp.package_template_id AS template_id, SUM(pp.total_sessions)::int AS sessions
        FROM public.patient_packages pp
        WHERE v_old_status = 'paid'
          AND pp.purchased_invoice_id = p_invoice_id
          AND pp.status <> 'void'
        GROUP BY pp.package_template_id
      ),
      new_purchases AS (
        SELECT
          ni.source_id AS template_id,
          SUM(ni.qty)::int AS qty
        FROM _tmp_new_invoice_items ni
        WHERE ni.source_type = 'package_purchase'
          AND ni.source_id IS NOT NULL
        GROUP BY ni.source_id
      )
      SELECT
        COALESCE(n.template_id, o.template_id) AS template_id,
        COALESCE(o.sessions, 0)::int AS old_sessions,
        COALESCE(n.qty, 0)::int AS new_qty
      FROM old_purchases o
      FULL OUTER JOIN new_purchases n ON n.template_id = o.template_id
      ORDER BY COALESCE(n.template_id, o.template_id)
    LOOP
      SELECT * INTO v_tpl
      FROM public.package_templates pt
      WHERE pt.id = v_rec.template_id;

      IF v_rec.new_qty > 0 AND NOT FOUND THEN
        RAISE EXCEPTION 'PACKAGE_TEMPLATE_NOT_FOUND: Template paket tidak ditemukan.' USING ERRCODE = 'P0002';
      END IF;

      v_new_total_sessions := CASE WHEN v_rec.new_qty > 0 THEN v_tpl.total_sessions * v_rec.new_qty ELSE 0 END;

      IF v_rec.old_sessions = 0 AND v_new_total_sessions > 0 THEN
        -- Brand new patient_packages issuance
        INSERT INTO public.patient_packages (
          patient_phone,
          patient_name,
          package_template_id,
          package_name,
          service_id,
          total_sessions,
          remaining_sessions,
          expires_at,
          purchased_invoice_id,
          status
        )
        VALUES (
          v_invoice.patient_phone,
          v_invoice.patient_name,
          v_tpl.id,
          v_tpl.name,
          v_tpl.service_id,
          v_new_total_sessions,
          v_new_total_sessions,
          CASE WHEN v_tpl.validity_days IS NOT NULL THEN v_new_paid_at + make_interval(days => v_tpl.validity_days) ELSE NULL END,
          p_invoice_id,
          'active'
        );
      ELSIF v_rec.old_sessions <> v_new_total_sessions THEN
        SELECT * INTO v_pkg
        FROM public.patient_packages pp
        WHERE pp.purchased_invoice_id = p_invoice_id
          AND pp.package_template_id = v_rec.template_id
          AND pp.status <> 'void'
        ORDER BY pp.created_at ASC
        LIMIT 1
        FOR UPDATE;

        IF FOUND THEN
          v_used_sessions := v_pkg.total_sessions - v_pkg.remaining_sessions;

          IF v_new_total_sessions = 0 THEN
            IF v_used_sessions > 0 OR EXISTS (
              SELECT 1
              FROM public.package_redemptions pr
              JOIN public.invoices other_inv ON other_inv.id = pr.invoice_id
              WHERE pr.patient_package_id = v_pkg.id
                AND other_inv.payment_status <> 'void'
              GROUP BY other_inv.id
              HAVING COALESCE(-SUM(pr.sessions_delta), 0) > 0
            ) THEN
              RAISE EXCEPTION 'PACKAGE_ALREADY_USED: Paket "%" sudah pernah digunakan sehingga tidak dapat dihapus dari struk.',
                v_pkg.package_name
                USING ERRCODE = 'P0001';
            END IF;

            UPDATE public.patient_packages
            SET status = 'void',
                remaining_sessions = 0,
                updated_at = now()
            WHERE id = v_pkg.id;
          ELSE
            IF v_new_total_sessions < v_used_sessions THEN
              RAISE EXCEPTION 'PACKAGE_ALREADY_USED: Sesi paket "%" yang sudah terpakai (%) melebihi total sesi baru (%).',
                v_pkg.package_name, v_used_sessions, v_new_total_sessions
                USING ERRCODE = 'P0001';
            END IF;

            v_next_remaining := v_new_total_sessions - v_used_sessions;
            UPDATE public.patient_packages
            SET total_sessions = v_new_total_sessions,
                remaining_sessions = v_next_remaining,
                status = CASE
                  WHEN v_next_remaining = 0 THEN 'completed'::public.patient_package_status
                  ELSE 'active'::public.patient_package_status
                END,
                updated_at = now()
            WHERE id = v_pkg.id;
          END IF;
        END IF;
      END IF;
    END LOOP;
  ELSE
    v_new_paid_at := NULL;
  END IF;

  -- Replace invoice_items snapshot with validated server-calculated lines
  DELETE FROM public.invoice_items WHERE invoice_id = p_invoice_id;

  INSERT INTO public.invoice_items (
    invoice_id,
    source_type,
    source_id,
    item_name,
    unit_price,
    qty,
    line_total,
    sort_order
  )
  SELECT
    p_invoice_id,
    ni.source_type,
    ni.source_id,
    ni.item_name,
    ni.unit_price,
    ni.qty,
    ni.line_total,
    ni.sort_order
  FROM _tmp_new_invoice_items ni
  ORDER BY ni.sort_order;

  -- 3) Atomic package redemption delta (runs after invoice_items insert so audit rows link cleanly)
  IF v_target_status = 'paid' THEN
    FOR v_rec IN
      WITH old_redemptions AS (
        SELECT
          pr.patient_package_id AS pkg_id,
          COALESCE(-SUM(pr.sessions_delta), 0)::int AS redeemed_qty
        FROM public.package_redemptions pr
        WHERE pr.invoice_id = p_invoice_id
        GROUP BY pr.patient_package_id
      ),
      new_redemptions AS (
        SELECT
          ni.source_id AS pkg_id,
          SUM(ni.qty)::int AS redeemed_qty
        FROM _tmp_new_invoice_items ni
        WHERE ni.source_type = 'package_redemption'
          AND ni.source_id IS NOT NULL
        GROUP BY ni.source_id
      )
      SELECT
        COALESCE(n.pkg_id, o.pkg_id) AS pkg_id,
        (COALESCE(n.redeemed_qty, 0) - COALESCE(o.redeemed_qty, 0))::int AS delta_sessions
      FROM old_redemptions o
      FULL OUTER JOIN new_redemptions n ON n.pkg_id = o.pkg_id
      WHERE COALESCE(n.redeemed_qty, 0) <> COALESCE(o.redeemed_qty, 0)
      ORDER BY COALESCE(n.pkg_id, o.pkg_id)
    LOOP
      SELECT * INTO v_pkg
      FROM public.patient_packages pp
      WHERE pp.id = v_rec.pkg_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'PATIENT_PACKAGE_NOT_FOUND: Paket pasien tidak ditemukan.' USING ERRCODE = 'P0002';
      END IF;

      IF v_rec.delta_sessions > 0 THEN
        IF v_pkg.status = 'void' OR v_pkg.status = 'expired' THEN
          RAISE EXCEPTION 'PACKAGE_NOT_ACTIVE: Paket "%" tidak aktif (%).', v_pkg.package_name, v_pkg.status
            USING ERRCODE = 'P0001';
        END IF;

        IF v_pkg.expires_at IS NOT NULL AND v_pkg.expires_at < now() THEN
          UPDATE public.patient_packages SET status = 'expired', updated_at = now() WHERE id = v_pkg.id;
          RAISE EXCEPTION 'PACKAGE_EXPIRED: Masa berlaku paket "%" sudah berakhir.', v_pkg.package_name
            USING ERRCODE = 'P0001';
        END IF;

        IF v_pkg.remaining_sessions < v_rec.delta_sessions THEN
          RAISE EXCEPTION 'INSUFFICIENT_PACKAGE_SESSIONS: Sisa kuota paket "%" tidak mencukupi (tersisa %, butuh %).',
            v_pkg.package_name, v_pkg.remaining_sessions, v_rec.delta_sessions
            USING ERRCODE = 'P0001';
        END IF;

        v_next_remaining := v_pkg.remaining_sessions - v_rec.delta_sessions;
        UPDATE public.patient_packages
        SET remaining_sessions = v_next_remaining,
            status = CASE
              WHEN v_next_remaining = 0 THEN 'completed'::public.patient_package_status
              ELSE 'active'::public.patient_package_status
            END,
            updated_at = now()
        WHERE id = v_pkg.id;

        SELECT ii.id INTO v_new_item_id
        FROM public.invoice_items ii
        WHERE ii.invoice_id = p_invoice_id
          AND ii.source_type = 'package_redemption'
          AND ii.source_id = v_pkg.id
        ORDER BY ii.sort_order ASC
        LIMIT 1;

        INSERT INTO public.package_redemptions (
          patient_package_id,
          invoice_id,
          invoice_item_id,
          sessions_delta
        )
        VALUES (
          v_pkg.id,
          p_invoice_id,
          v_new_item_id,
          -v_rec.delta_sessions
        );
      ELSE
        -- Reversing excess redeemed sessions (delta_sessions < 0 -> return positive count)
        v_next_remaining := LEAST(v_pkg.total_sessions, v_pkg.remaining_sessions + (-v_rec.delta_sessions));
        UPDATE public.patient_packages
        SET remaining_sessions = v_next_remaining,
            status = CASE
              WHEN status = 'completed' AND v_next_remaining > 0 THEN 'active'::public.patient_package_status
              ELSE status
            END,
            updated_at = now()
        WHERE id = v_pkg.id;

        INSERT INTO public.package_redemptions (
          patient_package_id,
          invoice_id,
          invoice_item_id,
          sessions_delta
        )
        VALUES (
          v_pkg.id,
          p_invoice_id,
          NULL,
          -v_rec.delta_sessions
        );
      END IF;
    END LOOP;

    -- Auto-complete linked booking inside the same transaction
    IF v_invoice.booking_id IS NOT NULL THEN
      UPDATE public.bookings
      SET status = 'completed',
          updated_at = now()
      WHERE id = v_invoice.booking_id
        AND status IN ('pending', 'confirmed');
    END IF;
  END IF;

  -- Persist recalculated invoice header
  UPDATE public.invoices
  SET discount_type = v_discount_type,
      discount_value = v_discount_value,
      subtotal = v_subtotal,
      discount_amount = v_discount_amount,
      total_amount = v_total_amount,
      payment_method = v_payment_method,
      cash_received = v_cash_received,
      change_amount = v_change_amount,
      payment_status = v_target_status,
      paid_at = v_new_paid_at,
      notes = NULLIF(trim(coalesce(p_notes, '')), ''),
      updated_at = now()
  WHERE id = p_invoice_id
  RETURNING * INTO v_invoice;

  RETURN jsonb_build_object(
    'invoice_id', v_invoice.id,
    'invoice_number', v_invoice.invoice_number,
    'payment_status', v_invoice.payment_status,
    'subtotal', v_invoice.subtotal,
    'discount_amount', v_invoice.discount_amount,
    'total_amount', v_invoice.total_amount,
    'payment_method', v_invoice.payment_method,
    'cash_received', v_invoice.cash_received,
    'change_amount', v_invoice.change_amount,
    'paid_at', v_invoice.paid_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_invoice_atomic(uuid, jsonb, text, numeric, text, numeric, text, text, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_invoice_atomic(uuid, jsonb, text, numeric, text, numeric, text, text, timestamptz) TO authenticated;

-- ----------------------------------------------------------------------------
-- RPC 7: check_schedule_conflicts (authenticated admin only)
-- Detects active bookings impacted by a proposed closed date, operating hour
-- change, break addition, or capacity reduction so admin can contact patients.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.check_schedule_conflicts(
  p_closed_date date DEFAULT NULL,
  p_weekly_hours jsonb DEFAULT NULL,
  p_capacity integer DEFAULT NULL
)
RETURNS TABLE(
  booking_id uuid,
  booking_code text,
  booking_date date,
  slot_time text,
  end_time text,
  patient_name text,
  patient_phone text,
  status text,
  conflict_reason text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings public.clinic_settings%ROWTYPE;
  v_effective_hours jsonb;
  v_effective_capacity integer;
  v_today_local date;
  v_b public.bookings%ROWTYPE;
  v_day jsonb;
  v_is_open boolean;
  v_open_min integer;
  v_close_min integer;
  v_break_start_min integer;
  v_break_end_min integer;
  v_has_break boolean;
  v_b_start integer;
  v_b_end integer;
  v_peak_concurrent integer;
  v_reasons text[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Akses khusus admin klinik.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settings
  FROM public.clinic_settings
  ORDER BY id ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  v_effective_hours := COALESCE(p_weekly_hours, v_settings.weekly_hours);
  v_effective_capacity := COALESCE(p_capacity, v_settings.default_slot_capacity);
  v_today_local := (now() AT TIME ZONE v_settings.timezone)::date;

  FOR v_b IN
    SELECT *
    FROM public.bookings b
    WHERE b.status IN ('pending', 'confirmed')
      AND b.booking_date >= v_today_local
    ORDER BY b.booking_date ASC, b.slot_time ASC
  LOOP
    v_reasons := ARRAY[]::text[];
    v_b_start := public._time_to_minutes(v_b.slot_time);
    v_b_end := public._time_to_minutes(v_b.end_time);

    IF p_closed_date IS NOT NULL AND v_b.booking_date = p_closed_date THEN
      v_reasons := array_append(v_reasons, 'Tanggal ditandai tutup khusus');
    END IF;

    v_day := public._get_day_hours(v_effective_hours, v_b.booking_date);
    v_is_open := COALESCE(
      (v_day ->> 'is_open')::boolean,
      NOT COALESCE((v_day ->> 'closed')::boolean, false),
      false
    );

    IF v_day IS NULL OR NOT v_is_open THEN
      v_reasons := array_append(v_reasons, 'Hari operasional diubah menjadi tutup');
    ELSE
      v_open_min := public._time_to_minutes(COALESCE(v_day ->> 'open', v_day ->> 'open_time'));
      v_close_min := public._time_to_minutes(COALESCE(v_day ->> 'close', v_day ->> 'close_time'));
      v_break_start_min := public._time_to_minutes(v_day ->> 'break_start');
      v_break_end_min := public._time_to_minutes(v_day ->> 'break_end');
      v_has_break := (v_break_start_min IS NOT NULL AND v_break_end_min IS NOT NULL AND v_break_end_min > v_break_start_min);

      IF v_open_min IS NULL OR v_close_min IS NULL OR v_b_start < v_open_min OR v_b_end > v_close_min THEN
        v_reasons := array_append(v_reasons, 'Di luar jam operasional baru');
      ELSIF v_has_break AND v_b_start < v_break_end_min AND v_b_end > v_break_start_min THEN
        v_reasons := array_append(v_reasons, 'Beririsan dengan jam istirahat baru');
      END IF;
    END IF;

    -- Sweep-line peak concurrency over [v_b_start, v_b_end)
    WITH checkpoints AS (
      SELECT v_b_start AS t
      UNION
      SELECT public._time_to_minutes(b2.slot_time) AS t
      FROM public.bookings b2
      WHERE b2.booking_date = v_b.booking_date
        AND b2.status IN ('pending', 'confirmed')
        AND public._time_to_minutes(b2.slot_time) >= v_b_start
        AND public._time_to_minutes(b2.slot_time) < v_b_end
    ),
    counts AS (
      SELECT COUNT(*)::int AS c
      FROM checkpoints cp
      JOIN public.bookings b3
        ON b3.booking_date = v_b.booking_date
       AND b3.status IN ('pending', 'confirmed')
       AND public._time_to_minutes(b3.slot_time) <= cp.t
       AND public._time_to_minutes(b3.end_time) > cp.t
      GROUP BY cp.t
    )
    SELECT COALESCE(MAX(c), 0) INTO v_peak_concurrent FROM counts;

    IF v_peak_concurrent > v_effective_capacity THEN
      v_reasons := array_append(
        v_reasons,
        format('Melebihi kapasitas slot baru (%s booking aktif, kapasitas %s)', v_peak_concurrent, v_effective_capacity)
      );
    END IF;

    IF array_length(v_reasons, 1) IS NOT NULL THEN
      booking_id := v_b.id;
      booking_code := v_b.booking_code;
      booking_date := v_b.booking_date;
      slot_time := v_b.slot_time;
      end_time := v_b.end_time;
      patient_name := v_b.patient_name;
      patient_phone := v_b.patient_phone;
      status := v_b.status::text;
      conflict_reason := array_to_string(v_reasons, '; ');
      RETURN NEXT;
    END IF;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.check_schedule_conflicts(date, jsonb, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_schedule_conflicts(date, jsonb, integer) TO authenticated;
