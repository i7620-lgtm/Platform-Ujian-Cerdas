import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyzeClassPerformance,
  analyzeStudentPerformance,
  generateExamCode,
} from "../components/teacher/examUtils";
import { archiveService } from "../services/archive";
import { examService } from "../services/exam";
import { resultService } from "../services/result";
import { supabase } from "../lib/supabase";
import type { Exam, Result } from "../types";

const makeExam = (configOverrides: Partial<Exam["config"]> = {}): Exam => ({
  code: "EXM020",
  authorId: "teacher-1",
  authorSchool: "SDN A | Kampus 1",
  config: {
    examMode: "UJIAN",
    subject: "Matematika",
    classLevel: "6",
    examType: "UH",
    description: "Uji",
    date: "2026-12-31",
    startTime: "08:00",
    timeLimit: 60,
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
    ...configOverrides,
  },
  questions: [
    {
      id: "q1",
      questionType: "MULTIPLE_CHOICE",
      questionText: "1 + 1 = ?",
      options: ["1", "2"],
      correctAnswer: "2",
      category: "Aritmatika",
    },
    {
      id: "q2",
      questionType: "MULTIPLE_CHOICE",
      questionText: "2 + 2 = ?",
      options: ["3", "4"],
      correctAnswer: "4",
      category: "Aritmatika",
    },
  ],
});

const makeResult = (
  score: number,
  schoolName: string,
  className: string,
  fullName: string,
  answers: Record<string, string>,
): Result => ({
  id: Math.random(),
  examCode: "EXM020",
  student: {
    fullName,
    absentNumber: "1",
    class: className,
    studentId: fullName,
    schoolName,
  },
  score,
  totalQuestions: 2,
  correctAnswers: score === 0 ? 0 : 1,
  answers,
  timestamp: Date.now(),
});

describe("Perbaikan #20 (generateExamCode), #21 (KKM/tier/pipe/score 0), dan #22 (extendExamTime)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("#20: generateExamCode always produces exactly 6 uppercase alphanumeric chars", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateExamCode();
      expect(code).toMatch(/^[A-Z0-9]{6}$/);
    }
  });

  it("#21: analyzeClassPerformance handles '|' in school names and respects kkm: 0", () => {
    const exam = makeExam({ kkm: 0 });
    const results = [
      makeResult(0, "SDN Harapan | Timur", "6A", "Ani", { q1: "1", q2: "3" }),
      makeResult(50, "SDN Harapan | Timur", "6A", "Budi", { q1: "2", q2: "3" }),
    ];

    const stats = analyzeClassPerformance(exam, results);
    expect(stats).toHaveLength(1);
    expect(stats[0].schoolName).toBe("SDN Harapan | Timur");
    expect(stats[0].className).toBe("6A");
    expect(stats[0].passCount).toBe(2);
    expect(stats[0].passRate).toBe(100);
  });

  it("#21: analyzeStudentPerformance preserves result.score === 0 and uses configured Olympiad wrongMultiplier", () => {
    // Standard mode: result.score === 0 must NOT be overwritten by calculatedScore (100)
    const standardExam = makeExam({ kkm: 75 });
    const zeroResult = makeResult(0, "SDN A", "6A", "Ani", { q1: "2", q2: "4" });
    const stdAnalysis = analyzeStudentPerformance(standardExam, zeroResult);
    expect(stdAnalysis.recommendation).toContain("Perlu Remedial");

    // Olympiad mode: negative score reports configured wrongMultiplier (-2), not hardcoded -1
    const olyExam = makeExam({
      isOlympiadMode: true,
      olympiadScoring: { correctMultiplier: 5, wrongMultiplier: -2, emptyMultiplier: 0 },
    });
    const negResult = makeResult(-4, "SDN A", "6A", "Budi", { q1: "1", q2: "3" });
    const olyAnalysis = analyzeStudentPerformance(olyExam, negResult);
    expect(olyAnalysis.recommendation).toContain("(-2)");
    expect(olyAnalysis.recommendation).not.toContain("(-1)");
  });

  it("#21: archiveService.calculateExamStatistics respects kkm: 0 and emits Olympiad medal tier labels", () => {
    const exam = makeExam({
      kkm: 0,
      isOlympiadMode: true,
      olympiadScoring: { correctMultiplier: 4, wrongMultiplier: -1, emptyMultiplier: 0 },
    });
    // maxScore = 2 * 4 = 8
    const results = [
      makeResult(8, "SDN A", "6A", "Gold Kid", { q1: "2", q2: "4" }), // 100% -> Medali Emas
      makeResult(6, "SDN A", "6A", "Silver Kid", { q1: "2", q2: "3" }), // 75% -> Medali Perak
      makeResult(4, "SDN A", "6A", "Bronze Kid", { q1: "2", q2: "3" }), // 50% -> Medali Perunggu
      makeResult(0, "SDN A", "6A", "Part Kid", { q1: "1", q2: "3" }), // 0% -> Peserta
    ];

    const summaries = archiveService.calculateExamStatistics(exam, results);
    expect(summaries).toHaveLength(1);
    expect(summaries[0].passing_rate).toBe(100);
    const ts = summaries[0].tier_stats as Record<string, any>;
    expect(ts.kkm).toBe(0);
    expect(ts.is_olympiad).toBe(true);
    expect(ts.mahir.tier).toBe("Medali Emas");
    expect(ts.mahir.students).toEqual(["Gold Kid"]);
    expect(ts.cakap.tier).toBe("Medali Perak");
    expect(ts.cakap.students).toEqual(["Silver Kid"]);
    expect(ts.dasar.tier).toBe("Medali Perunggu");
    expect(ts.dasar.students).toEqual(["Bronze Kid"]);
    expect(ts.perlu_bimbingan.tier).toBe("Peserta");
    expect(ts.perlu_bimbingan.students).toEqual(["Part Kid"]);
  });

  it("#22: extendExamTime rejects zero or negative minutes", async () => {
    const fromSpy = vi.spyOn(supabase, "from");
    await expect(resultService.extendExamTime("EXM020", 0)).rejects.toThrow(/positif/i);
    await expect(resultService.extendExamTime("EXM020", -15)).rejects.toThrow(/positif/i);
    expect(fromSpy).not.toHaveBeenCalled();
  });

  it("#22: extendExamTime rolls YYYY-MM-DD endDate forward across midnight/year boundary", async () => {
    let savedConfig: Record<string, unknown> | null = null;
    vi.spyOn(examService, "syncExamToTurso").mockResolvedValue(undefined as any);

    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              config: {
                ...makeExam().config,
                endDate: "2026-12-31",
                endTime: "23:45",
                timeLimit: 60,
                version: 2,
              },
            },
            error: null,
          }),
        }),
      }),
      update: (payload: { config: Record<string, unknown> }) => ({
        eq: vi.fn().mockImplementation(async () => {
          savedConfig = payload.config;
          return { error: null };
        }),
      }),
    } as any);

    await resultService.extendExamTime("  exm020  ", 30);

    expect(savedConfig).not.toBeNull();
    expect(savedConfig?.["endDate"]).toBe("2027-01-01");
    expect(savedConfig?.["endTime"]).toBe("00:15");
    expect(savedConfig?.["timeLimit"]).toBe(90);
    expect(savedConfig?.["version"]).toBe(3);
  });
});
