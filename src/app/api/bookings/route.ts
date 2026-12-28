import { NextRequest, NextResponse } from "next/server";
import { checkBotId } from "botid/server";
import type { CreateBookingRpcItem, CreateBookingRpcResult } from "@/lib/types";
import { normalizePhoneID } from "@/lib/phone";
import { checkHoneypotAndRateLimit, extractClientIp } from "@/lib/rate-limit";
import { createBookingSchema } from "@/lib/validation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  createDemoBooking,
  hasSupabasePublicEnv,
} from "@/components/public/demo-data";

export const dynamic = "force-dynamic";

const MAX_BOOKING_BODY_BYTES = 16_384;

function mapBookingRpcError(rawMessage: string): {
  status: number;
  error: string;
  message: string;
} {
  const upper = rawMessage.toUpperCase();

  if (upper.includes("SLOT_FULL")) {
    return {
      status: 409,
      error: "SLOT_FULL",
      message:
        "Kapasitas slot pada jam tersebut sudah penuh. Silakan pilih jam lain yang tersedia.",
    };
  }

  if (upper.includes("DATE_CLOSED")) {
    return {
      status: 400,
      error: "DATE_CLOSED",
      message:
        "Klinik tidak beroperasi pada tanggal yang dipilih. Silakan pilih tanggal lain.",
    };
  }

  if (upper.includes("INVALID_SLOT")) {
    return {
      status: 400,
      error: "INVALID_SLOT",
      message:
        "Jam yang dipilih tidak tersedia, memotong jam istirahat, atau melewati batas waktu pemesanan.",
    };
  }

  if (upper.includes("INVALID_SERVICE")) {
    return {
      status: 400,
      error: "INVALID_SERVICE",
      message:
        "Salah satu perawatan yang dipilih sudah tidak tersedia. Muat ulang halaman lalu coba lagi.",
    };
  }

  if (
    upper.includes("INVALID_PHONE") ||
    upper.includes("INVALID_PATIENT_NAME") ||
    upper.includes("INVALID_ITEMS")
  ) {
    return {
      status: 400,
      error: "VALIDATION_ERROR",
      message: "Data reservasi belum sesuai format. Periksa kembali isian formulir Anda.",
    };
  }

  return {
    status: 500,
    error: "BOOKING_FAILED",
    message:
      "Terjadi kendala saat menyimpan reservasi Anda. Silakan coba lagi atau hubungi admin via WhatsApp.",
  };
}

export async function POST(request: NextRequest) {
  if (process.env.VERCEL === "1") {
    try {
      const verification = await checkBotId();
      if (verification.isBot) {
        return NextResponse.json(
          {
            error: "BOT_DETECTED",
            message:
              "Permintaan tidak dapat diverifikasi oleh sistem keamanan otomatis. Silakan muat ulang halaman lalu coba lagi.",
          },
          { status: 403 },
        );
      }
    } catch {
      // Fail closed only when BotID returns an explicit bot verdict
    }
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_BOOKING_BODY_BYTES) {
      return NextResponse.json(
        {
          error: "PAYLOAD_TOO_LARGE",
          message: "Ukuran data permintaan melebihi batas yang diizinkan.",
        },
        { status: 413 },
      );
    }
  }

  let rawBody: unknown;
  try {
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_BOOKING_BODY_BYTES) {
      return NextResponse.json(
        {
          error: "PAYLOAD_TOO_LARGE",
          message: "Ukuran data permintaan melebihi batas yang diizinkan.",
        },
        { status: 413 },
      );
    }
    rawBody = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      {
        error: "INVALID_JSON",
        message: "Format data permintaan tidak valid.",
      },
      { status: 400 },
    );
  }

  const honeypotValue =
    rawBody &&
    typeof rawBody === "object" &&
    "website" in rawBody &&
    typeof (rawBody as { website?: unknown }).website === "string"
      ? (rawBody as { website: string }).website
      : undefined;

  const clientIp = extractClientIp(request.headers);
  const guard = checkHoneypotAndRateLimit(clientIp, honeypotValue);

  if (!guard.allowed) {
    if (guard.reason === "rate_limit") {
      const retryAfter = guard.retryAfterSeconds ?? 60;
      return NextResponse.json(
        {
          error: "RATE_LIMITED",
          message:
            "Terlalu banyak permintaan reservasi dalam waktu singkat. Mohon tunggu sebentar lalu coba lagi.",
          retryAfterSeconds: retryAfter,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfter) },
        },
      );
    }

    return NextResponse.json(
      {
        error: "INVALID_REQUEST",
        message: "Permintaan tidak dapat diproses.",
      },
      { status: 400 },
    );
  }

  const parsed = createBookingSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const fieldKey = issue.path[0] ? String(issue.path[0]) : "form";
      if (!fieldErrors[fieldKey]) {
        fieldErrors[fieldKey] = issue.message;
      }
    }
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message:
          parsed.error.issues[0]?.message ??
          "Periksa kembali isian formulir reservasi Anda.",
        fieldErrors,
      },
      { status: 400 },
    );
  }

  let normalizedPhone: string;
  try {
    normalizedPhone = normalizePhoneID(parsed.data.patientPhone);
  } catch {
    return NextResponse.json(
      {
        error: "VALIDATION_ERROR",
        message: "Format nomor WhatsApp Indonesia tidak valid (contoh: 0812xxxxxxxx).",
        fieldErrors: {
          patientPhone:
            "Format nomor WhatsApp Indonesia tidak valid (contoh: 0812xxxxxxxx).",
        },
      },
      { status: 400 },
    );
  }

  const rpcItems: CreateBookingRpcItem[] = parsed.data.items.map((item) => ({
    service_id: item.serviceId,
    qty: item.qty,
  }));

  if (!hasSupabasePublicEnv()) {
    const demoResult = createDemoBooking({
      date: parsed.data.date,
      slotTime: parsed.data.slotTime,
      items: rpcItems,
    });

    if (!demoResult.ok) {
      const status = demoResult.code === "SLOT_FULL" ? 409 : 400;
      return NextResponse.json(
        {
          error: demoResult.code,
          message: demoResult.message,
        },
        { status },
      );
    }

    return NextResponse.json(
      {
        bookingCode: demoResult.bookingCode,
        endTime: demoResult.endTime,
        slotSpan: demoResult.slotSpan,
        totalDurationMinutes: demoResult.totalDurationMinutes,
        demo: true,
      },
      { status: 201 },
    );
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("create_booking_atomic", {
      p_date: parsed.data.date,
      p_slot_time: parsed.data.slotTime,
      p_patient_name: parsed.data.patientName,
      p_patient_phone: normalizedPhone,
      p_notes: parsed.data.notes ?? null,
      p_visit_type: parsed.data.visitType ?? null,
      p_items: rpcItems,
    });

    if (error) {
      const mapped = mapBookingRpcError(error.message ?? "");
      return NextResponse.json(
        {
          error: mapped.error,
          message: mapped.message,
        },
        { status: mapped.status },
      );
    }

    const result = data as CreateBookingRpcResult | null;
    if (!result || !result.booking_code) {
      return NextResponse.json(
        {
          error: "BOOKING_FAILED",
          message:
            "Reservasi tidak dapat dikonfirmasi saat ini. Silakan coba lagi.",
        },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        bookingCode: result.booking_code,
        endTime: result.end_time,
        slotSpan: result.slot_span,
        totalDurationMinutes: result.total_duration_minutes,
      },
      { status: 201 },
    );
  } catch {
    return NextResponse.json(
      {
        error: "BOOKING_FAILED",
        message:
          "Terjadi kendala pada layanan reservasi. Silakan coba lagi atau hubungi admin via WhatsApp.",
      },
      { status: 500 },
    );
  }
}
