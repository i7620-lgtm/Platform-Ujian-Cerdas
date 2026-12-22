// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Question } from "../types";
import {
  computeBankSoalStockSummary,
  normalizeBankSoalProportions,
} from "../utils/bankSoal";

function makeQuestion(
  id: string,
  level?: string,
  questionType: Question["questionType"] = "MULTIPLE_CHOICE",
): Question {
  return {
    id,
    questionText: `Soal ${id}`,
    questionType,
    level,
    scoreWeight: questionType === "QUESTIONNAIRE" ? 0 : 1,
  } as Question;
}

describe("normalizeBankSoalProportions", () => {
  it("normalizes arbitrary equal weights strictly to 100", () => {
    const result = normalizeBankSoalProportions({ mudah: 10, sedang: 10, sulit: 10 });
    expect(result.mudah + result.sedang + result.sulit).toBe(100);
    expect(result).toEqual({ mudah: 33, sedang: 34, sulit: 33 });
  });

  it("handles rounding edge case (1/1/1) strictly to 100", () => {
    const result = normalizeBankSoalProportions({ mudah: 1, sedang: 1, sulit: 1 });
    expect(result.mudah + result.sedang + result.sulit).toBe(100);
    expect(result).toEqual({ mudah: 33, sedang: 34, sulit: 33 });
  });

  it("falls back to 30/50/20 when input sum is 0 or missing", () => {
    expect(normalizeBankSoalProportions({ mudah: 0, sedang: 0, sulit: 0 })).toEqual({
      mudah: 30,
      sedang: 50,
      sulit: 20,
    });
    expect(normalizeBankSoalProportions(null)).toEqual({
      mudah: 30,
      sedang: 50,
      sulit: 20,
    });
    expect(normalizeBankSoalProportions(undefined)).toEqual({
      mudah: 30,
      sedang: 50,
      sulit: 20,
    });
  });

  it("clamps negative inputs to 0 before normalizing", () => {
    const result = normalizeBankSoalProportions({ mudah: -20, sedang: 60, sulit: 40 });
    expect(result).toEqual({ mudah: 0, sedang: 60, sulit: 40 });
  });
});

describe("computeBankSoalStockSummary", () => {
  const sampleQuestions: Question[] = [
    makeQuestion("i1", "", "INFO"),
    makeQuestion("q1", "Mudah (LOTS)"),
    makeQuestion("q2", "Level 1 - Pemahaman"),
    makeQuestion("q3", "C2 - Memahami"),
    makeQuestion("q4", "Sedang (MOTS)"),
    makeQuestion("q5", "C4 - Menganalisis"),
    makeQuestion("q6", "Sulit (HOTS)"),
    makeQuestion("q7", "Kustom Bebas"),
    makeQuestion("s1", "", "QUESTIONNAIRE"),
    makeQuestion("s2", "", "QUESTIONNAIRE"),
  ];

  it("counts stock categories and excludes INFO/QUESTIONNAIRE from gradable total", () => {
    const summary = computeBankSoalStockSummary(sampleQuestions, {
      bankSoalCount: 5,
      bankSoalProportions: { mudah: 40, sedang: 40, sulit: 20 },
    });

    expect(summary.totalGradable).toBe(7);
    expect(summary.infoCount).toBe(1);
    expect(summary.questionnaireCount).toBe(2);
    expect(summary.stock).toEqual({
      mudah: 3,
      sedang: 2,
      sulit: 1,
      unassigned: 1,
    });
    expect(summary.effectiveDrawCount).toBe(5);
    expect(summary.proportionSum).toBe(100);
    expect(summary.targets).toEqual({ mudah: 2, sedang: 2, sulit: 1 });
    expect(summary.deficits).toEqual({ mudah: 0, sedang: 0, sulit: 0 });
    expect(summary.isCountExceedingStock).toBe(false);
    expect(summary.hasAnyDeficit).toBe(false);
  });

  it("flags deficits when target exceeds available stock for a difficulty level", () => {
    const summary = computeBankSoalStockSummary(sampleQuestions, {
      bankSoalCount: 5,
      bankSoalProportions: { mudah: 0, sedang: 0, sulit: 100 },
    });

    expect(summary.targets).toEqual({ mudah: 0, sedang: 0, sulit: 5 });
    expect(summary.deficits).toEqual({ mudah: 0, sedang: 0, sulit: 4 });
    expect(summary.hasAnyDeficit).toBe(true);
    expect(summary.isCountExceedingStock).toBe(false);
  });

  it("flags isCountExceedingStock and caps effectiveDrawCount to totalGradable", () => {
    const summary = computeBankSoalStockSummary(sampleQuestions, {
      bankSoalCount: 20,
      bankSoalProportions: { mudah: 30, sedang: 50, sulit: 20 },
    });

    expect(summary.isCountExceedingStock).toBe(true);
    expect(summary.effectiveDrawCount).toBe(7);
    expect(summary.targets.mudah + summary.targets.sedang + summary.targets.sulit).toBe(7);
  });

  it("uses 30/50/20 default proportions when configured proportionSum is 0", () => {
    const pool = Array.from({ length: 10 }, (_, i) => makeQuestion(`q${i}`, "Sedang"));
    const summary = computeBankSoalStockSummary(pool, {
      bankSoalCount: 10,
      bankSoalProportions: { mudah: 0, sedang: 0, sulit: 0 },
    });

    expect(summary.proportionSum).toBe(0);
    expect(summary.targets).toEqual({ mudah: 3, sedang: 5, sulit: 2 });
    expect(summary.deficits).toEqual({ mudah: 3, sedang: 0, sulit: 2 });
    expect(summary.hasAnyDeficit).toBe(true);
  });

  it("handles empty question list and zero bankSoalCount safely", () => {
    const summary = computeBankSoalStockSummary([], {
      bankSoalCount: 0,
      bankSoalProportions: { mudah: 30, sedang: 50, sulit: 20 },
    });

    expect(summary.totalGradable).toBe(0);
    expect(summary.effectiveDrawCount).toBe(0);
    expect(summary.targets).toEqual({ mudah: 0, sedang: 0, sulit: 0 });
    expect(summary.isCountExceedingStock).toBe(false);
    expect(summary.hasAnyDeficit).toBe(false);
  });
});
