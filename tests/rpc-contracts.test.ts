import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA_SQL_PATH = path.join(ROOT_DIR, 'supabase', 'migrations', '0001_schema_and_rls.sql');
const RPC_SQL_PATH = path.join(ROOT_DIR, 'supabase', 'migrations', '0002_rpc_functions.sql');
const SEED_SQL_PATH = path.join(ROOT_DIR, 'supabase', 'seed.sql');

const schemaSql = fs.readFileSync(SCHEMA_SQL_PATH, 'utf8');
const rpcSql = fs.readFileSync(RPC_SQL_PATH, 'utf8');
const seedSql = fs.readFileSync(SEED_SQL_PATH, 'utf8');

function extractFunctionBody(sql: string, fnName: string): string {
  const escaped = fnName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(
    `CREATE OR REPLACE FUNCTION public\\.${escaped}\\s*\\([\\s\\S]*?\\$\\$;`,
    'i'
  );
  const match = sql.match(regex);
  if (!match) {
    throw new Error(`Function public.${fnName} not found in SQL`);
  }
  return match[0];
}

describe('Supabase Schema & RLS Contracts (0001_schema_and_rls.sql)', () => {
  const ALL_TABLES = [
    'clinic_settings',
    'closed_dates',
    'service_categories',
    'services',
    'addon_products',
    'package_templates',
    'staff_profiles',
    'bookings',
    'booking_items',
    'invoices',
    'invoice_items',
    'patient_packages',
    'package_redemptions',
  ];

  const PUBLIC_READ_TABLES = [
    'clinic_settings',
    'closed_dates',
    'service_categories',
    'services',
    'staff_profiles',
  ];

  const RESTRICTED_TABLES = [
    'addon_products',
    'package_templates',
    'bookings',
    'booking_items',
    'invoices',
    'invoice_items',
    'patient_packages',
    'package_redemptions',
  ];

  it('defines all 13 required domain tables and enums', () => {
    for (const table of ALL_TABLES) {
      expect(schemaSql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`, 'i'));
    }

    expect(schemaSql).toMatch(/CREATE TYPE public\.payment_status AS ENUM\s*\(\s*'unpaid',\s*'paid',\s*'void'\s*\)/i);
    expect(schemaSql).toMatch(
      /CREATE TYPE public\.invoice_item_source_type AS ENUM\s*\(\s*'service',\s*'addon',\s*'package_purchase',\s*'package_redemption',\s*'custom'\s*\)/i
    );
  });

  it('enforces key domain columns and non-negative constraints', () => {
    expect(schemaSql).toMatch(/\bis_starting_price\s+boolean\b/i);
    expect(schemaSql).toMatch(/\btrack_stock\s+boolean\b/i);
    expect(schemaSql).toMatch(/\bstock_qty\s+integer\b/i);
    expect(schemaSql).toMatch(/\blow_stock_threshold\s+integer\b/i);
    expect(schemaSql).toMatch(/CHECK\s*\(NOT track_stock OR \(stock_qty IS NOT NULL AND stock_qty >= 0\)\)/i);
    expect(schemaSql).toMatch(/\bremaining_sessions\s+integer\s+NOT NULL\s+CHECK\s*\(remaining_sessions >= 0\)/i);
    expect(schemaSql).toMatch(/\btotal_duration_minutes\s+integer\b/i);
    expect(schemaSql).toMatch(/\bslot_span\s+integer\b/i);
    expect(schemaSql).toMatch(/\bend_time\s+text\b/i);
    expect(schemaSql).toMatch(/\bcash_received\s+integer\b/i);
    expect(schemaSql).toMatch(/\bchange_amount\s+integer\b/i);
    expect(schemaSql).toMatch(/invoices_paid_requires_payment_method/i);
    expect(schemaSql).toMatch(/\bsort_order\s+integer\b/i);
    expect(schemaSql).toMatch(/"open_time":\s*"09:30"/i);
    expect(schemaSql).toMatch(/"close_time":\s*"18:00"/i);
  });

  it('strictly excludes non-goal columns (komisi, multi-branch, PPN/tax)', () => {
    const tableBlocks = schemaSql.match(/CREATE TABLE IF NOT EXISTS public\.[a-z_]+\s*\([\s\S]*?\);/gi) ?? [];
    expect(tableBlocks.length).toBe(ALL_TABLES.length);

    for (const block of tableBlocks) {
      expect(block).not.toMatch(/\b(komisi|commission|doctor_fee|therapist_fee)\b/i);
      expect(block).not.toMatch(/\b(branch_id|branch_name|location_id)\b/i);
      expect(block).not.toMatch(/\b(ppn|tax_rate|tax_amount|service_charge)\b/i);
    }
  });

  it('enables RLS on every single table and isolates anon from PII and internal tables', () => {
    for (const table of ALL_TABLES) {
      expect(schemaSql).toMatch(
        new RegExp(`ALTER TABLE public\\.${table}\\s+ENABLE ROW LEVEL SECURITY;`, 'i')
      );
      expect(schemaSql).toMatch(
        new RegExp(`CREATE POLICY ${table}_admin_all\\s+ON public\\.${table}\\s+FOR ALL\\s+TO authenticated`, 'i')
      );
    }

    for (const table of PUBLIC_READ_TABLES) {
      expect(schemaSql).toMatch(
        new RegExp(`CREATE POLICY ${table}_anon_select\\s+ON public\\.${table}\\s+FOR SELECT\\s+TO anon`, 'i')
      );
      expect(schemaSql).not.toMatch(
        new RegExp(`CREATE POLICY [a-z_]+\\s+ON public\\.${table}\\s+FOR (INSERT|UPDATE|DELETE|ALL)\\s+TO anon`, 'i')
      );
    }

    for (const table of RESTRICTED_TABLES) {
      expect(schemaSql).toMatch(new RegExp(`REVOKE ALL ON public\\.${table} FROM anon;`, 'i'));
      expect(schemaSql).not.toMatch(
        new RegExp(`CREATE POLICY [a-z_]+\\s+ON public\\.${table}[\\s\\S]{0,120}?TO anon\\b`, 'i')
      );
    }
  });

  it('adds bookings to supabase_realtime publication and creates core indexes', () => {
    expect(schemaSql).toMatch(/ALTER PUBLICATION supabase_realtime ADD TABLE public\.bookings;/i);
    expect(schemaSql).toMatch(/ON public\.bookings\s*\(booking_date,\s*slot_time,\s*end_time,\s*status\)/i);
    expect(schemaSql).toMatch(/ON public\.invoices\s*\(payment_status,\s*paid_at\)/i);
    expect(schemaSql).toMatch(/ON public\.patient_packages\s*\(patient_phone,\s*status\)/i);
  });
});

describe('Atomic Postgres RPC Contracts (0002_rpc_functions.sql)', () => {
  const ALL_RPCS = [
    'get_available_slots',
    'create_booking_atomic',
    'reschedule_booking_atomic',
    'cancel_booking_safe',
    'ensure_invoice_for_booking',
    'save_invoice_atomic',
    'check_schedule_conflicts',
  ];

  const PUBLIC_RPCS = ['get_available_slots', 'create_booking_atomic'];
  const ADMIN_ONLY_RPCS = [
    'reschedule_booking_atomic',
    'cancel_booking_safe',
    'ensure_invoice_for_booking',
    'save_invoice_atomic',
    'check_schedule_conflicts',
  ];

  it('defines all 7 RPCs as SECURITY DEFINER with fixed search_path = public and REVOKE ALL FROM PUBLIC', () => {
    for (const fn of ALL_RPCS) {
      const body = extractFunctionBody(rpcSql, fn);
      expect(body).toMatch(/SECURITY DEFINER/i);
      expect(body).toMatch(/SET search_path = public/i);
      expect(rpcSql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC;`, 'i'));
    }
  });

  it('grants anon execute ONLY to get_available_slots and create_booking_atomic', () => {
    for (const fn of PUBLIC_RPCS) {
      expect(rpcSql).toMatch(
        new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO anon, authenticated;`, 'i')
      );
    }

    for (const fn of ADMIN_ONLY_RPCS) {
      expect(rpcSql).toMatch(
        new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated;`, 'i')
      );
      expect(rpcSql).not.toMatch(
        new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO [^;]*\\banon\\b`, 'i')
      );
    }
  });

  it('enforces auth.uid() admin guard inside every admin-only RPC', () => {
    for (const fn of ADMIN_ONLY_RPCS) {
      const body = extractFunctionBody(rpcSql, fn);
      expect(body).toMatch(/IF\s+auth\.uid\(\)\s+IS\s+NULL\s+THEN/i);
      expect(body).toMatch(/UNAUTHORIZED/i);
    }
  });

  it('uses per-date pg_advisory_xact_lock for concurrent booking and reschedule serialization (Review Focus #1)', () => {
    const createBody = extractFunctionBody(rpcSql, 'create_booking_atomic');
    const rescheduleBody = extractFunctionBody(rpcSql, 'reschedule_booking_atomic');

    expect(createBody).toMatch(/pg_advisory_xact_lock\s*\(\s*hashtext\s*\(\s*p_date::text\s*\)\s*\)/i);
    expect(rescheduleBody).toMatch(/pg_advisory_xact_lock\s*\(\s*hashtext\s*\(\s*p_new_date::text\s*\)\s*\)/i);
    expect(createBody).toMatch(/SLOT_FULL/);
    expect(createBody).toMatch(/DATE_CLOSED/);
    expect(createBody).toMatch(/INVALID_SLOT/);
    expect(createBody).toMatch(/FROM public\.services/i);
  });

  it('preserves original paid_at, applies stock & redemption deltas, and guards void on used packages (Review Focus #2 & #5)', () => {
    const saveBody = extractFunctionBody(rpcSql, 'save_invoice_atomic');
    const cancelBody = extractFunctionBody(rpcSql, 'cancel_booking_safe');

    // Original paid_at preservation unless explicit override supplied
    expect(saveBody).toMatch(/COALESCE\s*\(\s*p_paid_at_override\s*,\s*v_invoice\.paid_at/i);

    // Atomic stock and package redemption delta handling + negative guards
    expect(saveBody).toMatch(/INSUFFICIENT_STOCK/);
    expect(saveBody).toMatch(/INSUFFICIENT_PACKAGE_SESSIONS/);
    expect(saveBody).toMatch(/PACKAGE_ALREADY_USED/);
    expect(saveBody).toMatch(/UPDATE public\.bookings[\s\S]*?SET status = 'completed'/i);

    // Cancel paid booking guard
    expect(cancelBody).toMatch(/INVOICE_PAID_MUST_VOID/);
  });

  it('computes slot boundaries in clinic timezone and normalizes Indonesian phones (Review Focus #3 & #4)', () => {
    const slotHelper = extractFunctionBody(rpcSql, '_compute_slot_availability');
    const createBody = extractFunctionBody(rpcSql, 'create_booking_atomic');
    const phoneHelper = extractFunctionBody(rpcSql, '_normalize_phone_id');

    expect(slotHelper).toMatch(/now\(\)\s+AT\s+TIME\s+ZONE\s+v_settings\.timezone/i);
    expect(createBody).toMatch(/public\._normalize_phone_id\s*\(\s*p_patient_phone\s*\)/i);
    expect(phoneHelper).toMatch(/\^62\[0-9\]\{8,13\}\$/);
  });
});

describe('Aceh Demo Seed Contracts (supabase/seed.sql)', () => {
  it('is idempotent, uses Asia/Jakarta WIB hours, and avoids fabricated names or em-dashes', () => {
    expect(seedSql).toMatch(/ON CONFLICT/i);
    expect(seedSql).toMatch(/'Asia\/Jakarta'/);
    expect(seedSql).toMatch(/"09:30"/);
    expect(seedSql).toMatch(/"18:00"/);
    expect(seedSql).toMatch(/"17:00"/);
    expect(seedSql).toMatch(/track_stock/i);
    expect(seedSql).toMatch(/package_templates/i);
    expect(seedSql).not.toContain('\u2014');
  });
});

// ----------------------------------------------------------------------------
// Optional Live Supabase Integration Smoke Suite (Env-Gated)
// Set TEST_SUPABASE_URL, TEST_SUPABASE_ANON_KEY, TEST_SUPABASE_SERVICE_ROLE_KEY
// against a disposable Supabase instance with 0001, 0002, and seed applied.
// ----------------------------------------------------------------------------

const LIVE_URL = process.env.TEST_SUPABASE_URL;
const LIVE_ANON_KEY = process.env.TEST_SUPABASE_ANON_KEY;
const LIVE_SERVICE_KEY = process.env.TEST_SUPABASE_SERVICE_ROLE_KEY;
const hasLiveEnv = Boolean(LIVE_URL && LIVE_ANON_KEY && LIVE_SERVICE_KEY);

describe.skipIf(!hasLiveEnv)('Live Supabase RPC & RLS Integration (Review Focus #1-#5)', () => {
  it('denies direct anon SELECT on bookings and exposes slots via get_available_slots RPC', async () => {
    if (!LIVE_URL || !LIVE_ANON_KEY) {
      return;
    }

    const bookingsRes = await fetch(`${LIVE_URL}/rest/v1/bookings?select=id`, {
      headers: {
        apikey: LIVE_ANON_KEY,
        Authorization: `Bearer ${LIVE_ANON_KEY}`,
      },
    });
    expect([401, 403]).toContain(bookingsRes.status);

    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const slotsRes = await fetch(`${LIVE_URL}/rest/v1/rpc/get_available_slots`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: LIVE_ANON_KEY,
        Authorization: `Bearer ${LIVE_ANON_KEY}`,
      },
      body: JSON.stringify({ p_date: tomorrow, p_duration_minutes: 60 }),
    });
    expect(slotsRes.status).toBe(200);
    const slots = (await slotsRes.json()) as Array<{
      slot_time: string;
      end_time: string;
      remaining_capacity: number;
    }>;
    expect(Array.isArray(slots)).toBe(true);
    for (const slot of slots) {
      expect(slot.remaining_capacity).toBeGreaterThanOrEqual(0);
    }
  });

  it('rejects anon calls to admin-only RPCs', async () => {
    if (!LIVE_URL || !LIVE_ANON_KEY) {
      return;
    }

    const cancelRes = await fetch(`${LIVE_URL}/rest/v1/rpc/cancel_booking_safe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: LIVE_ANON_KEY,
        Authorization: `Bearer ${LIVE_ANON_KEY}`,
      },
      body: JSON.stringify({ p_booking_id: '00000000-0000-0000-0000-000000000000' }),
    });
    expect([401, 403, 400]).toContain(cancelRes.status);
  });
});
