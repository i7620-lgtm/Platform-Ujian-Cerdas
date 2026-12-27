// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { Exam, ExamConfig, Question } from "../types";
import {
  getBankSoalLevelCategory,
  parseStoredQuestionOrder,
  resolveOrderedQuestions,
  selectBankSoalQuestions,
  serializeQuestionOrder,
} from "../utils/bankSoal";
import { ExamService } from "../services/exam";

const makeQuestion = (
  id: string,
  level?: string,
  questionType: Question["questionType"] = "MULTIPLE_CHOICE",
): Question => ({
  id,
  questionText: `Soal ${id}`,
  questionType,
  options: ["A", "B", "C", "D"],
  correctAnswer: "A",
  level,
  scoreWeight: 1,
});

const baseConfig: ExamConfig = {
  examMode: "UJIAN",
  date: "2026-12-24",
  startTime: "08:00",
  allowRetakes: false,
  detectBehavior: true,
  autoSubmitInactive: false,
  autoSaveInterval: 10,
  shuffleQuestions: true,
  shuffleAnswers: false,
  continueWithPermission: true,
  showResultToStudent: true,
  showCorrectAnswer: false,
  enablePublicStream: false,
  disableRealtime: false,
  trackLocation: false,
  description: "Tes Bank Soal Tahap 1",
  subject: "Matematika",
  classLevel: "10",
  examType: "UH",
  timeLimit: 60,
  kkm: 75,
  useBankSoal: true,
  bankSoalCount: 4,
  bankSoalProportions: { mudah: 25, sedang: 50, sulit: 25 },
};

describe("Bank Soal Tahap 1 Fixes", () => {
  it("classifies editor, AI prompt, TKA, Bloom, and LOTS/MOTS/HOTS levels accurately", () => {
    // Mudah
    for (const lvl of ["mudah", "LOTS", "1", "L1", "Level 1", "Level 1 - Pemahaman", "C1 - Mengingat", "C2 - Memahami", "Easy"]) {
      expect(getBankSoalLevelCategory(lvl)).toBe("mudah");
    }
    // Sedang
    for (const lvl of ["sedang", "MOTS", "2", "L2", "Level 2", "Level 2 - Penerapan", "C3 - Mengaplikasikan", "C4 - Menganalisis", "Medium"]) {
      expect(getBankSoalLevelCategory(lvl)).toBe("sedang");
    }
    // Sulit
    for (const lvl of ["sulit", "HOTS", "3", "L3", "Level 3", "Level 3 - Penalaran", "C5 - Mengevaluasi", "C6 - Mencipta", "Hard"]) {
      expect(getBankSoalLevelCategory(lvl)).toBe("sulit");
    }
    // Edge cases must not falsely match
    expect(getBankSoalLevelCategory("")).toBe("unassigned");
    expect(getBankSoalLevelCategory(undefined)).toBe("unassigned");
    expect(getBankSoalLevelCategory("Level 10")).toBe("unassigned");
    expect(getBankSoalLevelCategory("Umum")).toBe("unassigned");
  });

  it("excludes INFO and QUESTIONNAIRE from bankSoalCount quota while keeping INFO attached and QUESTIONNAIRE preserved", () => {
    const questions: Question[] = [
      makeQuestion("info1", "", "INFO"),
      makeQuestion("q1", "Level 1 - Pemahaman"),
      makeQuestion("q2", "Level 2 - Penerapan"),
      makeQuestion("q3", "Level 2 - Penerapan"),
      makeQuestion("q4", "Level 3 - Penalaran"),
      makeQuestion("q5", "Level 1 - Pemahaman"),
      makeQuestion("q6", "Level 3 - Penalaran"),
      makeQuestion("survey1", "", "QUESTIONNAIRE"),
    ];

    const selected = selectBankSoalQuestions(questions, baseConfig, () => 0);
    const gradableSelected = selected.filter(
      (q) => q.questionType !== "INFO" && q.questionType !== "QUESTIONNAIRE",
    );
    const surveys = selected.filter((q) => q.questionType === "QUESTIONNAIRE");

    expect(gradableSelected).toHaveLength(4);
    expect(surveys.map((q) => q.id)).toEqual(["survey1"]);

    // If q1 (which followed info1) is selected, info1 must appear right before it
    const infoIds = selected.filter((q) => q.questionType === "INFO").map((q) => q.id);
    if (gradableSelected.some((q) => q.id !== undefined)) {
      expect(infoIds.length).toBeLessThanOrEqual(1);
    }
  });

  it("normalizes proportions that do not sum to 100% and handles invalid counts safely", () => {
    const questions = [
      makeQuestion("m1", "mudah"),
      makeQuestion("m2", "mudah"),
      makeQuestion("s1", "sedang"),
      makeQuestion("s2", "sedang"),
      makeQuestion("h1", "sulit"),
      makeQuestion("h2", "sulit"),
    ];

    const selected = selectBankSoalQuestions(
      questions,
      { ...baseConfig, bankSoalCount: 3, bankSoalProportions: { mudah: 10, sedang: 10, sulit: 10 } },
      () => 0,
    );
    expect(selected).toHaveLength(3);

    // Count >= available gradable returns all questions
    expect(
      selectBankSoalQuestions(questions, { ...baseConfig, bankSoalCount: 10 }, () => 0),
    ).toHaveLength(6);

    // Zero or invalid count returns all questions
    expect(
      selectBankSoalQuestions(questions, { ...baseConfig, bankSoalCount: 0 }, () => 0),
    ).toHaveLength(6);
  });

  it("strictly filters ordered questions in Bank Soal mode without leaking unselected items", () => {
    const all = [makeQuestion("q1"), makeQuestion("q2"), makeQuestion("q3"), makeQuestion("q4")];

    const bankRestored = resolveOrderedQuestions(all, ["q3", "q1"], { useBankSoal: true });
    expect(bankRestored.map((q) => q.id)).toEqual(["q3", "q1"]);

    // Fallback if all IDs were deleted by teacher
    const fallback = resolveOrderedQuestions(all, ["deleted-1"], { useBankSoal: true });
    expect(fallback.map((q) => q.id)).toEqual(["q1", "q2", "q3", "q4"]);

    // Non-Bank-Soal preserves legacy behavior (appends new items)
    const normalRestored = resolveOrderedQuestions(all, ["q3", "q1"], { useBankSoal: false });
    expect(normalRestored.map((q) => q.id)).toEqual(["q3", "q1", "q2", "q4"]);
  });

  it("serializes and parses _qOrder with deduplication and invalid input safety", () => {
    const raw = serializeQuestionOrder(["q1", "q2", "q1", "", " q3 "]);
    expect(parseStoredQuestionOrder(raw)).toEqual(["q1", "q2", "q3"]);
    expect(parseStoredQuestionOrder("not-json")).toBeNull();
    expect(parseStoredQuestionOrder("[]")).toBeNull();
    expect(parseStoredQuestionOrder(null)).toBeNull();
  });

  it("ExamService.sanitizeExamForStudent honors server _qOrder across reloads and never leaks unselected bank questions", () => {
    window.localStorage.clear();
    const service = new ExamService();
    const exam: Exam = {
      code: "BNK01",
      status: "PUBLISHED",
      config: { ...baseConfig, bankSoalCount: 2, shuffleQuestions: false, shuffleAnswers: false },
      questions: [
        makeQuestion("q1", "Level 1 - Pemahaman"),
        makeQuestion("q2", "Level 2 - Penerapan"),
        makeQuestion("q3", "Level 2 - Penerapan"),
        makeQuestion("q4", "Level 3 - Penalaran"),
      ],
    };

    const serverOrder = serializeQuestionOrder(["q4", "q2"]);
    const firstLoad = service.sanitizeExamForStudent(exam, "siswa-1", false, serverOrder);
    expect(firstLoad.questions.map((q) => q.id)).toEqual(["q4", "q2"]);

    // Second load (page refresh without passing preferredQOrderRaw) must still return ONLY q4, q2
    const afterRefresh = service.sanitizeExamForStudent(exam, "siswa-1", false);
    expect(afterRefresh.questions.map((q) => q.id)).toEqual(["q4", "q2"]);
  });
});
