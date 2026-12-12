import { describe, expect, it } from "vitest";
import {
  analyzeQuestionTypePerformance,
  calculateAggregateStats,
  detectEducationalStage,
  evaluateQuestionAnswerStatus,
  formatStudentAnswerSummary,
  isAnswerMatch,
  parseList,
} from "../components/teacher/examUtils";
import { checkAnswerStatus, normalizeQuestion } from "../components/teacher/archive/archiveUtils";
import {
  buildArchiveAnalysisPrompt,
  extractTargetStats,
} from "../components/teacher/archive/archivePromptBuilder";
import type { Exam, Question, Result } from "../types";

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

  it("evaluates MULTIPLE_CHOICE letter keys and all question types identically via evaluateQuestionAnswerStatus and checkAnswerStatus", () => {
    const mcLetterKey: Question = {
      id: "q-mc-letter",
      questionType: "MULTIPLE_CHOICE",
      questionText: "Di manakah para pedagang menjual dagangannya?",
      options: [
        "Di warung permanen di tepi sungai",
        "Di dermaga beton",
        "Di atas jukung",
        "Di pasar darat",
      ],
      correctAnswer: "C",
    };
    const mcWeighted: Question = {
      id: "q-mc-weight",
      questionType: "MULTIPLE_CHOICE",
      questionText: "Pilih prioritas terbaik",
      options: ["Opsi 1", "Opsi 2", "Opsi 3"],
      correctAnswer: "",
      useCustomWeights: true,
      optionWeights: [1, 5, 2],
    };
    const cmcLetterKey: Question = {
      id: "q-cmc-letter",
      questionType: "COMPLEX_MULTIPLE_CHOICE",
      questionText: "Pilih dua opsi benar",
      options: ["<p>Apel</p>", "<p>Jeruk</p>", "<p>Batu</p>"],
      correctAnswer: "A, C",
    };
    const tfQuestion: Question = {
      id: "q-tf-all",
      questionType: "TRUE_FALSE",
      questionText: "Pernyataan",
      trueFalseRows: [
        { text: "P1", answer: true },
        { text: "P2", answer: false },
      ],
    };
    const matchQuestion: Question = {
      id: "q-match-all",
      questionType: "MATCHING",
      questionText: "Cocokkan",
      matchingPairs: [
        { left: "1 + 1", right: "$1 : 2$" },
        { left: "Ibu kota", right: "Jakarta" },
      ],
    };
    const questionnaireQ: Question = {
      id: "q-angket",
      questionType: "QUESTIONNAIRE",
      questionText: "Bagaimana pendapatmu?",
    };

    expect(evaluateQuestionAnswerStatus(mcLetterKey, { "q-mc-letter": "Di atas jukung" })).toBe("CORRECT");
    expect(checkAnswerStatus(mcLetterKey, { "q-mc-letter": "Di atas jukung" })).toBe("CORRECT");
    expect(checkAnswerStatus(mcLetterKey, { "q-mc-letter": "c." })).toBe("CORRECT");
    expect(checkAnswerStatus(mcLetterKey, { "q-mc-letter": "Di dermaga beton" })).toBe("WRONG");

    expect(evaluateQuestionAnswerStatus(mcWeighted, { "q-mc-weight": "Opsi 2" })).toBe("CORRECT");
    expect(evaluateQuestionAnswerStatus(mcWeighted, { "q-mc-weight": "Opsi 1" })).toBe("WRONG");

    expect(evaluateQuestionAnswerStatus(cmcLetterKey, { "q-cmc-letter": '["<p>Batu</p>","<p>Apel</p>"]' })).toBe("CORRECT");
    expect(checkAnswerStatus(cmcLetterKey, { "q-cmc-letter": '["Apel"]' })).toBe("WRONG");

    expect(evaluateQuestionAnswerStatus(tfQuestion, { "q-tf-all": JSON.stringify([true, false]) })).toBe("CORRECT");
    expect(evaluateQuestionAnswerStatus(tfQuestion, { "q-tf-all": JSON.stringify({ 0: "Benar", 1: "Salah" }) })).toBe("CORRECT");
    expect(evaluateQuestionAnswerStatus(tfQuestion, { "q-tf-all": JSON.stringify({ 0: true, 1: true }) })).toBe("WRONG");

    expect(evaluateQuestionAnswerStatus(matchQuestion, { "q-match-all": JSON.stringify({ 0: "1:2", 1: "jakarta" }) })).toBe("CORRECT");
    expect(evaluateQuestionAnswerStatus(matchQuestion, { "q-match-all": JSON.stringify({ 0: "1:3", 1: "Tokyo" }) })).toBe("WRONG");
    expect(evaluateQuestionAnswerStatus(matchQuestion, { "q-match-all": JSON.stringify({ 0: "$1:2$", 1: "Jakarta" }) })).toBe("CORRECT");

    expect(evaluateQuestionAnswerStatus(questionnaireQ, { "q-angket": "5" })).toBe("EMPTY");
  });

  it("preserves custom weight fields during normalizeQuestion and computes accurate external AI prompt data", () => {
    const normalizedMc = normalizeQuestion({
      id: "q-w",
      questionType: "MULTIPLE_CHOICE",
      questionText: "Soal bobot",
      options: ["A", "B"],
      use_custom_weights: true,
      option_weights: [1, 3],
    });
    expect(normalizedMc.useCustomWeights).toBe(true);
    expect(normalizedMc.optionWeights).toEqual([1, 3]);

    const exam = makeBaseExam([
      {
        id: "q-info",
        questionType: "INFO",
        questionText: "Bacaan pembuka",
      },
      {
        id: "q1",
        questionType: "MULTIPLE_CHOICE",
        questionText: "Di manakah para pedagang menjual dagangannya?",
        options: ["Di warung permanen", "Di dermaga beton", "Di atas jukung"],
        correctAnswer: "C",
      },
      {
        id: "q2",
        questionType: "TRUE_FALSE",
        questionText: "Tentukan benar atau salah",
        trueFalseRows: [
          { text: "P1", answer: true },
          { text: "P2", answer: false },
        ],
      },
      {
        id: "q3",
        questionType: "MATCHING",
        questionText: "Pasangkan negara dan ibu kota",
        matchingPairs: [
          { left: "Indonesia", right: "Jakarta" },
          { left: "Jepang", right: "Tokyo" },
        ],
      },
      {
        id: "q4",
        questionType: "ESSAY",
        questionText: "Jelaskan gagasan utama!",
        correctAnswer: "Gagasan utama berada di awal paragraf",
      },
      {
        id: "q5",
        questionType: "QUESTIONNAIRE",
        questionText: "Angket kepuasan",
      },
    ]);

    const s1 = makeResult({
      q1: "Di atas jukung",
      q2: JSON.stringify({ 0: true, 1: false }),
      q3: JSON.stringify({ 0: "Tokyo", 1: "Jakarta" }),
      q4: "Di awal paragraf",
      "_grade_q4": "CORRECT",
      q5: "5",
    });
    const s2 = makeResult({
      q1: "Di atas jukung",
      q2: JSON.stringify({ 0: true, 1: false }),
      q3: JSON.stringify({ 0: "Tokyo", 1: "Jakarta" }),
      q4: "Jawaban siswa kedua",
      "_grade_q4": "CORRECT",
      q5: "4",
    });
    const s3 = makeResult({
      q1: "Di warung permanen",
      q2: JSON.stringify({ 0: true, 1: true }),
      q3: JSON.stringify({ 0: "Jakarta", 1: "Tokyo" }),
      q4: "Kurang tepat",
      "_grade_q4": "WRONG",
      q5: "5",
    });

    const stats = extractTargetStats(exam, [s1, s2, s3], {
      key: "OVERALL",
      label: "Analisis Umum",
      isOverall: true,
      studentCount: 3,
    });

    // q1 (67%), q2 (67%), q4 (67%) are >= 60%, and INFO/QUESTIONNAIRE are excluded.
    // Only q3 (MATCHING, 33%) is critical (< 60%).
    expect(stats.criticalItems).toHaveLength(1);
    expect(stats.criticalItems[0].id).toBe("q3");
    expect(stats.criticalItems[0].num).toBe(3);
    expect(stats.criticalItems[0].accuracy).toBe(33);
    expect(stats.criticalItems[0].topWrongVal).toContain("Indonesia -> Tokyo");

    const prompt = buildArchiveAnalysisPrompt(exam, [s1, s2, s3], [
      { key: "OVERALL", label: "Analisis Umum", isOverall: true, studentCount: 3 },
    ]);
    expect(prompt).toContain("Soal #3");
    expect(prompt).toContain("Akurasi 33% Benar");
    expect(prompt).not.toContain("Soal #1 [");
    expect(prompt).not.toContain("Angket kepuasan");

    expect(formatStudentAnswerSummary(exam.questions[2], JSON.stringify({ 0: true, 1: false }))).toBe("P1: Benar, P2: Salah");

    const agg = calculateAggregateStats(exam, [s1, s2, s3]);
    expect(agg.categoryStats[0].percentage).toBe(58);
  });
});
