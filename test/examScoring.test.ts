import { describe, expect, it } from "vitest";
import {
  analyzeQuestionTypePerformance,
  detectEducationalStage,
  isAnswerMatch,
  parseList,
} from "../components/teacher/examUtils";
import type { Exam, Result } from "../types";

const makeBaseExam = (questions: Exam["questions"]): Exam => ({
  id: "exam-1",
  code: "EXM001",
  config: {
    subject: "Matematika SMP",
    date: "2026-11-26",
    timeLimit: 60,
    kkm: 75,
  },
  questions,
});

const makeResult = (answers: Record<string, string>): Result => ({
  id: "res-1",
  examCode: "EXM001",
  student: {
    name: "Budi",
    class: "8A",
    studentId: "S001",
    schoolName: "SMPN 1",
  },
  score: 0,
  totalCorrect: 0,
  totalQuestions: 0,
  answers,
  timestamp: "2026-11-26T00:00:00.000Z",
});

describe("Exam Scoring & Question Matching", () => {
  it("matches MULTIPLE_CHOICE answers by exact text, letter, index, prefix, and math spacing", () => {
    const opts = ["$1 : 2$", "2 : 3", "3 : 4", "4 : 5"];
    expect(isAnswerMatch("$1 : 2$", "$1 : 2$", "MULTIPLE_CHOICE", opts)).toBe(true);
    expect(isAnswerMatch("A", "$1 : 2$", "MULTIPLE_CHOICE", opts)).toBe(true);
    expect(isAnswerMatch("0", "$1 : 2$", "MULTIPLE_CHOICE", opts)).toBe(true);
    expect(isAnswerMatch("A. $1:2$", "$1 : 2$", "MULTIPLE_CHOICE", opts)).toBe(true);
    expect(isAnswerMatch("B", "$1 : 2$", "MULTIPLE_CHOICE", opts)).toBe(false);
  });

  it("parses complex lists from JSON arrays, double-encoded JSON, ||| and CSV", () => {
    expect(parseList('["Opsi A","Opsi B"]')).toEqual(["Opsi A", "Opsi B"]);
    expect(parseList(JSON.stringify('["Opsi A","Opsi B"]'))).toEqual(["Opsi A", "Opsi B"]);
    expect(parseList("Alpha ||| Beta")).toEqual(["Alpha", "Beta"]);
    expect(parseList("Satu, Dua")).toEqual(["Satu", "Dua"]);
    expect(parseList("")).toEqual([]);
  });

  it("analyzes performance across all scored question types and ignores INFO/QUESTIONNAIRE", () => {
    const exam = makeBaseExam([
      {
        id: "q-mc",
        questionType: "MULTIPLE_CHOICE",
        questionText: "Ibu kota RI?",
        options: ["Bandung", "Jakarta", "Surabaya", "Medan"],
        correctAnswer: "Jakarta",
      },
      {
        id: "q-cmc",
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: "Bilangan prima?",
        options: ["2", "3", "4", "6"],
        correctAnswer: '["2","3"]',
      },
      {
        id: "q-tf",
        questionType: "TRUE_FALSE",
        questionText: "Pernyataan",
        trueFalseRows: [
          { text: "2+2=4", answer: true },
          { text: "3+3=7", answer: false },
        ],
      },
      {
        id: "q-match",
        questionType: "MATCHING",
        questionText: "Pasangkan",
        matchingPairs: [
          { left: "Indonesia", right: "Jakarta" },
          { left: "Jepang", right: "Tokyo" },
        ],
      },
      {
        id: "q-fib",
        questionType: "FILL_IN_THE_BLANK",
        questionText: "Hasil 5 x 5?",
        correctAnswer: "25",
      },
      {
        id: "q-essay",
        questionType: "ESSAY",
        questionText: "Jelaskan fotosintesis",
        correctAnswer: "Proses pembuatan makanan",
      },
      {
        id: "q-info",
        questionType: "INFO",
        questionText: "Bacalah teks berikut",
      },
    ]);

    const res1 = makeResult({
      "q-mc": "B",
      "q-cmc": '["3","2"]',
      "q-tf": JSON.stringify({ 0: true, 1: false }),
      "q-match": JSON.stringify({ 0: "Jakarta", 1: "Tokyo" }),
      "q-fib": "25",
      "q-essay": "Tumbuhan membuat glukosa",
      "_grade_q-essay": "CORRECT",
    });

    const res2 = makeResult({
      "q-mc": "Bandung",
      "q-cmc": '["2"]',
      "q-tf": JSON.stringify({ 0: true, 1: true }),
      "q-match": JSON.stringify({ 0: "Tokyo", 1: "Jakarta" }),
      "q-fib": "20",
      "q-essay": "Tidak tahu",
      "_grade_q-essay": "INCORRECT",
    });

    const stats = analyzeQuestionTypePerformance(exam, [res1, res2]);
    const byType = new Map(stats.map((s) => [s.type, s]));

    expect(byType.has("INFO")).toBe(false);
    expect(byType.get("MULTIPLE_CHOICE")?.correct).toBe(1);
    expect(byType.get("MULTIPLE_CHOICE")?.percentage).toBe(50);
    expect(byType.get("COMPLEX_MULTIPLE_CHOICE")?.correct).toBe(1);
    expect(byType.get("TRUE_FALSE")?.correct).toBe(1);
    expect(byType.get("MATCHING")?.correct).toBe(1);
    expect(byType.get("FILL_IN_THE_BLANK")?.correct).toBe(1);
    expect(byType.get("ESSAY")?.correct).toBe(1);
  });

  it("detects educational stages accurately for option counts", () => {
    expect(detectEducationalStage({ subject: "Matematika SD Kelas 2" }).targetOptionCount).toBe(3);
    expect(detectEducationalStage({ subject: "IPA SMP Kelas 8" }).targetOptionCount).toBe(4);
    expect(detectEducationalStage({ subject: "Fisika SMA Fase F" }).targetOptionCount).toBe(5);
  });
});
