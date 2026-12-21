import { describe, expect, it } from "vitest";
import {
  calculateExamScore,
  isAnswerMatch,
  parseList,
} from "../components/teacher/examUtils";
import type { Exam, Question } from "../types";

const makeExam = (
  questions: Question[],
  configOverrides: Partial<Exam["config"]> = {},
): Exam => ({
  code: "SCR001",
  config: {
    examMode: "UJIAN",
    subject: "Matematika",
    classLevel: "6",
    examType: "UH",
    description: "Uji skor",
    date: "2026-12-01",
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
  questions,
});

describe("Perbaikan #17 (isAnswerMatch), #18 (parseList), dan #19 (calculateExamScore)", () => {
  it("#17: treats literal letter options A-E as option values before index fallback", () => {
    const letterOpts = ["Vitamin B", "A", "C", "D"];
    // Previously "A" was wrongly treated as index 0 ("Vitamin B")
    expect(isAnswerMatch("A", "Vitamin B", "MULTIPLE_CHOICE", letterOpts)).toBe(false);
    expect(isAnswerMatch("A", "A", "MULTIPLE_CHOICE", letterOpts)).toBe(true);
    expect(isAnswerMatch("C", "C", "MULTIPLE_CHOICE", letterOpts)).toBe(true);
    expect(isAnswerMatch("C", "D", "MULTIPLE_CHOICE", letterOpts)).toBe(false);

    // Non-letter options still resolve letter keys correctly
    const cityOpts = ["Bandung", "Jakarta", "Surabaya", "Medan"];
    expect(isAnswerMatch("B", "Jakarta", "MULTIPLE_CHOICE", cityOpts)).toBe(true);
    expect(isAnswerMatch("B", "Bandung", "MULTIPLE_CHOICE", cityOpts)).toBe(false);
  });

  it("#18: does not falsely match uppercase A-E inside short prose while supporting explicit option lists", () => {
    const opts = ["Air", "Besi", "Karbon", "Oksigen"];
    expect(parseList("Vitamin A", opts)).toEqual(["Vitamin A"]);
    expect(parseList("Golongan B dan C", opts)).toEqual(["Golongan B dan C"]);
    expect(parseList("Kelas 6 A", opts)).toEqual(["Kelas 6 A"]);

    // Explicit lists continue to resolve cleanly
    expect(parseList("A, C", opts)).toEqual(["Air", "Karbon"]);
    expect(parseList("A C", opts)).toEqual(["Air", "Karbon"]);
    expect(parseList("A dan C", opts)).toEqual(["Air", "Karbon"]);
    expect(parseList("A. Air, C. Karbon", opts)).toEqual(["Air", "Karbon"]);
  });

  it("#19: handles null/undefined questions and answers safely without crashing", () => {
    const emptyExam = { code: "NUL001", config: makeExam([]).config, questions: undefined } as unknown as Exam;
    expect(calculateExamScore(emptyExam, undefined as unknown as Record<string, string>)).toEqual(
      expect.objectContaining({ score: 0, totalQuestions: 0, correctAnswers: 0, wrongAnswers: 0 }),
    );

    const sparseExam = makeExam([
      null as unknown as Question,
      {
        id: "q1",
        questionType: "MULTIPLE_CHOICE",
        questionText: "1+1?",
        options: ["1", "2"],
        correctAnswer: "2",
      },
    ]);
    const res = calculateExamScore(sparseExam, { q1: "2" });
    expect(res.totalQuestions).toBe(1);
    expect(res.score).toBe(100);
  });

  it("#19: treats TRUE_FALSE and MATCHING objects containing only empty/null values as unanswered", () => {
    const exam = makeExam([
      {
        id: "q-tf",
        questionType: "TRUE_FALSE",
        questionText: "Pernyataan",
        trueFalseRows: [
          { text: "P1", answer: true },
          { text: "P2", answer: false },
        ],
      },
      {
        id: "q-match",
        questionType: "MATCHING",
        questionText: "Jodohkan",
        matchingPairs: [
          { left: "RI", right: "Jakarta" },
          { left: "JP", right: "Tokyo" },
        ],
      },
    ]);

    const res = calculateExamScore(exam, {
      "q-tf": JSON.stringify({ 0: "", 1: null }),
      "q-match": JSON.stringify({ 0: "   ", 1: null }),
    });
    expect(res.unansweredQuestions).toBe(2);
    expect(res.wrongAnswers).toBe(0);
    expect(res.correctAnswers).toBe(0);
  });

  it("#19: honors manual _grade_* overrides on custom-weight questions", () => {
    const exam = makeExam([
      {
        id: "q-mc",
        questionType: "MULTIPLE_CHOICE",
        questionText: "PG",
        options: ["A", "B"],
        correctAnswer: "B",
        useCustomWeights: true,
        optionWeights: [1, 5],
      },
      {
        id: "q-cmc",
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: "PGK",
        options: ["A", "B"],
        correctAnswer: "A, B",
        useCustomWeights: true,
        optionWeights: [2, 3],
      },
      {
        id: "q-tf",
        questionType: "TRUE_FALSE",
        questionText: "BS",
        useCustomWeights: true,
        trueFalseRows: [{ text: "S1", answer: true, trueWeight: 4, falseWeight: 0 }],
      },
      {
        id: "q-match",
        questionType: "MATCHING",
        questionText: "Jodoh",
        useCustomWeights: true,
        matchingPairs: [{ left: "1", right: "Satu", weight: 6 }],
      },
    ]);

    const res = calculateExamScore(exam, {
      "q-mc": "A",
      "_grade_q-mc": "CORRECT",
      "q-cmc": "[]",
      "_grade_q-cmc": "INCORRECT",
      "q-tf": JSON.stringify({ 0: false }),
      "_grade_q-tf": "CORRECT",
      "q-match": JSON.stringify({ 0: "Salah" }),
      "_grade_q-match": "CORRECT",
    });

    // Earned: 5 + 0 + 4 + 6 = 15 out of 20 -> 75
    expect(res.score).toBe(75);
    expect(res.correctAnswers).toBe(3);
    expect(res.wrongAnswers).toBe(1);
    expect(res.unansweredQuestions).toBe(0);
  });

  it("#19: grades COMPLEX_MULTIPLE_CHOICE using isAnswerMatch, rejects empty keys, and parses string 'false' in TRUE_FALSE correctly", () => {
    const exam = makeExam([
      {
        id: "q-cmc-empty",
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: "Kunci kosong",
        options: ["A", "B"],
        correctAnswer: "",
      },
      {
        id: "q-cmc-math",
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: "Rasio",
        options: ["$1 : 2$", "$2 : 3$", "$3 : 4$"],
        correctAnswer: "A, C",
      },
      {
        id: "q-tf-str-false",
        questionType: "TRUE_FALSE",
        questionText: "String false di kunci",
        trueFalseRows: [
          { text: "P1", answer: "false" as unknown as boolean },
          { text: "P2", answer: "Salah" as unknown as boolean },
        ],
      },
    ]);

    const res = calculateExamScore(exam, {
      "q-cmc-empty": JSON.stringify(["A"]),
      "q-cmc-math": JSON.stringify(["1:2", "3:4"]),
      "q-tf-str-false": JSON.stringify({ 0: false, 1: "Salah" }),
    });

    expect(res.correctAnswers).toBe(2);
    expect(res.wrongAnswers).toBe(1);
    expect(res.score).toBe(67);
  });

  it("#19: reconciles rounded counts with totalQuestions and applies scoreWeight to Olympiad breakdowns", () => {
    const weightedPartialExam = makeExam([
      {
        id: "q1",
        questionType: "TRUE_FALSE",
        questionText: "BS1",
        useCustomWeights: true,
        trueFalseRows: [
          { text: "a", answer: true, trueWeight: 1, falseWeight: 0 },
          { text: "b", answer: true, trueWeight: 1, falseWeight: 0 },
        ],
      },
      {
        id: "q2",
        questionType: "TRUE_FALSE",
        questionText: "BS2",
        useCustomWeights: true,
        trueFalseRows: [
          { text: "a", answer: true, trueWeight: 1, falseWeight: 0 },
          { text: "b", answer: true, trueWeight: 1, falseWeight: 0 },
        ],
      },
      {
        id: "q3",
        questionType: "TRUE_FALSE",
        questionText: "BS3",
        useCustomWeights: true,
        trueFalseRows: [
          { text: "a", answer: true, trueWeight: 1, falseWeight: 0 },
          { text: "b", answer: true, trueWeight: 1, falseWeight: 0 },
        ],
      },
    ]);

    // Each gets 0.5 correct / 0.5 wrong -> sum must still equal 3 (not 2 + 2 = 4!)
    const partialRes = calculateExamScore(weightedPartialExam, {
      q1: JSON.stringify({ 0: true, 1: false }),
      q2: JSON.stringify({ 0: true, 1: false }),
      q3: JSON.stringify({ 0: true, 1: false }),
    });
    expect(
      partialRes.correctAnswers + partialRes.wrongAnswers + partialRes.unansweredQuestions,
    ).toBe(3);

    const olympiadExam = makeExam(
      [
        {
          id: "o1",
          questionType: "MULTIPLE_CHOICE",
          questionText: "Bobot 2 benar",
          options: ["A", "B"],
          correctAnswer: "A",
          scoreWeight: 2,
        },
        {
          id: "o2",
          questionType: "MULTIPLE_CHOICE",
          questionText: "Bobot 3 salah",
          options: ["A", "B"],
          correctAnswer: "A",
          scoreWeight: 3,
        },
        {
          id: "o3",
          questionType: "MULTIPLE_CHOICE",
          questionText: "Bobot 1 kosong",
          options: ["A", "B"],
          correctAnswer: "A",
          scoreWeight: 1,
        },
      ],
      {
        isOlympiadMode: true,
        olympiadScoring: {
          correctMultiplier: 4,
          wrongMultiplier: -1,
          emptyMultiplier: 1,
        },
      },
    );

    const olyRes = calculateExamScore(olympiadExam, {
      o1: "A", // +8
      o2: "B", // -3
      // o3 empty -> +1
    });
    expect(olyRes.correctScore).toBe(8);
    expect(olyRes.wrongPenalty).toBe(-3);
    expect(olyRes.emptyScore).toBe(1);
    expect(olyRes.score).toBe(6);
    expect(olyRes.correctScore + olyRes.wrongPenalty + olyRes.emptyScore).toBe(olyRes.score);
  });
});
