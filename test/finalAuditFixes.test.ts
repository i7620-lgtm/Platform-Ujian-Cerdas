import { describe, expect, it, vi } from "vitest";

const capturedSheets: Record<string, any[][]> = {};
vi.mock("xlsx", async () => {
  const actual = await vi.importActual<typeof import("xlsx")>("xlsx");
  return {
    ...actual,
    writeFile: (_wb: any) => {
      _wb.SheetNames.forEach((name: string) => {
        capturedSheets[name] = actual.utils.sheet_to_json(_wb.Sheets[name], { header: 1 });
      });
    },
  };
});

import { formatDuration, normalizeQuestion } from "../components/teacher/archive/archiveUtils";
import { downloadArchiveExcel } from "../components/teacher/archive/archiveExcelExporter";
import { evaluateExamContentScheduleGate } from "../shared/examScheduleGate";
import { processSvgStringsInHtml } from "../utils/lightboxUtils";
import { generateGeometrySVG } from "../components/teacher/geometryUtils";
import { hasScorableExamQuestions, isInfoQuestionType } from "../utils/questionValidation";

describe("Final audit fixes verification", () => {
  it("formatDuration returns '-' for NaN, Infinity, and negative values and formats valid seconds", () => {
    expect(formatDuration(NaN)).toBe("-");
    expect(formatDuration(Infinity)).toBe("-");
    expect(formatDuration(-Infinity)).toBe("-");
    expect(formatDuration(-5)).toBe("-");
    expect(formatDuration(undefined)).toBe("-");
    expect(formatDuration(null)).toBe("-");
    expect(formatDuration(0)).toBe("0m 0s");
    expect(formatDuration(90)).toBe("1m 30s");
  });

  it("normalizeQuestion handles reversed TRUE_FALSE categoryLabels accurately", () => {
    const reversed = normalizeQuestion({
      id: "tf1",
      questionType: "TRUE_FALSE",
      categoryLabels: ["Salah", "Benar"],
      trueFalseRows: [
        { text: "1+1=3", answer: "Salah" },
        { text: "1+1=2", answer: "Benar" },
      ],
    });
    expect(reversed.trueFalseRows[0].answer).toBe(false);
    expect(reversed.trueFalseRows[1].answer).toBe(true);

    const customPositiveFirst = normalizeQuestion({
      id: "tf2",
      questionType: "TRUE_FALSE",
      categoryLabels: ["Positif", "Negatif"],
      trueFalseRows: [
        { text: "Statement A", answer: "Positif" },
        { text: "Statement B", answer: "Negatif" },
      ],
    });
    expect(customPositiveFirst.trueFalseRows[0].answer).toBe(true);
    expect(customPositiveFirst.trueFalseRows[1].answer).toBe(false);
  });

  it("evaluateExamContentScheduleGate treats 24:00 as next-day 00:00 instead of 23:00", () => {
    // 2026-12-20 23:30 WIB = 2026-12-20T16:30:00Z
    const beforeMidnight = evaluateExamContentScheduleGate(
      { date: "2026-12-20", startTime: "24:00", timezone: "WIB" },
      "PUBLISHED",
      Date.parse("2026-12-20T16:30:00Z"),
    );
    expect(beforeMidnight.allowed).toBe(false);
    expect(beforeMidnight.startsAt).toBe(Date.parse("2026-12-20T17:00:00Z")); // 2026-12-21 00:00 WIB

    const atMidnight = evaluateExamContentScheduleGate(
      { date: "2026-12-20", startTime: "24:00", timezone: "WIB" },
      "PUBLISHED",
      Date.parse("2026-12-20T17:00:00Z"),
    );
    expect(atMidnight.allowed).toBe(true);
  });

  it("downloadArchiveExcel preserves real submission timestamps on PR/multi-day exams and uses formatDuration", () => {
    const startDate = "2026-12-01";
    const threeDaysLaterMs = Date.parse("2026-12-04T10:00:00Z");
    const expectedEndStr = new Date(threeDaysLaterMs).toLocaleString("id-ID");
    const expectedStartStr = new Date(threeDaysLaterMs - 600 * 1000).toLocaleString("id-ID");

    const exam: any = {
      code: "PR002",
      config: {
        subject: "IPA",
        examMode: "PR",
        date: startDate,
        timeLimit: 0,
      },
      questions: [
        { id: "q1", questionType: "MULTIPLE_CHOICE", questionText: "Q", options: ["A", "B"], correctAnswer: "A" },
      ],
    };
    const results: any[] = [
      {
        student: { fullName: "Ani", studentId: "1", absentNumber: "01", class: "6A", schoolName: "SDN 1" },
        answers: { q1: "A" },
        score: 100,
        status: "completed",
        timestamp: threeDaysLaterMs,
        completionTime: 600,
      },
      {
        student: { fullName: "Budi", studentId: "2", absentNumber: "02", class: "6A", schoolName: "SDN 1" },
        answers: { q1: "B" },
        score: 0,
        status: "completed",
        timestamp: threeDaysLaterMs,
        completionTime: -15,
      },
    ];
    downloadArchiveExcel(exam, results);
    const rekap = capturedSheets["Rekap Siswa"];
    expect(rekap[1][10]).toBe(expectedStartStr);
    expect(rekap[1][11]).toBe(expectedEndStr);
    expect(rekap[1][12]).toBe("10m 0s");
    expect(rekap[2][12]).toBe("-");
  });

  it("processSvgStringsInHtml strips dangerous non-SVG tags, event handlers, and unsafe URLs", () => {
    const dirty =
      '<div onclick="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">x</a><img src="x" onerror="alert(4)"><svg width="100" height="50"><rect width="100" height="50"/></svg></div>';
    const cleaned = processSvgStringsInHtml(dirty);
    expect(cleaned).not.toContain("<script");
    expect(cleaned).not.toContain("onclick");
    expect(cleaned).not.toContain("onerror");
    expect(cleaned).not.toContain("javascript:");
    expect(cleaned).toContain('viewBox="0 0 100 50"');
  });

  it("generateGeometrySVG escapes label/vertex text and sanitizes color attributes", () => {
    const svg = generateGeometrySVG(
      "circle",
      {
        radius: "</text><script>alert(1)</script><text>",
        vertices: ["</text><img src=x onerror=alert(2)>"],
      },
      "#fff\" onload=\"alert(3)",
      "#000\" onclick=\"alert(4)",
    );
    expect(svg).not.toContain("<script>");
    expect(svg).not.toContain("onerror=");
    expect(svg).not.toContain("onload=");
    expect(svg).not.toContain("onclick=");
    expect(svg).toContain("&lt;script&gt;");
  });

  it("treats INFO, KETERANGAN, and INFORMASI uniformly as non-scorable in validation and Excel export", () => {
    expect(isInfoQuestionType({ questionType: "INFO" })).toBe(true);
    expect(isInfoQuestionType({ questionType: "KETERANGAN" })).toBe(true);
    expect(isInfoQuestionType({ type: "informasi" })).toBe(true);
    expect(hasScorableExamQuestions([{ id: "i1", questionType: "KETERANGAN", questionText: "Baca" }])).toBe(false);
    expect(hasScorableExamQuestions([{ id: "i2", questionType: "INFORMASI", questionText: "Baca" }])).toBe(false);

    const exam: any = {
      code: "LEG02",
      config: { subject: "IPA", date: "2026-12-01", timeLimit: 60 },
      questions: [
        { id: "i1", questionType: "KETERANGAN", questionText: "Petunjuk 1" },
        { id: "i2", questionType: "INFORMASI", questionText: "Petunjuk 2" },
        { id: "q1", questionType: "MULTIPLE_CHOICE", questionText: "Q1", options: ["A", "B"], correctAnswer: "A" },
      ],
    };
    downloadArchiveExcel(exam, [
      {
        student: { fullName: "Ani", studentId: "1", absentNumber: "01", class: "6A", schoolName: "SDN 1" },
        answers: { q1: "A" },
        score: 100,
        status: "completed",
      } as any,
    ]);
    const header = capturedSheets["Rekap Siswa"][0];
    expect(header.filter((h: string) => String(h).startsWith("Soal "))).toEqual(["Soal 1"]);
  });
});
