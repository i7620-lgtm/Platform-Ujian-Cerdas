// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "../lib/supabase";
import { examService } from "../services/exam";
import type { Exam, ExamConfig } from "../types";

function makeBaseConfig(overrides: Partial<ExamConfig> = {}): ExamConfig {
  return {
    examMode: "UJIAN",
    timezone: "WIB",
    startDate: "2026-01-01",
    endDate: "2026-01-02",
    useBankSoal: false,
    bankSoalCount: 10,
    bankSoalProportions: { mudah: 30, sedang: 50, sulit: 20 },
    timeLimit: 60,
    date: "2026-01-01",
    startTime: "08:00",
    endTime: "10:00",
    allowRetakes: false,
    detectBehavior: true,
    autoSubmitInactive: true,
    autoSaveInterval: 60,
    shuffleQuestions: false,
    shuffleAnswers: false,
    continueWithPermission: false,
    showResultToStudent: true,
    showCorrectAnswer: false,
    showHints: false,
    showSolutionSteps: false,
    enableCertificate: false,
    enablePublicStream: false,
    disableRealtime: true,
    trackLocation: false,
    subject: "IPA",
    classLevel: "6",
    targetClasses: ["SDN A"],
    removedTargetClasses: [],
    registeredStudents: [],
    enableDailyWindow: false,
    dailySessions: [],
    dailyStartTime: "08:00",
    dailyEndTime: "16:00",
    examType: "UTS",
    description: "",
    isOlympiadMode: false,
    olympiadScoring: {
      correctMultiplier: 4,
      wrongMultiplier: -1,
      emptyMultiplier: 0,
    },
    collaborators: [],
    ...overrides,
  };
}

describe("saveExam Fallback Upsert, updateExamAnswerKey (#15) & cleanupExamAssets Pagination (#16)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("saveExam fallback upsert preserves existing school when exam.authorSchool is empty", async () => {
    let capturedUpsertPayload: Record<string, unknown> | null = null;
    let selectedFallbackCols = "";

    vi.spyOn(examService as any, "prepareQuestionsForSave").mockImplementation(async (qs: any) => qs);
    vi.spyOn(examService as any, "syncRegisteredStudents").mockResolvedValue(undefined);
    vi.spyOn(examService as any, "warmExamEdgeCache").mockResolvedValue(undefined);
    vi.spyOn(examService, "saveLocalTeacherExam").mockImplementation(() => {});
    vi.spyOn(examService as any, "markLocalTeacherExamSynced").mockImplementation(() => {});

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "exams") {
        return {
          select: (cols: string) => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  code: "SAV001",
                  author_id: "teacher-9",
                  school: "SDN Nusantara",
                  config: makeBaseConfig({ version: 1 }),
                },
                error: null,
              }),
              single: vi.fn().mockImplementation(async () => {
                selectedFallbackCols = cols;
                return {
                  data: { author_id: "teacher-9", school: "SDN Nusantara" },
                  error: null,
                };
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              select: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
          upsert: vi.fn().mockImplementation(async (payload: Record<string, unknown>) => {
            capturedUpsertPayload = payload;
            return { error: null };
          }),
        } as any;
      }
      return {} as any;
    });

    const exam: Exam = {
      code: "SAV001",
      authorId: "teacher-9",
      authorSchool: "",
      config: makeBaseConfig(),
      questions: [
        {
          id: "q1",
          questionType: "MULTIPLE_CHOICE",
          questionText: "Ibu kota Indonesia?",
          options: ["Jakarta", "Bandung"],
          correctAnswer: "A",
        } as any,
      ],
      status: "PUBLISHED",
    };

    await examService.saveExam(exam);

    expect(selectedFallbackCols).toContain("school");
    expect(capturedUpsertPayload).not.toBeNull();
    expect(capturedUpsertPayload?.["author_id"]).toBe("teacher-9");
    expect(capturedUpsertPayload?.["school"]).toBe("SDN Nusantara");
  });

  it("updateExamAnswerKey normalizes examCode, preserves author metadata, and updates local cache", async () => {
    const examsEqSpy = vi.fn();
    const resultsEqSpy = vi.fn();
    let capturedExamSelect = "";

    const saveLocalSpy = vi.spyOn(examService, "saveLocalTeacherExam").mockImplementation(() => {});
    const warmCacheSpy = vi.spyOn(examService as any, "warmExamEdgeCache").mockResolvedValue(undefined);

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "exams") {
        return {
          select: (cols: string) => {
            capturedExamSelect = cols;
            return {
              eq: (col: string, val: string) => {
                examsEqSpy(col, val);
                return {
                  single: vi.fn().mockResolvedValue({
                    data: {
                      author_id: "teacher-1",
                      school: "SDN Harapan",
                      status: "PUBLISHED",
                      config: makeBaseConfig({ version: 3 }),
                      questions: [
                        {
                          id: "q1",
                          questionType: "MULTIPLE_CHOICE",
                          questionText: "2 + 2 = ?",
                          options: ["3", "4"],
                          correctAnswer: "A",
                        },
                      ],
                    },
                    error: null,
                  }),
                };
              },
            };
          },
          update: () => ({
            eq: vi.fn().mockImplementation(async (col: string, val: string) => {
              examsEqSpy(col, val);
              return { error: null };
            }),
          }),
        } as any;
      }
      if (table === "results") {
        return {
          select: () => ({
            eq: (col: string, val: string) => {
              resultsEqSpy(col, val);
              return {
                range: vi.fn().mockResolvedValue({ data: [], error: null }),
              };
            },
          }),
        } as any;
      }
      return {} as any;
    });

    await examService.updateExamAnswerKey("  ab12cd  ", "q1", "B");

    expect(capturedExamSelect).toContain("author_id");
    expect(capturedExamSelect).toContain("school");
    expect(examsEqSpy).toHaveBeenCalledWith("code", "AB12CD");
    expect(resultsEqSpy).toHaveBeenCalledWith("exam_code", "AB12CD");

    expect(saveLocalSpy).toHaveBeenCalledTimes(1);
    const savedExam = saveLocalSpy.mock.calls[0][0] as Exam;
    expect(savedExam.code).toBe("AB12CD");
    expect(savedExam.authorId).toBe("teacher-1");
    expect(savedExam.authorSchool).toBe("SDN Harapan");
    expect(savedExam.version).toBe(4);
    expect(savedExam.questions[0].correctAnswer).toBe("B");

    expect(warmCacheSpy).toHaveBeenCalledTimes(1);
    const warmedExam = warmCacheSpy.mock.calls[0][0] as Exam;
    expect(warmedExam.code).toBe("AB12CD");
    expect(warmedExam.authorId).toBe("teacher-1");
    expect(warmedExam.authorSchool).toBe("SDN Harapan");
  });

  it("cleanupExamAssets paginates beyond 100 storage files and deletes in batches", async () => {
    const allFiles = Array.from({ length: 235 }, (_, i) => ({ name: `img_${i}.png` }));
    const listCalls: Array<{ path: string; limit: number; offset: number }> = [];
    const removedBatches: string[][] = [];

    vi.spyOn(supabase.storage, "from").mockReturnValue({
      list: vi.fn().mockImplementation(async (prefix: string, opts?: { limit?: number; offset?: number }) => {
        const limit = opts?.limit ?? 100;
        const offset = opts?.offset ?? 0;
        listCalls.push({ path: prefix, limit, offset });
        return { data: allFiles.slice(offset, offset + limit), error: null };
      }),
      remove: vi.fn().mockImplementation(async (paths: string[]) => {
        removedBatches.push(paths);
        return { data: paths, error: null };
      }),
    } as any);

    await examService.cleanupExamAssets("  cln001  ");

    expect(listCalls).toEqual([
      { path: "CLN001", limit: 100, offset: 0 },
      { path: "CLN001", limit: 100, offset: 100 },
      { path: "CLN001", limit: 100, offset: 200 },
    ]);
    expect(removedBatches.map((b) => b.length)).toEqual([100, 100, 35]);
    expect(removedBatches[0][0]).toBe("CLN001/img_0.png");
    expect(removedBatches[2][34]).toBe("CLN001/img_234.png");
  });

  it("cleanupExamAssets stops gracefully when storage list returns an error", async () => {
    const removeSpy = vi.fn();
    vi.spyOn(supabase.storage, "from").mockReturnValue({
      list: vi.fn().mockResolvedValue({ data: null, error: { message: "storage unavailable" } }),
      remove: removeSpy,
    } as any);

    await expect(examService.cleanupExamAssets("CLN002")).resolves.toBeUndefined();
    expect(removeSpy).not.toHaveBeenCalled();
  });
});
