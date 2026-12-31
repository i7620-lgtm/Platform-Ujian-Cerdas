import type { ExamConfig, Result } from "../types";
import { offlineService } from "../services/offline";
import { safeLocalStorage } from "./legacyPolyfills";
import { clearExamMediaPlayCounts } from "./mediaPlayLimit";
import {
  removeLocalCompletedStudent,
  type StudentIdentityCandidate,
} from "./studentIdentity";

/**
 * Menentukan apakah sesi siswa yang terkunci memerlukan token 4 angka dari pengawas.
 * Default adalah `true` ("WITH_CODE") agar seluruh ujian lama tetap kompatibel.
 */
export const requiresUnlockCode = (
  config?: Pick<ExamConfig, "unlockMode"> | null,
): boolean => {
  return config?.unlockMode !== "WITHOUT_CODE";
};

export interface ServerUnlockResumeCheckInput {
  serverResult?: Pick<Result, "status" | "device_id" | "answers" | "timestamp"> | null;
  lockReason?: "force_closed" | "other_device" | "offline_lock" | null;
  currentDeviceId?: string;
  queuedSubmission?: Pick<Result, "status" | "timestamp"> | null;
  localProgress?: { status?: string; lastUpdated?: number } | null;
  localCompleted?: { status?: string; timestamp?: number; updatedAt?: number } | null;
}

export interface ServerUnlockResumeCheckOutcome {
  canResume: boolean;
  reason:
    | "unlocked"
    | "still_locked"
    | "completed"
    | "other_device"
    | "not_found"
    | "pending_lock_sync";
}

/**
 * Memvalidasi secara otoritatif apakah siswa boleh melanjutkan ujian setelah
 * pengawas membuka kunci tanpa kode (hanya jika server mengonfirmasi `in_progress`
 * dan tidak ada antrean kunci `force_closed` offline yang lebih baru dari data server).
 */
export const canResumeAfterServerUnlockCheck = (
  input: ServerUnlockResumeCheckInput,
): ServerUnlockResumeCheckOutcome => {
  if (!input.serverResult) {
    return { canResume: false, reason: "not_found" };
  }
  if (input.serverResult.status === "completed") {
    return { canResume: false, reason: "completed" };
  }
  if (input.serverResult.status !== "in_progress") {
    return { canResume: false, reason: "still_locked" };
  }
  if (input.queuedSubmission?.status === "force_closed") {
    const serverTs =
      typeof input.serverResult.timestamp === "number" ? input.serverResult.timestamp : 0;
    const queueTs =
      typeof input.queuedSubmission.timestamp === "number"
        ? input.queuedSubmission.timestamp
        : 0;
    if (serverTs <= 0 || queueTs > serverTs + 2000) {
      return { canResume: false, reason: "pending_lock_sync" };
    }
  }
  const forceClosedCheck = shouldTreatSessionAsForceClosed({
    isPR: false,
    serverResult: input.serverResult,
    queuedSubmission: input.queuedSubmission,
    localProgress: input.localProgress,
    localCompleted: input.localCompleted,
  });
  if (forceClosedCheck.isForceClosed) {
    return { canResume: false, reason: "pending_lock_sync" };
  }
  if (input.lockReason === "other_device") {
    const serverDeviceId =
      input.serverResult.device_id || input.serverResult.answers?._deviceId || "";
    if (serverDeviceId && input.currentDeviceId && serverDeviceId !== input.currentDeviceId) {
      return { canResume: false, reason: "other_device" };
    }
  }
  return { canResume: true, reason: "unlocked" };
};

export interface ForceClosedCheckInput {
  isPR: boolean;
  serverResult?: Pick<Result, "status" | "timestamp"> | null;
  queuedSubmission?: Pick<Result, "status" | "timestamp"> | null;
  localProgress?: { status?: string; lastUpdated?: number } | null;
  localCompleted?: { status?: string; timestamp?: number; updatedAt?: number } | null;
}

export interface ForceClosedCheckOutcome {
  isForceClosed: boolean;
  source: "none" | "server" | "queue" | "local_progress" | "local_completed";
  shouldClearStaleLocal: boolean;
}

/**
 * Pure precedence resolver for session lock state.
 * Authoritative server `in_progress` overrides stale local `force_closed` caches
 * (left over from before teacher/token unlock) unless a genuinely newer offline
 * `force_closed` queue item was created strictly after the server's latest timestamp.
 */
export const shouldTreatSessionAsForceClosed = (
  input: ForceClosedCheckInput,
): ForceClosedCheckOutcome => {
  if (input.isPR) {
    return { isForceClosed: false, source: "none", shouldClearStaleLocal: false };
  }

  const hasLocalLockArtifacts =
    input.queuedSubmission?.status === "force_closed" ||
    input.localProgress?.status === "force_closed" ||
    input.localCompleted?.status === "force_closed";

  if (input.serverResult) {
    if (input.serverResult.status === "force_closed") {
      return { isForceClosed: true, source: "server", shouldClearStaleLocal: false };
    }

    if (input.serverResult.status === "completed") {
      return {
        isForceClosed: false,
        source: "none",
        shouldClearStaleLocal: hasLocalLockArtifacts,
      };
    }

    // Server says 'in_progress' (e.g. unlocked by teacher/proctor or verified via token)
    if (input.queuedSubmission?.status === "force_closed") {
      const serverTs =
        typeof input.serverResult.timestamp === "number" ? input.serverResult.timestamp : 0;
      const queueTs =
        typeof input.queuedSubmission.timestamp === "number"
          ? input.queuedSubmission.timestamp
          : 0;
      if (serverTs > 0 && queueTs > serverTs + 2000) {
        return { isForceClosed: true, source: "queue", shouldClearStaleLocal: false };
      }
    }

    return {
      isForceClosed: false,
      source: "none",
      shouldClearStaleLocal: hasLocalLockArtifacts,
    };
  }

  // Offline / no server row available
  if (input.queuedSubmission?.status === "force_closed") {
    return { isForceClosed: true, source: "queue", shouldClearStaleLocal: false };
  }
  if (input.localProgress?.status === "force_closed") {
    return { isForceClosed: true, source: "local_progress", shouldClearStaleLocal: false };
  }
  if (input.localCompleted?.status === "force_closed") {
    return { isForceClosed: true, source: "local_completed", shouldClearStaleLocal: false };
  }

  return { isForceClosed: false, source: "none", shouldClearStaleLocal: false };
};

export interface LocalExamProgressRecord {
  answers?: Record<string, string>;
  logs?: string[];
  status?: string;
  resultId?: number;
  lastUpdated?: number;
}

export const mergeLocalProgressAfterUnlock = (
  localData: LocalExamProgressRecord,
  currentDeviceId?: string,
  nowMs = Date.now(),
): LocalExamProgressRecord => {
  const nextAnswers: Record<string, string> = { ...(localData.answers || {}) };
  if (currentDeviceId) {
    nextAnswers._deviceId = currentDeviceId;
  }
  const nextRecord: LocalExamProgressRecord = {
    ...localData,
    answers: nextAnswers,
    status: localData.status === "force_closed" ? "in_progress" : localData.status,
    lastUpdated: nowMs,
  };
  return nextRecord;
};

/**
 * Cleans every client-side lock trace for a student after an authoritative unlock
 * (either via 4-digit token or teacher dashboard unlock):
 * 1) `exam_lock_${code}_${studentId}` in localStorage
 * 2) `force_closed` entry in `completed_students_${code}`
 * 3) any pending/failed `force_closed` items in OfflineService queues
 * 4) `status: 'force_closed'` and stale `_deviceId` inside `exam_local_${code}_${studentId}`
 */
export const clearLocalStudentLockArtifacts = async (
  examCode: string,
  student: StudentIdentityCandidate & { studentId: string },
  options?: { currentDeviceId?: string },
): Promise<void> => {
  const cleanCode = String(examCode || "").trim().toUpperCase();
  if (!cleanCode || !student?.studentId) return;

  if (typeof window !== "undefined") {
    safeLocalStorage.removeItem(`exam_lock_${cleanCode}_${student.studentId}`);
  }

  removeLocalCompletedStudent(cleanCode, student, {
    onlyStatuses: ["force_closed"],
  });

  try {
    await offlineService.discardQueuedForceClosed(cleanCode, student);
  } catch {
    /* ignore */
  }

  const storageKey = `exam_local_${cleanCode}_${student.studentId}`;
  try {
    const existing = (await offlineService.getLocalProgress(
      storageKey,
    )) as LocalExamProgressRecord | null;
    if (existing && (existing.status === "force_closed" || options?.currentDeviceId)) {
      const updated = mergeLocalProgressAfterUnlock(existing, options?.currentDeviceId);
      await offlineService.saveLocalProgress(storageKey, updated);
    }
  } catch {
    /* ignore */
  }
};

/**
 * Clears all stale local attempt artifacts when a student starts a retake ("Kerjakan Ulang"):
 * progress, shuffled question order cache, last question scroll pointer, lock flag, feedback state, and media play counts.
 */
export const clearExamAttemptArtifacts = async (
  examCode: string,
  student: StudentIdentityCandidate & { studentId: string },
): Promise<void> => {
  const cleanCode = String(examCode || "").trim().toUpperCase();
  const studentId = String(student?.studentId || "").trim();
  if (!cleanCode || !studentId) return;

  safeLocalStorage.removeItem(`exam_local_${cleanCode}_${studentId}`);
  safeLocalStorage.removeItem(`exam_order_${cleanCode}_${studentId}`);
  safeLocalStorage.removeItem(`exam_last_q_${cleanCode}_${studentId}`);
  safeLocalStorage.removeItem(`exam_lock_${cleanCode}_${studentId}`);
  safeLocalStorage.removeItem(`feedback_submitted_${cleanCode}_${studentId}`);

  clearExamMediaPlayCounts(cleanCode, studentId);
  removeLocalCompletedStudent(cleanCode, student);

  try {
    await offlineService.clearLocalProgress(`exam_local_${cleanCode}_${studentId}`);
  } catch {
    /* ignore */
  }
  try {
    await offlineService.discardQueuedCompleted(cleanCode, student);
    await offlineService.discardQueuedForceClosed(cleanCode, student);
  } catch {
    /* ignore */
  }
};
