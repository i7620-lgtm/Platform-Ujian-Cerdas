import { describe, expect, it, vi, afterEach } from "vitest";
import type { ExamConfig } from "../types";
import {
  checkEmptyExpiredInProgressSession,
  hasQuestionAnswers,
  isLocalProgressCompatibleWithSession,
  resolveSessionStartTimeMs,
  shouldHoldImmediateExpiredEmptyExam,
  shouldRefreshStartTimeOnStart,
} from "../utils/examSessionGuard";
import { resultService } from "../services/result";
import { supabase } from "../lib/supabase";

const baseConfig = (overrides?: Partial<ExamConfig>): ExamConfig => ({
  examType: "TKA",
  subject: "MATEMATIKA",
  classLevel: "6",
  description: "Evaluasi",
  date: "2026-12-07",
  endDate: "2026-12-10",
  startTime: "07:00",
  endTime: "23:59",
  timeLimit: 90,
  timezone: "WITA",
  examMode: "UJIAN",
  allowRetakes: false,
  allowOvertime: false,
  detectBehavior: false,
  autoSubmitInactive: false,
  autoSaveInterval: 10,
  enableDailyWindow: false,
  shuffleQuestions: false,
  shuffleAnswers: false,
  continueWithPermission: false,
  showResultToStudent: true,
  showCorrectAnswer: false,
  enablePublicStream: false,
  disableRealtime: false,
  trackLocation: false,
  kkm: 75,
  targetClasses: ["SD NEGERI 2 WERDI BHUWANA::6"],
  ...overrides,
});

describe("examSessionGuard", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("distinguishes real question answers from internal metadata and empty brackets", () => {
    expect(hasQuestionAnswers(undefined)).toBe(false);
    expect(
      hasQuestionAnswers({
        _enteredAt: "1700000000000",
        _examStarted: "0",
        _deviceId: "dev-1",
      }),
    ).toBe(false);
    expect(
      hasQuestionAnswers({
        _startTime: "1700000000000",
        q1: "   ",
        q2: "[]",
        q3: "{}",
      }),
    ).toBe(false);
    expect(
      hasQuestionAnswers({
        _startTime: "1700000000000",
        q1: "A",
      }),
    ).toBe(true);
  });

  it("does not treat fallback row timestamp as _startTime when session was never started (_examStarted='0')", () => {
    const ts = Date.now() - 44 * 60 * 60 * 1000;
    expect(resolveSessionStartTimeMs({ _enteredAt: String(ts), _examStarted: "0" }, ts)).toBeNull();
    expect(resolveSessionStartTimeMs({ _startTime: String(ts), _examStarted: "1" }, ts)).toBe(ts);
  });

  it("refreshes _startTime on clicking Mulai Mengerjakan only for unstarted or missing startTime sessions", () => {
    expect(shouldRefreshStartTimeOnStart(undefined)).toBe(true);
    expect(shouldRefreshStartTimeOnStart({ _enteredAt: "1000", _examStarted: "0" })).toBe(true);
    expect(shouldRefreshStartTimeOnStart({ _startTime: "1000", _examStarted: "0" })).toBe(true);
    expect(shouldRefreshStartTimeOnStart({ _startTime: "1000", _examStarted: "1" })).toBe(false);
    expect(shouldRefreshStartTimeOnStart({ _startTime: "1000", q1: "B" })).toBe(false);
  });

  it("holds empty expired in_progress sessions (~44h old with 0 answers) instead of allowing instant 0-score auto-submit", () => {
    const nowMs = Date.UTC(2026, 11, 9, 11, 24, 0); // 19:24 WITA
    const fortyFourHoursAgo = nowMs - (2635 * 60 + 23) * 1000;

    const held = checkEmptyExpiredInProgressSession({
      config: baseConfig(),
      status: "in_progress",
      answers: { _startTime: String(fortyFourHoursAgo), _deviceId: "other-device" },
      studentClass: "6",
      studentSchool: "SD NEGERI 2 WERDI BHUWANA",
      fallbackTimestampMs: fortyFourHoursAgo,
      nowMs,
    });

    expect(held.shouldHold).toBe(true);
    expect(held.recordedStartTimeMs).toBe(fortyFourHoursAgo);
    expect(held.reason).toContain("0 jawaban");
    expect(held.reason).toContain("ditahan");

    // Sessions WITH answers must still be allowed to resume normally
    const resumedWithAnswers = checkEmptyExpiredInProgressSession({
      config: baseConfig(),
      status: "in_progress",
      answers: { _startTime: String(fortyFourHoursAgo), q1: "C" },
      studentClass: "6",
      studentSchool: "SD NEGERI 2 WERDI BHUWANA",
      nowMs,
    });
    expect(resumedWithAnswers.shouldHold).toBe(false);

    // Fresh active empty sessions within timeLimit must NOT be held
    const activeEmpty = checkEmptyExpiredInProgressSession({
      config: baseConfig(),
      status: "in_progress",
      answers: { _startTime: String(nowMs - 5 * 60 * 1000), _examStarted: "1" },
      studentClass: "6",
      studentSchool: "SD NEGERI 2 WERDI BHUWANA",
      nowMs,
    });
    expect(activeEmpty.shouldHold).toBe(false);
  });

  it("isolates local progress caches from mismatched resultId or student identity", () => {
    expect(
      isLocalProgressCompatibleWithSession(
        { resultId: 101, studentName: "DESAK PUTU AYUNDA DEWI", answers: { q1: "A" } },
        202,
        "DESAK PUTU AYUNDA DEWI",
      ),
    ).toBe(false);

    expect(
      isLocalProgressCompatibleWithSession(
        { resultId: 202, studentName: "SISWA LAIN", answers: { _startTime: "1000" } },
        202,
        "DESAK PUTU AYUNDA DEWI",
      ),
    ).toBe(false);

    expect(
      isLocalProgressCompatibleWithSession(
        { answers: { _startTime: "1000" } },
        202,
        "DESAK PUTU AYUNDA DEWI",
      ),
    ).toBe(false);

    expect(
      isLocalProgressCompatibleWithSession(
        { resultId: 202, studentName: "Desak Putu Ayunda Dewi", answers: { q1: "A" } },
        202,
        "DESAK PUTU AYUNDA DEWI",
      ),
    ).toBe(true);
  });

  it("holds immediate auto-submit on start when deadline is already expired with 0 answers, while allowing normal timeout", () => {
    const calcAt = 1_700_000_000_000;

    // Immediate expiration with 0 answers -> HOLD
    expect(
      shouldHoldImmediateExpiredEmptyExam({
        isPreview: false,
        isPR: false,
        deadlineMs: calcAt - 1000,
        calculatedAtMs: calcAt,
        answers: { _startTime: String(calcAt - 158_123_000) },
      }),
    ).toBe(true);

    // Immediate expiration WITH answers -> allow submit so answers are saved
    expect(
      shouldHoldImmediateExpiredEmptyExam({
        isPreview: false,
        isPR: false,
        deadlineMs: calcAt - 1000,
        calculatedAtMs: calcAt,
        answers: { _startTime: String(calcAt - 158_123_000), q1: "A" },
      }),
    ).toBe(false);

    // Normal session where deadline was in the future when started -> allow normal timeout submit
    expect(
      shouldHoldImmediateExpiredEmptyExam({
        isPreview: false,
        isPR: false,
        deadlineMs: calcAt + 60 * 60 * 1000,
        calculatedAtMs: calcAt,
        answers: { _startTime: String(calcAt) },
      }),
    ).toBe(false);
  });

  it("ignores direct student_id row when student_name belongs to a different student", async () => {
    const maybeSingleMock = vi.fn().mockResolvedValue({
      data: {
        id: 77,
        exam_code: "TKA001",
        student_id: "TKA001_SD_NEGERI_2_WERDI_BHUWANA_6_01",
        student_name: "PESERTA LAIN",
        class_name: "SD NEGERI 2 WERDI BHUWANA::6",
        status: "in_progress",
        score: 0,
        correct_answers: 0,
        total_questions: 30,
        answers: { _startTime: "1700000000000" },
        activity_log: [],
        updated_at: "2026-12-07T15:29:00.000Z",
      },
      error: null,
    });

    const rangeMock = vi.fn().mockResolvedValue({
      data: [
        {
          id: 77,
          student_id: "TKA001_SD_NEGERI_2_WERDI_BHUWANA_6_01",
          student_name: "PESERTA LAIN",
          class_name: "SD NEGERI 2 WERDI BHUWANA::6",
          status: "in_progress",
          updated_at: "2026-12-07T15:29:00.000Z",
        },
      ],
      error: null,
    });

    vi.spyOn(supabase, "from").mockImplementation((() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: maybeSingleMock,
          }),
          order: () => ({
            range: rangeMock,
          }),
          maybeSingle: maybeSingleMock,
        }),
      }),
    })) as unknown as typeof supabase.from);

    const status = await resultService.getStudentResultStatus(
      "TKA001",
      "TKA001_SD_NEGERI_2_WERDI_BHUWANA_6_01",
      {
        fullName: "DESAK PUTU AYUNDA DEWI",
        class: "6",
        absentNumber: "01",
        schoolName: "SD NEGERI 2 WERDI BHUWANA",
      },
    );

    expect(status.isNetworkError).toBe(false);
    expect(status.result).toBeNull();
  });
});
