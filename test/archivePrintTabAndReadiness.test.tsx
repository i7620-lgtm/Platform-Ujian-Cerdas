import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { Exam, Result } from "../types";
import {
  ALL_ARCHIVE_PRINT_SECTIONS,
  buildArchiveClassKey,
  resolveActiveAiSubTabContext,
  resolveArchivePrintBundles,
  resolveArchivePrintTabMeta,
  waitForPrintContainerReady,
} from "../components/teacher/archive/archivePrintUtils";
import { ArchivePrintLayout } from "../components/teacher/archive/ArchivePrintLayout";
import { ArchiveClassAnalysis } from "../components/teacher/archive/ArchiveClassAnalysis";
import { PrintArchiveScopeModal } from "../components/teacher/archive/PrintArchiveScopeModal";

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

    // 3. CLASS_ANALYSIS tab: prints class comparison table with Indonesian labels & SVG chart
    const classView = await renderIntoContainer(
      <ArchivePrintLayout {...baseProps} activeTab="CLASS_ANALYSIS" />,
    );
    expect(classView.container.textContent).toContain("Analisis Perbandingan Performa Kelas");
    expect(classView.container.textContent).toContain("6A");
    expect(classView.container.textContent).toContain("Pilihan Ganda");
    expect(classView.container.textContent).not.toContain("MUL:");
    expect(
      classView.container.querySelector('[data-print-chart="class-comparison"] svg'),
    ).not.toBeNull();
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

  it("resolves print bundles accurately for ALL_OVERALL, PER_SCHOOL (split & single), and PER_CLASS (split & single)", () => {
    const multiSchoolResults: Result[] = [
      ...mockResults.slice(0, 10), // Sekolah A, 6A (10 siswa, answers alternating -> 6/10? wait: idx % 3 === 0 wrong)
      {
        examCode: "1KGPAR",
        student: {
          studentId: "stu-b1",
          fullName: "Siswa B1",
          schoolName: "SD Negeri 13 Kesiman",
          class: "6A",
          absentNumber: "1",
        },
        answers: { "q-1": "0" },
        score: 100,
        correctAnswers: 1,
        totalQuestions: 1,
        completionTime: 500,
        timestamp: "2026-12-07T09:00:00.000Z",
      } as unknown as Result,
      {
        examCode: "1KGPAR",
        student: {
          studentId: "stu-b2",
          fullName: "Siswa B2",
          schoolName: "SD Negeri 13 Kesiman",
          class: "6B",
          absentNumber: "2",
        },
        answers: { "q-1": "1" },
        score: 0,
        correctAnswers: 0,
        totalQuestions: 1,
        completionTime: 700,
        timestamp: "2026-12-07T09:00:00.000Z",
      } as unknown as Result,
    ];

    const aiAnalyses = {
      OVERALL: "## Analisis Umum\n\nRingkasan seluruh sekolah.",
      "school_SD Negeri 13 Kesiman_class_6A": "## AI Kesiman 6A\n\nSangat baik.",
      "school_SD Negeri 2 Padangsambian_class_6A": "## AI Padangsambian 6A\n\nStabil.",
    };

    // 1. ALL_OVERALL -> 1 bundle across all 12 students + OVERALL AI
    const overallPlan = resolveArchivePrintBundles({
      exam: mockExam,
      allResults: multiSchoolResults,
      filteredResults: multiSchoolResults.slice(0, 10), // screen is filtered, should be ignored!
      selectedSchool: "SD Negeri 2 Padangsambian",
      selectedClass: "6A",
      uniqueSchools: ["SD Negeri 13 Kesiman", "SD Negeri 2 Padangsambian"],
      activeTab: "STUDENTS",
      aiAnalyses,
      config: {
        dataScope: "ALL_OVERALL",
        schoolTarget: "ALL_SPLIT",
        classTarget: "ALL_SPLIT",
        contentMode: "FULL_ARCHIVE",
        sections: { ...ALL_ARCHIVE_PRINT_SECTIONS },
      },
    });
    expect(overallPlan.bundles).toHaveLength(1);
    expect(overallPlan.bundles[0].results).toHaveLength(12);
    expect(overallPlan.bundles[0].aiReports[0]?.subTabKey).toBe("OVERALL");
    expect(overallPlan.includeDetailAppendix).toBe(true);

    // 2. PER_SCHOOL ALL_SPLIT -> 2 bundles sorted by school, isolated stats & AI
    const splitSchoolPlan = resolveArchivePrintBundles({
      exam: mockExam,
      allResults: multiSchoolResults,
      filteredResults: multiSchoolResults,
      selectedSchool: "ALL",
      selectedClass: "ALL",
      uniqueSchools: ["SD Negeri 13 Kesiman", "SD Negeri 2 Padangsambian"],
      activeTab: "ANALYSIS",
      aiAnalyses,
      config: {
        dataScope: "PER_SCHOOL",
        schoolTarget: "ALL_SPLIT",
        classTarget: "ALL_SPLIT",
        contentMode: "FULL_ARCHIVE",
        sections: { ...ALL_ARCHIVE_PRINT_SECTIONS },
      },
    });
    expect(splitSchoolPlan.bundles).toHaveLength(2);
    expect(splitSchoolPlan.isMultiBundle).toBe(true);
    expect(splitSchoolPlan.bundles[0].selectedSchoolFilter).toBe("SD Negeri 2 Padangsambian");
    expect(splitSchoolPlan.bundles[0].results).toHaveLength(10);
    expect(splitSchoolPlan.bundles[0].aiReports.map((a) => a.subTabKey)).toEqual([
      "school_SD Negeri 2 Padangsambian_class_6A",
    ]);
    expect(splitSchoolPlan.bundles[1].selectedSchoolFilter).toBe("SD Negeri 13 Kesiman");
    expect(splitSchoolPlan.bundles[1].results).toHaveLength(2);
    expect(splitSchoolPlan.bundles[1].aiReports.map((a) => a.subTabKey)).toEqual([
      "school_SD Negeri 13 Kesiman_class_6A",
    ]);

    // 3. PER_CLASS single target -> 1 bundle scoped strictly to Kesiman 6A
    const singleClassPlan = resolveArchivePrintBundles({
      exam: mockExam,
      allResults: multiSchoolResults,
      filteredResults: multiSchoolResults,
      selectedSchool: "ALL",
      selectedClass: "ALL",
      uniqueSchools: ["SD Negeri 13 Kesiman", "SD Negeri 2 Padangsambian"],
      activeTab: "DETAIL",
      aiAnalyses,
      config: {
        dataScope: "PER_CLASS",
        schoolTarget: "ALL_SPLIT",
        classTarget: buildArchiveClassKey("SD Negeri 13 Kesiman", "6A"),
        contentMode: "FULL_ARCHIVE",
        sections: { ...ALL_ARCHIVE_PRINT_SECTIONS },
      },
    });
    expect(singleClassPlan.bundles).toHaveLength(1);
    expect(singleClassPlan.bundles[0].results).toHaveLength(1);
    expect(singleClassPlan.bundles[0].stats.averageScore).toBe(100);
    expect(singleClassPlan.bundles[0].aiReports[0]?.subTabKey).toBe(
      "school_SD Negeri 13 Kesiman_class_6A",
    );
  });

  it("renders all 5 archive sections in comprehensive order in FULL_ARCHIVE mode and lets PrintArchiveScopeModal confirm selection", async () => {
    const aiAnalyses = {
      OVERALL: "## Analisis Keseluruhan\n\nSeluruh kelas tuntas.",
      "school_SD Negeri 2 Padangsambian_class_6A": "## Analisis 6A\n\nTuntas 100%.",
    };

    const fullView = await renderIntoContainer(
      <ArchivePrintLayout
        activeTab="DETAIL"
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
        printConfig={{
          dataScope: "ALL_OVERALL",
          schoolTarget: "ALL_SPLIT",
          classTarget: "ALL_SPLIT",
          contentMode: "FULL_ARCHIVE",
          sections: { ...ALL_ARCHIVE_PRINT_SECTIONS },
        }}
      />,
    );

    const sectionElements = Array.from(
      fullView.container.querySelectorAll("section[data-print-section]"),
    ).map((el) => el.getAttribute("data-print-section"));

    expect(sectionElements).toEqual([
      "analysis",
      "classAnalysis",
      "aiAnalysis",
      "students",
      "detail",
    ]);
    expect(fullView.container.textContent).toContain("Detail Konfigurasi Ujian");
    expect(fullView.container.textContent).toContain("Naskah Soal, Kunci Jawaban & Pembahasan");
    expect(fullView.container.textContent).toContain("Siswa 18");
    fullView.unmount();

    // Test PrintArchiveScopeModal selecting Per Kelas + Seluruh Data (Semua 5 Bagian)
    const onConfirmPrint = vi.fn();
    const modalView = await renderIntoContainer(
      <PrintArchiveScopeModal
        isOpen={true}
        onClose={vi.fn()}
        onConfirmPrint={onConfirmPrint}
        exam={mockExam}
        allResults={mockResults}
        filteredResults={mockResults.slice(0, 10)}
        activeTab="STUDENTS"
        selectedSchool="SD Negeri 2 Padangsambian"
        selectedClass="6A"
        hasAiAnalysis={true}
        aiReportCount={2}
      />,
    );

    const buttons = Array.from(modalView.container.querySelectorAll("button"));
    const perClassBtn = buttons.find((b) => b.textContent?.includes("Per Kelas yang Dipilih"));
    const fullArchiveBtn = buttons.find((b) =>
      b.textContent?.includes("Seluruh Data (Semua 5 Bagian)"),
    );
    const confirmBtn = buttons.find((b) => b.textContent?.includes("Cetak Sekarang"));

    expect(perClassBtn).toBeDefined();
    expect(fullArchiveBtn).toBeDefined();
    expect(confirmBtn).toBeDefined();

    perClassBtn!.click();
    fullArchiveBtn!.click();
    await new Promise((r) => setTimeout(r, 20));
    confirmBtn!.click();

    expect(onConfirmPrint).toHaveBeenCalledTimes(1);
    const submittedConfig = onConfirmPrint.mock.calls[0][0];
    expect(submittedConfig.dataScope).toBe("PER_CLASS");
    expect(submittedConfig.contentMode).toBe("FULL_ARCHIVE");
    expect(submittedConfig.sections).toEqual(ALL_ARCHIVE_PRINT_SECTIONS);
    modalView.unmount();
  });

  it("applies responsive print layout refinements across QuestionBank, StudentsRecap, ItemDifficulty, ClassAnalysis, and AIAnalysis", async () => {
    const richExam: Exam = {
      ...mockExam,
      questions: [
        ...mockExam.questions,
        {
          id: "q-long",
          questionType: "MULTIPLE_CHOICE",
          questionText: "<p>Pilihlah pernyataan yang benar berdasarkan bacaan.</p>",
          options: [
            "Pernyataan panjang pertama yang menjelaskan secara rinci tentang proses daur ulang sampah organik dan anorganik di sekolah.",
            "Pernyataan panjang kedua yang membahas dampak pencemaran air sungai terhadap ekosistem sekitar.",
          ],
          correctAnswer: "0",
        },
        {
          id: "q-complex",
          questionType: "COMPLEX_MULTIPLE_CHOICE",
          questionText: "<p>Pilih lebih dari satu pernyataan yang tepat.</p>",
          options: [
            "Siswa mengumpulkan sampah plastik setiap hari Jumat untuk didaur ulang",
            "Kegiatan kerja bakti dilaksanakan bersama seluruh warga sekolah",
          ],
          correctAnswer: JSON.stringify([
            "Siswa mengumpulkan sampah plastik setiap hari Jumat untuk didaur ulang",
            "Kegiatan kerja bakti dilaksanakan bersama seluruh warga sekolah",
          ]),
        },
        {
          id: "q-tf",
          questionType: "TRUE_FALSE",
          questionText: "<p>Tentukan benar atau salah pernyataan berikut.</p>",
          trueFalseRows: [
            { text: "Air mendidih pada suhu 100 derajat Celcius.", answer: true },
          ],
          correctAnswer: JSON.stringify({ 0: true }),
        },
      ],
    };

    const classPrefixedResults: Result[] = mockResults.map((r, i) => ({
      ...r,
      answers: {
        ...r.answers,
        "q-tf": JSON.stringify({ 0: true }),
      },
      student: {
        ...r.student,
        class: i === 0 ? "Kelas 6 Sesi 1" : r.student.class,
      },
    }));

    const layoutView = await renderIntoContainer(
      <ArchivePrintLayout
        activeTab="DETAIL"
        exam={richExam}
        allResults={classPrefixedResults}
        filteredResults={classPrefixedResults}
        selectedSchool="ALL"
        selectedClass="ALL"
        averageScore={76}
        highestScore={85}
        lowestScore={65}
        totalStudents={classPrefixedResults.length}
        averageCompletionTime={685}
        categoryStats={[{ name: "Bilangan", percentage: 67 }]}
        levelStats={[{ name: "L2", percentage: 67 }]}
        questionTypeStats={[
          { type: "MULTIPLE_CHOICE", typeName: "Pilihan Ganda", percentage: 67 },
          { type: "COMPLEX_MULTIPLE_CHOICE", typeName: "PG Kompleks", percentage: 50 },
          { type: "TRUE_FALSE", typeName: "Benar / Salah", percentage: 80 },
        ]}
        uniqueSchools={["SD Negeri 2 Padangsambian"]}
        questionAnalysisData={[
          {
            id: "q-1",
            correctRate: 85,
            options: ["1", "2", "3", "4"],
            distribution: { "0": 15, "1": 3 },
          },
          {
            id: "q-complex",
            correctRate: 45,
            distribution: {
              [JSON.stringify([
                "Siswa mengumpulkan sampah plastik setiap hari Jumat untuk didaur ulang",
                "Kegiatan kerja bakti dilaksanakan bersama seluruh warga sekolah",
              ])]: 8,
            },
          },
        ]}
        classAnalysisData={[
          {
            schoolName: "SD Negeri 2 Padangsambian",
            className: "Kelas 6 Sesi 1",
            studentCount: 10,
            averageScore: 85,
            averageTime: 645,
            lowestScore: 70,
            highestScore: 95,
            passRate: 90,
            passCount: 9,
            questionTypeStats: [
              { type: "MULTIPLE_CHOICE", typeName: "Pilihan Ganda", percentage: 80 },
              { type: "COMPLEX_MULTIPLE_CHOICE", typeName: "PG Kompleks", percentage: 60 },
              { type: "TRUE_FALSE", typeName: "Benar / Salah", percentage: 75 },
            ],
          },
        ]}
        ai_analyses={{
          OVERALL: "# LAPORAN ANALISIS ANALISIS UMUM (SEMUA KELAS)\n\nRingkasan performa.",
        }}
        printConfig={{
          dataScope: "ALL_OVERALL",
          schoolTarget: "ALL_SPLIT",
          classTarget: "ALL_SPLIT",
          contentMode: "FULL_ARCHIVE",
          sections: { ...ALL_ARCHIVE_PRINT_SECTIONS },
        }}
      />,
    );

    // 1. Detail Soal: short options use 2-col, long options use 1-col
    const optionLayouts = Array.from(
      layoutView.container.querySelectorAll("[data-option-layout]"),
    ).map((el) => el.getAttribute("data-option-layout"));
    expect(optionLayouts).toContain("2-col");
    expect(optionLayouts).toContain("1-col");

    // 2. Rekap Siswa: avoids duplicate "Kelas Kelas ..." and marks compact table
    expect(layoutView.container.querySelector(".print-students-table")).not.toBeNull();
    expect(layoutView.container.textContent).toContain("Kelas 6 Sesi 1");
    expect(layoutView.container.textContent).not.toContain("Kelas Kelas 6 Sesi 1");

    // 3. Analisis Butir Soal: short options stay compact, long complex items expand to col-span-2
    const wideItem = layoutView.container.querySelector('[data-item-layout="wide"]');
    const compactItem = layoutView.container.querySelector('[data-item-layout="compact"]');
    expect(compactItem).not.toBeNull();
    expect(wideItem).not.toBeNull();
    expect(wideItem?.className).toContain("col-span-2");

    // 4. Analisis Perbandingan Kelas: full Indonesian type names and SVG bar chart
    expect(layoutView.container.textContent).toContain("Pilihan Ganda");
    expect(layoutView.container.textContent).toContain("PG Kompleks");
    expect(layoutView.container.textContent).toContain("Benar / Salah");
    expect(layoutView.container.textContent).not.toContain("MUL:");
    expect(layoutView.container.textContent).not.toContain("TRU:");
    expect(layoutView.container.textContent).not.toContain("COM:");
    expect(
      layoutView.container.querySelector('[data-print-chart="class-comparison"] svg'),
    ).not.toBeNull();

    // 5. Laporan AI: title deduplicated, distribution outside .prose and without avoid-break-inside
    expect(layoutView.container.textContent).toContain("LAPORAN ANALISIS UMUM (SEMUA KELAS)");
    expect(layoutView.container.textContent).not.toContain("LAPORAN ANALISIS ANALISIS");
    const distEl = layoutView.container.querySelector('[data-print-distribution="true"]');
    expect(distEl).not.toBeNull();
    expect(distEl?.closest(".prose")).toBeNull();
    expect(distEl?.closest(".print-question-text")).toBeNull();
    expect(distEl?.className).not.toContain("avoid-break-inside");

    // 6. Detail Soal metadata uses clean single-row typography without purple pill box
    const metaRows = Array.from(
      layoutView.container.querySelectorAll('[data-question-meta="single-row"]'),
    );
    const metaRow = metaRows[1];
    expect(metaRow).toBeDefined();
    expect(metaRow?.innerHTML).not.toContain("bg-purple-50");
    expect(metaRow?.innerHTML).not.toContain("border-purple-200");
    expect(metaRow?.textContent).toContain("Kategori:");
    expect(metaRow?.textContent).toContain("Bobot:");

    layoutView.unmount();

    // 7. Unset KKM omits awkward "KKM -" in Detail Konfigurasi Ujian
    const examWithoutKkm: Exam = {
      ...mockExam,
      config: { ...mockExam.config, kkm: undefined },
    };
    const noKkmView = await renderIntoContainer(
      <ArchivePrintLayout
        activeTab="DETAIL"
        exam={examWithoutKkm}
        allResults={mockResults}
        filteredResults={mockResults}
        selectedSchool="ALL"
        selectedClass="ALL"
        averageScore={76}
        highestScore={85}
        lowestScore={65}
        totalStudents={mockResults.length}
        averageCompletionTime={685}
        categoryStats={[]}
        levelStats={[]}
        questionTypeStats={[]}
        uniqueSchools={["SD Negeri 2 Padangsambian"]}
        questionAnalysisData={[]}
        classAnalysisData={[]}
        ai_analyses={{}}
      />,
    );
    expect(noKkmView.container.textContent).not.toContain("KKM -");
    expect(noKkmView.container.textContent).toContain("90 Menit");
    noKkmView.unmount();
  });
});
