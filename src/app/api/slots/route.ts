import { NextRequest, NextResponse } from "next/server";
import type { AvailableSlot } from "@/lib/types";
import { clampRemainingCapacity } from "@/lib/time";
import { slotsQuerySchema } from "@/lib/validation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  computeDemoAvailableSlots,
  hasSupabasePublicEnv,
} from "@/components/public/demo-data";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const parsed = slotsQuerySchema.safeParse({
    date: searchParams.get("date") ?? "",
    duration: searchParams.get("duration") ?? "",
  });

  if (!parsed.success) {
    const firstIssue =
      parsed.error.issues[0]?.message ??
      "Parameter tanggal atau durasi tidak valid.";
    return NextResponse.json(
      {
        error: "INVALID_QUERY",
        message: firstIssue,
      },
      { status: 400 },
    );
  }

  const { date, duration } = parsed.data;

  if (!hasSupabasePublicEnv()) {
    const slots = computeDemoAvailableSlots(date, duration);
    return NextResponse.json(
      { slots, demo: true },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("get_available_slots", {
      p_date: date,
      p_duration_minutes: duration,
    });

    if (error) {
      return NextResponse.json(
        {
          error: "SLOTS_UNAVAILABLE",
          message: "Gagal memuat ketersediaan jadwal. Silakan coba beberapa saat lagi.",
        },
        { status: 500 },
      );
    }

    const rows = Array.isArray(data) ? (data as AvailableSlot[]) : [];
    const slots: AvailableSlot[] = rows.map((row) => ({
      slot_time: String(row.slot_time),
      end_time: String(row.end_time),
      remaining_capacity: clampRemainingCapacity(Number(row.remaining_capacity)),
    }));

    return NextResponse.json(
      { slots },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch {
    return NextResponse.json(
      {
        error: "SLOTS_UNAVAILABLE",
        message: "Terjadi kendala saat memeriksa slot jadwal. Silakan coba lagi.",
      },
      { status: 500 },
    );
  }
}
