import type { ExamConfig, IndonesianTimezone, ResultStatus } from "../types";
import { computeStudentExamDeadline } from "./scheduleUtils";
import { normalizeTextToken } from "./studentIdentity";

export interface EmptyExpiredSessionCheckParams {
  config?: ExamConfig | null;
  status?: ResultStatus | string | null;
  answers?: Record<string, string> | null;
  studentClass?: string;
  studentSchool?: string;
  fallbackTimestampMs?: number | null;
  nowMs?: number;
}

export interface EmptyExpiredSessionCheckResult {
  shouldHold: boolean;
  reason?: string;
  recordedStartTimeMs?: number;
}

const TIMEZONE_TO_IANA: Record<IndonesianTimezone, string> = {
  WIB: "Asia/Jakarta",
  WITA: "Asia/Makassar",
  WIT: "Asia/Jayapura",
};

export const hasQuestionAnswers = (
  answers?: Record<string, string> | null,
): boolean => {
  if (!answers || typeof answers !== "object") return false;
  for (const key of Object.keys(answers)) {
    if (key.startsWith("_")) continue;
    const raw = answers[key];
    if (typeof raw !== "string") {
      if (raw != null && String(raw).trim() !== "") return true;
      continue;
    }
    const trimmed = raw.trim();
    if (trimmed !== "" && trimmed !== "[]" && trimmed !== "{}") {
      return true;
    }
  }
  return false;
};

export const resolveSessionStartTimeMs = (
  answers?: Record<string, string> | null,
  fallbackTimestampMs?: number | null,
): number | null => {
  const rawStart = answers?._startTime;
  if (rawStart !== undefined && rawStart !== null && String(rawStart).trim() !== "") {
    const parsed = parseInt(String(rawStart).trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }

  if (answers?._examStarted === "0") {
    return null;
  }

  if (
    typeof fallbackTimestampMs === "number" &&
    Number.isFinite(fallbackTimestampMs) &&
    fallbackTimestampMs > 0
  ) {
    return fallbackTimestampMs;
  }

  return null;
};

export const shouldRefreshStartTimeOnStart = (
  answers?: Record<string, string> | null,
): boolean => {
  if (hasQuestionAnswers(answers)) return false;
  if (!answers || typeof answers !== "object") return true;
  if (answers._examStarted === "0") return true;
  if (!answers._startTime || String(answers._startTime).trim() === "") {
    return true;
  }
  return false;
};

export const formatSessionStartTimeForDisplay = (
  timestampMs: number,
  timezone: IndonesianTimezone = "WIB",
): string => {
  const tz = TIMEZONE_TO_IANA[timezone] || "Asia/Jakarta";
  try {
    const formatted = new Intl.DateTimeFormat("id-ID", {
      timeZone: tz,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(timestampMs));
    return `${formatted} ${timezone}`;
  } catch {
    return `${new Date(timestampMs).toLocaleString("id-ID")} ${timezone}`;
  }
};

export const checkEmptyExpiredInProgressSession = ({
  config,
  status,
  answers,
  studentClass,
  studentSchool,
  fallbackTimestampMs,
  nowMs = Date.now(),
}: EmptyExpiredSessionCheckParams): EmptyExpiredSessionCheckResult => {
  if (!config || status !== "in_progress") {
    return { shouldHold: false };
  }

  const mode = (config.examMode || "UJIAN").trim().toUpperCase();
  if (mode === "PR") {
    return { shouldHold: false };
  }

  if (hasQuestionAnswers(answers)) {
    return { shouldHold: false };
  }

  const startMs = resolveSessionStartTimeMs(answers, fallbackTimestampMs);
  if (!startMs) {
    return { shouldHold: false };
  }

  const deadline = computeStudentExamDeadline(
    config,
    studentClass,
    startMs,
    studentSchool,
  );

  if (Number.isFinite(deadline) && deadline <= nowMs) {
    const tz: IndonesianTimezone = config.timezone || "WIB";
    const startLabel = formatSessionStartTimeForDisplay(startMs, tz);
    return {
      shouldHold: true,
      recordedStartTimeMs: startMs,
      reason:
        `Terdapat sesi ujian sebelumnya yang tercatat dimulai pada ${startLabel} dengan 0 jawaban dan batas waktunya sudah terlewati. ` +
        `Sesi ini ditahan agar nilai Anda tidak langsung tersimpan menjadi 0. ` +
        `Pastikan tanggal/jam di perangkat Anda sesuai, lalu hubungi guru atau pengawas untuk memeriksa/mereset sesi Anda.`,
    };
  }

  return { shouldHold: false };
};

export const isLocalProgressCompatibleWithSession = (
  localData: {
    resultId?: number;
    studentName?: string;
    answers?: Record<string, string>;
  } | null | undefined,
  serverResultId?: number | null,
  expectedStudentName?: string | null,
): boolean => {
  if (!localData || typeof localData !== "object") return false;

  const expectedNameNorm = normalizeTextToken(expectedStudentName);
  const localNameNorm = normalizeTextToken(localData.studentName);
  if (expectedNameNorm && localNameNorm && expectedNameNorm !== localNameNorm) {
    return false;
  }

  if (
    typeof serverResultId === "number" &&
    serverResultId > 0 &&
    typeof localData.resultId === "number" &&
    localData.resultId > 0 &&
    localData.resultId !== serverResultId
  ) {
    return false;
  }

  if (
    typeof serverResultId === "number" &&
    serverResultId > 0 &&
    (!localData.resultId || localData.resultId <= 0) &&
    !hasQuestionAnswers(localData.answers)
  ) {
    return false;
  }

  return true;
};

export const shouldHoldImmediateExpiredEmptyExam = (params: {
  isPreview: boolean;
  isPR: boolean;
  deadlineMs: number;
  calculatedAtMs: number;
  answers?: Record<string, string> | null;
}): boolean => {
  const { isPreview, isPR, deadlineMs, calculatedAtMs, answers } = params;
  if (isPreview || isPR) return false;
  if (!Number.isFinite(deadlineMs) || deadlineMs <= 0) return false;
  if (hasQuestionAnswers(answers)) return false;
  return deadlineMs <= calculatedAtMs;
};
