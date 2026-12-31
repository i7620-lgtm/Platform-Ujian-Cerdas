import type { ExamConfig, DailyExamSession, IndonesianTimezone } from "../types";
import {
  detectUserIndonesianTimezone,
  formatForDateInput,
  getTimezoneOffsetHours,
  normalizeDateString,
  toAbsoluteUtcTimestamp,
  getStudentTimezoneNotice,
} from "./timezoneUtils";

/**
 * Konversi string waktu "HH:mm" menjadi menit dari tengah malam (0 - 1439).
 */
export const parseTimeMinutes = (timeStr?: string): number => {
  if (!timeStr) return 0;
  const parts = timeStr.trim().split(":");
  const hours = parseInt(parts[0] || "0", 10);
  const minutes = parseInt(parts[1] || "0", 10);
  if (isNaN(hours) || isNaN(minutes)) return 0;
  return hours * 60 + minutes;
};

/**
 * Format jumlah menit menjadi format "HH:mm".
 */
export const formatMinutesToTime = (minutes: number): string => {
  const norm = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
};

const SCHEDULE_GRADE_PREFIX_PATTERN =
  /^(?:(?:[1-9]|1[0-2])[a-z]?|xii|xi|x|ix|viii|vii|vi|iv|v|iii|ii|i|(?:kelas|kls)\b.*)$/i;

const SCHEDULE_GRADE_WITH_TRACK_PATTERN =
  /^(?:[1-9]|1[0-2]|xii|xi|x|ix|viii|vii|vi|iv|v|iii|ii|i)\s+(?:ipa|ips|mipa|iis|bahasa|agama|umum|reguler|unggulan)\b/i;

const SCHEDULE_SCHOOL_KEYWORD_PATTERN =
  /^(?:tk|paud|kb|ra|slb|sd|sdn|sdi|sdit|sdk|smp|smpn|smpit|sma|sman|smait|smk|smkn|mi|min|mts|mtsn|ma|man|pkbm|sekolah|madrasah|yayasan|ponpes|bimbel|kursus|univ|universitas|institut|akademi)\d*\b/i;

const isGradeTokenSegment = (segment: string): boolean => {
  const s = segment.trim();
  return (
    SCHEDULE_GRADE_PREFIX_PATTERN.test(s) ||
    SCHEDULE_GRADE_WITH_TRACK_PATTERN.test(s)
  );
};

/**
 * Memisahkan tag target kelas seperti "SD Negeri 2 Padangsambian - 6A (30)" atau "SDN2::6A"
 * menjadi { schoolName, className } tanpa salah memecah nama kelas bertanda hubung seperti "Kelas 8-A".
 */
export const parseClassTargetTag = (
  raw?: string | null,
): { schoolName: string; className: string } => {
  const input = String(raw || "").trim();
  if (!input) return { schoolName: "", className: "" };

  let working = input;
  let schoolName = "";

  if (working.includes("::")) {
    const idx = working.indexOf("::");
    schoolName = working.slice(0, idx).trim();
    working = working.slice(idx + 2).trim();
  }

  working = working
    .replace(/\(\s*\d+\s*\)\s*$/, "")
    .replace(/:\s*\d+\s*$/, "")
    .trim();

  if (!schoolName && working.includes(" - ")) {
    const firstIdx = working.indexOf(" - ");
    const beforeFirst = working.slice(0, firstIdx).trim();
    const afterFirst = working.slice(firstIdx + 3).trim();

    if (
      beforeFirst &&
      afterFirst &&
      !isGradeTokenSegment(beforeFirst)
    ) {
      const lastIdx = working.lastIndexOf(" - ");
      if (lastIdx !== firstIdx) {
        const beforeLast = working.slice(0, lastIdx).trim();
        const afterLast = working.slice(lastIdx + 3).trim();
        const endsWithGrade =
          /(?:^|\s)(?:kelas|kls|[1-9]|1[0-2]|xii|xi|x|ix|viii|vii|vi|iv|v|iii|ii|i)$/i.test(
            beforeLast,
          );
        if (!endsWithGrade && afterLast) {
          schoolName = beforeLast;
          working = afterLast;
        } else {
          schoolName = beforeFirst;
          working = afterFirst;
        }
      } else {
        schoolName = beforeFirst;
        working = afterFirst;
      }
    }
  } else if (!schoolName && working.includes("-") && !working.startsWith("-")) {
    const firstIdx = working.indexOf("-");
    const lastIdx = working.lastIndexOf("-");
    const beforeFirst = working.slice(0, firstIdx).trim();
    const afterFirst = working.slice(firstIdx + 1).trim();
    const beforeLast = working.slice(0, lastIdx).trim();
    const afterLast = working.slice(lastIdx + 1).trim();

    let chosenBefore = beforeFirst;
    let chosenAfter = afterFirst;

    if (lastIdx !== firstIdx) {
      const endsWithGrade =
        /(?:^|[\s-])(?:kelas\s*\S+|kls\s*\S+|[1-9]|1[0-2]|xii|xi|x|ix|viii|vii|vi|iv|v|iii|ii|i)$/i.test(
          beforeLast,
        );
      if (!endsWithGrade && afterLast && !isGradeTokenSegment(beforeLast)) {
        chosenBefore = beforeLast;
        chosenAfter = afterLast;
      }
    }

    const looksLikeSchool =
      !isGradeTokenSegment(chosenBefore) &&
      (SCHEDULE_SCHOOL_KEYWORD_PATTERN.test(chosenBefore) ||
        chosenBefore.includes(" ") ||
        chosenBefore.length > 5);

    if (chosenBefore && chosenAfter && looksLikeSchool) {
      schoolName = chosenBefore;
      working = chosenAfter;
    }
  }

  return {
    schoolName,
    className: working.replace(/\s+/g, " ").trim(),
  };
};

const normalizeSchoolNameForMatch = (school?: string | null): string => {
  if (!school) return "";
  return String(school)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

const normalizePureClassToken = (rawClass?: string): string => {
  if (!rawClass) return "";
  return rawClass
    .toLowerCase()
    .replace(/^(?:kelas|kls)\s+/i, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
};

/**
 * Normalisasi string nama kelas untuk perbandingan yang andal
 * contoh: "Kelas 8A" -> "8a", "8-A" -> "8a", "SDN 2 - 6A (30)" -> "6a"
 */
export const normalizeClassName = (name?: string): string => {
  if (!name) return "";
  const { className } = parseClassTargetTag(name);
  return normalizePureClassToken(className || name);
};

/**
 * Memeriksa apakah nama kelas (dan sekolah jika tersedia) siswa cocok dengan target kelas sesi
 */
export const isClassMatch = (
  targetClass: string,
  studentClass?: string,
  studentSchool?: string,
): boolean => {
  if (!studentClass) return false;
  const parsedTarget = parseClassTargetTag(targetClass);
  const parsedStudent = parseClassTargetTag(studentClass);

  const normTarget = normalizePureClassToken(parsedTarget.className || targetClass);
  const normStudent = normalizePureClassToken(parsedStudent.className || studentClass);
  if (!normTarget || !normStudent || normTarget !== normStudent) return false;

  const targetSchoolNorm = normalizeSchoolNameForMatch(parsedTarget.schoolName);
  const effectiveStudentSchool = studentSchool?.trim() || parsedStudent.schoolName;
  const studentSchoolNorm = normalizeSchoolNameForMatch(effectiveStudentSchool);

  if (targetSchoolNorm && studentSchoolNorm && targetSchoolNorm !== studentSchoolNorm) {
    return false;
  }

  return true;
};

/**
 * Memeriksa apakah suatu sesi berlaku bagi kelas (dan sekolah) siswa.
 */
export const isSessionApplicableForStudent = (
  session: DailyExamSession,
  studentClass?: string,
  studentSchool?: string,
): boolean => {
  const nonEmptyTargets = (session.targetClasses || []).filter(
    (tc) => String(tc || "").trim().length > 0,
  );
  const isGeneral = session.isGeneral || nonEmptyTargets.length === 0;
  if (isGeneral) return true;
  if (!studentClass) return false;
  return nonEmptyTargets.some((tc) => isClassMatch(tc, studentClass, studentSchool));
};

/**
 * Memfilter sesi-sesi yang berlaku untuk siswa kelas tertentu
 */
export const getApplicableSessionsForStudent = (
  sessions: DailyExamSession[],
  studentClass?: string,
  studentSchool?: string,
): DailyExamSession[] => {
  if (!sessions || sessions.length === 0) return [];
  return sessions.filter((s) => isSessionApplicableForStudent(s, studentClass, studentSchool));
};

/**
 * Mengambil daftar sesi harian yang dinormalisasi dari config ujian.
 */
export const getNormalizedDailySessions = (config: ExamConfig): DailyExamSession[] => {
  if (config.dailySessions && Array.isArray(config.dailySessions) && config.dailySessions.length > 0) {
    return config.dailySessions;
  }

  // Fallback kompatibilitas: jika enableDailyWindow aktif tapi belum ada dailySessions
  if (config.enableDailyWindow) {
    return [
      {
        id: "default-daily-session",
        name: "Sesi Harian Utama",
        startTime: config.dailyStartTime || "08:00",
        endTime: config.dailyEndTime || "16:00",
        dateMode: "ALL_DAYS",
        isGeneral: true,
        targetClasses: [],
      },
    ];
  }

  return [];
};

/**
 * Mendapatkan rentang tanggal dan jam global ujian berbasis UTC absolut sesuai zona waktu guru.
 */
export const getGlobalExamTimeRange = (
  config: ExamConfig
): { start: Date; end: Date; isValid: boolean; timezone: IndonesianTimezone } => {
  const isPR = (config.examMode || "").trim().toUpperCase() === "PR";
  const examTz: IndonesianTimezone = config.timezone || "WIB";
  const defaultToday = normalizeDateString();

  const rawStartDate = formatForDateInput(config.startDate || config.date || defaultToday, examTz);
  const startTimeStr = isPR ? "00:00" : (config.startTime || "00:00");
  const startUtcMs = toAbsoluteUtcTimestamp(rawStartDate, startTimeStr, examTz, false);

  const rawEndDate = formatForDateInput(config.endDate || config.date || defaultToday, examTz);
  const endTimeStr = config.endTime || (isPR ? "23:59" : "23:59");
  const endUtcMs = toAbsoluteUtcTimestamp(rawEndDate, endTimeStr, examTz, true);

  const start = new Date(startUtcMs);
  const end = new Date(endUtcMs);
  const isValid = !isNaN(startUtcMs) && !isNaN(endUtcMs);

  return { start, end, isValid, timezone: examTz };
};

export type ExamAccessStatus =
  | "OPEN" // Berhak masuk ujian
  | "NOT_STARTED_GLOBAL" // Belum masuk jadwal mulai global ujian
  | "FINISHED_GLOBAL" // Sudah melewati batas akhir global ujian
  | "OUTSIDE_DAILY_SESSION"; // Di luar sesi jam harian kelas siswa

export interface StudentAccessCheckResult {
  status: ExamAccessStatus;
  canAccess: boolean;
  message: string;
  activeSession?: DailyExamSession;
  nextSession?: DailyExamSession;
  nextSessionDate?: Date;
  countdownSeconds: number;
  applicableSessions: DailyExamSession[];
  allSessions: DailyExamSession[];
  isDailyWindowEnabled: boolean;
  timezone: IndonesianTimezone;
  studentTimezone: IndonesianTimezone;
  studentTimezoneNotice?: string | null;
  targetTimeLabel?: string;
}

/**
 * Menghitung status akses siswa secara real-time dan terisolasi dengan dukungan zona waktu penuh.
 */
export const calculateStudentAccess = (
  config: ExamConfig,
  studentClass?: string,
  now: Date = new Date(),
  studentSchool?: string,
): StudentAccessCheckResult => {
  const isPR = (config.examMode || "").trim().toUpperCase() === "PR";
  const nowTs = now.getTime();
  const examTz: IndonesianTimezone = config.timezone || "WIB";
  const studentTz: IndonesianTimezone = detectUserIndonesianTimezone();

  // Mode PR tidak terikat batas jam harian
  if (isPR) {
    const { end } = getGlobalExamTimeRange(config);
    if (!isNaN(end.getTime()) && nowTs > end.getTime()) {
      return {
        status: "FINISHED_GLOBAL",
        canAccess: false,
        message: "Ujian (PR) telah berakhir melewati batas waktu penyerahan.",
        countdownSeconds: 0,
        applicableSessions: [],
        allSessions: [],
        isDailyWindowEnabled: false,
        timezone: examTz,
        studentTimezone: studentTz,
      };
    }

    return {
      status: "OPEN",
      canAccess: true,
      message: "Ujian dalam mode PR dapat dikerjakan sekarang.",
      countdownSeconds: 0,
      applicableSessions: [],
      allSessions: [],
      isDailyWindowEnabled: false,
      timezone: examTz,
      studentTimezone: studentTz,
    };
  }

  // 1. Evaluasi Batas Global (Global Start & End Time) dalam UTC
  const { start: globalStart, end: globalEnd } = getGlobalExamTimeRange(config);

  if (!isNaN(globalStart.getTime()) && nowTs < globalStart.getTime()) {
    const diffSec = Math.max(0, Math.floor((globalStart.getTime() - nowTs) / 1000));
    const tzNotice = getStudentTimezoneNotice(config.startTime || "00:00", config.endTime || "23:59", examTz, studentTz);
    return {
      status: "NOT_STARTED_GLOBAL",
      canAccess: false,
      message: "Ujian belum dibuka. Harap menunggu waktu pelaksanaan resmi.",
      countdownSeconds: diffSec,
      nextSessionDate: globalStart,
      applicableSessions: [],
      allSessions: [],
      isDailyWindowEnabled: !!config.enableDailyWindow,
      timezone: examTz,
      studentTimezone: studentTz,
      studentTimezoneNotice: tzNotice,
      targetTimeLabel: `${config.startTime || "00:00"} - ${config.endTime || "23:59"} ${examTz}`,
    };
  }

  if (!isNaN(globalEnd.getTime()) && nowTs > globalEnd.getTime()) {
    return {
      status: "FINISHED_GLOBAL",
      canAccess: false,
      message: "Ujian telah ditutup karena melewati batas akhir pelaksanaan.",
      countdownSeconds: 0,
      applicableSessions: [],
      allSessions: [],
      isDailyWindowEnabled: !!config.enableDailyWindow,
      timezone: examTz,
      studentTimezone: studentTz,
    };
  }

  // 2. Evaluasi Batas Jam Harian (Daily Sessions)
  const isDailyWindowEnabled = !!config.enableDailyWindow;
  if (!isDailyWindowEnabled) {
    // Tanpa pembatasan sesi harian -> langsung buka
    return {
      status: "OPEN",
      canAccess: true,
      message: "Ujian dapat dikerjakan sekarang.",
      countdownSeconds: 0,
      applicableSessions: [],
      allSessions: [],
      isDailyWindowEnabled: false,
      timezone: examTz,
      studentTimezone: studentTz,
    };
  }

  const allSessions = getNormalizedDailySessions(config);
  if (allSessions.length === 0) {
    return {
      status: "OPEN",
      canAccess: true,
      message: "Ujian dapat dikerjakan sekarang.",
      countdownSeconds: 0,
      applicableSessions: [],
      allSessions: [],
      isDailyWindowEnabled: true,
      timezone: examTz,
      studentTimezone: studentTz,
    };
  }

  // Filter sesi yang berlaku khusus untuk kelas (dan sekolah) siswa ini
  const applicableSessions = getApplicableSessionsForStudent(
    allSessions,
    studentClass,
    studentSchool,
  );

  if (applicableSessions.length === 0) {
    return {
      status: "OUTSIDE_DAILY_SESSION",
      canAccess: false,
      message: studentClass
        ? `Tidak ditemukan sesi jam ujian yang dibuka untuk kelas ${studentClass}. Hubungi pengawas/guru.`
        : "Silakan pilih kelas Anda untuk melihat jadwal sesi ujian.",
      countdownSeconds: 0,
      applicableSessions: [],
      allSessions,
      isDailyWindowEnabled: true,
      timezone: examTz,
      studentTimezone: studentTz,
    };
  }

  // Hitung tanggal dan menit saat ini menurut zona waktu guru
  const offsetExamMs = getTimezoneOffsetHours(examTz) * 3600000;
  const examNow = new Date(nowTs + offsetExamMs);
  const examYear = examNow.getUTCFullYear();
  const examMonth = (examNow.getUTCMonth() + 1).toString().padStart(2, "0");
  const examDay = examNow.getUTCDate().toString().padStart(2, "0");
  const examTodayDateStr = `${examYear}-${examMonth}-${examDay}`;
  const prevDayDate = new Date(Date.UTC(examYear, examNow.getUTCMonth(), examNow.getUTCDate() - 1));
  const examPrevDayDateStr = `${prevDayDate.getUTCFullYear()}-${(prevDayDate.getUTCMonth() + 1)
    .toString()
    .padStart(2, "0")}-${prevDayDate.getUTCDate().toString().padStart(2, "0")}`;
  const examCurrentMinutes = examNow.getUTCHours() * 60 + examNow.getUTCMinutes();

  // Cari apakah ada sesi aktif saat ini
  let activeSession: DailyExamSession | undefined;
  for (const session of applicableSessions) {
    const isSpecificDate = session.dateMode === "SPECIFIC_DATE";
    const startMin = parseTimeMinutes(session.startTime);
    const endMin = parseTimeMinutes(session.endTime);

    if (startMin <= endMin) {
      if (isSpecificDate && session.date) {
        const cleanSessionDate = normalizeDateString(session.date);
        if (cleanSessionDate !== examTodayDateStr) {
          continue;
        }
      }
      if (examCurrentMinutes >= startMin && examCurrentMinutes < endMin) {
        activeSession = session;
        break;
      }
    } else {
      // Sesi melewati tengah malam (contoh 22:00 - 02:00)
      if (isSpecificDate && session.date) {
        const cleanSessionDate = normalizeDateString(session.date);
        const matchesEvening =
          cleanSessionDate === examTodayDateStr && examCurrentMinutes >= startMin;
        const matchesMorningRollover =
          cleanSessionDate === examPrevDayDateStr && examCurrentMinutes < endMin;
        if (matchesEvening || matchesMorningRollover) {
          activeSession = session;
          break;
        }
      } else if (examCurrentMinutes >= startMin || examCurrentMinutes < endMin) {
        activeSession = session;
        break;
      }
    }
  }

  if (activeSession) {
    const dateLabel = activeSession.dateMode === "SPECIFIC_DATE" && activeSession.date ? ` [${activeSession.date}]` : "";
    const tzNotice = getStudentTimezoneNotice(activeSession.startTime, activeSession.endTime, examTz, studentTz);
    return {
      status: "OPEN",
      canAccess: true,
      message: `Sesi aktif: ${activeSession.name || "Sesi Pengerjaan"}${dateLabel} (${activeSession.startTime} - ${activeSession.endTime} ${examTz})`,
      activeSession,
      countdownSeconds: 0,
      applicableSessions,
      allSessions,
      isDailyWindowEnabled: true,
      timezone: examTz,
      studentTimezone: studentTz,
      studentTimezoneNotice: tzNotice,
      targetTimeLabel: `${activeSession.startTime} - ${activeSession.endTime} ${examTz}`,
    };
  }

  // Tidak ada sesi aktif saat ini -> cari sesi terdekat berikutnya dalam UTC
  let nextSession: DailyExamSession | undefined;
  let nextSessionDate: Date | undefined;
  let minDiffMs = Infinity;

  for (const session of applicableSessions) {
    const isSpecificDate = session.dateMode === "SPECIFIC_DATE";
    const startMin = parseTimeMinutes(session.startTime);

    let candidateUtcMs: number;
    if (isSpecificDate && session.date) {
      const cleanDate = normalizeDateString(session.date);
      candidateUtcMs = toAbsoluteUtcTimestamp(cleanDate, session.startTime, examTz, false);
    } else {
      // Berlaku setiap hari
      if (startMin > examCurrentMinutes) {
        candidateUtcMs = toAbsoluteUtcTimestamp(examTodayDateStr, session.startTime, examTz, false);
      } else {
        // Hari berikutnya di zona waktu guru
        const nextDayDate = new Date(Date.UTC(examNow.getUTCFullYear(), examNow.getUTCMonth(), examNow.getUTCDate() + 1));
        const tomY = nextDayDate.getUTCFullYear();
        const tomM = (nextDayDate.getUTCMonth() + 1).toString().padStart(2, "0");
        const tomD = nextDayDate.getUTCDate().toString().padStart(2, "0");
        const tomorrowDateStr = `${tomY}-${tomM}-${tomD}`;
        candidateUtcMs = toAbsoluteUtcTimestamp(tomorrowDateStr, session.startTime, examTz, false);
      }
    }

    const diffMs = candidateUtcMs - nowTs;
    if (diffMs > 0 && diffMs < minDiffMs) {
      minDiffMs = diffMs;
      nextSession = session;
      nextSessionDate = new Date(candidateUtcMs);
    }
  }

  let countdownSeconds = 0;
  if (nextSessionDate && minDiffMs < Infinity) {
    countdownSeconds = Math.max(0, Math.floor((nextSessionDate.getTime() - nowTs) / 1000));
  }

  const sessionName = nextSession?.name ? `"${nextSession.name}"` : "sesi berikutnya";
  const startLabel = nextSession?.startTime ? `${nextSession.startTime} ${examTz}` : "-";
  const sessionDateLabel = nextSession?.date ? ` pada tanggal ${nextSession.date}` : "";
  const tzNotice = nextSession
    ? getStudentTimezoneNotice(nextSession.startTime, nextSession.endTime, examTz, studentTz)
    : null;

  const fallbackMessage = nextSession
    ? `Di luar jam pengerjaan untuk kelas Anda. Sesi ${sessionName} akan dimulai pukul ${startLabel}${sessionDateLabel}.`
    : `Sesi pengerjaan untuk hari ini telah selesai atau belum ada jadwal sesi berikutnya untuk kelas Anda.`;

  return {
    status: "OUTSIDE_DAILY_SESSION",
    canAccess: false,
    message: fallbackMessage,
    nextSession,
    nextSessionDate,
    countdownSeconds,
    applicableSessions,
    allSessions,
    isDailyWindowEnabled: true,
    timezone: examTz,
    studentTimezone: studentTz,
    studentTimezoneNotice: tzNotice,
    targetTimeLabel: nextSession ? `${nextSession.startTime} - ${nextSession.endTime} ${examTz}` : undefined,
  };
};

/**
 * Validasi batasan jam dan tanggal sesi terhadap rentang jadwal global ujian.
 */
export interface SessionValidationIssue {
  type: "DATE_OUT_OF_BOUNDS" | "START_TIME_TOO_EARLY" | "END_TIME_TOO_LATE" | "INVALID_TIME_RANGE";
  message: string;
}

export const validateSessionAgainstGlobal = (
  session: DailyExamSession,
  config: ExamConfig
): SessionValidationIssue[] => {
  const issues: SessionValidationIssue[] = [];
  const sStartMin = parseTimeMinutes(session.startTime);
  const sEndMin = parseTimeMinutes(session.endTime);
  const isOvernight = sStartMin > sEndMin;

  if (sStartMin === sEndMin) {
    issues.push({
      type: "INVALID_TIME_RANGE",
      message: `Jam mulai (${session.startTime || "--:--"}) dan jam selesai (${session.endTime || "--:--"}) tidak boleh sama.`,
    });
  }

  const examTz: IndonesianTimezone = config.timezone || "WIB";
  const globalStart = formatForDateInput(config.startDate || config.date, examTz);
  const globalEnd = formatForDateInput(config.endDate || config.date, examTz);

  if (session.dateMode === "SPECIFIC_DATE" && session.date) {
    const cleanSessionDate = normalizeDateString(session.date);
    if (globalStart && cleanSessionDate < globalStart) {
      issues.push({
        type: "DATE_OUT_OF_BOUNDS",
        message: `Tanggal sesi (${session.date}) mendahului tanggal mulai umum (${globalStart}).`,
      });
    }
    if (globalEnd && cleanSessionDate > globalEnd) {
      issues.push({
        type: "DATE_OUT_OF_BOUNDS",
        message: `Tanggal sesi (${session.date}) melewati tanggal selesai umum (${globalEnd}).`,
      });
    }

    if (globalStart && cleanSessionDate === globalStart && config.startTime) {
      const gStartMin = parseTimeMinutes(config.startTime);
      if (sStartMin < gStartMin) {
        issues.push({
          type: "START_TIME_TOO_EARLY",
          message: `Jam mulai sesi (${session.startTime}) tidak boleh lebih awal dari jam mulai umum (${config.startTime}) pada hari pertama.`,
        });
      }
    }

    if (globalEnd && cleanSessionDate === globalEnd && isOvernight) {
      issues.push({
        type: "END_TIME_TOO_LATE",
        message: `Sesi lintas tengah malam (${session.startTime} - ${session.endTime}) pada hari terakhir melewati tanggal selesai umum (${globalEnd}).`,
      });
    } else if (globalEnd && cleanSessionDate === globalEnd && config.endTime && !isOvernight) {
      const gEndMin = parseTimeMinutes(config.endTime);
      if (sEndMin > gEndMin) {
        issues.push({
          type: "END_TIME_TOO_LATE",
          message: `Jam selesai sesi (${session.endTime}) tidak boleh melewati jam selesai umum (${config.endTime}) pada hari terakhir.`,
        });
      }
    }
  }

  return issues;
};

/**
 * Utilitas untuk mendeteksi potensi tumpang tindih waktu (conflict) antar sesi pada kelas yang sama.
 * PENTING: Dua sesi yang memiliki jam sama tetapi TANGGAL BERBEDA TIDAK DIANGGAP BENTROK.
 */
export const findSessionConflicts = (
  sessions: DailyExamSession[]
): { hasConflict: boolean; conflicts: string[] } => {
  const conflicts: string[] = [];
  if (!sessions || sessions.length < 2) {
    return { hasConflict: false, conflicts };
  }

  const toDayIndex = (dateStr: string): number | null => {
    const clean = normalizeDateString(dateStr);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;
    const [y, m, d] = clean.split("-").map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
  };

  const toDailyIntervals = (start: number, end: number): Array<[number, number]> =>
    start < end ? [[start, end]] : start > end ? [[start, 1440], [0, end]] : [];

  const intervalsOverlap = (
    aList: Array<[number, number]>,
    bList: Array<[number, number]>,
  ): boolean => aList.some(([aS, aE]) => bList.some(([bS, bE]) => aS < bE && bS < aE));

  for (let i = 0; i < sessions.length; i++) {
    for (let j = i + 1; j < sessions.length; j++) {
      const s1 = sessions[i];
      const s2 = sessions[j];

      const s1Specific = s1.dateMode === "SPECIFIC_DATE" || !!s1.date;
      const s2Specific = s2.dateMode === "SPECIFIC_DATE" || !!s2.date;

      const s1Targets = (s1.targetClasses || []).filter((c) => String(c || "").trim().length > 0);
      const s2Targets = (s2.targetClasses || []).filter((c) => String(c || "").trim().length > 0);
      const s1General = s1.isGeneral || s1Targets.length === 0;
      const s2General = s2.isGeneral || s2Targets.length === 0;

      let shareClasses = false;
      if (s1General || s2General) {
        shareClasses = true;
      } else {
        shareClasses = s1Targets.some((c1) => s2Targets.some((c2) => isClassMatch(c1, c2)));
      }

      if (shareClasses) {
        const s1Start = parseTimeMinutes(s1.startTime);
        const s1End = parseTimeMinutes(s1.endTime);
        const s2Start = parseTimeMinutes(s2.startTime);
        const s2End = parseTimeMinutes(s2.endTime);

        let hasOverlap = false;
        if (s1Specific && s2Specific && s1.date && s2.date) {
          const d1 = toDayIndex(s1.date);
          const d2 = toDayIndex(s2.date);
          if (d1 !== null && d2 !== null) {
            const abs1: Array<[number, number]> = [
              [d1 * 1440 + s1Start, d1 * 1440 + (s1End > s1Start ? s1End : s1End + 1440)],
            ];
            const abs2: Array<[number, number]> = [
              [d2 * 1440 + s2Start, d2 * 1440 + (s2End > s2Start ? s2End : s2End + 1440)],
            ];
            hasOverlap = intervalsOverlap(abs1, abs2);
          } else if (s1.date === s2.date) {
            hasOverlap = intervalsOverlap(
              toDailyIntervals(s1Start, s1End),
              toDailyIntervals(s2Start, s2End),
            );
          }
        } else {
          hasOverlap = intervalsOverlap(
            toDailyIntervals(s1Start, s1End),
            toDailyIntervals(s2Start, s2End),
          );
        }

        if (hasOverlap) {
          const dateLabel = s1.date ? ` (Tgl ${s1.date})` : "";
          conflicts.push(
            `"${s1.name || `Sesi ${i + 1}`}" (${s1.startTime}-${s1.endTime}) bertabrakan dengan "${s2.name || `Sesi ${j + 1}`}" (${s2.startTime}-${s2.endTime})${dateLabel} pada kelas yang sama.`
          );
        }
      }
    }
  }

  return {
    hasConflict: conflicts.length > 0,
    conflicts,
  };
};

/**
 * Mengembalikan true hanya jika fitur "Izinkan Kerja Lewat Waktu" aktif secara valid:
 * Mode Ujian (bukan PR), durasi pengerjaan > 0 menit, dan allowOvertime dicentang guru.
 */
export const isOvertimeAllowedForExam = (config: ExamConfig): boolean => {
  const isPR = (config.examMode || "UJIAN").trim().toUpperCase() === "PR";
  const timeLimitMin = Number(config.timeLimit) || 0;
  return !isPR && timeLimitMin > 0 && Boolean(config.allowOvertime);
};

/**
 * Menghitung timestamp UTC absolut batas akhir global ujian berdasarkan config dan zona waktu guru.
 */
export const getGlobalExamEndTimestamp = (config: ExamConfig): number => {
  const examTz: IndonesianTimezone = config.timezone || "WIB";
  const rawEndDate = config.endDate || config.date;
  const endTimeStr = config.endTime || "23:59";

  let absoluteExamEndTime: number;
  if (rawEndDate && rawEndDate.includes("T")) {
    absoluteExamEndTime = new Date(rawEndDate).getTime();
  } else if (rawEndDate) {
    absoluteExamEndTime = toAbsoluteUtcTimestamp(
      normalizeDateString(rawEndDate),
      endTimeStr,
      examTz,
      true
    );
  } else {
    absoluteExamEndTime = Infinity;
  }

  return isNaN(absoluteExamEndTime) ? Infinity : absoluteExamEndTime;
};

/**
 * Mencari sesi harian yang aktif pada waktu referensi tertentu (mis. waktu mulai aktual siswa)
 * dan mengembalikan timestamp UTC berakhirnya sesi tersebut beserta label jam selesainya.
 */
export const getActiveSessionEndTimestamp = (
  config: ExamConfig,
  studentClass?: string,
  referenceTimeMs: number = Date.now(),
  studentSchool?: string,
): {
  sessionEndTs: number;
  sessionEndTimeLabel?: string;
  activeSession?: DailyExamSession;
} => {
  const isPR = (config.examMode || "UJIAN").trim().toUpperCase() === "PR";
  if (isPR || !config.enableDailyWindow) {
    return { sessionEndTs: Infinity };
  }

  const allSessions = getNormalizedDailySessions(config);
  if (allSessions.length === 0) {
    return { sessionEndTs: Infinity };
  }

  const applicableSessions = getApplicableSessionsForStudent(
    allSessions,
    studentClass,
    studentSchool,
  );
  if (applicableSessions.length === 0) {
    return { sessionEndTs: Infinity };
  }

  const examTz: IndonesianTimezone = config.timezone || "WIB";
  const offsetExamMs = getTimezoneOffsetHours(examTz) * 3600000;
  const examRef = new Date(referenceTimeMs + offsetExamMs);
  const examYear = examRef.getUTCFullYear();
  const examMonth = (examRef.getUTCMonth() + 1).toString().padStart(2, "0");
  const examDay = examRef.getUTCDate().toString().padStart(2, "0");
  const examRefDateStr = `${examYear}-${examMonth}-${examDay}`;
  const prevRefDay = new Date(Date.UTC(examYear, examRef.getUTCMonth(), examRef.getUTCDate() - 1));
  const examRefPrevDateStr = `${prevRefDay.getUTCFullYear()}-${(prevRefDay.getUTCMonth() + 1)
    .toString()
    .padStart(2, "0")}-${prevRefDay.getUTCDate().toString().padStart(2, "0")}`;
  const examRefMinutes = examRef.getUTCHours() * 60 + examRef.getUTCMinutes();

  for (const session of applicableSessions) {
    const isSpecificDate = session.dateMode === "SPECIFIC_DATE";
    const startMin = parseTimeMinutes(session.startTime);
    const endMin = parseTimeMinutes(session.endTime);

    if (startMin <= endMin) {
      if (isSpecificDate && session.date) {
        const cleanSessionDate = normalizeDateString(session.date);
        if (cleanSessionDate !== examRefDateStr) {
          continue;
        }
      }
      if (examRefMinutes >= startMin && examRefMinutes < endMin) {
        const sessionEndTs = toAbsoluteUtcTimestamp(
          examRefDateStr,
          session.endTime,
          examTz,
          true
        );
        return {
          sessionEndTs: isNaN(sessionEndTs) ? Infinity : sessionEndTs,
          sessionEndTimeLabel: session.endTime,
          activeSession: session,
        };
      }
    } else {
      // Sesi melewati tengah malam (contoh 22:00 - 02:00)
      const cleanSessionDate = isSpecificDate && session.date ? normalizeDateString(session.date) : null;
      if (examRefMinutes >= startMin) {
        if (cleanSessionDate && cleanSessionDate !== examRefDateStr) {
          continue;
        }
        const nextDay = new Date(Date.UTC(examYear, examRef.getUTCMonth(), examRef.getUTCDate() + 1));
        const nextDateStr = `${nextDay.getUTCFullYear()}-${(nextDay.getUTCMonth() + 1)
          .toString()
          .padStart(2, "0")}-${nextDay.getUTCDate().toString().padStart(2, "0")}`;
        const sessionEndTs = toAbsoluteUtcTimestamp(nextDateStr, session.endTime, examTz, true);
        return {
          sessionEndTs: isNaN(sessionEndTs) ? Infinity : sessionEndTs,
          sessionEndTimeLabel: session.endTime,
          activeSession: session,
        };
      } else if (examRefMinutes < endMin) {
        if (cleanSessionDate && cleanSessionDate !== examRefPrevDateStr) {
          continue;
        }
        const sessionEndTs = toAbsoluteUtcTimestamp(examRefDateStr, session.endTime, examTz, true);
        return {
          sessionEndTs: isNaN(sessionEndTs) ? Infinity : sessionEndTs,
          sessionEndTimeLabel: session.endTime,
          activeSession: session,
        };
      }
    }
  }

  return { sessionEndTs: Infinity };
};

/**
 * Menghitung batas akhir (epoch ms) pengerjaan seorang siswa.
 * - Jika allowOvertime aktif (Mode Ujian & durasi > 0): siswa mendapat durasi penuh sejak actualStartTime.
 * - Jika allowOvertime nonaktif: sisa waktu disesuaikan agar tidak melewati jam selesai ujian maupun jam selesai sesinya.
 */
export const computeStudentExamDeadline = (
  config: ExamConfig,
  studentClass: string | undefined,
  actualStartTimeMs: number,
  studentSchool?: string,
): number => {
  const mode = (config.examMode || "UJIAN").trim().toUpperCase();
  const isPR = mode === "PR";
  const globalEndTs = getGlobalExamEndTimestamp(config);

  if (isPR) {
    return globalEndTs;
  }

  const timeLimitMin = Number(config.timeLimit) || 0;
  const timeLimitMs = timeLimitMin > 0 ? timeLimitMin * 60 * 1000 : 0;
  const personalEndTs = timeLimitMs > 0 ? actualStartTimeMs + timeLimitMs : Infinity;

  if (isOvertimeAllowedForExam(config)) {
    return personalEndTs;
  }

  const { sessionEndTs } = getActiveSessionEndTimestamp(
    config,
    studentClass,
    actualStartTimeMs,
    studentSchool,
  );
  const effectiveWindowEndTs = Math.min(globalEndTs, sessionEndTs);

  if (timeLimitMs > 0) {
    return Math.min(personalEndTs, effectiveWindowEndTs);
  }
  return effectiveWindowEndTs;
};

/**
 * Menentukan apakah banner masa perpanjangan (Grace Period) harus ditampilkan.
 * Aktif hanya ketika "Izinkan Kerja Lewat Waktu" dicentang dan waktu saat ini telah melewati
 * jam selesai sesi harian atau jam selesai umum ujian.
 */
export const getOvertimeGraceStatus = (
  config: ExamConfig,
  studentClass: string | undefined,
  actualStartTimeMs: number,
  nowMs: number = Date.now(),
  studentSchool?: string,
): { isGraceActive: boolean; boundaryEndTimeLabel: string } => {
  if (!isOvertimeAllowedForExam(config) || config.isFinished) {
    return { isGraceActive: false, boundaryEndTimeLabel: "" };
  }

  const examTz: IndonesianTimezone = config.timezone || "WIB";
  const globalEndTs = getGlobalExamEndTimestamp(config);
  const { sessionEndTs, sessionEndTimeLabel } = getActiveSessionEndTimestamp(
    config,
    studentClass,
    actualStartTimeMs,
    studentSchool,
  );

  if (sessionEndTs !== Infinity && nowMs > sessionEndTs) {
    const label = sessionEndTimeLabel || config.dailyEndTime || "";
    return {
      isGraceActive: true,
      boundaryEndTimeLabel: label ? `${label} ${examTz}` : examTz,
    };
  }

  if (globalEndTs !== Infinity && nowMs > globalEndTs) {
    const label = config.endTime || "";
    return {
      isGraceActive: true,
      boundaryEndTimeLabel: label ? `${label} ${examTz}` : examTz,
    };
  }

  if (config.enableDailyWindow) {
    const access = calculateStudentAccess(config, studentClass, new Date(nowMs), studentSchool);
    if (access.status === "OUTSIDE_DAILY_SESSION") {
      const fallbackLabel =
        access.applicableSessions.find((s) => s.endTime)?.endTime ||
        config.dailyEndTime ||
        "";
      return {
        isGraceActive: true,
        boundaryEndTimeLabel: fallbackLabel ? `${fallbackLabel} ${examTz}` : examTz,
      };
    }
  }

  return { isGraceActive: false, boundaryEndTimeLabel: "" };
};

/**
 * Mengevaluasi apakah siswa yang sudah memulai sebelumnya boleh masuk kembali di masa lewat waktu:
 * 1) Fitur Izinkan Kerja Lewat Waktu aktif (Mode Ujian + durasi > 0)
 * 2) Ujian belum ditutup oleh guru (!config.isFinished)
 * 3) Status peserta masih in_progress atau force_closed (bukan completed)
 * 4) Sisa durasi pengerjaan pribadi masih tersedia
 */
export const canStudentResumeInOvertime = (
  config: ExamConfig,
  status?: string,
  actualStartTimeMs?: number | null,
  nowMs: number = Date.now()
): boolean => {
  if (!isOvertimeAllowedForExam(config) || config.isFinished) {
    return false;
  }
  if (status !== "in_progress" && status !== "force_closed") {
    return false;
  }
  if (typeof actualStartTimeMs !== "number" || isNaN(actualStartTimeMs) || actualStartTimeMs <= 0) {
    return false;
  }
  const timeLimitMs = (Number(config.timeLimit) || 0) * 60 * 1000;
  return actualStartTimeMs + timeLimitMs > nowMs;
};

