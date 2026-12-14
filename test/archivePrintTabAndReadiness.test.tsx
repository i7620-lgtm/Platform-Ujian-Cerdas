import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { Exam, Result } from "../types";
import {
  resolveActiveAiSubTabContext,
  resolveArchivePrintTabMeta,
  waitForPrintContainerReady,
} from "../components/teacher/archive/archivePrintUtils";
import { ArchivePrintLayout } from "../components/teacher/archive/ArchivePrintLayout";
import { ArchiveClassAnalysis } from "../components/teacher/archive/ArchiveClassAnalysis";

const mockExam: Exam = {
  code: "1KGPAR",
  authorId: "teacher-1",
  authorSchool: "SD Negeri 2 Padangsambian",
  createdAt: "2026-11-30T10:00:00.000Z",
  status: "PUBLISHED",
  config: {
    subject: "Matematika",
    classLevel: "Kelas 6",
    examType: "TKA",
    kkm: 75,
    date: "2026-12-07T08:00:00.000Z",
    startDate: "2026-12-07T08:00:00.000Z",
    endDate: "2026-12-07T10:00:00.000Z",
    startTime: "08:00",
    endTime: "10:00",
    timeLimit: 90,
    targetClasses: ["SD Negeri 2 Padangsambian - 6A", "SD Negeri 2 Padangsambian - 6B"],
    timezone: "WIB",
  },
  questions: [
    {
      id: "info-1",
      questionType: "INFO",
      questionText: "<p>Bacalah stimulus berikut untuk soal nomor 1.</p>",
      options: [],
      correctAnswer: "",
    },
    {
      id: "q-1",
      questionType: "MULTIPLE_CHOICE",
      questionText: "<p>Berapakah hasil dari $\\frac{3}{4} + \\frac{1}{4}$?</p>",
      options: ["1", "2", "3", "4"],
      correctAnswer: "0",
      category: "Bilangan",
      level: "L2",
      scoreWeight: 2,
      explanation: "<p>Jumlahkan pembilang: $\\frac{4}{4} = 1$.</p>",
    },
  ],
};

const mockResults: Result[] = Array.from({ length: 18 }, (_, idx) => {
  const cls = idx < 10 ? "6A" : "6B";
  return {
    examCode: "1KGPAR",
    student: {
      studentId: `stu-${idx + 1}`,
      fullName: `Siswa ${idx + 1}`,
      schoolName: "SD Negeri 2 Padangsambian",
      class: cls,
      absentNumber: String(idx + 1),
    },
    answers: { "q-1": idx % 3 === 0 ? "1" : "0" },
    score: idx < 10 ? 85 : 65,
    correctAnswers: idx % 3 === 0 ? 0 : 1,
    totalQuestions: 1,
    completionTime: 600 + idx * 10,
    timestamp: "2026-12-07T09:00:00.000Z",
  } as unknown as Result;
});

async function renderIntoContainer(element: React.ReactElement): Promise<{
  container: HTMLDivElement;
  unmount: () => void;
}> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  flushSync(() => {
    root.render(element);
  });
  await new Promise((resolve) => setTimeout(resolve, 25));
  return {
    container,
    unmount: () => {
      flushSync(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe("Archive Print Tab Scoping & Readiness", () => {
  it("resolves distinct print metadata for each of the 5 archive tabs", () => {
    expect(resolveArchivePrintTabMeta("DETAIL").title).toContain("Detail Ujian");
    expect(resolveArchivePrintTabMeta("STUDENTS").title).toContain("Rekap Hasil Siswa");
    expect(resolveArchivePrintTabMeta("ANALYSIS").title).toContain("Analisis Soal");
    expect(resolveArchivePrintTabMeta("CLASS_ANALYSIS").title).toContain("Perbandingan Kelas");
    expect(resolveArchivePrintTabMeta("AI_ANALYSIS").title).toContain("Analisis Lanjutan AI");
  });

  it("resolves the active AI sub-tab and scopes student results to that class", () => {
    const aiAnalyses = {
      OVERALL: "## Ringkasan Umum\n\n| Kelas | Rerata |\n| --- | --- |\n| 6A | 85 |",
      "school_SD Negeri 2 Padangsambian_class_6B": "### Khusus 6B\n\nRata-rata nilai $\\bar{x} = 65$.",
    };

    const ctx = resolveActiveAiSubTabContext({
      aiAnalyses,
      activeAiSubTab: "school_SD Negeri 2 Padangsambian_class_6B",
      selectedSchool: "ALL",
      selectedClass: "ALL",
      allResults: mockResults,
      filteredResults: mockResults,
      authorSchool: mockExam.authorSchool,
      uniqueSchoolsCount: 1,
    });

    expect(ctx.hasAnalysis).toBe(true);
    expect(ctx.subTabKey).toBe("school_SD Negeri 2 Padangsambian_class_6B");
    expect(ctx.title).toContain("Kelas 6B");
    expect(ctx.scopedResults).toHaveLength(8);
    expect(ctx.scopedResults.every((r) => r.student.class === "6B")).toBe(true);
  });

  it("hydrates KaTeX math and waits for images in waitForPrintContainerReady", async () => {
    const container = document.createElement("div");
    container.innerHTML = `<div class="prose">Nilai pecahan $\\frac{1}{2}$ dan rumus $a^2+b^2=c^2$.</div>`;
    const img = document.createElement("img");
    Object.defineProperty(img, "complete", { value: true });
    Object.defineProperty(img, "decode", { value: () => Promise.resolve() });
    container.appendChild(img);

    await waitForPrintContainerReady(container, { imageTimeoutMs: 50, fontTimeoutMs: 50 });

    expect(container.querySelector(".katex")).not.toBeNull();
  });

  it("renders only the active tab content in ArchivePrintLayout across DETAIL, STUDENTS, CLASS_ANALYSIS, and AI_ANALYSIS", async () => {
    const onReady = vi.fn();

    const baseProps = {
      exam: mockExam,
      allResults: mockResults,
      filteredResults: mockResults,
      selectedSchool: "ALL",
      selectedClass: "ALL",
      averageScore: 76,
      highestScore: 85,
      lowestScore: 65,
      totalStudents: mockResults.length,
      averageCompletionTime: 685,
      categoryStats: [{ name: "Bilangan", percentage: 67 }],
      levelStats: [{ name: "L2", percentage: 67 }],
      questionTypeStats: [{ type: "MULTIPLE_CHOICE", typeName: "Pilihan Ganda", percentage: 67 }],
      uniqueSchools: ["SD Negeri 2 Padangsambian"],
      questionAnalysisData: [
        {
          id: "q-1",
          correctRate: 67,
          options: ["1", "2", "3", "4"],
          distribution: { "1": 12, "2": 6 },
        },
      ],
      classAnalysisData: [
        {
          schoolName: "SD Negeri 2 Padangsambian",
          className: "6A",
          studentCount: 10,
          averageScore: 85,
          averageTime: 645,
          lowestScore: 85,
          highestScore: 85,
          passRate: 100,
          passCount: 10,
          questionTypeStats: [{ type: "MULTIPLE_CHOICE", typeName: "Pilihan Ganda", percentage: 70 }],
        },
      ],
      ai_analyses: {
        OVERALL:
          "## Analisis Umum\n\nRumus rata-rata $\\bar{x} = 76$.\n\n| Kategori | Persen |\n| --- | --- |\n| Bilangan | 67% |",
      },
      activeAiSubTab: "OVERALL",
      onReady,
    };

    // 1. DETAIL tab: shows INFO + question bank, omits Rekap Siswa & AI
    const detailView = await renderIntoContainer(
      <ArchivePrintLayout {...baseProps} activeTab="DETAIL" />,
    );
    expect(detailView.container.textContent).toContain("Naskah Soal, Kunci Jawaban & Pembahasan");
    expect(detailView.container.textContent).toContain("INFO / STIMULUS");
    expect(detailView.container.textContent).not.toContain("Memuat layout cetak");
    expect(detailView.container.textContent).not.toContain("Rekap Nilai & Hasil Pengerjaan Siswa");
    expect(detailView.container.textContent).not.toContain("Analisis Umum");
    expect(onReady).toHaveBeenCalled();
    detailView.unmount();

    // 2. STUDENTS tab: prints all 18 rows (not truncated to 15) and omits Soal/AI
    const studentsView = await renderIntoContainer(
      <ArchivePrintLayout {...baseProps} activeTab="STUDENTS" />,
    );
    expect(studentsView.container.textContent).toContain("Siswa 18");
    expect(studentsView.container.textContent).not.toContain("Naskah Soal, Kunci Jawaban");
    studentsView.unmount();

    // 3. CLASS_ANALYSIS tab: prints class comparison table only
    const classView = await renderIntoContainer(
      <ArchivePrintLayout {...baseProps} activeTab="CLASS_ANALYSIS" />,
    );
    expect(classView.container.textContent).toContain("Analisis Perbandingan Performa Kelas");
    expect(classView.container.textContent).toContain("6A");
    expect(classView.container.textContent).not.toContain("Siswa 18");
    classView.unmount();

    // 4. AI_ANALYSIS tab: renders Markdown GFM table, KaTeX math, Histogram & Box Plot SVGs
    const aiView = await renderIntoContainer(
      <ArchivePrintLayout {...baseProps} activeTab="AI_ANALYSIS" />,
    );
    expect(aiView.container.querySelector("table")).not.toBeNull();
    expect(aiView.container.querySelector(".katex")).not.toBeNull();
    expect(
      aiView.container.querySelector('svg[aria-label="Histogram Frekuensi Nilai Siswa"]'),
    ).not.toBeNull();
    expect(aiView.container.textContent).toContain("Box Plot Sebaran & Identifikasi Pencilan");
    expect(aiView.container.textContent).not.toContain("Naskah Soal, Kunci Jawaban");
    aiView.unmount();
  });

  it("renders ArchiveClassAnalysis without Salin Teks, Cetak PDF, or Hapus buttons and prints only active sub-tab via ArchivePrintLayout", async () => {
    const aiAnalyses = {
      OVERALL: "## Ringkasan Umum\n\nSemua kelas tampil stabil.",
      "school_SD Negeri 2 Padangsambian_class_6B": "## Analisis Khusus 6B\n\nFokus remedial pecahan $\\frac{1}{2}$.",
    };

    const onSelectAiSubTab = vi.fn();
    const screenView = await renderIntoContainer(
      <ArchiveClassAnalysis
        classAnalysisData={[
          {
            schoolName: "SD Negeri 2 Padangsambian",
            className: "6A",
            studentCount: 10,
            averageScore: 85,
            averageTime: 645,
            lowestScore: 85,
            highestScore: 85,
            passRate: 100,
            passCount: 10,
            questionTypeStats: [{ type: "MULTIPLE_CHOICE", typeName: "Pilihan Ganda", percentage: 70 }],
          },
          {
            schoolName: "SD Negeri 2 Padangsambian",
            className: "6B",
            studentCount: 8,
            averageScore: 65,
            averageTime: 720,
            lowestScore: 65,
            highestScore: 65,
            passRate: 0,
            passCount: 0,
            questionTypeStats: [{ type: "MULTIPLE_CHOICE", typeName: "Pilihan Ganda", percentage: 50 }],
          },
        ]}
        uniqueSchools={["SD Negeri 2 Padangsambian"]}
        selectedSchool="ALL"
        selectedClass="ALL"
        exam={mockExam}
        results={mockResults}
        ai_analyses={aiAnalyses}
        activeAiSubTab="school_SD Negeri 2 Padangsambian_class_6B"
        onSelectAiSubTab={onSelectAiSubTab}
        viewMode="AI_ONLY"
      />,
    );

    expect(screenView.container.textContent).toContain("Analisis Umum");
    expect(screenView.container.textContent).toContain("Kelas 6B");
    expect(screenView.container.textContent).toContain("Analisis Khusus 6B");
    expect(screenView.container.textContent).not.toContain("Salin Teks");
    expect(screenView.container.textContent).not.toContain("Cetak PDF");
    expect(screenView.container.querySelector('button[title="Hapus analisis tab ini"]')).toBeNull();
    expect(document.getElementById("ai-print-portal-root")).toBeNull();
    screenView.unmount();

    const printView = await renderIntoContainer(
      <ArchivePrintLayout
        activeTab="AI_ANALYSIS"
        exam={mockExam}
        allResults={mockResults}
        filteredResults={mockResults}
        selectedSchool="ALL"
        selectedClass="ALL"
        averageScore={76}
        highestScore={85}
        lowestScore={65}
        totalStudents={mockResults.length}
        averageCompletionTime={685}
        categoryStats={[{ name: "Bilangan", percentage: 67 }]}
        levelStats={[{ name: "L2", percentage: 67 }]}
        questionTypeStats={[{ type: "MULTIPLE_CHOICE", typeName: "Pilihan Ganda", percentage: 67 }]}
        uniqueSchools={["SD Negeri 2 Padangsambian"]}
        questionAnalysisData={[]}
        classAnalysisData={[]}
        ai_analyses={aiAnalyses}
        activeAiSubTab="school_SD Negeri 2 Padangsambian_class_6B"
      />,
    );

    expect(printView.container.textContent).toContain("Analisis Khusus 6B");
    expect(printView.container.textContent).toContain("Menganalisis hasil belajar 8 siswa terdaftar");
    expect(printView.container.textContent).not.toContain("Ringkasan Umum");
    expect(printView.container.querySelector(".katex")).not.toBeNull();
    printView.unmount();
  });
});
