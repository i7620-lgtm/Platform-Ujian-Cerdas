import { describe, expect, it } from "vitest";
import {
  QUEUE_BASE_BACKOFF_MS,
  QUEUE_INITIAL_JITTER_MAX_MS,
  QUEUE_INITIAL_JITTER_MIN_MS,
  QUEUE_RETRY_JITTER_MAX_MS,
  analyzeExamSubmissionDrainState,
  computeInitialQueueJitterMs,
  computeJitteredBackoffDelay,
  formatCountdownIndonesia,
} from "../utils/syncQueueUtils";
import type { Exam, Result } from "../types";

const makeExam = (overrides?: Partial<Exam["config"]> & { status?: Exam["status"] }): Exam => ({
  code: "UJN01",
  authorName: "Guru",
  status: overrides?.status || "PUBLISHED",
  config: {
    subject: "Matematika",
    examType: "UAS",
    classLevel: "Kelas 6",
    description: "Evaluasi",
    date: "2026-11-30",
    startTime: "08:00",
    endDate: "2026-11-30T10:00:00.000Z",
    endTime: "10:00",
    timeLimit: 120,
    examMode: "UJIAN",
    allowRetakes: false,
    detectBehavior: false,
    autoSubmitInactive: false,
    autoSaveInterval: 10,
    shuffleQuestions: false,
    shuffleAnswers: false,
    continueWithPermission: false,
    showResultToStudent: true,
    showCorrectAnswer: false,
    enablePublicStream: false,
    disableRealtime: false,
    trackLocation: false,
    ...overrides,
  },
  questions: [],
});

const makeResult = (studentId: string, status: Result["status"]): Result => ({
  examCode: "UJN01",
  student: { fullName: `Siswa ${studentId}`, studentId, class: "6A", absentNumber: studentId },
  answers: {},
  score: status === "completed" ? 80 : 0,
  correctAnswers: status === "completed" ? 8 : 0,
  totalQuestions: 10,
  timestamp: Date.now(),
  status,
});

describe("Sync Queue Jitter & Teacher Cooling-Down Guidance", () => {
  it("staggers initial queue retries across 5s–45s to avoid thundering herd", () => {
    expect(computeInitialQueueJitterMs(() => 0)).toBe(QUEUE_INITIAL_JITTER_MIN_MS);
    expect(computeInitialQueueJitterMs(() => 0.5)).toBe(
      (QUEUE_INITIAL_JITTER_MIN_MS + QUEUE_INITIAL_JITTER_MAX_MS) / 2,
    );
    const maxSample = computeInitialQueueJitterMs(() => 1);
    expect(maxSample).toBeGreaterThanOrEqual(QUEUE_INITIAL_JITTER_MIN_MS);
    expect(maxSample).toBeLessThanOrEqual(QUEUE_INITIAL_JITTER_MAX_MS);
  });

  it("computes jittered exponential backoff and readable Indonesian countdowns", () => {
    expect(computeJitteredBackoffDelay(1, () => 0)).toBe(QUEUE_BASE_BACKOFF_MS);
    expect(computeJitteredBackoffDelay(1, () => 1)).toBeLessThanOrEqual(
      QUEUE_BASE_BACKOFF_MS + QUEUE_RETRY_JITTER_MAX_MS,
    );
    expect(formatCountdownIndonesia(10_000 + 22_000, 10_000)).toBe("22 detik");
    expect(formatCountdownIndonesia(10_000 - 1, 10_000)).toBeNull();
  });

  it("detects post-exam 3-minute cooling-down window and pending student submissions", () => {
    const endTs = new Date("2026-11-30T10:00:00.000Z").getTime();
    const exam = makeExam({ endDate: "2026-11-30T10:00:00.000Z", isFinished: true });
    const results = [
      makeResult("1", "completed"),
      makeResult("2", "in_progress"),
      makeResult("3", "pending_grading"),
    ];

    const activeDrain = analyzeExamSubmissionDrainState(exam, results, endTs + 60_000);
    expect(activeDrain.completedCount).toBe(1);
    expect(activeDrain.pendingCount).toBe(2);
    expect(activeDrain.isWithinCoolingDownWindow).toBe(true);
    expect(activeDrain.shouldShowPostExamWaitingBanner).toBe(true);
    expect(activeDrain.shouldAutoRefreshResults).toBe(true);
    expect(activeDrain.shouldWarnBeforeExportOrArchive).toBe(true);

    const finishedLater = analyzeExamSubmissionDrainState(
      exam,
      [makeResult("1", "completed"), makeResult("2", "completed")],
      endTs + 6 * 60_000,
    );
    expect(finishedLater.isWithinCoolingDownWindow).toBe(false);
    expect(finishedLater.shouldShowPostExamWaitingBanner).toBe(false);
    expect(finishedLater.shouldWarnBeforeExportOrArchive).toBe(false);
  });
});
