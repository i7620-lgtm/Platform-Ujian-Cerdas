import { describe, expect, it } from "vitest";
import {
  analyzeQuestionTypePerformance,
  calculateAggregateStats,
  calculateExamScore,
  detectEducationalStage,
  evaluateQuestionAnswerStatus,
  formatStudentAnswerSummary,
  isAnswerMatch,
  parseList,
} from "../components/teacher/examUtils";
import { checkAnswerStatus, normalizeQuestion } from "../components/teacher/archive/archiveUtils";
import {
  AI_ANALYSIS_BATCH_SIZE,
  buildArchiveAnalysisPrompt,
  buildBatchContinuationPrompt,
  chunkAnalysisTargets,
  cleanAlienStudentsFromClassReport,
  deduplicateStudentResults,
  extractTargetStats,
  formatCorrectAnswerSummary,
  getUniqueTargetStudentCount,
} from "../components/teacher/archive/archivePromptBuilder";
import { parseAiBatchResponse } from "../components/teacher/archive/archiveAiResponseParser";
import type { Exam, Question, Result } from "../types";

const makeBaseExam = (questions: Exam["questions"]): Exam => ({
  code: "EXM001",
  config: {
    examMode: "UJIAN",
    subject: "Matematika SMP",
    classLevel: "8",
    examType: "UH",
    description: "Evaluasi",
    date: "2026-11-26",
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
    kkm: 75,
  },
  questions,
});

const makeResult = (
  answers: Record<string, string>,
  overrides?: Partial<Omit<Result, "student">> & { student?: Partial<Result["student"]> },
): Result => ({
  id: overrides?.id ?? 1,
  examCode: overrides?.examCode || "EXM001",
  student: {
    fullName: "Budi",
    absentNumber: "1",
    class: "8A",
    studentId: "S001",
    schoolName: "SMPN 1",
    ...(overrides?.student || {}),
  },
  score: overrides?.score ?? 0,
  totalQuestions: overrides?.totalQuestions ?? 0,
  correctAnswers: overrides?.correctAnswers ?? 0,
  answers,
  timestamp: overrides?.timestamp ?? Date.parse("2026-11-26T00:00:00.000Z"),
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

    const s1 = makeResult(
      {
        q1: "Di atas jukung",
        q2: JSON.stringify({ 0: true, 1: false }),
        q3: JSON.stringify({ 0: "Tokyo", 1: "Jakarta" }),
        q4: "Di awal paragraf",
        "_grade_q4": "CORRECT",
        q5: "5",
      },
      { id: 1, score: 75, student: { fullName: "Budi", studentId: "S001" } },
    );
    const s2 = makeResult(
      {
        q1: "Di atas jukung",
        q2: JSON.stringify({ 0: true, 1: false }),
        q3: JSON.stringify({ 0: "Tokyo", 1: "Jakarta" }),
        q4: "Jawaban siswa kedua",
        "_grade_q4": "CORRECT",
        q5: "4",
      },
      { id: 2, score: 75, student: { fullName: "Siti", studentId: "S002" } },
    );
    const s3 = makeResult(
      {
        q1: "Di warung permanen",
        q2: JSON.stringify({ 0: true, 1: true }),
        q3: JSON.stringify({ 0: "Jakarta", 1: "Tokyo" }),
        q4: "Kurang tepat",
        "_grade_q4": "WRONG",
        q5: "5",
      },
      { id: 3, score: 25, student: { fullName: "Andi", studentId: "S003" } },
    );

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
    // Bank Naskah Soal Lengkap berisi semua soal aktif utuh (termasuk Soal #1),
    // namun daftar BUTIR SOAL KRITIS hanya memuat soal < 60% (Soal #3), bukan Soal #1.
    expect(prompt).toContain("### Soal #1 [MULTIPLE_CHOICE");
    expect(prompt).toContain("C. Di atas jukung");
    const criticalSection = prompt.split("BUTIR SOAL KRITIS (< 60% AKURASI BENAR):")[1] || "";
    expect(criticalSection).toContain("- Soal #3 [Tipe: MATCHING");
    expect(criticalSection).toContain("Akurasi 33% Benar");
    expect(criticalSection).not.toContain("- Soal #1 [");
    expect(prompt).not.toContain("Angket kepuasan");

    expect(formatStudentAnswerSummary(exam.questions[2], JSON.stringify({ 0: true, 1: false }))).toBe("P1: Benar, P2: Salah");

    const agg = calculateAggregateStats(exam, [s1, s2, s3]);
    expect(agg.categoryStats[0].percentage).toBe(58);
  });

  it("deduplicates same-class students to highest score, tracks unique batch counts, flags zero-score + median, and emits complete untruncated question bank", () => {
    const longStem =
      "Bacalah paragraf panjang berikut ini dengan sangat cermat sebelum menentukan perbaikan kata baku yang paling tepat dalam kalimat penutup laporan pengamatan lingkungan sekolah dasar hari ini agar tidak terjadi kesalahan penulisan kata serapan.";

    const exam = makeBaseExam([
      {
        id: "q-mc",
        questionType: "MULTIPLE_CHOICE",
        questionText: "Di manakah para pedagang menjual dagangannya?",
        options: ["Di warung permanen", "Di dermaga beton", "Di atas jukung", "Di pasar darat"],
        correctAnswer: "C",
        explanation: "Pada teks disebutkan pedagang menjual sayur dari atas jukung.",
      },
      {
        id: "q-pgk",
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: longStem,
        options: ["analisa", "resiko", "efektif", "apotik"],
        correctAnswer: "A, B, D",
      },
    ]);

    const r6aLow = makeResult(
      { "q-mc": "C", "q-pgk": '["analisa"]' },
      {
        id: 101,
        score: 50,
        correctAnswers: 1,
        student: { fullName: "Ni Putu Ayu", class: "6A", schoolName: "SDN 11 Padangsambian", studentId: "A1" },
      },
    );
    const r6aHigh = makeResult(
      { "q-mc": "C", "q-pgk": '["analisa","resiko","apotik"]' },
      {
        id: 102,
        score: 85,
        correctAnswers: 2,
        student: { fullName: "NI PUTU  AYU", class: "6A", schoolName: "SDN 11 Padangsambian", studentId: "A2" },
      },
    );
    const r6aZeroEmpty = makeResult(
      {},
      {
        id: 103,
        score: 0,
        correctAnswers: 0,
        student: { fullName: "Desak", class: "6A", schoolName: "SDN 11 Padangsambian", studentId: "A3" },
      },
    );
    const r6aMid = makeResult(
      { "q-mc": "C", "q-pgk": '["analisa","resiko"]' },
      {
        id: 104,
        score: 80,
        correctAnswers: 1,
        student: { fullName: "Made Bagus", class: "6A", schoolName: "SDN 11 Padangsambian", studentId: "A4" },
      },
    );
    const r6bSameName = makeResult(
      { "q-mc": "A", "q-pgk": '["efektif"]' },
      {
        id: 105,
        score: 0,
        correctAnswers: 0,
        student: { fullName: "Ni Putu Ayu", class: "6B", schoolName: "SDN 11 Padangsambian", studentId: "B1" },
      },
    );

    const allResults = [r6aLow, r6aHigh, r6aZeroEmpty, r6aMid, r6bSameName];

    // 1. Deduplikasi mempertahankan siswa bernama sama jika beda kelas (6A vs 6B), namun menyatukan 6A ke skor 85
    const dedupResult = deduplicateStudentResults(exam, allResults);
    expect(dedupResult.rawCount).toBe(5);
    expect(dedupResult.deduped).toHaveLength(4);
    expect(dedupResult.duplicateMerges).toHaveLength(1);
    expect(dedupResult.duplicateMerges[0].keptScore).toBe(85);
    expect(dedupResult.duplicateMerges[0].droppedScores).toEqual([50]);

    // 2. Hitungan peserta unik lintas [OVERALL, 6A, 6B] tidak menghitung ganda (tetap 4, bukan 4+3+1=8)
    const targets = [
      { key: "OVERALL", label: "Analisis Umum", isOverall: true, studentCount: 4 },
      {
        key: "school_SDN 11 Padangsambian_class_6A",
        label: "SDN 11 Padangsambian - 6A",
        isOverall: false,
        schoolName: "SDN 11 Padangsambian",
        className: "6A",
        studentCount: 3,
      },
      {
        key: "school_SDN 11 Padangsambian_class_6B",
        label: "SDN 11 Padangsambian - 6B",
        isOverall: false,
        schoolName: "SDN 11 Padangsambian",
        className: "6B",
        studentCount: 1,
      },
    ];
    expect(getUniqueTargetStudentCount(exam, allResults, targets)).toBe(4);

    // 3. Statistik kelas 6A: Desak (lembar kosong) dikeluarkan dari Mean/Median/Tier dan dicatat terpisah.
    //    Peserta aktif 6A: [80, 85] -> Mean = 83, Median = 83, Tidak Mengerjakan = 1 (Desak)
    const stats6a = extractTargetStats(exam, allResults, targets[1]);
    expect(stats6a.totalStudents).toBe(3);
    expect(stats6a.activeStudents).toBe(2);
    expect(stats6a.unattemptedStudents).toBe(1);
    expect(stats6a.unattemptedRoster).toEqual(["Desak"]);
    expect(stats6a.avgScore).toBe("83");
    expect(stats6a.medianScore).toBe(83);
    expect(stats6a.tierPerluBimbingan).not.toContain("Desak");
    const stats6b = extractTargetStats(exam, allResults, targets[2]);
    expect(stats6b.zeroScoreStudents).toHaveLength(1);
    expect(stats6b.zeroScoreStudents[0].isEmptySubmission).toBe(false);

    // 4. Key formatter menyertakan huruf + teks lengkap opsi
    expect(formatCorrectAnswerSummary(exam.questions[0])).toBe("C. Di atas jukung");
    expect(formatCorrectAnswerSummary(exam.questions[1])).toBe("A. analisa, B. resiko, D. apotik");

    // 5. Prompt memuat teks panjang utuh, kunci, pembahasan, sebaran global, status Tidak Mengerjakan terpisah, nilai 0 salah semua, median, log ganda, dan flag < 35%
    const prompt = buildArchiveAnalysisPrompt(exam, allResults, targets);
    expect(prompt).toContain("Jumlah Peserta Unik (Tanpa Penghitungan Ganda): 4 Siswa (3 Mengerjakan, 1 Tidak Mengerjakan)");
    expect(prompt).toContain(longStem);
    expect(prompt).toContain("Pembahasan Guru: Pada teks disebutkan pedagang menjual sayur dari atas jukung.");
    expect(prompt).toContain("C. Di atas jukung");
    expect(prompt).toContain("A. analisa, B. resiko, D. apotik");
    expect(prompt).toContain("Median (Nilai Tengah): 83 / 100");
    expect(prompt).toContain("Tidak Mengerjakan / Lembar Kosong [1 Siswa - Terpisah, di luar rata-rata, median & jenjang]: Desak");
    expect(prompt).toContain("Ni Putu Ayu (Nilai 0 - Jawaban Salah Semua)");
    expect(prompt).toContain("[AUDIT KUNCI DIPERLUKAN: Akurasi < 35%]");
    expect(prompt).toContain("Telah disatukan otomatis ke nilai tertinggi");

    // 6. cleanAlienStudentsFromClassReport meloloskan daftar siswa kelas terkait (termasuk Tidak Mengerjakan) & menyaring siswa kelas lain
    const rawReport = [
      "| Jenjang Kompetensi | Daftar Siswa Terkait | Diagnosis | Aksi | Target |",
      "|---|---|---|---|---|",
      "| Tidak Mengerjakan | Desak, Siswa Kelas Lain | Kosong | Verifikasi Kehadiran | Aktif |",
      "| Perlu Bimbingan | Ni Putu Ayu (Nilai 0 - Jawaban Salah Semua), Siswa Kelas Lain | Salah semua | Pendampingan | Tuntas |",
    ].join("\n");
    const cleanedReportA = cleanAlienStudentsFromClassReport(rawReport, [
      ...stats6a.tierPerluBimbingan,
      ...stats6a.unattemptedRoster,
    ]);
    expect(cleanedReportA).toContain("Desak");
    expect(cleanedReportA).not.toContain("Siswa Kelas Lain");
    const cleanedReportB = cleanAlienStudentsFromClassReport(rawReport, stats6b.tierPerluBimbingan);
    expect(cleanedReportB).toContain("Ni Putu Ayu (Nilai 0 - Jawaban Salah Semua)");
    expect(cleanedReportB).not.toContain("Siswa Kelas Lain");
  });

  it("batches >4 targets into sequential chunks, generates continuation prompts, and recovers broken/wrapped JSON without dumping raw JSON as markdown", () => {
    const exam = makeBaseExam([
      {
        id: "q1",
        questionType: "MULTIPLE_CHOICE",
        questionText: "Soal contoh 1?",
        options: ["A", "B", "C"],
        correctAnswer: "A",
      },
    ]);

    const targets = [
      { key: "OVERALL", label: "Analisis Umum (Semua Kelas)", isOverall: true, studentCount: 5 },
      { key: "school_SDN 1_class_6A", label: "Kelas 6A (SDN 1)", isOverall: false, schoolName: "SDN 1", className: "6A", studentCount: 1 },
      { key: "school_SDN 1_class_6B", label: "Kelas 6B (SDN 1)", isOverall: false, schoolName: "SDN 1", className: "6B", studentCount: 1 },
      { key: "school_SDN 2_class_6A", label: "Kelas 6A (SDN 2)", isOverall: false, schoolName: "SDN 2", className: "6A", studentCount: 1 },
      { key: "school_SDN 2_class_6B", label: "Kelas 6B (SDN 2)", isOverall: false, schoolName: "SDN 2", className: "6B", studentCount: 1 },
      { key: "school_SDN 3_class_6", label: "Kelas 6 (SDN 3)", isOverall: false, schoolName: "SDN 3", className: "6", studentCount: 1 },
    ];

    const sampleResults = [
      makeResult({ q1: "A" }, { id: 1, score: 100, student: { fullName: "Siswa Satu", class: "6A", schoolName: "SDN 1", studentId: "1" } }),
      makeResult({ q1: "B" }, { id: 2, score: 0, student: { fullName: "Siswa Dua", class: "6B", schoolName: "SDN 1", studentId: "2" } }),
      makeResult({ q1: "A" }, { id: 3, score: 100, student: { fullName: "Siswa Tiga", class: "6A", schoolName: "SDN 2", studentId: "3" } }),
      makeResult({ q1: "B" }, { id: 4, score: 0, student: { fullName: "Siswa Empat", class: "6B", schoolName: "SDN 2", studentId: "4" } }),
      makeResult({ q1: "A" }, { id: 5, score: 100, student: { fullName: "Siswa Lima", class: "6", schoolName: "SDN 3", studentId: "5" } }),
    ];

    // 1. Batch chunking membagi 6 target -> [4, 2]
    const chunks = chunkAnalysisTargets(targets, AI_ANALYSIS_BATCH_SIZE);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toHaveLength(4);
    expect(chunks[1]).toHaveLength(2);

    // 2. Prompt utama >4 target menginstruksikan Batch 1 penuh & melarang berhenti di OVERALL
    const batchedPrompt = buildArchiveAnalysisPrompt(exam, sampleResults, targets);
    expect(batchedPrompt).toContain("MEKANISME PENGERJAAN BERTAHAP (2 BATCH)");
    expect(batchedPrompt).toContain("=== BATCH 1 DARI 2 (4 TARGET");
    expect(batchedPrompt).toContain("=== BATCH 2 DARI 2 (2 TARGET");
    expect(batchedPrompt).toContain("DILARANG KERAS berhenti hanya setelah target pertama");

    // 3. Prompt lanjutan Batch 2 menyertakan tepat kunci Batch 2
    const continuation = buildBatchContinuationPrompt(chunks[1], 2, 2, "Bahasa Indonesia");
    expect(continuation).toContain("BATCH 2 dari 2");
    expect(continuation).toContain('"school_SDN 2_class_6B"');
    expect(continuation).toContain('"school_SDN 3_class_6"');
    expect(continuation).not.toContain('"OVERALL"');

    // 4. Parser mengekstrak JSON yang diawali/diakhiri teks pengantar tanpa code fence
    const wrappedJson = `Berikut hasil analisis Batch 1 Anda:

{
  "OVERALL": "# LAPORAN UMUM\\n\\n## 1. RINGKASAN EKSEKUTIF\\n- Mean: 60\\n- Median: 100",
  "school_SDN 2_class_6A": "# LAPORAN SDN 2 6A\\n\\n## 1. RINGKASAN EKSEKUTIF\\nSiswa Tiga tuntas."
}

Ketik lanjut untuk Batch 2.`;
    const parsedWrapped = parseAiBatchResponse(wrappedJson, targets, exam, sampleResults, "OVERALL");
    expect(parsedWrapped.isValid).toBe(true);
    expect(parsedWrapped.hasMalformedJsonError).toBe(false);
    expect(parsedWrapped.count).toBe(2);
    expect(parsedWrapped.detectedAnalyses["OVERALL"]).toContain("# LAPORAN UMUM\n\n## 1. RINGKASAN EKSEKUTIF");
    expect(parsedWrapped.detectedAnalyses["OVERALL"]).not.toContain('{"OVERALL"');
    expect(parsedWrapped.detectedAnalyses["school_SDN 2_class_6A"]).toContain("Siswa Tiga tuntas.");

    // 5. Parser memulihkan JSON yang gagal JSON.parse akibat kutip ganda tak ter-escape dan newline mentah (kasus Screenshot 2)
    const brokenQuotesJson = `{
  "OVERALL": "# LAPORAN ANALISIS UMUM\\n\\n## 1. RINGKASAN\\nJawaban "salah" terbanyak pada Soal #1.
Silakan cek tindak lanjut."
}`;
    const recoveredBroken = parseAiBatchResponse(brokenQuotesJson, targets, exam, sampleResults, "OVERALL");
    expect(recoveredBroken.isValid).toBe(true);
    expect(recoveredBroken.hasMalformedJsonError).toBe(false);
    expect(recoveredBroken.detectedAnalyses["OVERALL"]).toContain("# LAPORAN ANALISIS UMUM\n\n## 1. RINGKASAN");
    expect(recoveredBroken.detectedAnalyses["OVERALL"]).toContain('Jawaban "salah" terbanyak');
    expect(recoveredBroken.detectedAnalyses["OVERALL"]).not.toContain('"OVERALL":');

    // 6. Payload JSON yang benar-benar rusak total DITOLAK (tidak pernah jatuh ke Markdown mentah)
    const corruptedGarbage = `{ "broken_random": invalid_value_without_quotes\\n## 1. RINGKASAN }`;
    const rejected = parseAiBatchResponse(corruptedGarbage, targets, exam, sampleResults, "OVERALL");
    expect(rejected.isValid).toBe(false);
    expect(rejected.hasMalformedJsonError).toBe(true);
    expect(rejected.count).toBe(0);

    // 7. Teks Markdown murni tetap didukung melalui fallback target tunggal
    const plainMarkdown = `# LAPORAN KELAS 6 SDN 3\n\n## 1. RINGKASAN\nSeluruh siswa tuntas.`;
    const mdParsed = parseAiBatchResponse(plainMarkdown, targets, exam, sampleResults, "school_SDN 3_class_6");
    expect(mdParsed.isValid).toBe(true);
    expect(mdParsed.usedManualFallback).toBe(true);
    expect(mdParsed.detectedAnalyses["school_SDN 3_class_6"]).toContain("Seluruh siswa tuntas.");
  });

  it("computes wrongAnswers and unansweredQuestions accurately for custom-weight questions", () => {
    const weightedQuestions: Exam["questions"] = [
      {
        id: "q-mc-cw",
        questionType: "MULTIPLE_CHOICE",
        questionText: "PG Bobot",
        options: ["A", "B", "C"],
        correctAnswer: "C",
        useCustomWeights: true,
        optionWeights: [0, 2, 4],
      },
      {
        id: "q-cmc-cw",
        questionType: "COMPLEX_MULTIPLE_CHOICE",
        questionText: "PGK Bobot",
        options: ["P1", "P2", "P3"],
        correctAnswer: "A, B",
        useCustomWeights: true,
        optionWeights: [2, 2, 0],
      },
      {
        id: "q-tf-cw",
        questionType: "TRUE_FALSE",
        questionText: "BS Bobot",
        useCustomWeights: true,
        trueFalseRows: [
          { text: "S1", answer: true, trueWeight: 2, falseWeight: 0 },
          { text: "S2", answer: false, trueWeight: 0, falseWeight: 2 },
        ],
      },
      {
        id: "q-match-cw",
        questionType: "MATCHING",
        questionText: "Jodoh Bobot",
        useCustomWeights: true,
        matchingPairs: [
          { left: "1", right: "Satu", weight: 2 },
          { left: "2", right: "Dua", weight: 2 },
        ],
      },
    ];

    const exam = makeBaseExam(weightedQuestions);

    // 1. All wrong (0 weights)
    const allWrong = calculateExamScore(exam, {
      "q-mc-cw": "A",
      "q-cmc-cw": JSON.stringify(["P3"]),
      "q-tf-cw": JSON.stringify({ 0: false, 1: true }),
      "q-match-cw": JSON.stringify({ 0: "Salah", 1: "Salah" }),
    });
    expect(allWrong.score).toBe(0);
    expect(allWrong.correctAnswers).toBe(0);
    expect(allWrong.wrongAnswers).toBe(4);
    expect(allWrong.unansweredQuestions).toBe(0);

    // 2. All empty
    const allEmpty = calculateExamScore(exam, {});
    expect(allEmpty.score).toBe(0);
    expect(allEmpty.correctAnswers).toBe(0);
    expect(allEmpty.wrongAnswers).toBe(0);
    expect(allEmpty.unansweredQuestions).toBe(4);

    // 3. Mixed: 1 full correct, 2 partial (50% each -> 1 correct + 1 wrong total), 1 empty
    const mixed = calculateExamScore(exam, {
      "q-mc-cw": "C", // 4/4 -> 1 correct
      "q-cmc-cw": JSON.stringify(["P1"]), // 2/4 -> 0.5 correct, 0.5 wrong
      "q-tf-cw": JSON.stringify({ 0: true, 1: true }), // 2/4 -> 0.5 correct, 0.5 wrong
    });
    expect(mixed.correctAnswers).toBe(2);
    expect(mixed.wrongAnswers).toBe(1);
    expect(mixed.unansweredQuestions).toBe(1);
    expect(mixed.score).toBe(50);
  });
});

