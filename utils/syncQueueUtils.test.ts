import test from "node:test";
import assert from "node:assert/strict";
import {
  QUEUE_BASE_BACKOFF_MS,
  QUEUE_INITIAL_JITTER_MAX_MS,
  QUEUE_INITIAL_JITTER_MIN_MS,
  QUEUE_MAX_BACKOFF_MS,
  QUEUE_RETRY_JITTER_MAX_MS,
  analyzeExamSubmissionDrainState,
  computeInitialQueueJitterMs,
  computeJitteredBackoffDelay,
  formatCountdownIndonesia,
} from "./syncQueueUtils";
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

test("computeInitialQueueJitterMs spreads initial retries strictly across 5s–45s", () => {
  assert.equal(computeInitialQueueJitterMs(() => 0), QUEUE_INITIAL_JITTER_MIN_MS);
  assert.equal(
    computeInitialQueueJitterMs(() => 0.5),
    (QUEUE_INITIAL_JITTER_MIN_MS + QUEUE_INITIAL_JITTER_MAX_MS) / 2,
  );
  const maxSample = computeInitialQueueJitterMs(() => 1);
  assert.ok(maxSample >= QUEUE_INITIAL_JITTER_MIN_MS && maxSample <= QUEUE_INITIAL_JITTER_MAX_MS);
});

test("computeJitteredBackoffDelay applies exponential backoff plus 0–30s jitter capped cleanly", () => {
  assert.equal(computeJitteredBackoffDelay(1, () => 0), QUEUE_BASE_BACKOFF_MS);
  assert.equal(computeJitteredBackoffDelay(1, () => 0.5), QUEUE_BASE_BACKOFF_MS + QUEUE_RETRY_JITTER_MAX_MS / 2);
  assert.equal(computeJitteredBackoffDelay(2, () => 0), QUEUE_BASE_BACKOFF_MS * 2);
  const capped = computeJitteredBackoffDelay(10, () => 0.999999);
  assert.ok(capped <= QUEUE_MAX_BACKOFF_MS + QUEUE_RETRY_JITTER_MAX_MS);
  assert.ok(capped >= QUEUE_MAX_BACKOFF_MS);
});

test("formatCountdownIndonesia renders readable remaining time or null once elapsed", () => {
  const now = 1_000_000;
  assert.equal(formatCountdownIndonesia(undefined, now), null);
  assert.equal(formatCountdownIndonesia(now - 100, now), null);
  assert.equal(formatCountdownIndonesia(now + 14_200, now), "15 detik");
  assert.equal(formatCountdownIndonesia(now + 75_000, now), "1 menit 15 detik");
});

test("analyzeExamSubmissionDrainState detects 0-3 min cooling-down window & pending counts", () => {
  const endTs = new Date("2026-11-30T10:00:00.000Z").getTime();
  const exam = makeExam({ endDate: "2026-11-30T10:00:00.000Z", isFinished: true });
  const results = [
    makeResult("1", "completed"),
    makeResult("2", "completed"),
    makeResult("3", "in_progress"),
    makeResult("4", "force_closed"),
  ];

  const duringCoolingDown = analyzeExamSubmissionDrainState(exam, results, endTs + 90_000);
  assert.equal(duringCoolingDown.completedCount, 2);
  assert.equal(duringCoolingDown.pendingCount, 1);
  assert.equal(duringCoolingDown.lockedCount, 1);
  assert.equal(duringCoolingDown.isWithinCoolingDownWindow, true);
  assert.equal(duringCoolingDown.coolingDownRemainingSec, 90);
  assert.equal(duringCoolingDown.shouldShowPostExamWaitingBanner, true);
  assert.equal(duringCoolingDown.shouldAutoRefreshResults, true);
  assert.equal(duringCoolingDown.shouldWarnBeforeExportOrArchive, true);

  // 10 minutes after exam with 1 still pending -> banner & warning remain, auto-refresh stops (>5m)
  const tenMinLater = analyzeExamSubmissionDrainState(exam, results, endTs + 10 * 60_000);
  assert.equal(tenMinLater.isWithinCoolingDownWindow, false);
  assert.equal(tenMinLater.shouldShowPostExamWaitingBanner, true);
  assert.equal(tenMinLater.shouldAutoRefreshResults, false);
  assert.equal(tenMinLater.shouldWarnBeforeExportOrArchive, true);

  // 10 minutes after exam with 0 pending -> all clear
  const allCompleted = [makeResult("1", "completed"), makeResult("2", "completed")];
  const clearState = analyzeExamSubmissionDrainState(exam, allCompleted, endTs + 10 * 60_000);
  assert.equal(clearState.shouldShowPostExamWaitingBanner, false);
  assert.equal(clearState.shouldAutoRefreshResults, false);
  assert.equal(clearState.shouldWarnBeforeExportOrArchive, false);

  // Old exam (2 hours later) -> never nag teacher even if a student never submitted
  const twoHoursLater = analyzeExamSubmissionDrainState(exam, results, endTs + 120 * 60_000);
  assert.equal(twoHoursLater.shouldShowPostExamWaitingBanner, false);
  assert.equal(twoHoursLater.shouldWarnBeforeExportOrArchive, false);

  // PR mode never triggers cooling-down waiting banners
  const prExam = makeExam({ examMode: "PR", endDate: "2026-11-30T10:00:00.000Z" });
  const prState = analyzeExamSubmissionDrainState(prExam, results, endTs + 30_000);
  assert.equal(prState.shouldShowPostExamWaitingBanner, false);
  assert.equal(prState.shouldWarnBeforeExportOrArchive, false);
});
