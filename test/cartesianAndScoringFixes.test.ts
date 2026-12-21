import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CartesianChart } from "../components/charts/CartesianChart";
import {
  calculateExamScore,
  evaluateQuestionAnswerStatus,
} from "../components/teacher/examUtils";
import type { ChartData, Exam, ExamConfig, Question } from "../types";

const createBaseConfig = (overrides: Partial<ExamConfig> = {}): ExamConfig => ({
  examMode: "UJIAN",
  timeLimit: 60,
  date: "2026-12-01",
  startTime: "08:00",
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
  subject: "Matematika",
  classLevel: "9",
  examType: "UH",
  description: "Evaluasi",
  ...overrides,
});

const createExam = (questions: Question[]): Exam => ({
  code: "TEST01",
  authorId: "teacher-1",
  questions,
  config: createBaseConfig(),
});

describe("Perbaikan #3: CartesianChart origin/regex & #4: calculateExamScore edge cases", () => {
  it("clamps axis origin inside plotting bounds and omits origin 0 label when axes are strictly positive", () => {
    const data: ChartData = {
      type: "cartesian",
      title: "Kuadran I",
      labels: [],
      cartesianConfig: {
        xMin: 2,
        xMax: 10,
        yMin: 2,
        yMax: 10,
        xStep: 2,
        yStep: 2,
      },
      datasets: [
        {
          label: "Titik A",
          data: [{ x: 4, y: 6, label: "A(4,6)" }],
        },
      ],
    };

    const html = renderToStaticMarkup(
      React.createElement(CartesianChart, { data, isLightbox: true }),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const axisNumbersGroup = doc.querySelector("g.axis-numbers");
    expect(axisNumbersGroup).not.toBeNull();

    const texts = Array.from(axisNumbersGroup!.querySelectorAll("text")).map(
      (el) => el.textContent?.trim(),
    );
    expect(texts).not.toContain("0");
    expect(texts).toContain("2");
    expect(texts).toContain("10");

    // Verify all axis tick coordinates stay within SVG bounds [0, 450]
    const tickLines = Array.from(axisNumbersGroup!.querySelectorAll("line"));
    expect(tickLines.length).toBeGreaterThan(0);
    tickLines.forEach((line) => {
      const x1 = Number(line.getAttribute("x1"));
      const y1 = Number(line.getAttribute("y1"));
      expect(x1).toBeGreaterThanOrEqual(0);
      expect(x1).toBeLessThanOrEqual(450);
      expect(y1).toBeGreaterThanOrEqual(0);
      expect(y1).toBeLessThanOrEqual(450);
    });
  });

  it("evaluates inverse trig functions (asin, acos, atan) cleanly without turning them into aMath.sin", () => {
    const inverseTrigChart: ChartData = {
      type: "cartesian",
      title: "Inverse Trig",
      labels: [],
      cartesianConfig: {
        xMin: -1,
        xMax: 1,
        yMin: -2,
        yMax: 2,
        xStep: 0.5,
        yStep: 1,
      },
      datasets: [
        {
          label: "f(x) = asin(x)",
          data: [],
          isFunction: true,
          functionStr: "y = asin(x)",
          domainMin: -1,
          domainMax: 1,
        },
        {
          label: "g(x) = acos(x)",
          data: [],
          isFunction: true,
          functionStr: "acos(x)",
          domainMin: -1,
          domainMax: 1,
        },
        {
          label: "h(x) = atan(x)",
          data: [],
          isFunction: true,
          functionStr: "atan(x)",
          domainMin: -1,
          domainMax: 1,
        },
      ],
    };

    const html = renderToStaticMarkup(
      React.createElement(CartesianChart, { data: inverseTrigChart, isLightbox: true }),
    );
    const doc = new DOMParser().parseFromString(html, "text/html");
    const functionGroups = doc.querySelectorAll("g.cartesian-function");
    expect(functionGroups.length).toBe(3);

    functionGroups.forEach((group) => {
      const polyline = group.querySelector("polyline");
      expect(polyline).not.toBeNull();
      const pointsAttr = polyline?.getAttribute("points") || "";
      expect(pointsAttr.trim().length).toBeGreaterThan(0);
    });
  });

  it("never awards points for empty trueFalseRows or matchingPairs and requires non-empty matching cells", () => {
    const qEmptyTf: Question = {
      id: "q-empty-tf",
      questionType: "TRUE_FALSE",
      questionText: "Kosong TF",
      trueFalseRows: [],
      scoreWeight: 5,
    };

    const qEmptyMatch: Question = {
      id: "q-empty-match",
      questionType: "MATCHING",
      questionText: "Kosong Match",
      matchingPairs: [],
      scoreWeight: 5,
    };

    const qPartialMatch: Question = {
      id: "q-partial-match",
      questionType: "MATCHING",
      questionText: "Pasangkan",
      matchingPairs: [
        { left: "RI", right: "Jakarta" },
        { left: "KosongKey", right: "" },
      ],
      scoreWeight: 2,
    };

    const exam = createExam([qEmptyTf, qEmptyMatch, qPartialMatch]);
    const scoreResult = calculateExamScore(exam, {
      "q-empty-tf": JSON.stringify({ 0: true }),
      "q-empty-match": JSON.stringify({ 0: "Bebas" }),
      "q-partial-match": JSON.stringify({ 0: "Jakarta", 1: "" }),
    });

    expect(scoreResult.correctAnswers).toBe(0);
    expect(scoreResult.wrongAnswers).toBe(3);
    expect(scoreResult.score).toBe(0);
  });

  it("handles stringified booleans (Benar/Salah/true) and correctAnswer JSON fallback in calculateExamScore consistently", () => {
    const qTfFallback: Question = {
      id: "q-tf-fallback",
      questionType: "TRUE_FALSE",
      questionText: "Dari correctAnswer",
      correctAnswer: JSON.stringify([
        { text: "A", answer: true },
        { text: "B", answer: false },
      ]),
      scoreWeight: 4,
    };

    const qTfWeighted: Question = {
      id: "q-tf-weighted",
      questionType: "TRUE_FALSE",
      questionText: "Berbobot",
      useCustomWeights: true,
      trueFalseRows: [
        { text: "1", answer: true, trueWeight: 3, falseWeight: 0 },
        { text: "2", answer: false, trueWeight: 0, falseWeight: 2 },
      ],
    };

    const qMatchFallback: Question = {
      id: "q-match-fallback",
      questionType: "MATCHING",
      questionText: "Dari correctAnswer",
      correctAnswer: JSON.stringify([
        { left: "1+1", right: "2" },
        { left: "2+2", right: "4" },
      ]),
      scoreWeight: 5,
    };

    const exam = createExam([qTfFallback, qTfWeighted, qMatchFallback]);
    const answers = {
      "q-tf-fallback": JSON.stringify({ 0: "Benar", 1: "Salah" }),
      "q-tf-weighted": JSON.stringify({ 0: "true", 1: "false" }),
      "q-match-fallback": JSON.stringify({ 0: "2", 1: "4" }),
    };

    const scoreResult = calculateExamScore(exam, answers);
    expect(scoreResult.correctAnswers).toBe(3);
    expect(scoreResult.wrongAnswers).toBe(0);
    expect(scoreResult.score).toBe(100);
    expect(evaluateQuestionAnswerStatus(qTfFallback, answers)).toBe("CORRECT");
    expect(evaluateQuestionAnswerStatus(qMatchFallback, answers)).toBe("CORRECT");
  });
});
