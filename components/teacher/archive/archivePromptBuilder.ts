import type { Question, Exam, Result } from "../../../types";
import {
  evaluateQuestionAnswerStatus,
  formatStudentAnswerSummary,
  isAnswerMatch,
  parseList,
} from "../examUtils";

export interface AnalysisTargetOption {
  key: string;
  label: string;
  isOverall: boolean;
  className?: string;
  schoolName?: string;
  studentCount: number;
}

export interface DuplicateStudentMergeInfo {
  name: string;
  className: string;
  schoolName: string;
  originalCount: number;
  keptScore: number;
  droppedScores: number[];
}

export interface ZeroScoreStudentInfo {
  name: string;
  className: string;
  isEmptySubmission: boolean;
  answeredCount: number;
}

/**
 * Pembersih Teks Murni: Menghapus tag HTML, mendekompresi stringified JSON array,
 * dan mendekode entitas HTML (&nbsp;, &amp;, dll) menjadi teks murni.
 */
export function stripHtmlToPlainText(raw: unknown): string {
  if (raw === null || raw === undefined) return "";

  let str = String(raw).trim();

  // Deteksi dan bongkar jika berbentuk stringified JSON array seperti '["<p>Teks</p>"]'
  if (str.startsWith("[") && str.endsWith("]")) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) {
        str = parsed
          .map((item) => stripHtmlToPlainText(item))
          .filter(Boolean)
          .join(", ");
      }
    } catch {
      str = str.replace(/^\[\s*"?|"?\s*\]$/g, "");
    }
  }

  // Konversi SVG/gambar menjadi penanda teks yang rapi agar XML SVG tidak bocor ke prompt
  str = str
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " [Diagram Visual 2D] ")
    .replace(/<img\b[^>]*>/gi, " [Gambar] ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<\/?(p|br|div|span|h[1-6]|li|ol|ul|table|tbody|thead|tr|td|th|strong|em|b|i|a|font|style|script|iframe)[^>]*>/gi, "");

  // Dekode entitas HTML
  str = str
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  // Hapus sisa kutipan luar & spasi berlebih
  return str.replace(/^["']|["']$/g, "").replace(/\n\s*\n/g, "\n").trim();
}

/**
 * Pembersih Laporan Analisis Balasan AI:
 * Menghapus sisa tag HTML, mendekompresi kurung array, dan menormalisasi baris baru.
 * Sangat aman terhadap simbol matematika kurang dari (< 60%).
 */
export function sanitizeAiReportContent(raw: string): string {
  if (!raw || typeof raw !== "string") return "";

  let text = raw;

  // Konversi pemisah baris HTML & hapus tag spesifik tanpa mengikis simbol matematika
  text = text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<\/?(p|br|div|span|h[1-6]|li|ol|ul|table|tbody|thead|tr|td|th|strong|em|b|i|a|font|style|script|iframe)[^>]*>/gi, "");

  // Dekode entitas HTML
  text = text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  // Hapus bungkus kurung siku stringified array seperti '["Perlu Bimbingan"]'
  text = text.replace(/\[\s*"([^"]+)"\s*\]/g, "$1");

  return text.replace(/\n{3,}/g, "\n\n").trim();
}

const normalizeIdentityToken = (val: unknown): string =>
  stripHtmlToPlainText(val).replace(/\s+/g, " ").trim().toLowerCase();

const getStudentRawName = (r: Result): string => {
  const s = r.student as unknown as Record<string, unknown> | undefined;
  return stripHtmlToPlainText(s?.fullName || s?.name || "").replace(/\s+/g, " ").trim();
};

const getStudentClassName = (r: Result): string => {
  const s = r.student as unknown as Record<string, unknown> | undefined;
  return String(s?.class || s?.className || "").replace(/\s+/g, " ").trim();
};

const getStudentSchoolName = (r: Result, exam: Exam): string => {
  const s = r.student as unknown as Record<string, unknown> | undefined;
  return String(s?.schoolName || exam.authorSchool || "Sekolah").replace(/\s+/g, " ").trim();
};

const countAnsweredQuestions = (r: Result, scorableQuestionIds?: Set<string>): number => {
  const answers = r.answers || {};
  let count = 0;
  for (const [key, val] of Object.entries(answers)) {
    if (key.startsWith("_")) continue;
    if (scorableQuestionIds && !scorableQuestionIds.has(key)) continue;
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      count++;
    }
  }
  return count;
};

const isValidStudentResult = (r: Result): boolean => {
  const cls = getStudentClassName(r);
  return cls !== "PREVIEW" && !r.isPlaceholder;
};

const matchesTargetFilter = (
  r: Result,
  exam: Exam,
  target: Pick<AnalysisTargetOption, "key" | "isOverall" | "className" | "schoolName">,
): boolean => {
  if (!isValidStudentResult(r)) return false;
  if (target.isOverall || target.key === "OVERALL") return true;

  let targetClass = target.className;
  let targetSchool = target.schoolName;
  const keyMatch = target.key.match(/^school_(.*)_class_(.*)$/);
  if (keyMatch) {
    if (!targetSchool) targetSchool = keyMatch[1];
    if (!targetClass) targetClass = keyMatch[2];
  }

  if (targetClass) {
    const rClass = getStudentClassName(r);
    if (rClass.toLowerCase() !== targetClass.trim().toLowerCase()) return false;

    if (targetSchool && targetSchool !== "ALL" && targetSchool !== "Sekolah") {
      const rSchool = getStudentSchoolName(r, exam);
      if (rSchool && rSchool.toLowerCase() !== targetSchool.trim().toLowerCase()) {
        return false;
      }
    }
    return true;
  }
  return true;
};

/**
 * Mengkonsolidasikan entri siswa ganda dalam kelas & sekolah yang sama
 * (termasuk perbedaan huruf besar/kecil atau spasi) dengan memilih entri bernilai tertinggi.
 */
export function deduplicateStudentResults(
  exam: Exam,
  records: Result[],
): {
  deduped: Result[];
  rawCount: number;
  duplicateMerges: DuplicateStudentMergeInfo[];
} {
  const validRecords = records.filter(isValidStudentResult);
  const groups = new Map<string, Result[]>();

  validRecords.forEach((r, idx) => {
    const nameKey = normalizeIdentityToken(getStudentRawName(r));
    const classKey = normalizeIdentityToken(getStudentClassName(r));
    const schoolKey = normalizeIdentityToken(getStudentSchoolName(r, exam));
    const fallbackId = String(r.student?.studentId || r.id || `row_${idx}`).trim().toLowerCase();
    const compositeKey = nameKey
      ? `${schoolKey}::${classKey}::${nameKey}`
      : `${schoolKey}::${classKey}::id::${fallbackId}`;

    const list = groups.get(compositeKey);
    if (list) {
      list.push(r);
    } else {
      groups.set(compositeKey, [r]);
    }
  });

  const deduped: Result[] = [];
  const duplicateMerges: DuplicateStudentMergeInfo[] = [];

  groups.forEach((entries) => {
    if (entries.length === 1) {
      deduped.push(entries[0]);
      return;
    }

    // Urutkan: nilai tertinggi, lalu jumlah benar, lalu jumlah soal terjawab, lalu timestamp terbaru
    const ranked = [...entries].sort((a, b) => {
      const scoreDiff = Math.round(Number(b.score) || 0) - Math.round(Number(a.score) || 0);
      if (scoreDiff !== 0) return scoreDiff;

      const correctDiff = (Number(b.correctAnswers) || 0) - (Number(a.correctAnswers) || 0);
      if (correctDiff !== 0) return correctDiff;

      const answeredDiff = countAnsweredQuestions(b) - countAnsweredQuestions(a);
      if (answeredDiff !== 0) return answeredDiff;

      return (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0);
    });

    const winner = ranked[0];
    deduped.push(winner);
    duplicateMerges.push({
      name: getStudentRawName(winner) || "Siswa",
      className: getStudentClassName(winner) || "-",
      schoolName: getStudentSchoolName(winner, exam) || "-",
      originalCount: entries.length,
      keptScore: Math.round(Number(winner.score) || 0),
      droppedScores: ranked.slice(1).map((d) => Math.round(Number(d.score) || 0)),
    });
  });

  return {
    deduped,
    rawCount: validRecords.length,
    duplicateMerges,
  };
}

/**
 * Menghitung jumlah peserta unik lintas target yang dipilih
 * agar mode batch ("Semua Target") tidak menghitung ganda peserta Umum + tiap kelas.
 */
export function getUniqueTargetStudentCount(
  exam: Exam,
  results: Result[],
  targetsToInclude: AnalysisTargetOption[],
): number {
  if (!results || results.length === 0 || !targetsToInclude || targetsToInclude.length === 0) {
    return 0;
  }

  const matched = results.filter((r) =>
    targetsToInclude.some((t) => matchesTargetFilter(r, exam, t)),
  );
  return deduplicateStudentResults(exam, matched).deduped.length;
}

const computeMedianScore = (scores: number[]): number => {
  if (scores.length === 0) return 0;
  const sorted = [...scores].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

/**
 * Merangkum kunci jawaban terverifikasi dalam bentuk teks bersih lengkap (huruf opsi + teks opsi).
 */
export function formatCorrectAnswerSummary(q: Question): string {
  if (q.questionType === "MULTIPLE_CHOICE") {
    if (q.useCustomWeights && q.options && q.optionWeights && q.optionWeights.length > 0) {
      const maxW = Math.max(...q.optionWeights);
      const bestIndices = q.options
        .map((_, idx) => ((q.optionWeights?.[idx] || 0) === maxW ? idx : -1))
        .filter((idx) => idx !== -1);
      if (bestIndices.length > 0) {
        return bestIndices
          .map((idx) => `${String.fromCharCode(65 + idx)}. ${stripHtmlToPlainText(q.options?.[idx])}`)
          .join(" / ");
      }
    }
    if (q.options && q.options.length > 0 && q.correctAnswer) {
      const idx = q.options.findIndex((opt) =>
        isAnswerMatch(q.correctAnswer, opt, "MULTIPLE_CHOICE", q.options),
      );
      if (idx !== -1) {
        const letter = String.fromCharCode(65 + idx);
        const optText = stripHtmlToPlainText(q.options[idx]);
        return optText ? `${letter}. ${optText}` : letter;
      }
    }
    return stripHtmlToPlainText(q.correctAnswer) || "[Belum Diset]";
  }

  if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
    const keyItems = parseList(q.correctAnswer || "", q.options);
    if (keyItems.length === 0) return "[Belum Diset]";
    return keyItems
      .map((item) => {
        if (q.options && q.options.length > 0) {
          const idx = q.options.findIndex((opt) =>
            isAnswerMatch(item, opt, "COMPLEX_MULTIPLE_CHOICE", q.options),
          );
          if (idx !== -1) {
            const letter = String.fromCharCode(65 + idx);
            const optText = stripHtmlToPlainText(q.options[idx]);
            return optText ? `${letter}. ${optText}` : letter;
          }
        }
        return stripHtmlToPlainText(item);
      })
      .filter(Boolean)
      .join(", ");
  }

  if (q.questionType === "TRUE_FALSE") {
    let rows = q.trueFalseRows;
    if ((!rows || rows.length === 0) && q.correctAnswer) {
      try {
        const parsed = JSON.parse(q.correctAnswer);
        if (Array.isArray(parsed)) rows = parsed;
      } catch {
        /* ignore */
      }
    }
    if (!rows || rows.length === 0) return "[Belum Diset]";
    const trueLabel = q.categoryLabels?.[0] || "Benar";
    const falseLabel = q.categoryLabels?.[1] || "Salah";
    return rows
      .map((r, i) => `P${i + 1}: ${r.answer ? trueLabel : falseLabel}`)
      .join(", ");
  }

  if (q.questionType === "MATCHING") {
    let pairs = q.matchingPairs;
    if ((!pairs || pairs.length === 0) && q.correctAnswer) {
      try {
        const parsed = JSON.parse(q.correctAnswer);
        if (Array.isArray(parsed)) pairs = parsed;
      } catch {
        /* ignore */
      }
    }
    if (!pairs || pairs.length === 0) return "[Belum Diset]";
    return pairs
      .map((p, i) => `P${i + 1}: ${stripHtmlToPlainText(p.left)} -> ${stripHtmlToPlainText(p.right)}`)
      .join("; ");
  }

  if (q.questionType === "FILL_IN_THE_BLANK" || q.questionType === "ESSAY") {
    return stripHtmlToPlainText(q.correctAnswer) || "[Dikoreksi Manual Guru]";
  }

  return stripHtmlToPlainText(q.correctAnswer) || "-";
}

const buildVisualStimulusNote = (q: Question): string => {
  const notes: string[] = [];
  if (q.imageUrl && q.imageUrl.trim() !== "") {
    notes.push("[Memuat Gambar Stimulus]");
  }
  if (q.chartData) {
    notes.push(`[Grafik ${q.chartData.type}${q.chartData.title ? `: ${stripHtmlToPlainText(q.chartData.title)}` : ""}]`);
  }
  if (q.scene3d) {
    const title = stripHtmlToPlainText(q.scene3d.title);
    const caption = stripHtmlToPlainText(q.scene3d.caption);
    notes.push(`[Visual 3D${title ? `: ${title}` : ""}${caption ? ` - ${caption}` : ""}]`);
  }
  if (q.audioUrl) notes.push("[Stimulus Audio]");
  if (q.videoUrl) notes.push("[Stimulus Video]");
  return notes.join(" ");
};

const formatComplexChoiceWithLetters = (q: Question, rawAns: unknown): string => {
  const items = parseList(String(rawAns || ""), q.options);
  if (items.length === 0) return formatStudentAnswerSummary(q, rawAns);
  return items
    .map((item) => {
      if (q.options && q.options.length > 0) {
        const idx = q.options.findIndex((opt) =>
          isAnswerMatch(item, opt, "COMPLEX_MULTIPLE_CHOICE", q.options),
        );
        if (idx !== -1) {
          const letter = String.fromCharCode(65 + idx);
          const optText = stripHtmlToPlainText(q.options[idx]);
          return optText ? `${letter}. ${optText}` : letter;
        }
      }
      return stripHtmlToPlainText(item);
    })
    .filter(Boolean)
    .join(", ");
};

const formatAnyStudentAnswerReadable = (q: Question, rawAns: unknown): string => {
  if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
    return formatComplexChoiceWithLetters(q, rawAns) || formatStudentAnswerSummary(q, rawAns);
  }
  return formatStudentAnswerSummary(q, rawAns) || stripHtmlToPlainText(rawAns);
};

export function extractTargetStats(
  exam: Exam,
  results: Result[],
  target: AnalysisTargetOption
) {
  const matchedRaw = results.filter((r) => matchesTargetFilter(r, exam, target));
  const {
    deduped: filtered,
    rawCount: rawStudentCount,
    duplicateMerges,
  } = deduplicateStudentResults(exam, matchedRaw);

  const totalStudents = filtered.length;
  const questions = exam.questions || [];
  const scorableQuestionIds = new Set(
    questions
      .filter((q) => q.questionType !== "INFO" && q.questionType !== "QUESTIONNAIRE")
      .map((q) => q.id),
  );

  const scores = filtered.map((r) => Math.round(Number(r.score) || 0));
  const avgScore = totalStudents > 0 ? String(Math.round(scores.reduce((a, b) => a + b, 0) / totalStudents) || 0) : "0";
  const medianScore = computeMedianScore(scores);
  const maxScore = totalStudents > 0 ? Math.round(Math.max(...scores)) : 0;
  const minScore = totalStudents > 0 ? Math.round(Math.min(...scores)) : 0;
  const passCount = scores.filter((s) => s >= 70).length;
  const passRate = totalStudents > 0 ? Math.round((passCount / totalStudents) * 100) : 0;

  const tierPerluBimbingan: string[] = [];
  const tierDasar: string[] = [];
  const tierCakap: string[] = [];
  const tierMahir: string[] = [];
  const zeroScoreStudents: ZeroScoreStudentInfo[] = [];

  filtered.forEach((r) => {
    const s = Math.round(Number(r.score) || 0);
    const name = getStudentRawName(r) || "Siswa";
    if (s === 0) {
      const answeredCount = countAnsweredQuestions(r, scorableQuestionIds);
      zeroScoreStudents.push({
        name,
        className: getStudentClassName(r) || "-",
        isEmptySubmission: answeredCount === 0,
        answeredCount,
      });
    }
    if (s < 55) tierPerluBimbingan.push(name);
    else if (s < 70) tierDasar.push(name);
    else if (s < 85) tierCakap.push(name);
    else tierMahir.push(name);
  });

  const itemStats = questions
    .filter((q) => q.questionType !== "INFO")
    .map((q, idx) => {
      if (q.questionType === "QUESTIONNAIRE") return null;

      let correctCount = 0;
      let emptyCount = 0;
      const wrongDist: Record<string, number> = {};
      const allDist: Record<string, number> = {};

      filtered.forEach((r) => {
        const status = evaluateQuestionAnswerStatus(q, r.answers || {});
        const studentAns = r.answers?.[q.id];
        if (status === "CORRECT") {
          correctCount++;
          const formatted = formatAnyStudentAnswerReadable(q, studentAns);
          if (formatted) {
            allDist[formatted] = (allDist[formatted] || 0) + 1;
          }
        } else if (status === "EMPTY") {
          emptyCount++;
        } else if (status === "WRONG") {
          if (
            studentAns !== undefined &&
            studentAns !== null &&
            String(studentAns).trim() !== ""
          ) {
            const formattedWrong = formatAnyStudentAnswerReadable(q, studentAns);
            if (formattedWrong) {
              wrongDist[formattedWrong] = (wrongDist[formattedWrong] || 0) + 1;
              allDist[formattedWrong] = (allDist[formattedWrong] || 0) + 1;
            }
          }
        }
      });

      const accuracy =
        totalStudents > 0 ? Math.round((correctCount / totalStudents) * 100) : 0;
      const sortedWrong = Object.entries(wrongDist).sort((a, b) => b[1] - a[1]);
      const topWrong = sortedWrong[0];

      const baseText = stripHtmlToPlainText(q.questionText);
      const visualNote = buildVisualStimulusNote(q);

      return {
        num: idx + 1,
        id: q.id,
        text: `${baseText}${visualNote ? ` ${visualNote}` : ""}`.trim(),
        type: q.questionType,
        level: stripHtmlToPlainText(q.level) || "Standar",
        category: stripHtmlToPlainText(q.category) || "Umum",
        accuracy,
        correctCount,
        emptyCount,
        correctKeySummary: formatCorrectAnswerSummary(q),
        topWrongVal: topWrong ? topWrong[0] : null,
        topWrongBreakdown: sortedWrong.slice(0, 3).map(([ans, count]) => ({
          ans,
          count,
          pct: totalStudents > 0 ? Math.round((count / totalStudents) * 100) : 0,
        })),
        allDist,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const criticalItems = itemStats.filter((item) => item.accuracy < 60);

  return {
    key: target.key,
    label: target.label,
    totalStudents,
    rawStudentCount,
    duplicateMerges,
    avgScore,
    medianScore,
    maxScore,
    minScore,
    passCount,
    passRate,
    zeroScoreStudents,
    tierPerluBimbingan,
    tierDasar,
    tierCakap,
    tierMahir,
    itemStats,
    criticalItems,
  };
}

/**
 * Menyusun data referensi naskah soal utuh (teks penuh, seluruh opsi/pernyataan/pasangan,
 * kunci jawaban, pembahasan, serta sebaran jawaban global lintas peserta unik).
 */
export function buildQuestionReferenceSection(
  exam: Exam,
  uniqueStudents: Result[],
): string {
  const questions = (exam.questions || []).filter((q) => q.questionType !== "INFO");
  const totalStudents = uniqueStudents.length;

  const blocks = questions
    .map((q, idx) => {
      if (q.questionType === "QUESTIONNAIRE") return null;

      const num = idx + 1;
      const category = stripHtmlToPlainText(q.category) || "Umum";
      const level = stripHtmlToPlainText(q.level) || "Standar";
      const kisiKisi = stripHtmlToPlainText(q.kisiKisi);
      const weight = q.scoreWeight || 1;
      const visualNote = buildVisualStimulusNote(q);
      const fullStem = stripHtmlToPlainText(q.questionText) || "-";

      const lines: string[] = [];
      lines.push(
        `### Soal #${num} [${q.questionType} | Topik: ${category} | Level: ${level} | Bobot: ${weight}${kisiKisi ? ` | Kisi-Kisi: ${kisiKisi}` : ""}]`,
      );
      lines.push(`Teks Soal: ${fullStem}${visualNote ? ` ${visualNote}` : ""}`);

      if (
        (q.questionType === "MULTIPLE_CHOICE" || q.questionType === "COMPLEX_MULTIPLE_CHOICE") &&
        q.options &&
        q.options.length > 0
      ) {
        lines.push("Opsi Jawaban:");
        q.options.forEach((opt, oIdx) => {
          const letter = String.fromCharCode(65 + oIdx);
          const optText = stripHtmlToPlainText(opt) || (q.optionImages?.[oIdx] ? "[Gambar Opsi]" : "-");
          const imgTag = q.optionImages?.[oIdx] && optText !== "[Gambar Opsi]" ? " [Gambar Opsi]" : "";
          const weightTag =
            q.useCustomWeights && q.optionWeights && q.optionWeights[oIdx] !== undefined
              ? ` [Bobot Opsi: ${q.optionWeights[oIdx]}]`
              : "";
          lines.push(`  ${letter}. ${optText}${imgTag}${weightTag}`);
        });
      } else if (q.questionType === "TRUE_FALSE" && q.trueFalseRows && q.trueFalseRows.length > 0) {
        const trueLabel = q.categoryLabels?.[0] || "Benar";
        const falseLabel = q.categoryLabels?.[1] || "Salah";
        lines.push(`Daftar Pernyataan (Pilihan: ${trueLabel} / ${falseLabel}):`);
        q.trueFalseRows.forEach((row, rIdx) => {
          lines.push(
            `  P${rIdx + 1}. ${stripHtmlToPlainText(row.text) || "-"} -> Kunci: ${row.answer ? trueLabel : falseLabel}`,
          );
        });
      } else if (q.questionType === "MATCHING" && q.matchingPairs && q.matchingPairs.length > 0) {
        lines.push("Daftar Pasangan:");
        q.matchingPairs.forEach((pair, pIdx) => {
          lines.push(
            `  P${pIdx + 1}. ${stripHtmlToPlainText(pair.left) || "-"} -> ${stripHtmlToPlainText(pair.right) || "-"}`,
          );
        });
      }

      lines.push(`Kunci Jawaban Terverifikasi: ${formatCorrectAnswerSummary(q)}`);

      const explanation = stripHtmlToPlainText(q.explanation || q.solutionSteps);
      if (explanation) {
        lines.push(`Pembahasan Guru: ${explanation}`);
      }

      // Sebaran jawaban global lintas peserta unik
      let correctCount = 0;
      let emptyCount = 0;
      const answerDist: Record<string, number> = {};
      uniqueStudents.forEach((r) => {
        const status = evaluateQuestionAnswerStatus(q, r.answers || {});
        if (status === "CORRECT") correctCount++;
        else if (status === "EMPTY") emptyCount++;

        const rawAns = r.answers?.[q.id];
        if (rawAns !== undefined && rawAns !== null && String(rawAns).trim() !== "") {
          const readable = formatAnyStudentAnswerReadable(q, rawAns);
          if (readable) {
            answerDist[readable] = (answerDist[readable] || 0) + 1;
          }
        }
      });

      const globalAcc = totalStudents > 0 ? Math.round((correctCount / totalStudents) * 100) : 0;
      lines.push(
        `Akurasi Global (${totalStudents} Siswa Unik): ${globalAcc}% Benar (${correctCount} Benar, ${emptyCount} Kosong)${
          globalAcc < 35 ? " [PERHATIAN AUDIT KUNCI: Akurasi < 35%]" : ""
        }`,
      );

      if (q.questionType === "MULTIPLE_CHOICE" && q.options && q.options.length > 0) {
        const optionStats = q.options.map((opt, oIdx) => {
          const letter = String.fromCharCode(65 + oIdx);
          const count = uniqueStudents.reduce((acc, r) => {
            const rawAns = r.answers?.[q.id];
            return isAnswerMatch(rawAns, opt, "MULTIPLE_CHOICE", q.options) ? acc + 1 : acc;
          }, 0);
          const pct = totalStudents > 0 ? Math.round((count / totalStudents) * 100) : 0;
          const isKeyOpt = evaluateQuestionAnswerStatus(q, { [q.id]: opt }) === "CORRECT";
          return `${letter}: ${count} siswa (${pct}%)${isKeyOpt ? " [KUNCI]" : ""}`;
        });
        if (emptyCount > 0) {
          const emptyPct = totalStudents > 0 ? Math.round((emptyCount / totalStudents) * 100) : 0;
          optionStats.push(`Kosong: ${emptyCount} (${emptyPct}%)`);
        }
        lines.push(`Sebaran Jawaban Global: ${optionStats.join(" | ")}`);
      } else if (q.questionType === "COMPLEX_MULTIPLE_CHOICE" && q.options && q.options.length > 0) {
        const optFreq = q.options.map((opt, oIdx) => {
          const letter = String.fromCharCode(65 + oIdx);
          const count = uniqueStudents.reduce((acc, r) => {
            const rawAns = r.answers?.[q.id];
            if (!rawAns) return acc;
            const picked = parseList(String(rawAns), q.options);
            return picked.some((p) => isAnswerMatch(p, opt, "COMPLEX_MULTIPLE_CHOICE", q.options))
              ? acc + 1
              : acc;
          }, 0);
          const pct = totalStudents > 0 ? Math.round((count / totalStudents) * 100) : 0;
          const isKeyOpt = parseList(q.correctAnswer || "", q.options).some((k) =>
            isAnswerMatch(k, opt, "COMPLEX_MULTIPLE_CHOICE", q.options),
          );
          return `${letter}: dipilih ${count} siswa (${pct}%)${isKeyOpt ? " [KUNCI]" : ""}`;
        });
        lines.push(`Frekuensi Pemilih Tiap Opsi: ${optFreq.join(" | ")}`);

        const topCombos = Object.entries(answerDist)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 6)
          .map(([ans, cnt]) => {
            const pct = totalStudents > 0 ? Math.round((cnt / totalStudents) * 100) : 0;
            return `"${ans}" (${cnt} siswa / ${pct}%)`;
          });
        if (topCombos.length > 0) {
          lines.push(`Kombinasi Jawaban Siswa Teratas: ${topCombos.join("; ")}`);
        }
      } else {
        const topDist = Object.entries(answerDist)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([ans, cnt]) => {
            const pct = totalStudents > 0 ? Math.round((cnt / totalStudents) * 100) : 0;
            return `"${ans}" (${cnt} siswa / ${pct}%)`;
          });
        if (topDist.length > 0) {
          lines.push(`Sebaran Jawaban Siswa Teratas: ${topDist.join("; ")}`);
        }
      }

      return lines.join("\n");
    })
    .filter((b): b is string => b !== null);

  return blocks.join("\n\n");
}

export const AI_ANALYSIS_BATCH_SIZE = 4;

/**
 * Membagi daftar target analisis ke beberapa batch kecil (maksimal 4 target per batch)
 * agar balasan AI luar tidak melebihi batas panjang output atau berhenti di target pertama.
 */
export function chunkAnalysisTargets(
  targets: AnalysisTargetOption[],
  batchSize: number = AI_ANALYSIS_BATCH_SIZE,
): AnalysisTargetOption[][] {
  if (!targets || targets.length === 0) return [];
  const safeSize = Math.max(1, batchSize);
  const batches: AnalysisTargetOption[][] = [];
  for (let i = 0; i < targets.length; i += safeSize) {
    batches.push(targets.slice(i, i + safeSize));
  }
  return batches;
}

/**
 * Menyusun prompt lanjutan ringkas untuk batch berikutnya (tanpa perlu unggah ulang PDF)
 * sehingga pengguna dapat menempel prompt ini di sesi chat AI yang sama.
 */
export function buildBatchContinuationPrompt(
  nextBatchTargets: AnalysisTargetOption[],
  batchNumber: number,
  totalBatches: number,
  subject?: string,
): string {
  const cleanSubject = stripHtmlToPlainText(subject) || "Ujian Ini";
  const targetListLines = nextBatchTargets
    .map((t, idx) => `${idx + 1}. "${t.key}" (${t.label} - ${t.studentCount} Siswa)`)
    .join("\n");

  const jsonTemplateExample = `\`\`\`json
{
${nextBatchTargets
  .map(
    (t) =>
      `  "${t.key}": "# LAPORAN ANALISIS ${t.label.toUpperCase()}\\n\\n## 1. RINGKASAN EKSEKUTIF\\n..."`,
  )
  .join(",\n")}
}
\`\`\``;

  return `
Lanjutkan analisis ${cleanSubject} berdasarkan dokumen PDF yang sudah diunggah pada chat ini untuk **BATCH ${batchNumber} dari ${totalBatches}**.

KERJAKAN SELURUH ${nextBatchTargets.length} TARGET BERIKUT DALAM SATU BLOK JSON INI (JANGAN berhenti di 1 target atau menyingkat kelas):
${targetListLines}

ATURAN WAJIB BATCH ${batchNumber}:
1. Gunakan data statistik, daftar 4-tier siswa, log data ganda, penanda nilai 0, serta Bank Naskah Soal Lengkap pada PDF untuk setiap target di atas.
2. Setiap target wajib memuat 5 bagian lengkap (1. Ringkasan Eksekutif Mean vs Median & catatan nilai 0/ganda; 2. Bedah Mikro Butir Soal Kritis < 60% & audit kunci < 35%; 3. Tabel Matriks Intervensi Berjenjang 5 kolom dengan isolasi siswa kelas terkait saja; 4. 3 Rekomendasi Manajemen Kelas; 5. Bank Soal Remedial & Pengayaan HOTS siap pakai).
3. Gunakan MARKDOWN murni tanpa tag HTML (<p>, <br>, dll.).
4. KEAMANAN PARSING JSON: Gunakan \\n untuk baris baru, hindari tanda kutip ganda (") di dalam isi kalimat Markdown (pakai tanda kutip tunggal '...' atau escape \\"), dan pastikan JSON valid hingga tanda '}' penutup.

Hasilkan HANYA SATU BLOK KODE JSON VALID persis dengan kunci berikut:
${jsonTemplateExample}
`.trim();
}

/**
 * Merumuskan prompt analisis pedagogis terstruktur (format JSON) dari data hasil ujian
 * untuk diproses oleh AI luar (ChatGPT, Claude, Gemini, DeepSeek, dll.)
 */
export function buildArchiveAnalysisPrompt(
  exam: Exam,
  results: Result[],
  targetsToInclude: AnalysisTargetOption[]
): string {
  const isBatch = targetsToInclude.length > 1;
  const batches = chunkAnalysisTargets(targetsToInclude, AI_ANALYSIS_BATCH_SIZE);
  const isMultiTurnBatch = batches.length > 1;
  const firstBatchTargets = isMultiTurnBatch ? batches[0] : targetsToInclude;

  const cleanSubject = stripHtmlToPlainText(exam.config.subject) || "Umum";
  const cleanJenjang = stripHtmlToPlainText(exam.config.jenjang || exam.config.classLevel) || "Kurikulum Merdeka";
  const cleanExamType = stripHtmlToPlainText(exam.config.examType) || "Ujian Standar";

  // Kumpulkan himpunan peserta unik lintas seluruh target yang dipilih (tanpa double-counting)
  const scopedRawResults = results.filter((r) =>
    targetsToInclude.some((t) => matchesTargetFilter(r, exam, t)),
  );
  const {
    deduped: uniqueScopedStudents,
    rawCount: totalRawEntries,
    duplicateMerges: globalDuplicateMerges,
  } = deduplicateStudentResults(exam, scopedRawResults);

  const questionReferenceText = buildQuestionReferenceSection(exam, uniqueScopedStudents);

  const buildSingleTargetBlock = (target: AnalysisTargetOption): string => {
    const stats = extractTargetStats(exam, results, target);
    const zeroMap = new Map<string, ZeroScoreStudentInfo>();
    stats.zeroScoreStudents.forEach((z) => {
      zeroMap.set(normalizeIdentityToken(z.name), z);
    });

    const formatRosterWithZeroNotes = (names: string[]): string => {
      if (names.length === 0) return "Tidak ada";
      return names
        .map((n) => {
          const zeroInfo = zeroMap.get(normalizeIdentityToken(n));
          if (!zeroInfo) return n;
          return zeroInfo.isEmptySubmission
            ? `${n} (Nilai 0 - Lembar Kosong)`
            : `${n} (Nilai 0 - Jawaban Salah Semua)`;
        })
        .join(", ");
    };

    const duplicateLogText =
      stats.duplicateMerges.length > 0
        ? `Ditemukan ${stats.duplicateMerges.length} nama siswa ganda (${stats.rawStudentCount} entri mentah -> ${stats.totalStudents} siswa unik). Telah disatukan otomatis ke nilai tertinggi: ${stats.duplicateMerges
            .map(
              (m) =>
                `${m.name} [${m.className}: ${m.originalCount} entri (${[m.keptScore, ...m.droppedScores].join(", ")}) -> dipakai ${m.keptScore}]`,
            )
            .join("; ")}.`
        : "Tidak ada data siswa ganda dalam target ini.";

    const zeroSummaryText =
      stats.zeroScoreStudents.length > 0
        ? (() => {
            const emptyZeros = stats.zeroScoreStudents.filter((z) => z.isEmptySubmission).length;
            const wrongZeros = stats.zeroScoreStudents.length - emptyZeros;
            return `Terdapat ${stats.zeroScoreStudents.length} dari ${stats.totalStudents} siswa bernilai 0 (${emptyZeros} tidak mengisi jawaban sama sekali, ${wrongZeros} menjawab tetapi salah semua). Gunakan Median (${stats.medianScore}) sebagai pembanding utama agar rata-rata (${stats.avgScore}) tidak bias.`;
          })()
        : "Tidak ada siswa bernilai 0.";

    const allItemAccuracySummary = stats.itemStats
      .map((item) => `#${item.num}: ${item.accuracy}%${item.accuracy < 60 ? "*" : ""}`)
      .join(", ");

    return `
--------------------------------------------------
TARGET KEY: "${stats.key}" [${stats.label}]
--------------------------------------------------
- Jumlah Peserta Unik: ${stats.totalStudents} Siswa${stats.rawStudentCount !== stats.totalStudents ? ` (dari ${stats.rawStudentCount} entri mentah sebelum konsolidasi duplikat)` : ""}
- Nilai Rata-Rata (Mean): ${stats.avgScore} / 100 | Median (Nilai Tengah): ${stats.medianScore} / 100
- Nilai Tertinggi: ${stats.maxScore} | Nilai Terendah: ${stats.minScore}
- Tingkat Ketuntasan (>= 70): ${stats.passRate}% (${stats.passCount} dari ${stats.totalStudents} siswa)
- Log Data Ganda: ${duplicateLogText}
- Penanda Nilai 0 & Bias Rata-Rata: ${zeroSummaryText}
- Ringkasan Akurasi Seluruh Butir Target (* = Kritis < 60%): ${allItemAccuracySummary || "-"}

PEMETAAN TIER KOMPETENSI SISWA TARGET INI:
1. Perlu Bimbingan (Rentang 0 - 54) [${stats.tierPerluBimbingan.length} Siswa]: ${formatRosterWithZeroNotes(stats.tierPerluBimbingan)}
2. Dasar (Rentang 55 - 69) [${stats.tierDasar.length} Siswa]: ${formatRosterWithZeroNotes(stats.tierDasar)}
3. Cakap (Rentang 70 - 84) [${stats.tierCakap.length} Siswa]: ${formatRosterWithZeroNotes(stats.tierCakap)}
4. Mahir (Rentang 85 - 100) [${stats.tierMahir.length} Siswa]: ${formatRosterWithZeroNotes(stats.tierMahir)}

PERINGATAN KETAT ISOLASI ROSTER:
HANYA masukkan nama-nama siswa di atas pada laporan untuk target "${stats.key}". DILARANG KERAS menyalin atau mencampur nama siswa dari kelas atau target lain!

BUTIR SOAL KRITIS (< 60% AKURASI BENAR):
${
  stats.criticalItems.length > 0
    ? stats.criticalItems
        .map((item) => {
          const wrongStr =
            item.topWrongBreakdown.length > 0
              ? item.topWrongBreakdown
                  .map((w) => `"${w.ans}" (${w.count} siswa / ${w.pct}%)`)
                  .join("; ")
              : "Tersebar / kosong";
          const auditFlag =
            item.accuracy < 35
              ? " [AUDIT KUNCI DIPERLUKAN: Akurasi < 35%]"
              : "";
          return `- Soal #${item.num} [Tipe: ${item.type} | Topik: ${item.category} | Level: ${item.level}]: Akurasi ${item.accuracy}% Benar (${item.correctCount}/${stats.totalStudents} siswa, ${item.emptyCount} kosong).${auditFlag} Kunci: "${item.correctKeySummary}". Jawaban salah terpopuler: ${wrongStr}`;
        })
        .join("\n")
    : "Seluruh butir soal memiliki tingkat kebenaran >= 60%."
}
`;
  };

  const targetSectionContent = isMultiTurnBatch
    ? batches
        .map((batchTargets, bIdx) => {
          const batchNum = bIdx + 1;
          const headerNote =
            batchNum === 1
              ? `BATCH ${batchNum} DARI ${batches.length} (${batchTargets.length} TARGET - KERJAKAN LENGKAP PADA BALASAN PERTAMA)`
              : `BATCH ${batchNum} DARI ${batches.length} (${batchTargets.length} TARGET - KERJAKAN SAAT DIMINTA PADA PROMPT LANJUTAN)`;
          return `=== ${headerNote} ===\n${batchTargets.map(buildSingleTargetBlock).join("\n")}`;
        })
        .join("\n\n")
    : targetsToInclude.map(buildSingleTargetBlock).join("\n");

  const jsonTemplateExample =
    firstBatchTargets.length > 1 || isBatch
      ? `\`\`\`json
{
${firstBatchTargets.map((t) => `  "${t.key}": "# LAPORAN ANALISIS ${t.label.toUpperCase()}\\n\\n## 1. RINGKASAN EKSEKUTIF\\n..."`).join(",\n")}
}
\`\`\``
      : `\`\`\`json
{
  "${firstBatchTargets[0]?.key || "OVERALL"}": "# LAPORAN ANALISIS ${firstBatchTargets[0]?.label.toUpperCase() || "UMUM"}\\n\\n## 1. RINGKASAN EKSEKUTIF\\n..."
}
\`\`\``;

  const batchWorkflowSection = isMultiTurnBatch
    ? `
==================================================
MEKANISME PENGERJAAN BERTAHAP (${batches.length} BATCH) - WAJIB DIIKUTI!
==================================================
Dokumen ini berisi ${targetsToInclude.length} target yang terbagi menjadi ${batches.length} batch (maksimal ${AI_ANALYSIS_BATCH_SIZE} target per batch) agar balasan tidak terpotong batas panjang output.
1. PADA BALASAN PERTAMA INI, WAJIB hasilkan JSON VALID yang berisi SELURUH ${firstBatchTargets.length} target pada **BATCH 1**:
${firstBatchTargets.map((t, i) => `   - ${i + 1}. "${t.key}" (${t.label})`).join("\n")}
2. DILARANG KERAS berhenti hanya setelah target pertama ("OVERALL") atau menyingkat kelas di Batch 1! Pastikan seluruh ${firstBatchTargets.length} kunci Batch 1 tertulis lengkap di dalam 1 blok JSON ini.
3. JANGAN mencoba memaksakan seluruh ${targetsToInclude.length} target sekaligus dalam balasan pertama ini. Setelah Anda menyelesaikan Batch 1, pengguna akan mengirim prompt lanjutan singkat di sesi chat yang sama untuk Batch 2 hingga Batch ${batches.length}.
`
    : "";

  const globalAuditNote =
    globalDuplicateMerges.length > 0
      ? `Catatan Audit Global: Dari ${totalRawEntries} entri mentah ditemukan ${globalDuplicateMerges.length} nama siswa ganda yang telah disatukan otomatis ke nilai tertinggi menjadi ${uniqueScopedStudents.length} peserta unik.`
      : `Total peserta unik terverifikasi: ${uniqueScopedStudents.length} siswa (tidak ditemukan entri ganda).`;

  const keysRequiredNow = firstBatchTargets.map((t) => `"${t.key}"`).join(", ");

  return `
Anda adalah seorang Pakar Evaluasi Pendidikan & Konsultan Diagnostik Pembelajaran Kurikulum Merdeka.
Tugas Anda adalah menganalisis data hasil ujian siswa berikut dan menghasilkan Laporan Analisis Diagnostik & Rekomendasi Terapi Pedagogis dalam FORMAT JSON MUTLAK.

==================================================
INFORMASI UJIAN & KUALITAS DATA
==================================================
- Mata Pelajaran: ${cleanSubject}
- Jenjang / Kurikulum: ${cleanJenjang} / ${cleanExamType}
- Jumlah Soal Aktif: ${(exam.questions || []).filter((q) => q.questionType !== "INFO" && q.questionType !== "QUESTIONNAIRE").length} Butir Soal
- Jumlah Peserta Unik (Tanpa Penghitungan Ganda): ${uniqueScopedStudents.length} Siswa
- Status Konsolidasi Data: ${globalAuditNote}
- Cakupan Analisis Total (${targetsToInclude.length} Target): ${targetsToInclude.map((t) => t.label).join(", ")}
${batchWorkflowSection}
==================================================
ATURAN PENANGANAN ANOMALI DATA (WAJIB DIPATUHI AI)
==================================================
1. DATA SISWA GANDA: Sistem telah menggabungkan otomatis entri siswa ganda dalam kelas yang sama (termasuk beda huruf besar/kecil) ke NILAI TERTINGGI sesuai "Log Data Ganda". Jika Anda masih menemukan kemiripan nama atau indikasi duplikasi tersisa, JANGAN menghentikan proses atau menghasilkan error—tetapkan aturan konsolidasi yang sama (ambil nilai tertinggi/gabungkan ke satu entri pada matriks intervensi) lalu catat ringkas temuan tersebut di Bagian 1 (Ringkasan Eksekutif).
2. PESERTA BERNILAI 0: Bila pada suatu kelas terdapat siswa berstatus "Nilai 0 - Lembar Kosong" atau "Nilai 0 - Jawaban Salah Semua", gunakan MEDIAN sebagai pembanding utama terhadap Mean pada Bagian 1, dan bedakan tindak lanjut antara siswa yang tidak mengerjakan vs siswa yang keliru konsep.
3. VERIFIKASI NASKAH & AUDIT KUNCI (< 35%): Gunakan bagian BANK NASKAH SOAL LENGKAP di bawah ini sebagai rujukan utama teks soal utuh, opsi lengkap, kunci jawaban, dan sebaran pilihan siswa. Jika soal berakurasi < 35% menunjukkan pola pengecoh dominan yang secara keilmuan tampak benar atau ambigu, cantumkan catatan audit kunci secara objektif berdasarkan teks soal & opsi yang tersedia.
4. DIFERENSIASI ANTAR-KELAS: Pada mode banyak kelas, sesuaikan penekanan Bedah Mikro (Bagian 2) dan Soal Remedial/Pengayaan (Bagian 5) terhadap profil butir kritis spesifik masing-masing kelas.

==================================================
BANK NASKAH SOAL, OPSI LENGKAP, KUNCI JAWABAN & SEBARAN GLOBAL
==================================================
${questionReferenceText || "Tidak ada butir soal ber-skor yang tersedia."}

==================================================
DATA STATISTIK PER TARGET ANALISIS
==================================================
${targetSectionContent}

==================================================
STRUKTUR ISI LAPORAN UNTUK SETIAP TARGET
==================================================
Laporan Markdown pada nilai JSON setiap target harus memuat 5 bagian utama:
1. RINGKASAN EKSEKUTIF KINERJA BELAJAR (Ulasan capaian Mean vs Median, tingkat ketuntasan, catatan peserta nilai 0, serta catatan konsolidasi data ganda jika ada).
2. BEDAH MIKRO BUTIR SOAL KRITIS & TERAPI PENUNTASAN KONSEP (Analisis soal <60% benar merujuk pada teks utuh soal, opsi, kunci, & sebaran jawaban siswa di Bank Naskah Soal; audit kunci bila <35% tampak janggal; & terapi pedagogis konkret di kelas).
3. MATRIKS INTERVENSI BERJENJANG (Tabel Markdown 5 Kolom: | Jenjang Kompetensi | Daftar Siswa Terkait | Diagnosis Akar Hambatan | Aksi Pedagogis Guru | Target Capaian |).
4. REKOMENDASI MANAJEMEN KELAS & PEMBELAJARAN TERDIFERENSIASI (3 strategi konkret).
5. BANK SOAL REMEDIAL & PENGAYAAN HOTS SIAP PAKAI (3-4 soal remedial & 3-4 soal pengayaan HOTS sesuai kelemahan spesifik target + kunci & pembahasan).

==================================================
INSTRUKSI FORMATTING KETAT (CRITICAL RULES)
==================================================
1. DILARANG KERAS MENYERTAKAN TAG HTML (seperti <p>, <br>, <span>, <div>) ATAU SINTAKS KURUNG SIKU ARRAY (seperti ["..."]).
2. Seluruh teks laporan di dalam string JSON harus MURNI menggunakan sintaks MARKDOWN standar.
3. ISOLASI SISWA PER KELAS: Pada Bagian 3 (MATRIKS INTERVENSI BERJENJANG), kolom "Daftar Siswa Terkait" untuk setiap target kelas HANYA BOLEH memuat nama-nama siswa yang terdaftar dalam tier kompetensi target tersebut. DILARANG KERAS mencampur nama siswa antar-kelas!
4. KEAMANAN PARSING JSON: Di dalam teks laporan Markdown, hindari menuliskan tanda kutip ganda (") mentah yang tidak di-escape—gunakan kutip tunggal ('...') atau cetak miring (*...*), atau wajib escape menjadi \\". Selalu gunakan \\n untuk baris baru dan JANGAN memutus JSON sebelum tanda '}' penutup.
5. Hasilkan HANYA SATU BLOK KODE JSON VALID berformat persis seperti berikut:

${jsonTemplateExample}

PENTING:
- Pastikan seluruh kunci target ${isMultiTurnBatch ? "BATCH 1" : "terpilih"} berikut ADA LENGKAP di JSON balasan ini: ${keysRequiredNow}.
${firstBatchTargets.length > 1 ? `- DILARANG berhenti setelah 1 target saja—sertakan seluruh ${firstBatchTargets.length} kunci di atas dalam 1 JSON valid!` : "- Sertakan isi laporan lengkap berformat MARKDOWN yang rapi."}
- Gunakan \\n untuk baris baru dalam string JSON dan pastikan JSON valid agar aplikasi dapat langsung memformatnya otomatis.
`.trim();
}

const stripZeroScoreNote = (rawName: string): string =>
  rawName
    .replace(/\s*\(Nilai\s*0[^)]*\)/gi, "")
    .replace(/\s*\[Nilai\s*0[^\]]*\]/gi, "")
    .trim();

/**
 * Memverifikasi dan membersihkan tabel Matriks Intervensi pada laporan kelas
 * agar nama siswa yang tercantum benar-benar berasal dari kelas terkait (mencegah kebocoran siswa luar kelas).
 */
export function cleanAlienStudentsFromClassReport(
  reportMarkdown: string,
  allowedStudents: string[]
): string {
  if (!reportMarkdown || !allowedStudents || allowedStudents.length === 0) return reportMarkdown;

  const allowedSet = new Set(allowedStudents.map((n) => stripZeroScoreNote(n).trim().toLowerCase()));

  const lines = reportMarkdown.split("\n");
  const cleanedLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (
      trimmed.startsWith("|") &&
      (trimmed.includes("Perlu Bimbingan") ||
        trimmed.includes("Dasar") ||
        trimmed.includes("Cakap") ||
        trimmed.includes("Mahir"))
    ) {
      const columns = line.split("|");
      // Column 0 is empty (before first |), Column 1 is Jenjang, Column 2 is Daftar Siswa
      if (columns.length >= 4) {
        const studentCell = columns[2].trim();
        const names = studentCell
          .split(/[,;\n]/)
          .map((n) => n.replace(/^[-*•\d.]+\s*/, "").trim())
          .filter(Boolean);

        const validNames = names.filter((n) => {
          const lower = stripZeroScoreNote(n).toLowerCase();
          if (!lower) return false;
          return Array.from(allowedSet).some(
            (allowed) => allowed.includes(lower) || lower.includes(allowed)
          );
        });

        if (validNames.length > 0) {
          columns[2] = ` ${validNames.join(", ")} `;
          cleanedLines.push(columns.join("|"));
          continue;
        } else if (names.length > 0) {
          // If all names were alien, mark as Tidak ada
          columns[2] = ` - `;
          cleanedLines.push(columns.join("|"));
          continue;
        }
      }
    }

    cleanedLines.push(line);
  }

  return cleanedLines.join("\n");
}
