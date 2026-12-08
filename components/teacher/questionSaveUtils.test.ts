import test from "node:test";
import assert from "node:assert/strict";
import type { Question } from "../../types";
import { sanitizeQuestionsForSave, sanitizeRichHtmlField } from "./questionSaveUtils";

const identitySanitizer = (html: string) => html.trim();
const basicParseList = (val?: string) => {
  if (!val) return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed.map(String) : [val];
  } catch {
    return val.split(",").map((s) => s.trim()).filter(Boolean);
  }
};

test("sanitizeQuestionsForSave handles string solutionSteps without throwing map TypeError", () => {
  const input: Question[] = [
    {
      id: "q-1",
      questionText: "<p>Berapa 2 + 3?</p>",
      questionType: "MULTIPLE_CHOICE",
      options: ["4", "5", "6"],
      correctAnswer: "5",
      hint: "  Tambahkan kedua angka  ",
      explanation: "  2 + 3 = 5  ",
      solutionSteps: "  1. Identifikasi 2 dan 3.\n2. Jumlahkan menjadi 5.  ",
    },
  ];

  const result = sanitizeQuestionsForSave(input, identitySanitizer, basicParseList);
  assert.equal(result[0].solutionSteps, "1. Identifikasi 2 dan 3.\n2. Jumlahkan menjadi 5.");
  assert.equal(result[0].hint, "Tambahkan kedua angka");
  assert.equal(result[0].explanation, "2 + 3 = 5");
});

test("sanitizeRichHtmlField converts legacy array solutionSteps into joined HTML string", () => {
  const result = sanitizeRichHtmlField(
    [" Langkah 1 ", "", " Langkah 2 "],
    identitySanitizer,
  );
  assert.equal(result, "Langkah 1<br/>Langkah 2");
  assert.equal(sanitizeRichHtmlField("", identitySanitizer), undefined);
  assert.equal(sanitizeRichHtmlField(undefined, identitySanitizer), undefined);
});

test("sanitizeQuestionsForSave guards malformed options, trueFalseRows, matchingPairs, and array answers", () => {
  const malformedQuestion = {
    id: "q-2",
    questionText: "Soal malformed",
    questionType: "MULTIPLE_CHOICE",
    options: "bukan-array",
    trueFalseRows: { broken: true },
    matchingPairs: null,
    correctAnswer: '["Opsi A", "Opsi B"]',
    solutionSteps: "Langkah tunggal",
  } as unknown as Question;

  const result = sanitizeQuestionsForSave(
    [malformedQuestion],
    identitySanitizer,
    basicParseList,
  );

  assert.equal(result[0].options, undefined);
  assert.equal(result[0].trueFalseRows, undefined);
  assert.equal(result[0].matchingPairs, undefined);
  assert.equal(result[0].correctAnswer, "Opsi A");
  assert.equal(result[0].solutionSteps, "Langkah tunggal");
});

test("sanitizeQuestionsForSave preserves COMPLEX_MULTIPLE_CHOICE array serialization", () => {
  const cmcQuestion: Question = {
    id: "q-3",
    questionText: "Pilih dua",
    questionType: "COMPLEX_MULTIPLE_CHOICE",
    options: ["A", "B", "C"],
    correctAnswer: '[" A ", " C "]',
  };

  const result = sanitizeQuestionsForSave([cmcQuestion], identitySanitizer, basicParseList);
  assert.equal(result[0].correctAnswer, JSON.stringify(["A", "C"]));
});
