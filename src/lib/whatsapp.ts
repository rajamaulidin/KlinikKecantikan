import { formatIDR } from "./money";
import { normalizePhoneID } from "./phone";

export type BookingWhatsAppTemplate =
  | "pending"
  | "confirmed"
  | "rescheduled"
  | "cancelled"
  | "inquiry";

export interface BookingWhatsAppParams {
  phone: string;
  template: BookingWhatsAppTemplate;
  clinicName: string;
  bookingCode?: string;
  patientName?: string;
  date?: string;
  time?: string;
  endTime?: string;
  timezoneLabel?: string;
  treatments?: string[];
}

export interface ReceiptWhatsAppItem {
  name: string;
  qty: number;
  lineTotal: number;
  note?: string;
}

export interface ReceiptWhatsAppParams {
  clinicName: string;
  clinicAddress?: string;
  patientPhone: string;
  patientName: string;
  invoiceNumber: string;
  paidAt: string;
  items: ReceiptWhatsAppItem[];
  subtotal: number;
  discountAmount: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatusLabel?: string;
  cashReceived?: number | null;
  changeAmount?: number | null;
  footer: string;
}

function formatScheduleLine(
  date?: string,
  time?: string,
  endTime?: string,
  timezoneLabel: string = "WIB",
): string | null {
  if (!date && !time) return null;
  const timeRange = time
    ? endTime
      ? `${time} - ${endTime} ${timezoneLabel}`
      : `${time} ${timezoneLabel}`
    : "";
  return [date, timeRange].filter(Boolean).join(" pukul ");
}

export function buildBookingWhatsAppUrl(params: BookingWhatsAppParams): string {
  const normalizedPhone = normalizePhoneID(params.phone);
  const tz = params.timezoneLabel ?? "WIB";
  const schedule = formatScheduleLine(params.date, params.time, params.endTime, tz);
  const treatmentList =
    params.treatments && params.treatments.length > 0
      ? params.treatments.join(", ")
      : undefined;

  const lines: string[] = [];

  switch (params.template) {
    case "pending": {
      lines.push(`Halo Admin ${params.clinicName},`);
      lines.push("Saya telah melakukan reservasi online dengan detail berikut:");
      if (params.bookingCode) lines.push(`Kode Booking: ${params.bookingCode}`);
      if (params.patientName) lines.push(`Nama: ${params.patientName}`);
      if (schedule) lines.push(`Jadwal: ${schedule}`);
      if (treatmentList) lines.push(`Perawatan: ${treatmentList}`);
      lines.push("Status saat ini: Menunggu Konfirmasi Admin. Mohon konfirmasinya, terima kasih.");
      break;
    }
    case "confirmed": {
      const greeting = params.patientName
        ? `Halo Kak ${params.patientName},`
        : "Halo Kak,";
      lines.push(greeting);
      lines.push(`Reservasi Anda di ${params.clinicName} telah DIKONFIRMASI.`);
      if (params.bookingCode) lines.push(`Kode Booking: ${params.bookingCode}`);
      if (schedule) lines.push(`Jadwal: ${schedule}`);
      if (treatmentList) lines.push(`Perawatan: ${treatmentList}`);
      lines.push("Mohon hadir 10 menit sebelum jadwal. Jika ada perubahan, silakan kabari kami melalui chat ini.");
      break;
    }
    case "rescheduled": {
      const greeting = params.patientName
        ? `Halo Kak ${params.patientName},`
        : "Halo Kak,";
      lines.push(greeting);
      lines.push(`Jadwal reservasi Anda di ${params.clinicName} telah diperbarui.`);
      if (params.bookingCode) lines.push(`Kode Booking: ${params.bookingCode}`);
      if (schedule) lines.push(`Jadwal Baru: ${schedule}`);
      if (treatmentList) lines.push(`Perawatan: ${treatmentList}`);
      lines.push("Terima kasih atas pengertiannya, sampai jumpa di klinik.");
      break;
    }
    case "cancelled": {
      const greeting = params.patientName
        ? `Halo Kak ${params.patientName},`
        : "Halo Kak,";
      lines.push(greeting);
      lines.push(`Reservasi Anda di ${params.clinicName} telah dibatalkan.`);
      if (params.bookingCode) lines.push(`Kode Booking: ${params.bookingCode}`);
      if (schedule) lines.push(`Jadwal Sebelumnya: ${schedule}`);
      lines.push("Jika ingin menjadwalkan ulang kunjungan, silakan hubungi kami kembali.");
      break;
    }
    case "inquiry": {
      lines.push(`Halo Admin ${params.clinicName},`);
      if (treatmentList) {
        lines.push(`Saya ingin bertanya mengenai layanan ${treatmentList} dan jadwal yang tersedia.`);
      } else {
        lines.push("Saya ingin bertanya mengenai layanan perawatan dan jadwal kunjungan yang tersedia.");
      }
      break;
    }
  }

  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(lines.join("\n"))}`;
}

export function buildReceiptWhatsAppUrl(params: ReceiptWhatsAppParams): string {
  const normalizedPhone = normalizePhoneID(params.patientPhone);
  const statusLabel = params.paymentStatusLabel ?? "Lunas";

  const lines: string[] = [
    `*STRUK DIGITAL - ${params.clinicName}*`,
  ];

  if (params.clinicAddress) {
    lines.push(params.clinicAddress);
  }

  lines.push("------------------------------");
  lines.push(`No. Struk: ${params.invoiceNumber}`);
  lines.push(`Tanggal: ${params.paidAt}`);
  lines.push(`Pasien: ${params.patientName}`);
  lines.push(`Status: ${statusLabel}`);
  lines.push("------------------------------");
  lines.push("*Rincian Item:*");

  for (const item of params.items) {
    const baseLine = `- ${item.name} (${item.qty}x): ${formatIDR(item.lineTotal)}`;
    if (item.note && item.note.trim().length > 0) {
      lines.push(`${baseLine} (${item.note.trim()})`);
    } else {
      lines.push(baseLine);
    }
  }

  lines.push("------------------------------");
  lines.push(`Subtotal: ${formatIDR(params.subtotal)}`);
  if (params.discountAmount > 0) {
    lines.push(`Diskon: -${formatIDR(params.discountAmount)}`);
  }
  lines.push(`*Total Bayar: ${formatIDR(params.totalAmount)}*`);
  lines.push(`Metode Bayar: ${params.paymentMethod}`);

  if (
    params.cashReceived !== null &&
    params.cashReceived !== undefined &&
    Number.isFinite(params.cashReceived)
  ) {
    lines.push(`Uang Bayar: ${formatIDR(params.cashReceived)}`);
    if (
      params.changeAmount !== null &&
      params.changeAmount !== undefined &&
      Number.isFinite(params.changeAmount)
    ) {
      lines.push(`Kembalian: ${formatIDR(params.changeAmount)}`);
    }
  }

  lines.push("------------------------------");
  lines.push(params.footer);

  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(lines.join("\n"))}`;
}
