import type { ExamConfig, IndonesianTimezone } from "../../types";
import {
  getTimezoneOffsetHours,
  normalizeDateString,
} from "../../utils/timezoneUtils";

const MONTH_NAMES_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const SHORT_MONTH_NAMES_ID = [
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

export interface CalendarGridCell {
  dateStr: string;
  day: number;
  inCurrentMonth: boolean;
  isDisabled: boolean;
}

const pad2 = (n: number): string => String(n).padStart(2, "0");

export const toDateString = (year: number, monthIndex: number, day: number): string =>
  `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;

export const parseDateParts = (
  dateStr?: string,
): { year: number; monthIndex: number; day: number } | null => {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const monthIndex = parseInt(match[2], 10) - 1;
  const day = parseInt(match[3], 10);
  if (monthIndex < 0 || monthIndex > 11 || day < 1 || day > 31) return null;
  return { year, monthIndex, day };
};

/**
 * Extracts a clean YYYY-MM-DD date string from raw config date/ISO timestamp
 * in the exam's reference Indonesian timezone (WIB/WITA/WIT) so UTC midnight boundaries
 * never shift the date by 1 day.
 */
export const extractLocalExamDate = (
  rawDate?: string,
  tz: IndonesianTimezone = "WIB",
): string => {
  if (!rawDate || !rawDate.trim()) return "";
  const trimmed = rawDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.includes("T")) {
    const ms = Date.parse(trimmed);
    if (!Number.isNaN(ms)) {
      const shifted = new Date(ms + getTimezoneOffsetHours(tz) * 3600_000);
      return toDateString(
        shifted.getUTCFullYear(),
        shifted.getUTCMonth(),
        shifted.getUTCDate(),
      );
    }
  }
  return normalizeDateString(trimmed);
};

export const getExamDateBounds = (
  config?: Partial<ExamConfig> | null,
): { startDate: string; endDate: string } => {
  const tz: IndonesianTimezone = config?.timezone || "WIB";
  const startRaw = extractLocalExamDate(config?.startDate || config?.date, tz);
  const startDate = startRaw || normalizeDateString();
  const endRaw = extractLocalExamDate(config?.endDate || config?.date, tz);
  const endDate = endRaw && endRaw >= startDate ? endRaw : startDate;
  return { startDate, endDate };
};

export const clampDateToRange = (
  dateStr?: string,
  minDate?: string,
  maxDate?: string,
): string => {
  const clean = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : "";
  if (!clean) return minDate || maxDate || "";
  if (minDate && clean < minDate) return minDate;
  if (maxDate && clean > maxDate) return maxDate;
  return clean;
};

export const formatIndonesianMonthYear = (
  year: number,
  monthIndex: number,
): string => `${MONTH_NAMES_ID[monthIndex] || ""} ${year}`.trim();

export const formatIndonesianDateShort = (dateStr?: string): string => {
  const parts = parseDateParts(dateStr);
  if (!parts) return dateStr || "Pilih tanggal";
  return `${parts.day} ${SHORT_MONTH_NAMES_ID[parts.monthIndex]} ${parts.year}`;
};

export const formatIndonesianRangeCompact = (
  startDate?: string,
  endDate?: string,
): string => {
  const start = parseDateParts(startDate);
  const end = parseDateParts(endDate);
  if (!start) return "";
  if (!end || startDate === endDate) {
    return formatIndonesianDateShort(startDate);
  }
  if (start.year === end.year && start.monthIndex === end.monthIndex) {
    return `${start.day}–${end.day} ${SHORT_MONTH_NAMES_ID[start.monthIndex]} ${start.year}`;
  }
  return `${formatIndonesianDateShort(startDate)} – ${formatIndonesianDateShort(endDate)}`;
};

export const canNavigatePrevMonth = (
  year: number,
  monthIndex: number,
  minDate?: string,
): boolean => {
  if (!minDate) return true;
  const prevYear = monthIndex === 0 ? year - 1 : year;
  const prevMonth = monthIndex === 0 ? 11 : monthIndex - 1;
  const daysInPrevMonth = new Date(Date.UTC(prevYear, prevMonth + 1, 0)).getUTCDate();
  const lastDayOfPrevMonth = toDateString(prevYear, prevMonth, daysInPrevMonth);
  return lastDayOfPrevMonth >= minDate;
};

export const canNavigateNextMonth = (
  year: number,
  monthIndex: number,
  maxDate?: string,
): boolean => {
  if (!maxDate) return true;
  const nextYear = monthIndex === 11 ? year + 1 : year;
  const nextMonth = monthIndex === 11 ? 0 : monthIndex + 1;
  const firstDayOfNextMonth = toDateString(nextYear, nextMonth, 1);
  return firstDayOfNextMonth <= maxDate;
};

export const buildCalendarMonthGrid = (
  year: number,
  monthIndex: number,
  minDate?: string,
  maxDate?: string,
): CalendarGridCell[] => {
  const firstDayOfWeek = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay(); // 0 = Sun (Min)
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

  const prevYear = monthIndex === 0 ? year - 1 : year;
  const prevMonth = monthIndex === 0 ? 11 : monthIndex - 1;
  const daysInPrevMonth = new Date(Date.UTC(prevYear, prevMonth + 1, 0)).getUTCDate();

  const nextYear = monthIndex === 11 ? year + 1 : year;
  const nextMonth = monthIndex === 11 ? 0 : monthIndex + 1;

  const isOutOfBounds = (dStr: string) =>
    Boolean((minDate && dStr < minDate) || (maxDate && dStr > maxDate));

  const cells: CalendarGridCell[] = [];

  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const day = daysInPrevMonth - i;
    const dateStr = toDateString(prevYear, prevMonth, day);
    cells.push({
      dateStr,
      day,
      inCurrentMonth: false,
      isDisabled: isOutOfBounds(dateStr),
    });
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = toDateString(year, monthIndex, day);
    cells.push({
      dateStr,
      day,
      inCurrentMonth: true,
      isDisabled: isOutOfBounds(dateStr),
    });
  }

  const totalCells = cells.length <= 35 ? 35 : 42;
  const trailingCount = totalCells - cells.length;
  for (let day = 1; day <= trailingCount; day++) {
    const dateStr = toDateString(nextYear, nextMonth, day);
    cells.push({
      dateStr,
      day,
      inCurrentMonth: false,
      isDisabled: isOutOfBounds(dateStr),
    });
  }

  return cells;
};
