import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  generateBookHtml,
  getCurrentAcademicYearLabel,
} from "../components/teacher/bookHelpers";
import { compileSafeMathExpression } from "../utils/safeMathEval";
import { CartesianChart } from "../components/charts/CartesianChart";
import { processSvgStringsInHtml } from "../utils/lightboxUtils";
import { useGeometryCanvas } from "../components/teacher/useGeometryCanvas";
import type { ChartData, Exam, ExamConfig } from "../types";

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
  classLevel: "6",
  examType: "PAS",
  description: "Evaluasi",
  ...overrides,
});

describe("Fixes #17-#20: Safe Export HTML, Safe Math Parser, Lightbox SVG ViewBox & Geometry Undo", () => {
  it("#17: generateBookHtml escapes HTML/script payloads, blocks unsafe URLs, and computes academic year correctly", () => {
    expect(getCurrentAcademicYearLabel(new Date("2026-03-15T00:00:00Z"))).toBe("2025 / 2026");
    expect(getCurrentAcademicYearLabel(new Date("2026-07-01T00:00:00Z"))).toBe("2026 / 2027");
    expect(getCurrentAcademicYearLabel(new Date("2026-12-19T00:00:00Z"))).toBe("2026 / 2027");

    const xssExam: Exam = {
      code: 'X"<script>alert(1)</script>',
      authorId: "teacher-1",
      authorSchool: 'SDN <img src=x onerror=alert(1)>',
      config: createBaseConfig({
        subject: "IPA <b>Test</b>",
        examType: "UH<script>x</script>",
        classLevel: "6<script>",
      }),
      questions: [
        {
          id: "q-xss",
          questionType: "MULTIPLE_CHOICE",
          questionText: "<p>Soal aman</p>",
          options: ["A", "B"],
          correctAnswer: "A",
          category: "<script>badCat()</script>",
          level: "L1<img>",
          imageUrl: "javascript:alert(1)",
          audioUrl: "javascript:alert(2)",
          optionImages: ["data:image/svg+xml,<svg onload=alert(1)>", ""],
          chartData: {
            type: "bar" as any,
            title: "</script><script>alert('chart')</script>",
            labels: ["</script><img src=x onerror=alert(3)>"],
            datasets: [{ label: "D1</script>", data: [10] }],
          },
        },
        {
          id: "q-venn",
          questionType: "MULTIPLE_CHOICE",
          questionText: "<p>Venn</p>",
          options: ["A", "B"],
          correctAnswer: "A",
          chartData: {
            type: "venn",
            title: "<script>vennXss()</script>",
            labels: ["A", "B"],
            datasets: [{ label: "V", data: [1, 2, 3, 4, 5] }],
          },
        },
      ],
    };

    const html = generateBookHtml({
      selectedExams: [xssExam],
      bookTitle: "<script>alert('title')</script>",
      bookSubtitle: "<img src=x onerror=alert('sub')>",
      fontSize: "normal",
      lineSpacing: "normal",
      paperMargin: "normal",
      keepTogether: "auto",
      styleTags: "",
    });

    expect(html).not.toContain("<script>alert('title')</script>");
    expect(html).not.toContain("<img src=x onerror=alert('sub')>");
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).not.toContain("<script>badCat()</script>");
    expect(html).not.toContain("<script>vennXss()</script>");
    expect(html).not.toContain('src="javascript:alert(1)"');
    expect(html).not.toContain("javascript:alert(2)");
    expect(html).not.toContain("data:image/svg+xml");
    // Script JSON must escape </script> so script tag cannot close prematurely
    expect(html).toContain("\\u003c/script\\u003e");
    expect(html).not.toContain("labels: [\"</script>");
    // Escaped text remains visible as literal content
    expect(html).toContain("&lt;script&gt;alert(&#39;title&#39;)&lt;/script&gt;");
    expect(html).toContain("&lt;script&gt;vennXss()&lt;/script&gt;");
  });

  it("#18: compileSafeMathExpression evaluates valid math safely and rejects code injection payloads", () => {
    const quad = compileSafeMathExpression("y = 2x^2 - 3x + 1");
    expect(quad).not.toBeNull();
    expect(quad!(0)).toBeCloseTo(1);
    expect(quad!(2)).toBeCloseTo(3);
    expect(quad!(-1)).toBeCloseTo(6);

    const trig = compileSafeMathExpression("f(x) = asin(x) + cos(0)");
    expect(trig).not.toBeNull();
    expect(trig!(0)).toBeCloseTo(1);
    expect(trig!(1)).toBeCloseTo(Math.PI / 2 + 1);

    const implicit = compileSafeMathExpression("(x+1)(x-1)");
    expect(implicit).not.toBeNull();
    expect(implicit!(3)).toBeCloseTo(8);

    const negatedPower = compileSafeMathExpression("-x^2 + 4");
    expect(negatedPower).not.toBeNull();
    expect(negatedPower!(2)).toBeCloseTo(0);

    const compact = compileSafeMathExpression("2sin(pi*x/2) + x2");
    expect(compact).not.toBeNull();
    expect(compact!(1)).toBeCloseTo(4);

    // Reject arbitrary JS / globals / prototype access / statements
    const malicious = [
      "alert(1)",
      "window.location",
      "constructor.constructor('return process')()",
      "x; alert(1)",
      "globalThis.fetch('/')",
      "Math['sin'](x)",
      "(() => 1)()",
      "x + {}",
      "1 ? 2 : 3",
      "a = 1",
    ];
    for (const payload of malicious) {
      expect(compileSafeMathExpression(payload)).toBeNull();
    }

    // Ensure CartesianChart renders valid functions without new Function and ignores malicious ones
    const chartData: ChartData = {
      type: "cartesian",
      title: "Safe Plot",
      labels: [],
      cartesianConfig: { xMin: -2, xMax: 2, yMin: -4, yMax: 4, xStep: 1, yStep: 1 },
      datasets: [
        { label: "Valid", data: [], isFunction: true, functionStr: "y = x^2" },
        { label: "Evil", data: [], isFunction: true, functionStr: "alert(1)" },
      ],
    };
    const svgHtml = renderToStaticMarkup(
      React.createElement(CartesianChart, { data: chartData, isLightbox: true }),
    );
    const doc = new DOMParser().parseFromString(svgHtml, "text/html");
    const groups = doc.querySelectorAll("g.cartesian-function");
    expect(groups).toHaveLength(2);
    expect(groups[0].querySelector("polyline")).not.toBeNull();
    expect(groups[1].querySelector("polyline")).toBeNull();
  });

  it("#19: processSvgStringsInHtml computes non-zero fallback viewBox from attributes instead of detached getBoundingClientRect()", () => {
    const withDims = processSvgStringsInHtml('<svg width="320" height="180"><rect width="320" height="180"/></svg>');
    expect(withDims).toContain('viewBox="0 0 320 180"');

    const withPercent = processSvgStringsInHtml('<svg width="100%" height="100%"><circle cx="50" cy="50" r="40"/></svg>');
    expect(withPercent).toMatch(/viewBox="0 0 [1-9]\d* [1-9]\d*"/);
    expect(withPercent).not.toContain('viewBox="0 0 0 0"');

    const withPx = processSvgStringsInHtml('<svg width="640px" height="400px"><circle cx="50" cy="50" r="40"/></svg>');
    expect(withPx).toContain('viewBox="0 0 640 400"');

    const existingVb = processSvgStringsInHtml('<svg viewBox="0 0 200 100"><circle cx="50" cy="50" r="40"/></svg>');
    expect(existingVb).toContain('viewBox="0 0 200 100"');
    expect(existingVb).toContain('width="200"');
  });

  it("#20: useGeometryCanvas does not push duplicate undo snapshots on empty clicks or non-drag selections, and commits real drags", () => {
    let hookApi!: ReturnType<typeof useGeometryCanvas>;
    function Harness() {
      hookApi = useGeometryCanvas();
      return null;
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      flushSync(() => {
        root.render(React.createElement(Harness));
      });
      expect(hookApi.historyLength).toBe(1);
      expect(hookApi.historyIndex).toBe(0);

      // Empty click with pan tool must NOT push a duplicate undo snapshot
      flushSync(() => {
        hookApi.selectTool("pan");
      });
      flushSync(() => {
        hookApi.handleCanvasMouseDown(10, 10);
      });
      flushSync(() => {
        hookApi.handleCanvasMouseUp();
      });
      expect(hookApi.historyLength).toBe(1);
      expect(hookApi.historyIndex).toBe(0);

      // Add a preset shape -> pushes 1 snapshot
      flushSync(() => {
        hookApi.addPresetShape('<rect width="50" height="50" />', "Square");
      });
      expect(hookApi.historyLength).toBe(2);
      expect(hookApi.historyIndex).toBe(1);

      // Clicking preset without dragging (dx=0, dy=0) must NOT push a duplicate snapshot
      flushSync(() => {
        hookApi.handleCanvasMouseDown(100, 80);
      });
      flushSync(() => {
        hookApi.handleCanvasMouseUp();
      });
      expect(hookApi.historyLength).toBe(2);
      expect(hookApi.historyIndex).toBe(1);

      // Actually dragging preset MUST push 1 snapshot with updated coordinates
      flushSync(() => {
        hookApi.handleCanvasMouseDown(100, 80);
      });
      flushSync(() => {
        hookApi.handleCanvasMouseMove(140, 110);
      });
      flushSync(() => {
        hookApi.handleCanvasMouseUp();
      });
      expect(hookApi.historyLength).toBe(3);
      expect(hookApi.historyIndex).toBe(2);
      expect(hookApi.elements[0].tx).toBe(140);
      expect(hookApi.elements[0].ty).toBe(110);

      // Undo restores original coordinates cleanly
      flushSync(() => {
        hookApi.undo();
      });
      expect(hookApi.historyIndex).toBe(1);
      expect(hookApi.elements[0].tx).toBe(100);
      expect(hookApi.elements[0].ty).toBe(80);
    } finally {
      flushSync(() => {
        root.unmount();
      });
      container.remove();
    }
  });
});
