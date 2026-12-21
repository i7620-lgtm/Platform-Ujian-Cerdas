import type { Exam, Result } from "../../../types";
import {
  buildArchiveAnalysisPrompt,
  getUniqueTargetStudentCount,
  type AnalysisTargetOption,
} from "./archivePromptBuilder";

const toPdfSafeText = (text: string): string =>
  String(text || "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2022/g, "*")
    .replace(/\u2265/g, ">=")
    .replace(/\u2264/g, "<=")
    .replace(/\u2192/g, "->")
    .replace(/\u00D7/g, "x")
    .replace(/\u00F7/g, "/");

/**
 * Menghasilkan dan mengunduh berkas PDF dokumen prompt analisis AI
 * berformat rapi, multi-halaman, dan siap diunggah sebagai lampiran ke AI luar
 * (ChatGPT, Claude, Gemini, DeepSeek).
 */
export async function generateArchivePromptPdf(
  exam: Exam,
  results: Result[],
  targetsToInclude: AnalysisTargetOption[]
): Promise<string> {
  const { jsPDF } = await import("jspdf");

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const isBatch = targetsToInclude.length > 1;
  const targetLabel = isBatch
    ? "Semua Target (Umum & Seluruh Kelas)"
    : targetsToInclude[0]?.label || "Target Analisis";
  const uniqueParticipantCount = getUniqueTargetStudentCount(
    exam,
    results,
    targetsToInclude,
  );

  const renderRunningHeader = () => {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(120, 120, 120);
    pdf.text(
      toPdfSafeText(
        `DOKUMEN PROMPT ANALISIS HASIL BELAJAR • KODE UJIAN: ${exam.code} • ${targetLabel}`,
      ),
      margin,
      y
    );
    y += 3.5;
    pdf.setDrawColor(215, 215, 215);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 5.5;
  };

  const checkPageBreak = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - margin - 8) {
      pdf.addPage();
      y = margin;
      renderRunningHeader();
    }
  };

  // Header Banner Dokumen Halaman 1
  pdf.setFillColor(79, 70, 229); // Indigo-600
  pdf.roundedRect(margin, y, contentWidth, 26, 3, 3, "F");

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(12.5);
  pdf.setTextColor(255, 255, 255);
  pdf.text("DOKUMEN INSTRUKSI & DATA PROMPT ANALISIS HASIL BELAJAR", margin + 5, y + 8);

  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(8.5);
  pdf.setTextColor(230, 230, 255);
  pdf.text(
    toPdfSafeText(
      `Mata Pelajaran: ${exam.config.subject || "Umum"} (${exam.config.classLevel || (exam.config as { jenjang?: string }).jenjang || "SD/MI"}) • Sekolah: ${exam.authorSchool || "-"}`,
    ),
    margin + 5,
    y + 14
  );
  pdf.text(
    toPdfSafeText(
      `Target: ${targetLabel} (${uniqueParticipantCount} Peserta Unik) • Tanggal: ${exam.config.date || new Date().toLocaleDateString("id-ID")}`,
    ),
    margin + 5,
    y + 19
  );
  pdf.setFont("helvetica", "italic");
  pdf.setFontSize(7.5);
  pdf.text(
    "PETUNJUK: Lampirkan (upload) berkas PDF ini langsung ke Gemini / ChatGPT / Claude / DeepSeek.",
    margin + 5,
    y + 23.5
  );

  y += 32;

  // Build prompt text with complete question bank, dedup logs, median & 4-tier rosters
  const promptText = buildArchiveAnalysisPrompt(exam, results, targetsToInclude);
  const lines = promptText.split("\n");

  pdf.setFont("courier", "normal");
  pdf.setFontSize(8);
  pdf.setTextColor(30, 30, 30);

  for (let i = 0; i < lines.length; i++) {
    const rawLine = toPdfSafeText(lines[i]);

    // Divider baris
    if (rawLine.startsWith("===") || rawLine.startsWith("---")) {
      checkPageBreak(5);
      pdf.setDrawColor(210, 210, 210);
      pdf.line(margin, y, pageWidth - margin, y);
      y += 4;
      continue;
    }

    // Judul Bagian Utama & Sub-Header Soal / Batch
    if (
      rawLine.startsWith("TARGET KEY:") ||
      rawLine.startsWith("INFORMASI UJIAN") ||
      rawLine.startsWith("MEKANISME PENGERJAAN BERTAHAP") ||
      rawLine.startsWith("ATURAN PENANGANAN ANOMALI") ||
      rawLine.startsWith("BANK NASKAH SOAL") ||
      rawLine.startsWith("DATA STATISTIK PER TARGET") ||
      rawLine.startsWith("STRUKTUR ISI LAPORAN") ||
      rawLine.startsWith("INSTRUKSI FORMATTING KETAT") ||
      rawLine.startsWith("=== BATCH ") ||
      rawLine.startsWith("### Soal #")
    ) {
      const isQuestionHeader = rawLine.startsWith("### Soal #");
      checkPageBreak(isQuestionHeader ? 9 : 11);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(isQuestionHeader ? 8.8 : 9.5);
      pdf.setTextColor(isQuestionHeader ? 30 : 67, isQuestionHeader ? 64 : 56, isQuestionHeader ? 175 : 202);
      const wrappedHeading = pdf.splitTextToSize(rawLine, contentWidth);
      for (const hLine of wrappedHeading) {
        checkPageBreak(5);
        pdf.text(hLine, margin, y);
        y += 4.5;
      }
      y += 0.8;
      pdf.setFont("courier", "normal");
      pdf.setFontSize(8);
      pdf.setTextColor(30, 30, 30);
      continue;
    }

    // Peringatan Roster & Instruksi Kritis
    if (
      rawLine.startsWith("PERINGATAN KETAT") ||
      rawLine.startsWith("PENTING:") ||
      rawLine.includes("DILARANG KERAS") ||
      rawLine.includes("[AUDIT KUNCI") ||
      rawLine.includes("[PERHATIAN AUDIT KUNCI")
    ) {
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8.2);
      pdf.setTextColor(190, 24, 24); // Red
      const wrappedWarning = pdf.splitTextToSize(rawLine, contentWidth);
      for (const wLine of wrappedWarning) {
        checkPageBreak(4.8);
        pdf.text(wLine, margin, y);
        y += 4.3;
      }
      pdf.setFont("courier", "normal");
      pdf.setFontSize(8);
      pdf.setTextColor(30, 30, 30);
      continue;
    }

    const wrappedSublines = pdf.splitTextToSize(rawLine || " ", contentWidth);
    for (const subline of wrappedSublines) {
      checkPageBreak(4);
      pdf.text(subline, margin, y);
      y += 3.8;
    }
  }

  // Footer Nomor Halaman
  const totalPages = (pdf as any).internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(7.5);
    pdf.setTextColor(150, 150, 150);
    pdf.text(
      `Halaman ${p} dari ${totalPages}`,
      pageWidth / 2,
      pageHeight - 6,
      { align: "center" }
    );
  }

  const safeExamCode = (exam.code || "EXAM").replace(/[^a-zA-Z0-9_-]/g, "");
  const safeTargetName = targetLabel.replace(/[^a-zA-Z0-9_-]/g, "_").substring(0, 35);
  const fileName = `Prompt_Analisis_AI_${safeExamCode}_${safeTargetName}.pdf`;

  pdf.save(fileName);
  return fileName;
}
