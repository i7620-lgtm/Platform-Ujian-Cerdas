import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAnswerSheetData,
  extractExamDateParts,
  formatExamAcademicYear,
  formatExamIndonesianDayDate,
  formatExamTimeAllocation,
  getPrintDensityMetrics,
  shouldRenderTwoColumns,
} from "./printDocumentUtils";
import type { ExamConfig, Question } from "../../types";

test("formatExamAcademicYear derives Jul-Dec -> Y/(Y+1) and Jan-Jun -> (Y-1)/Y", () => {
  assert.equal(
    formatExamAcademicYear({ startDate: "2026-12-01" } as Partial<ExamConfig>),
    "2026/2027",
  );
  assert.equal(
    formatExamAcademicYear({ startDate: "2026-07-15" } as Partial<ExamConfig>),
    "2026/2027",
  );
  assert.equal(
    formatExamAcademicYear({ startDate: "2026-06-30" } as Partial<ExamConfig>),
    "2025/2026",
  );
  assert.equal(
    formatExamAcademicYear({ startDate: "2026-01-05" } as Partial<ExamConfig>),
    "2025/2026",
  );
});

test("formatExamAcademicYear handles ISO timestamps with timezone offset and explicit override", () => {
  // 2026-06-30T17:30:00.000Z in WIB (+7) is 2026-07-01 00:30 -> July -> 2026/2027
  assert.equal(
    formatExamAcademicYear({
      startDate: "2026-06-30T17:30:00.000Z",
      timezone: "WIB",
    } as Partial<ExamConfig>),
    "2026/2027",
  );
  assert.equal(
    formatExamAcademicYear({
      startDate: "2026-08-10",
      academicYear: "2026/2027 (Ganjil)",
    } as Partial<ExamConfig> & { academicYear: string }),
    "2026/2027 (Ganjil)",
  );
  assert.equal(formatExamAcademicYear({}), null);
  assert.equal(formatExamAcademicYear(null), null);
});

test("formatExamIndonesianDayDate formats YYYY-MM-DD accurately without timezone drift", () => {
  assert.equal(
    formatExamIndonesianDayDate({
      startDate: "2026-12-01",
      examMode: "UJIAN",
    } as Partial<ExamConfig>),
    "Selasa, 1 Desember 2026",
  );
  // PR mode prioritizes endDate if present
  assert.equal(
    formatExamIndonesianDayDate({
      startDate: "2026-12-01",
      endDate: "2026-12-04",
      examMode: "PR",
    } as Partial<ExamConfig>),
    "Jumat, 4 Desember 2026",
  );
  assert.equal(
    formatExamIndonesianDayDate({
      date: "2026-05-02",
    } as Partial<ExamConfig>),
    "Sabtu, 2 Mei 2026",
  );
  assert.equal(formatExamIndonesianDayDate({ startDate: "" }), "");
  assert.equal(extractExamDateParts({ startDate: "2026-02-30" }), null);
});

test("formatExamTimeAllocation formats exam window, timezone, and duration", () => {
  assert.equal(
    formatExamTimeAllocation({
      startTime: "07:30",
      endTime: "09:00",
      timezone: "WIB",
      timeLimit: 90,
      examMode: "UJIAN",
    } as Partial<ExamConfig>),
    "07:30 – 09:00 WIB (90 Menit)",
  );
  assert.equal(
    formatExamTimeAllocation({
      startTime: "08:00",
      endTime: "09:30",
      timezone: "WITA",
      timeLimit: 0,
      examMode: "UJIAN",
    } as Partial<ExamConfig>),
    "08:00 – 09:30 WITA",
  );
  assert.equal(
    formatExamTimeAllocation({
      endTime: "23:59",
      timezone: "WIB",
      timeLimit: 60,
      examMode: "PR",
    } as Partial<ExamConfig>),
    "60 Menit (Batas 23:59 WIB)",
  );
  assert.equal(formatExamTimeAllocation({}), "");
});

test("buildAnswerSheetData excludes INFO cards while keeping 1..N question numbering", () => {
  const sampleQuestions = [
    {
      id: "info-1",
      questionType: "INFO",
      questionText: "<p>Bacalah teks berikut untuk soal nomor 1 dan 2.</p>",
      options: [],
      correctAnswer: "",
    },
    {
      id: "q-1",
      questionType: "MULTIPLE_CHOICE",
      questionText: "Soal PG 1",
      options: ["A", "B", "C", "D", "E"],
      correctAnswer: "0",
    },
    {
      id: "q-2",
      questionType: "COMPLEX_MULTIPLE_CHOICE",
      questionText: "Soal PGK 2",
      options: ["Pernyataan 1", "Pernyataan 2", "Pernyataan 3", "Pernyataan 4"],
      correctAnswer: "[0,2]",
    },
    {
      id: "info-2",
      questionType: "KETERANGAN",
      questionText: "Wacana 2",
      options: [],
      correctAnswer: "",
    },
    {
      id: "q-3",
      questionType: "TRUE_FALSE",
      questionText: "Tentukan benar salah",
      options: [],
      categoryLabels: ["Sesuai", "Tidak Sesuai"],
      trueFalseRows: [
        { text: "P1", answer: true },
        { text: "P2", answer: false },
        { text: "P3", answer: true },
      ],
      correctAnswer: "",
    },
    {
      id: "q-4",
      questionType: "MATCHING",
      questionText: "Pasangkanlah",
      options: [],
      matchingPairs: [
        { left: "Kiri 1", right: "Kanan 1" },
        { left: "Kiri 2", right: "Kanan 2" },
      ],
      correctAnswer: "",
    },
    {
      id: "q-5",
      questionType: "FILL_IN_THE_BLANK",
      questionText: "Ibu kota Indonesia adalah ...",
      options: [],
      correctAnswer: "Jakarta",
    },
    {
      id: "q-6",
      questionType: "ESSAY",
      questionText: "Jelaskan proses fotosintesis!",
      options: [],
      correctAnswer: "",
    },
  ] as unknown as Question[];

  const sheet = buildAnswerSheetData(sampleQuestions);

  assert.equal(sheet.totalQuestions, 6);
  assert.equal(sheet.sections.length, 6);
  assert.deepEqual(
    sheet.sections.map((s) => s.romanNumeral),
    ["I", "II", "III", "IV", "V", "VI"],
  );
  assert.deepEqual(
    sheet.sections[0].items[0].optionLetters,
    ["A", "B", "C", "D", "E"],
  );
  assert.equal(sheet.sections[0].items[0].questionNumber, 1);
  assert.equal(sheet.sections[1].items[0].questionNumber, 2);
  assert.equal(sheet.sections[2].items[0].questionNumber, 3);
  assert.equal(sheet.sections[2].items[0].trueFalseRowCount, 3);
  assert.deepEqual(sheet.sections[2].items[0].categoryLabels, [
    "Sesuai",
    "Tidak Sesuai",
  ]);
  assert.equal(sheet.sections[3].items[0].questionNumber, 4);
  assert.equal(sheet.sections[3].items[0].matchingPairCount, 2);
  assert.equal(sheet.sections[4].items[0].questionNumber, 5);
  assert.equal(sheet.sections[5].items[0].questionNumber, 6);
});

test("shouldRenderTwoColumns handles short HTML options vs long options", () => {
  assert.equal(
    shouldRenderTwoColumns(["<p>12 cm</p>", "<p>15 cm</p>", "<p>18 cm</p>", "<p>20 cm</p>"]),
    true,
  );
  assert.equal(
    shouldRenderTwoColumns([
      "Kalimat pilihan jawaban yang sangat panjang sekali sehingga tidak muat dua kolom",
      "Pendek",
    ]),
    false,
  );
  assert.equal(shouldRenderTwoColumns(["Hanya satu"]), false);
  assert.equal(shouldRenderTwoColumns([]), false);
});

test("getPrintDensityMetrics provides tighter Hemat Kertas spacing than standard without overlapping glyphs", () => {
  const std = getPrintDensityMetrics(false);
  const compact = getPrintDensityMetrics(true);

  assert.equal(std.mode, "standard");
  assert.equal(compact.mode, "compact");
  assert.ok(compact.lineHeight < std.lineHeight);
  assert.ok(compact.lineHeight >= 1.0 && compact.lineHeight <= 1.15);
  assert.ok(compact.printFontPt < std.printFontPt);
  assert.ok(compact.cardGapPx < std.cardGapPx);
  assert.ok(compact.paragraphGapPx < std.paragraphGapPx);
});
