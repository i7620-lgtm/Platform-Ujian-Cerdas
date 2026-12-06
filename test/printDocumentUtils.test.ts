import { describe, expect, it } from "vitest";
import {
  buildAnswerSheetData,
  extractExamDateParts,
  formatExamAcademicYear,
  formatExamIndonesianDayDate,
  formatExamTimeAllocation,
  getPrintDensityMetrics,
  shouldRenderTwoColumns,
  splitIntoVerticalColumns,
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

  it("handles 15 multiple choice questions seamlessly with 1..15 sequential numbering", () => {
    const mcQuestions = Array.from({ length: 15 }, (_, i) => ({
      id: `mc-${i + 1}`,
      questionType: "MULTIPLE_CHOICE",
      questionText: `Soal PG ${i + 1}`,
      options: ["A", "B", "C", "D"],
      correctAnswer: "0",
    })) as unknown as Question[];

    const sheet = buildAnswerSheetData(mcQuestions);
    expect(sheet.totalQuestions).toBe(15);
    expect(sheet.sections).toHaveLength(1);
    expect(sheet.sections[0].type).toBe("MULTIPLE_CHOICE");
    expect(sheet.sections[0].items).toHaveLength(15);
    expect(sheet.sections[0].items.map((it) => it.questionNumber)).toEqual(
      Array.from({ length: 15 }, (_, i) => i + 1),
    );
  });

  it("handles mixed exams with 20 PG and 5 True/False questions (21–25) preserving numbering", () => {
    const mc = Array.from({ length: 20 }, (_, i) => ({
      id: `mc-${i + 1}`,
      questionType: "MULTIPLE_CHOICE",
      questionText: `PG ${i + 1}`,
      options: ["A", "B", "C", "D"],
      correctAnswer: "0",
    })) as unknown as Question[];

    const tf = Array.from({ length: 5 }, (_, i) => ({
      id: `tf-${i + 1}`,
      questionType: "TRUE_FALSE",
      questionText: `Benar/Salah ${i + 1}`,
      options: [],
      categoryLabels: ["Benar", "Salah"],
      trueFalseRows: [
        { text: "Pernyataan 1", answer: true },
        { text: "Pernyataan 2", answer: false },
      ],
      correctAnswer: "0",
    })) as unknown as Question[];

    const sheet = buildAnswerSheetData([...mc, ...tf]);
    expect(sheet.totalQuestions).toBe(25);
    expect(sheet.sections).toHaveLength(2);
    expect(sheet.sections[0].type).toBe("MULTIPLE_CHOICE");
    expect(sheet.sections[0].items).toHaveLength(20);
    expect(sheet.sections[1].type).toBe("TRUE_FALSE");
    expect(sheet.sections[1].items).toHaveLength(5);
    expect(sheet.sections[1].items.map((it) => it.questionNumber)).toEqual([
      21, 22, 23, 24, 25,
    ]);
    expect(sheet.sections[1].items[0].trueFalseRowCount).toBe(2);
    expect(sheet.sections[1].items[0].categoryLabels).toEqual(["Benar", "Salah"]);
  });

  it("splits items into balanced top-to-bottom columns for 3-col normal and 4-col compact modes", () => {
    const fifteen = Array.from({ length: 15 }, (_, i) => i + 1);
    expect(splitIntoVerticalColumns(fifteen, 4)).toEqual([
      [1, 2, 3, 4],
      [5, 6, 7, 8],
      [9, 10, 11, 12],
      [13, 14, 15],
    ]);

    const twenty = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(splitIntoVerticalColumns(twenty, 3)).toEqual([
      [1, 2, 3, 4, 5, 6, 7],
      [8, 9, 10, 11, 12, 13, 14],
      [15, 16, 17, 18, 19, 20],
    ]);

    const fiveTf = [21, 22, 23, 24, 25];
    expect(splitIntoVerticalColumns(fiveTf, 3)).toEqual([
      [21, 22],
      [23, 24],
      [25],
    ]);
    expect(splitIntoVerticalColumns(fiveTf, 4)).toEqual([
      [21, 22],
      [23],
      [24],
      [25],
    ]);

    expect(splitIntoVerticalColumns([], 4)).toEqual([]);
  });
});
