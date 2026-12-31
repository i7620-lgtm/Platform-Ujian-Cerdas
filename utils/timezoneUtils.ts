import type { IndonesianTimezone } from "../types";

/**
 * Mendeteksi zona waktu Indonesia (WIB, WITA, atau WIT) dari browser/perangkat saat ini.
 */
export const detectUserIndonesianTimezone = (): IndonesianTimezone => {
  try {
    const tzName = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    const lower = tzName.toLowerCase();

    // Deteksi berdasarkan nama region IANA
    if (
      lower.includes("makassar") ||
      lower.includes("ujung_pandang") ||
      lower.includes("bali") ||
      lower.includes("denpasar") ||
      lower.includes("manado") ||
      lower.includes("mataram") ||
      lower.includes("kupang")
    ) {
      return "WITA";
    }

    if (
      lower.includes("jayapura") ||
      lower.includes("ambon") ||
      lower.includes("papua") ||
      lower.includes("maluku")
    ) {
      return "WIT";
    }

    if (lower.includes("jakarta") || lower.includes("pontianak")) {
      return "WIB";
    }

    // Deteksi sekunder via offset menit UTC (getTimezoneOffset bernilai negatif untuk UTC+)
    const offsetMin = new Date().getTimezoneOffset();
    const utcHours = -offsetMin / 60;

    if (Math.round(utcHours) === 8) return "WITA";
    if (Math.round(utcHours) === 9) return "WIT";
    if (Math.round(utcHours) === 7) return "WIB";
  } catch {
    // Fallback aman jika browser tidak mendukung Intl
  }

  return "WIB";
};

/**
 * Mendapatkan offset jam UTC untuk zona waktu Indonesia (+7, +8, +9).
 */
export const getTimezoneOffsetHours = (tz: IndonesianTimezone = "WIB"): number => {
  switch (tz) {
    case "WIT":
      return 9;
    case "WITA":
      return 8;
    case "WIB":
    default:
      return 7;
  }
};

/**
 * Label ramah zona waktu beserta offset UTC.
 */
export const getTimezoneLabel = (tz: IndonesianTimezone = "WIB"): string => {
  switch (tz) {
    case "WIT":
      return "WIT (UTC+9)";
    case "WITA":
      return "WITA (UTC+8)";
    case "WIB":
    default:
      return "WIB (UTC+7)";
  }
};

/**
 * Normalisasi string tanggal apapun ke format bersih YYYY-MM-DD.
 * Menghindari bug perbandingan akibat timestamp ISO (misal '2026-10-12T07:30:00Z').
 */
export const normalizeDateString = (rawDate?: string): string => {
  if (!rawDate) {
    const d = new Date();
    const y = d.getFullYear();
    const m = (d.getMonth() + 1).toString().padStart(2, "0");
    const day = d.getDate().toString().padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  const trimmed = rawDate.trim();
  if (trimmed.includes("T")) {
    const part = trimmed.split("T")[0];
    if (part && part.length === 10) return part;
  }

  // Jika sudah format YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }

  // Fallback parsing date
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = (parsed.getMonth() + 1).toString().padStart(2, "0");
    const day = parsed.getDate().toString().padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  return trimmed;
};

/**
 * Mengonversi nilai tanggal mentah (termasuk ISO timestamp UTC) ke format yyyy-MM-dd
 * yang valid untuk <input type="date"> sesuai zona waktu Indonesia target.
 */
export const formatForDateInput = (
  rawDate?: string,
  tz: IndonesianTimezone = "WIB"
): string => {
  if (!rawDate) {
    return formatDateInIndonesianTimezone(Date.now(), tz);
  }
  const trimmed = rawDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.includes("T")) {
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) {
      return formatDateInIndonesianTimezone(parsed.getTime(), tz);
    }
  }
  return normalizeDateString(trimmed);
};

/**
 * Mengonversi tanggal (YYYY-MM-DD), jam (HH:mm), dan zona waktu menjadi absolute epoch timestamp (ms).
 * Memastikan perhitungan waktu tidak terdistorsi oleh perbedaan zona waktu lokal perangkat klien.
 */
export const toAbsoluteUtcTimestamp = (
  dateStr: string,
  timeStr: string = "00:00",
  tz: IndonesianTimezone = "WIB",
  isEndOfMinute: boolean = false
): number => {
  let cleanDate = formatForDateInput(dateStr, tz);
  const timeParts = timeStr.trim().split(":");
  const rawH = Math.max(0, parseInt(timeParts[0] || "0", 10) || 0);
  const rawM = Math.max(0, parseInt(timeParts[1] || "0", 10) || 0);

  let finalH: number;
  let finalM: number;
  let finalS: string;

  if (rawH === 24 && rawM === 0 && isEndOfMinute) {
    // 24:00 as an inclusive end-of-day boundary stays at 23:59:59.999 of the same date
    finalH = 23;
    finalM = 59;
    finalS = "59.999";
  } else {
    const totalMins = rawH * 60 + rawM;
    const daysToAdd = Math.floor(totalMins / 1440);
    const wrappedMins = totalMins % 1440;
    finalH = Math.floor(wrappedMins / 60);
    finalM = wrappedMins % 60;
    finalS = isEndOfMinute ? "59.999" : "00";

    if (daysToAdd > 0 && /^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      const [y, mo, d] = cleanDate.split("-").map(Number);
      const shifted = new Date(Date.UTC(y, mo - 1, d + daysToAdd));
      cleanDate = shifted.toISOString().slice(0, 10);
    }
  }

  const h = finalH.toString().padStart(2, "0");
  const m = finalM.toString().padStart(2, "0");
  const offsetHours = getTimezoneOffsetHours(tz);
  const offsetStr = `+${offsetHours.toString().padStart(2, "0")}:00`;

  const isoWithOffset = `${cleanDate}T${h}:${m}:${finalS}${offsetStr}`;
  const timestamp = Date.parse(isoWithOffset);

  if (isNaN(timestamp)) {
    // Fallback jika format gagal diparse
    return Date.now();
  }

  return timestamp;
};

/**
 * Mengonversi waktu "HH:mm" dari zona waktu sumber (fromTz) ke zona waktu target (toTz).
 */
export const convertTimeBetweenTimezones = (
  timeStr: string,
  fromTz: IndonesianTimezone = "WIB",
  toTz: IndonesianTimezone = "WIB"
): string => {
  if (fromTz === toTz || !timeStr) return timeStr;

  const parts = timeStr.trim().split(":");
  const h = parseInt(parts[0] || "0", 10) || 0;
  const m = parseInt(parts[1] || "0", 10) || 0;

  const diffHours = getTimezoneOffsetHours(toTz) - getTimezoneOffsetHours(fromTz);
  let convertedH = (h + diffHours) % 24;
  if (convertedH < 0) convertedH += 24;

  return `${convertedH.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
};

/**
 * Menghasilkan teks konversi waktu lokal siswa jika zona waktu siswa berbeda dengan zona waktu ujian guru.
 * Contoh: "Setara 07:00 - 09:00 WIB di perangkat Anda"
 */
export const getStudentTimezoneNotice = (
  startTime: string,
  endTime: string,
  examTz: IndonesianTimezone = "WIB",
  studentTz: IndonesianTimezone = detectUserIndonesianTimezone()
): string | null => {
  if (examTz === studentTz) return null;

  const localStart = convertTimeBetweenTimezones(startTime, examTz, studentTz);
  const localEnd = convertTimeBetweenTimezones(endTime, examTz, studentTz);

  return `Setara pukul ${localStart} - ${localEnd} ${studentTz} di perangkat Anda`;
};

const getShiftedDateForTimezone = (
  epochMs: number,
  tz: IndonesianTimezone = "WIB",
): Date => {
  const offsetMs = getTimezoneOffsetHours(tz) * 3600_000;
  return new Date(epochMs + offsetMs);
};

const ID_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

/**
 * Menghasilkan tanggal YYYY-MM-DD sesuai zona waktu Indonesia target (tanpa bias timezone lokal perangkat).
 */
export const formatDateInIndonesianTimezone = (
  dateInput: Date | number = Date.now(),
  tz: IndonesianTimezone = "WIB",
): string => {
  const ms = typeof dateInput === "number" ? dateInput : dateInput.getTime();
  const d = getShiftedDateForTimezone(ms, tz);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

/**
 * Menghasilkan jam HH:mm sesuai zona waktu Indonesia target (tanpa bias timezone lokal perangkat).
 */
export const formatTimeInIndonesianTimezone = (
  dateInput: Date | number = Date.now(),
  tz: IndonesianTimezone = "WIB",
): string => {
  const ms = typeof dateInput === "number" ? dateInput : dateInput.getTime();
  const d = getShiftedDateForTimezone(ms, tz);
  const h = String(d.getUTCHours()).padStart(2, "0");
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  return `${h}:${m}`;
};

/**
 * Mengambil bagian tanggal (hari & bulan singkat Indonesia) dalam zona waktu ujian.
 */
export const getDateBadgeInIndonesianTimezone = (
  epochMs: number,
  tz: IndonesianTimezone = "WIB",
): { day: number; monthShort: string } => {
  const d = getShiftedDateForTimezone(epochMs, tz);
  return {
    day: d.getUTCDate(),
    monthShort: ID_MONTHS_SHORT[d.getUTCMonth()] || "Jan",
  };
};
/**
 * Memetakan zona waktu Indonesia (WIB/WITA/WIT) ke nama IANA resmi untuk Intl/toLocaleString.
 */
export const getIanaIndonesianTimezone = (
  tz: IndonesianTimezone = "WIB",
): string => {
  switch (tz) {
    case "WIT":
      return "Asia/Jayapura";
    case "WITA":
      return "Asia/Makassar";
    case "WIB":
    default:
      return "Asia/Jakarta";
  }
};

/**
 * Memformat tanggal ujian untuk tampilan manusia dalam zona waktu Indonesia target
 * (tanpa tergeser oleh zona waktu lokal browser/perangkat).
 */
export const formatIndonesianDisplayDate = (
  rawDate?: string | number | Date,
  tz: IndonesianTimezone = "WIB",
  options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
  },
): string => {
  if (rawDate === undefined || rawDate === null || rawDate === "") return "";

  if (typeof rawDate === "string") {
    const trimmed = rawDate.trim();
    const ymdMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (ymdMatch) {
      const y = Number(ymdMatch[1]);
      const m = Number(ymdMatch[2]);
      const day = Number(ymdMatch[3]);
      const utcDate = new Date(Date.UTC(y, m - 1, day, 12, 0, 0));
      return utcDate.toLocaleDateString("id-ID", {
        ...options,
        timeZone: "UTC",
      });
    }
  }

  const parsed = rawDate instanceof Date ? rawDate : new Date(rawDate);
  if (isNaN(parsed.getTime())) return "";

  return parsed.toLocaleDateString("id-ID", {
    ...options,
    timeZone: getIanaIndonesianTimezone(tz),
  });
};

/**
 * Memformat tanggal & jam ujian untuk tampilan/ekspor dalam zona waktu Indonesia target.
 */
export const formatIndonesianDisplayDateTime = (
  rawDate?: string | number | Date,
  tz: IndonesianTimezone = "WIB",
): string => {
  if (rawDate === undefined || rawDate === null || rawDate === "") return "";
  const parsed = rawDate instanceof Date ? rawDate : new Date(rawDate);
  if (isNaN(parsed.getTime())) return "";

  return parsed.toLocaleString("id-ID", {
    timeZone: getIanaIndonesianTimezone(tz),
  });
};
