// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { stripAnswersFromQuestion } from "../shared/examContentCore";
import { examService } from "../services/exam";

describe("Student question sanitization & finalized result row lock", () => {
  const buildSensitiveQuestion = () => ({
    id: "q-sens-1",
    questionType: "MULTIPLE_CHOICE" as const,
    questionText: "Ibu kota Indonesia adalah?",
    options: ["Bandung", "Jakarta", "Surabaya"],
    correctAnswer: "Jakarta",
    explanation: "Jakarta ditetapkan sebagai ibu kota dalam pembahasan resmi.",
    solutionSteps: "Langkah 1: Identifikasi ibu kota.",
    correctAnswerChart: { type: "bar", data: [0, 100, 0] },
    optionWeights: [0, 10, 0],
    imagePrompt: "Ilustrasi peta Indonesia",
    svgPrompt: "<svg></svg>",
    hint: "Berada di Pulau Jawa.",
    listeningScript: "Dengarkan pertanyaan berikut.",
    trueFalseRows: [
      { text: "Jakarta berada di Pulau Jawa", answer: true, trueWeight: 5, falseWeight: 0 },
      { text: "Bandung berada di Sumatra", answer: false, trueWeight: 0, falseWeight: 5 },
    ],
    matchingPairs: [
      { left: "RI", leftChart: undefined, right: "Jakarta", rightChart: undefined, weight: 7 },
      { left: "Jepang", leftChart: undefined, right: "Tokyo", rightChart: undefined, weight: 3 },
    ],
  });

  it("removes explanation, weights, correctAnswerChart, and author prompts in shared stripAnswersFromQuestion while keeping hint and listeningScript", () => {
    const original = buildSensitiveQuestion();
    const sanitized = stripAnswersFromQuestion(original);

    expect("correctAnswer" in sanitized).toBe(false);
    expect("explanation" in sanitized).toBe(false);
    expect("solutionSteps" in sanitized).toBe(false);
    expect("correctAnswerChart" in sanitized).toBe(false);
    expect("optionWeights" in sanitized).toBe(false);
    expect("imagePrompt" in sanitized).toBe(false);
    expect("svgPrompt" in sanitized).toBe(false);

    expect(sanitized.hint).toBe("Berada di Pulau Jawa.");
    expect(sanitized.listeningScript).toBe("Dengarkan pertanyaan berikut.");

    for (const row of sanitized.trueFalseRows) {
      expect("answer" in row).toBe(false);
      expect("trueWeight" in row).toBe(false);
      expect("falseWeight" in row).toBe(false);
    }

    for (const pair of sanitized.matchingPairs) {
      expect("weight" in pair).toBe(false);
      expect(typeof pair.left).toBe("string");
      expect(typeof pair.right).toBe("string");
    }

    // Original object must not be mutated
    expect(original.correctAnswer).toBe("Jakarta");
    expect(original.explanation).toBeTruthy();
    expect(original.optionWeights).toEqual([0, 10, 0]);
    expect(original.matchingPairs[0].weight).toBe(7);
  });

  it("removes the same sensitive fields in examService.stripAnswersFromQuestion", () => {
    const sanitized = examService.stripAnswersFromQuestion(buildSensitiveQuestion() as any);

    expect("correctAnswer" in sanitized).toBe(false);
    expect("explanation" in sanitized).toBe(false);
    expect("solutionSteps" in sanitized).toBe(false);
    expect("correctAnswerChart" in sanitized).toBe(false);
    expect("optionWeights" in sanitized).toBe(false);
    expect("imagePrompt" in sanitized).toBe(false);
    expect("svgPrompt" in sanitized).toBe(false);

    expect(sanitized.hint).toBe("Berada di Pulau Jawa.");
    expect(sanitized.listeningScript).toBe("Dengarkan pertanyaan berikut.");

    for (const row of sanitized.trueFalseRows || []) {
      expect("answer" in row).toBe(false);
      expect("trueWeight" in row).toBe(false);
      expect("falseWeight" in row).toBe(false);
    }

    for (const pair of sanitized.matchingPairs || []) {
      expect("weight" in pair).toBe(false);
    }
  });

  it("keeps api/exam-content.ts and shared/examContentCore.ts aligned on stripped fields and crypto.randomInt", () => {
    const coreSrc = fs.readFileSync(path.resolve(process.cwd(), "shared/examContentCore.ts"), "utf8");
    const apiSrc = fs.readFileSync(path.resolve(process.cwd(), "api/exam-content.ts"), "utf8");

    for (const src of [coreSrc, apiSrc]) {
      expect(src).toContain("delete sanitizedQ.explanation;");
      expect(src).toContain("delete sanitizedQ.correctAnswerChart;");
      expect(src).toContain("delete sanitizedQ.optionWeights;");
      expect(src).toContain("delete sanitizedQ.imagePrompt;");
      expect(src).toContain("delete sanitizedQ.svgPrompt;");
      expect(src).toContain("delete newRow.trueWeight;");
      expect(src).toContain("delete newRow.falseWeight;");
      expect(src).toContain("crypto.randomInt(0, i + 1)");
      expect(src).not.toContain("weight: pair?.weight");
    }
  });

  it("freezes finalized/locked result columns and guards client fallbacks", () => {
    const sqlSrc = fs.readFileSync(path.resolve(process.cwd(), "calculate_and_submit_exam.sql"), "utf8");
    const resultSrc = fs.readFileSync(path.resolve(process.cwd(), "services/result.ts"), "utf8");
    const offlineSrc = fs.readFileSync(path.resolve(process.cwd(), "services/offline.ts"), "utf8");

    expect(sqlSrc).toContain("IF OLD.status IN ('force_closed', 'completed') THEN");
    expect(sqlSrc).toContain("SESSION_LOCKED:");
    expect(sqlSrc).toContain("SESSION_FINALIZED:");
    expect(sqlSrc).toContain("NEW.answers := OLD.answers;");
    expect(sqlSrc).toContain("NEW.student_name := OLD.student_name;");
    expect(sqlSrc).toContain("NEW.class_name := OLD.class_name;");
    expect(sqlSrc).toContain("NEW.device_id := OLD.device_id;");
    expect(sqlSrc).toContain("IF OLD.device_id IS NOT NULL AND BTRIM(OLD.device_id) <> '' THEN");

    expect(resultSrc).toContain("if (existingStatus === 'completed' || existingStatus === 'force_closed') {");
    expect(offlineSrc).toContain("if (existingStatus === 'completed' || existingStatus === 'force_closed') {");
  });
});
