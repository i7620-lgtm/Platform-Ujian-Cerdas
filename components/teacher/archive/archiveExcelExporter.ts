import * as XLSX from "xlsx";
import type { Exam, Result } from "../../../types";
import {
  checkAnswerStatus,
  getCalculatedStats,
  formatDuration,
  formatStudentIdForExport,
} from "./archiveUtils";
import { isAnswerMatch } from "../examUtils";

export const downloadArchiveExcel = (exam: Exam, results: Result[]) => {
  // 1. Detail Ujian Sheet
  const detailData = [
    ["DETIL EVALUASI / ARSIP UJIAN"],
    ["Subject / Mata Pelajaran", exam.config.subject],
    ["Kode Ujian", exam.code],
    [
      "Sistem Penilaian",
      exam.config.isOlympiadMode
        ? `Mode Olimpiade (Benar: +${exam.config.olympiadScoring?.correctMultiplier ?? 4}, Salah: ${exam.config.olympiadScoring?.wrongMultiplier ?? -1}, Kosong: ${exam.config.olympiadScoring?.emptyMultiplier ?? 0})`
        : "Standar (Persentase 0-100)",
    ],
    [
      "Waktu Pengerjaan (Menit)",
      exam.config.examMode === "PR"
        ? "Tanpa Batas"
        : exam.config.timeLimit > 0
          ? `${exam.config.timeLimit} Menit`
          : "Tanpa Batas",
    ],
    ["Format Kelulusan (KKM)", exam.config.kkm ? String(exam.config.kkm) : "-"],
    ["Instansi / Sekolah", exam.authorSchool || "-"],
    [
      "Tanggal Pelaksanaan",
      exam.config.date
        ? new Date(exam.config.date).toLocaleString("id-ID")
        : "-",
    ],
    ["Total Pertanyaan", String(exam.questions.length)],
    ["Total Peserta Terdaftar", String(results.length)],
    ["Tanggal Diunduh", new Date().toLocaleString("id-ID")],
  ];

  // 2. Rekap Siswa Sheet
  const scorableQuestions = exam.questions.filter(
    (q) => q.questionType !== "INFO",
  );
  const dynamicHeaders = scorableQuestions.map((_, i) => `Soal ${i + 1}`);
  const rekapHeader = [
    "No",
    "Nama Siswa",
    "NISN/ID",
    "Kelas",
    "Instansi/Sekolah",
    exam.config.isOlympiadMode ? "Skor Olimpiade" : "Nilai Akhir",
    "Benar",
    "Salah",
    "Kosong",
    "Status",
    "Waktu Mulai",
    "Waktu Selesai",
    "Durasi",
    ...dynamicHeaders,
  ];
  const rekapData: string[][] = [rekapHeader];

  results.forEach((r, idx) => {
    const stats = getCalculatedStats(r, exam);
    let startTimeStr = "-";
    let endTimeStr = "-";

    const scheduledStart = new Date(exam.config.date || Date.now());
    const scheduledEnd = new Date(
      scheduledStart.getTime() + (exam.config.timeLimit || 60) * 60000,
    );

    if (r.status === "force_closed") {
      startTimeStr = scheduledStart.toLocaleString("id-ID");
      endTimeStr = scheduledEnd.toLocaleString("id-ID");
    } else {
      if (r.timestamp) {
        let finalEndTime = r.timestamp;
        const maxEndTime = scheduledEnd.getTime() + 10 * 60000;
        if (finalEndTime > maxEndTime) finalEndTime = scheduledEnd.getTime();

        const endTime = new Date(finalEndTime);
        endTimeStr = endTime.toLocaleString("id-ID");

        if (r.completionTime) {
          let finalStartTime = finalEndTime - r.completionTime * 1000;
          const minStartTime = scheduledStart.getTime() - 30 * 60000;
          if (finalStartTime < minStartTime)
            finalStartTime = scheduledStart.getTime();

          const startTime = new Date(finalStartTime);
          startTimeStr = startTime.toLocaleString("id-ID");
        } else {
          startTimeStr = scheduledStart.toLocaleString("id-ID");
        }
      }
    }

    const row = [
      String(idx + 1),
      r.student.fullName,
      formatStudentIdForExport(r.student.studentId, r.student.absentNumber),
      r.student.class,
      r.student.schoolName || "-",
      String(stats.score),
      String(stats.correct),
      String(stats.wrong),
      String(stats.empty),
      r.status || "-",
      startTimeStr,
      endTimeStr,
      r.completionTime
        ? `${Math.floor(r.completionTime / 60)}m ${r.completionTime % 60}s`
        : "-",
    ];

    const cleanHtmlForExcel = (raw: unknown, has3d?: boolean, title3d?: string): string => {
      const cleaned = String(raw || "")
        .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " [Diagram Visual] ")
        .replace(/<img\b[^>]*>/gi, " [Gambar] ")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const note3d = has3d
        ? ` [Visual 3D${title3d ? `: ${title3d}` : ""}]`
        : "";
      return `${cleaned}${note3d}`.trim();
    };

    // Add user answers
    scorableQuestions.forEach((q) => {
      const ans = r.answers[q.id];
      let ansStr = "-";
      if (ans) {
        ansStr = cleanHtmlForExcel(ans) || "-";
      }
      row.push(ansStr);
    });

    rekapData.push(row);
  });

  // 3. Analisis Soal Sheet
  const analisisSoalHeader = [
    "No",
    "Pertanyaan",
    "Tipe",
    "Tingkat Kesulitan (%)",
    "Jml Benar",
    "Jml Salah/Kosong",
    "Distribusi Jawaban",
  ];
  const analisisSoalData = [analisisSoalHeader];

  scorableQuestions.forEach((q, idx) => {
    let correctCount = 0;
    const answerCounts: Record<string, number> = {};

    if (q.questionType === "QUESTIONNAIRE") {
      let answeredCount = 0;
      let numericSum = 0;
      let numericCount = 0;

      results.forEach((r) => {
        const ans = r.answers[q.id];
        if (ans !== undefined && ans !== null && String(ans).trim() !== "") {
          answeredCount++;
          const val = String(ans)
            .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " [Diagram Visual] ")
            .replace(/<[^>]*>/g, "")
            .trim();
          answerCounts[val] = (answerCounts[val] || 0) + 1;
          const num = parseFloat(val);
          if (!isNaN(num)) {
            numericSum += num;
            numericCount++;
          }
        }
      });

      const total = results.length;
      const partRate = total > 0 ? Math.round((answeredCount / total) * 100) : 0;
      const avgStr = numericCount > 0 ? ` (Rata-rata: ${Math.round(numericSum / numericCount)})` : "";

      const distStr = Object.entries(answerCounts)
        .map(([k, v]) => `${k}: ${v}`)
        .join(", ");

      const cleanQuestionText = `${String(q.questionText || "")
        .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " [Diagram Visual] ")
        .replace(/<img\b[^>]*>/gi, " [Gambar] ")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim()}${q.scene3d ? ` [Visual 3D${q.scene3d.title ? `: ${q.scene3d.title}` : ""}]` : ""}`.trim();

      analisisSoalData.push([
        String(idx + 1),
        cleanQuestionText,
        `Kuisioner / Angket (Non-Skor)`,
        `Partisipasi ${partRate}%${avgStr}`,
        `${answeredCount} Respon`,
        `${total - answeredCount} Kosong`,
        distStr || "Belum ada respon",
      ]);
      return;
    }

    results.forEach((r) => {
      const ans = r.answers[q.id];
      const status = checkAnswerStatus(q, r.answers);
      if (status === "CORRECT") correctCount++;
      if (ans) {
        const val = String(ans)
          .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " [Diagram Visual] ")
          .replace(/<[^>]*>/g, "")
          .trim();
        answerCounts[val] = (answerCounts[val] || 0) + 1;
      }
    });

    const total = results.length;
    const correctRate =
      total > 0 ? Math.round((correctCount / total) * 100) : 0;

    let distStr = "";
    if (q.questionType === "MULTIPLE_CHOICE" && q.options) {
      distStr = q.options
        .map((opt) => {
          const cleanOpt = String(opt || "")
            .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " [Diagram Visual] ")
            .replace(/<[^>]*>/g, "")
            .trim();
          const count = results.reduce((acc, r) => {
            const ans = r.answers[q.id];
            return isAnswerMatch(ans, opt, "MULTIPLE_CHOICE", q.options)
              ? acc + 1
              : acc;
          }, 0);
          return `${cleanOpt}: ${count}`;
        })
        .join(", ");
    } else {
      distStr = JSON.stringify(answerCounts);
    }

    const cleanQuestionText = `${String(q.questionText || "")
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " [Diagram Visual] ")
      .replace(/<img\b[^>]*>/gi, " [Gambar] ")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim()}${q.scene3d ? ` [Visual 3D${q.scene3d.title ? `: ${q.scene3d.title}` : ""}]` : ""}`.trim();

    analisisSoalData.push([
      String(idx + 1),
      cleanQuestionText,
      q.questionType,
      String(correctRate),
      String(correctCount),
      String(total - correctCount),
      distStr,
    ]);
  });

  // 4. Analisis Kelas Sheet
  const analisisKelasHeader = [
    "Kelas",
    "Jumlah Siswa",
    "Rata-rata Nilai",
    "Rata-rata Waktu",
    "Nilai Tertinggi",
    "Nilai Terendah",
    "Lulus (>=75)",
    "Tidak Lulus (<75)",
  ];
  const analisisKelasData = [analisisKelasHeader];

  const classes = Array.from(
    new Set(results.map((r) => r.student.class)),
  ).sort();
  classes.forEach((cls) => {
    const classResults = results.filter((r) => r.student.class === cls);
    const count = classResults.length;
    const scores = classResults.map((r) => getCalculatedStats(r, exam).score);
    const times = classResults
      .map((r) => getCalculatedStats(r, exam).duration)
      .filter((t) => t > 0);
    const avg =
      count > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / count) : 0;
    const avgTime =
      times.length > 0
        ? Math.round(times.reduce((a, b) => a + b, 0) / times.length)
        : 0;
    const max = count > 0 ? Math.max(...scores) : 0;
    const min = count > 0 ? Math.min(...scores) : 0;
    const pass = scores.filter((s) => s >= 75).length;
    const fail = count - pass;

    analisisKelasData.push([
      cls,
      String(count),
      String(avg),
      formatDuration(avgTime),
      String(max),
      String(min),
      String(pass),
      String(fail),
    ]);
  });

  // Create Workbook
  const wb = XLSX.utils.book_new();

  const wsDetail = XLSX.utils.aoa_to_sheet(detailData);
  XLSX.utils.book_append_sheet(wb, wsDetail, "Detail Ujian");

  const wsRekap = XLSX.utils.aoa_to_sheet(rekapData);
  XLSX.utils.book_append_sheet(wb, wsRekap, "Rekap Siswa");

  const wsAnalisisSoal = XLSX.utils.aoa_to_sheet(analisisSoalData);
  XLSX.utils.book_append_sheet(wb, wsAnalisisSoal, "Analisis Soal");

  const wsAnalisisKelas = XLSX.utils.aoa_to_sheet(analisisKelasData);
  XLSX.utils.book_append_sheet(wb, wsAnalisisKelas, "Analisis Kelas");

  // Download
  XLSX.writeFile(wb, `Data_Mentah_${exam.config.subject}_${exam.code}.xlsx`);
};
