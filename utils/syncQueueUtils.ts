import type { Exam, Result } from "../types";
import { getGlobalExamEndTimestamp } from "./scheduleUtils";

export const QUEUE_BASE_BACKOFF_MS = 30_000;
export const QUEUE_MAX_BACKOFF_MS = 5 * 60_000;
export const QUEUE_INITIAL_JITTER_MIN_MS = 5_000;
export const QUEUE_INITIAL_JITTER_MAX_MS = 45_000;
export const QUEUE_RETRY_JITTER_MAX_MS = 30_000;

export const COOLING_DOWN_WINDOW_MS = 3 * 60_000;
export const EXTENDED_QUEUE_NOTICE_MS = 15 * 60_000;
export const TEACHER_AUTO_REFRESH_WINDOW_MS = 5 * 60_000;

function normalizeUnitRandom(randomFn: () => number): number {
  const raw = Number(randomFn());
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  if (raw >= 1) return 0.999999;
  return raw;
}

/**
 * Menghasilkan jeda awal acak (5–45 detik) agar ribuan perangkat yang antre bersamaan
 * saat Supabase Nano sibuk tidak melakukan percobaan ulang di detik yang sama.
 */
export function computeInitialQueueJitterMs(randomFn: () => number = Math.random): number {
  const r = normalizeUnitRandom(randomFn);
  const span = QUEUE_INITIAL_JITTER_MAX_MS - QUEUE_INITIAL_JITTER_MIN_MS;
  return Math.round(QUEUE_INITIAL_JITTER_MIN_MS + r * span);
}

/**
 * Menghitung jeda backoff eksponensial ditambah jitter acak (0–30 detik)
 * untuk mencegah gelombang thundering-herd saat percobaan ulang otomatis.
 */
export function computeJitteredBackoffDelay(
  step: number,
  randomFn: () => number = Math.random,
): number {
  const safeStep = Math.max(1, Math.floor(Number(step) || 1));
  const baseDelay = Math.min(
    QUEUE_MAX_BACKOFF_MS,
    QUEUE_BASE_BACKOFF_MS * Math.pow(2, safeStep - 1),
  );
  const jitter = Math.round(normalizeUnitRandom(randomFn) * QUEUE_RETRY_JITTER_MAX_MS);
  return Math.min(QUEUE_MAX_BACKOFF_MS + QUEUE_RETRY_JITTER_MAX_MS, baseDelay + jitter);
}

/**
 * Memformat sisa waktu tunggu menuju jadwal percobaan ulang berikutnya dalam bahasa Indonesia.
 */
export function formatCountdownIndonesia(
  targetMs: number | undefined,
  nowMs: number = Date.now(),
): string | null {
  if (typeof targetMs !== "number" || !Number.isFinite(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return null;
  const totalSeconds = Math.max(1, Math.ceil(diffMs / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds} detik`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds > 0 ? `${minutes} menit ${seconds} detik` : `${minutes} menit`;
}

export interface ExamSubmissionDrainState {
  isPR: boolean;
  totalCount: number;
  completedCount: number;
  lockedCount: number;
  pendingCount: number;
  endTimestampMs: number;
  msSinceEnd: number;
  hasEnded: boolean;
  isWithinCoolingDownWindow: boolean;
  coolingDownRemainingSec: number;
  shouldShowPostExamWaitingBanner: boolean;
  shouldAutoRefreshResults: boolean;
  shouldWarnBeforeExportOrArchive: boolean;
}

/**
 * Menganalisis status pengumpulan jawaban pasca-ujian berakhir untuk memberi panduan visual
 * bagi guru agar menunggu masa antrean (1–3 menit) sebelum ekspor atau arsip.
 */
export function analyzeExamSubmissionDrainState(
  exam: Exam | null | undefined,
  results: Result[] = [],
  nowMs: number = Date.now(),
): ExamSubmissionDrainState {
  const isPR = (exam?.config?.examMode || "").trim().toUpperCase() === "PR";

  let completedCount = 0;
  let lockedCount = 0;
  let pendingCount = 0;

  for (const r of results) {
    if (r.status === "completed") {
      completedCount++;
    } else if (r.status === "force_closed") {
      lockedCount++;
    } else if (r.status === "in_progress" || r.status === "pending_grading") {
      pendingCount++;
    }
  }

  const endTimestampMs = exam?.config ? getGlobalExamEndTimestamp(exam.config) : Infinity;
  const hasFiniteEnd = Number.isFinite(endTimestampMs);
  const msSinceEnd = hasFiniteEnd ? nowMs - endTimestampMs : -1;

  const hasEnded =
    Boolean(exam?.config?.isFinished) ||
    (exam?.status as string | undefined) === "closed" ||
    (hasFiniteEnd && msSinceEnd >= 0);

  const isWithinCoolingDownWindow =
    !isPR &&
    hasEnded &&
    hasFiniteEnd &&
    msSinceEnd >= 0 &&
    msSinceEnd <= COOLING_DOWN_WINDOW_MS;

  const coolingDownRemainingSec = isWithinCoolingDownWindow
    ? Math.max(1, Math.ceil((COOLING_DOWN_WINDOW_MS - msSinceEnd) / 1000))
    : 0;

  const hasRecentPending =
    !isPR &&
    hasEnded &&
    pendingCount > 0 &&
    (!hasFiniteEnd || (msSinceEnd >= 0 && msSinceEnd <= EXTENDED_QUEUE_NOTICE_MS));

  const shouldShowPostExamWaitingBanner = isWithinCoolingDownWindow || hasRecentPending;

  const shouldAutoRefreshResults =
    !isPR &&
    hasEnded &&
    (isWithinCoolingDownWindow ||
      (pendingCount > 0 && hasFiniteEnd && msSinceEnd >= 0 && msSinceEnd <= TEACHER_AUTO_REFRESH_WINDOW_MS));

  const shouldWarnBeforeExportOrArchive = isWithinCoolingDownWindow || hasRecentPending;

  return {
    isPR,
    totalCount: results.length,
    completedCount,
    lockedCount,
    pendingCount,
    endTimestampMs,
    msSinceEnd,
    hasEnded,
    isWithinCoolingDownWindow,
    coolingDownRemainingSec,
    shouldShowPostExamWaitingBanner,
    shouldAutoRefreshResults,
    shouldWarnBeforeExportOrArchive,
  };
}
