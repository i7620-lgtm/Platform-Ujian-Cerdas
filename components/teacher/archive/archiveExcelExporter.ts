import * as XLSX from "xlsx";
import type { Exam, Result } from "../../../types";
import {
  checkAnswerStatus,
  getCalculatedStats,
  formatDuration,
  formatStudentIdForExport,
} from "./archiveUtils";
import { isAnswerMatch } from "../examUtils";
import { isInfoQuestionType } from "../../../utils/questionValidation";
import { formatIndonesianDisplayDateTime } from "../../../utils/timezoneUtils";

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
        ? formatIndonesianDisplayDateTime(
            exam.config.date,
            exam.config.timezone || "WIB",
          ) || "-"
        : "-",
    ],
    ["Total Pertanyaan", String(exam.questions.length)],
    ["Total Peserta Terdaftar", String(results.length)],
    ["Tanggal Diunduh", new Date().toLocaleString("id-ID")],
  ];

  // 2. Rekap Siswa Sheet
  const scorableQuestions = exam.questions.filter(
    (q) => !isInfoQuestionType(q),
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

  const parseScheduleDateTimeMs = (
    rawDate?: string,
    rawTime?: string,
    rawTz?: string,
  ): number | null => {
    const trimmed = String(rawDate || "").trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const tzUpper = String(rawTz || "WIB").trim().toUpperCase();
      const offsetHours = tzUpper === "WIT" ? 9 : tzUpper === "WITA" ? 8 : 7;
      const offsetStr = `+${String(offsetHours).padStart(2, "0")}:00`;
      const [hRaw = "0", mRaw = "0"] = String(rawTime || "00:00").trim().split(":");
      const parsedH = parseInt(hRaw, 10);
      const parsedM = parseInt(mRaw, 10);
      const isEndOfDay = parsedH === 24 && (!Number.isFinite(parsedM) || parsedM === 0);
      const h = isEndOfDay ? 0 : Math.max(0, Math.min(23, Number.isFinite(parsedH) ? parsedH : 0));
      const m = isEndOfDay ? 0 : Math.max(0, Math.min(59, Number.isFinite(parsedM) ? parsedM : 0));
      const baseMs = Date.parse(
        `${trimmed}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00${offsetStr}`,
      );
      if (!Number.isFinite(baseMs)) return null;
      return isEndOfDay ? baseMs + 24 * 60 * 60 * 1000 : baseMs;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const timeLimitMinutes = Number(exam.config.timeLimit || 0);
  const scheduledStartMs =
    parseScheduleDateTimeMs(
      exam.config.startDate || exam.config.date,
      exam.config.startTime,
      exam.config.timezone,
    ) ?? Date.now();
  const explicitEndMs = parseScheduleDateTimeMs(
    exam.config.endDate,
    exam.config.endTime || "23:59",
    exam.config.timezone,
  );
  const scheduledEndMs =
    explicitEndMs !== null && explicitEndMs >= scheduledStartMs
      ? explicitEndMs
      : scheduledStartMs + (timeLimitMinutes > 0 ? timeLimitMinutes : 60) * 60000;
  const scheduledStart = new Date(scheduledStartMs);
  const scheduledEnd = new Date(scheduledEndMs);

  const isFlexibleSchedule =
    exam.config.examMode === "PR" ||
    timeLimitMinutes <= 0 ||
    Boolean(exam.config.enableDailyWindow) ||
    Boolean(
      exam.config.endDate &&
        (exam.config.startDate || exam.config.date) &&
        String(exam.config.endDate).slice(0, 10) !==
          String(exam.config.startDate || exam.config.date).slice(0, 10),
    );

  results.forEach((r, idx) => {
    const stats = getCalculatedStats(r, exam);
    let startTimeStr = "-";
    let endTimeStr = "-";

    const hasValidTimestamp =
      typeof r.timestamp === "number" &&
      Number.isFinite(r.timestamp) &&
      r.timestamp > 0;
    const validCompletionSec =
      typeof r.completionTime === "number" &&
      Number.isFinite(r.completionTime) &&
      r.completionTime > 0
        ? r.completionTime
        : 0;

    if (r.status === "force_closed") {
      const finalEndMs = hasValidTimestamp ? r.timestamp! : scheduledEnd.getTime();
      const endTime = new Date(finalEndMs);
      endTimeStr = endTime.toLocaleString("id-ID");
      if (validCompletionSec > 0) {
        const finalStartMs = finalEndMs - validCompletionSec * 1000;
        startTimeStr = new Date(finalStartMs).toLocaleString("id-ID");
      } else {
        startTimeStr = scheduledStart.toLocaleString("id-ID");
      }
    } else if (hasValidTimestamp) {
      // Preserve actual server submission timestamp (do not clamp PR, multi-day, or extended exams).
      const finalEndTime = r.timestamp!;
      endTimeStr = new Date(finalEndTime).toLocaleString("id-ID");

      if (validCompletionSec > 0) {
        let finalStartTime = finalEndTime - validCompletionSec * 1000;
        if (!isFlexibleSchedule) {
          const minStartTime = scheduledStart.getTime() - 30 * 60000;
          if (finalStartTime < minStartTime && finalEndTime >= scheduledStart.getTime()) {
            finalStartTime = scheduledStart.getTime();
          }
        }
        startTimeStr = new Date(finalStartTime).toLocaleString("id-ID");
      } else if (!isFlexibleSchedule) {
        startTimeStr = scheduledStart.toLocaleString("id-ID");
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
      formatDuration(r.completionTime),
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
  const rawKkm = Number(exam.config.kkm);
  const kkmThreshold = Number.isFinite(rawKkm) && rawKkm > 0 ? rawKkm : 75;
  const analisisKelasHeader = [
    "Kelas",
    "Jumlah Siswa",
    "Rata-rata Nilai",
    "Rata-rata Waktu",
    "Nilai Tertinggi",
    "Nilai Terendah",
    `Lulus (>=${kkmThreshold})`,
    `Tidak Lulus (<${kkmThreshold})`,
  ];
  const analisisKelasData = [analisisKelasHeader];

  const distinctSchools = new Set(
    results.map((r) => String(r.student.schoolName || "").trim()).filter(Boolean),
  );
  const isMultiSchool = distinctSchools.size > 1;
  const classGroups = new Map<string, { label: string; rows: Result[] }>();
  results.forEach((r) => {
    const clsName = String(r.student.class || "-").trim() || "-";
    const schoolName = String(r.student.schoolName || "").trim();
    const key = isMultiSchool ? `${schoolName}||${clsName}` : clsName;
    const label =
      isMultiSchool && schoolName ? `${clsName} (${schoolName})` : clsName;
    const group = classGroups.get(key);
    if (group) {
      group.rows.push(r);
    } else {
      classGroups.set(key, { label, rows: [r] });
    }
  });

  Array.from(classGroups.values())
    .sort((a, b) => a.label.localeCompare(b.label, "id"))
    .forEach(({ label, rows: classResults }) => {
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
      const pass = scores.filter((s) => s >= kkmThreshold).length;
      const fail = count - pass;

      analisisKelasData.push([
        label,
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

  // Download with sanitized filename
  const sanitizeFilePart = (raw: string, fallback: string) =>
    Array.from(String(raw || ""))
      .map((ch) => (ch.charCodeAt(0) < 32 ? "_" : ch))
      .join("")
      .replace(/[<>:"/\\|?*]+/g, "_")
      .replace(/\s+/g, " ")
      .replace(/_+/g, "_")
      .trim()
      .replace(/^[._]+|[._]+$/g, "") || fallback;

  const safeSubject = sanitizeFilePart(exam.config.subject, "Ujian");
  const safeCode = sanitizeFilePart(exam.code, "ARSIP");
  XLSX.writeFile(wb, `Data_Mentah_${safeSubject}_${safeCode}.xlsx`);
};
