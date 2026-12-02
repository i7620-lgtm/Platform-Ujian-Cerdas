import { describe, expect, it } from "vitest";
import {
  buildAnswerSheetData,
  extractExamDateParts,
  formatExamAcademicYear,
  formatExamIndonesianDayDate,
  formatExamTimeAllocation,
  getPrintDensityMetrics,
  shouldRenderTwoColumns,
} from "../components/teacher/printDocumentUtils";
import type { ExamConfig, Question } from "../types";

describe("printDocumentUtils", () => {
  it("computes Indonesian academic year from configured date", () => {
    expect(
      formatExamAcademicYear({ startDate: "2026-12-01" } as Partial<ExamConfig>),
    ).toBe("2026/2027");
    expect(
      formatExamAcademicYear({ startDate: "2026-06-30" } as Partial<ExamConfig>),
    ).toBe("2025/2026");
    expect(formatExamAcademicYear({})).toBeNull();
  });

  it("formats Indonesian day and date deterministically without timezone shift", () => {
    expect(
      formatExamIndonesianDayDate({
        startDate: "2026-12-01",
        examMode: "UJIAN",
      } as Partial<ExamConfig>),
    ).toBe("Selasa, 1 Desember 2026");

    expect(
      formatExamIndonesianDayDate({
        startDate: "2026-12-01",
        endDate: "2026-12-04",
        examMode: "PR",
      } as Partial<ExamConfig>),
    ).toBe("Jumat, 4 Desember 2026");

    expect(extractExamDateParts({ startDate: "2026-02-30" })).toBeNull();
  });

  it("formats exam time allocation cleanly", () => {
    expect(
      formatExamTimeAllocation({
        startTime: "07:30",
        endTime: "09:00",
        timezone: "WIB",
        timeLimit: 90,
        examMode: "UJIAN",
      } as Partial<ExamConfig>),
    ).toBe("07:30 – 09:00 WIB (90 Menit)");
  });

  it("builds grouped answer sheet items while preserving 1..N numbering and excluding INFO cards", () => {
    const questions = [
      {
        id: "info-1",
        questionType: "INFO",
        questionText: "Stimulus",
        options: [],
        correctAnswer: "",
      },
      {
        id: "q1",
        questionType: "MULTIPLE_CHOICE",
        questionText: "PG",
        options: ["a", "b", "c", "d"],
        correctAnswer: "0",
      },
      {
        id: "q2",
        questionType: "ESSAY",
        questionText: "Uraian",
        options: [],
        correctAnswer: "",
      },
    ] as unknown as Question[];

    const result = buildAnswerSheetData(questions);
    expect(result.totalQuestions).toBe(2);
    expect(result.sections).toHaveLength(2);
    expect(result.sections[0].items[0].questionNumber).toBe(1);
    expect(result.sections[0].items[0].optionLetters).toEqual(["A", "B", "C", "D"]);
    expect(result.sections[1].items[0].questionNumber).toBe(2);
  });

  it("evaluates 2-column eligibility and compact print density metrics", () => {
    expect(shouldRenderTwoColumns(["A", "B", "C", "D"])).toBe(true);
    expect(shouldRenderTwoColumns(["A".repeat(40), "B"])).toBe(false);

    const standard = getPrintDensityMetrics(false);
    const compact = getPrintDensityMetrics(true);
    expect(compact.lineHeight).toBeLessThan(standard.lineHeight);
    expect(compact.lineHeight).toBeGreaterThanOrEqual(1.0);
    expect(compact.cardGapPx).toBeLessThan(standard.cardGapPx);
  });
});
