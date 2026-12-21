import type { ArchiveData, Exam, Result, Question } from "../../../types";
import { compressImage, calculateExamScore, evaluateQuestionAnswerStatus } from "../examUtils";
import { storageService } from "../../../services/storage";
import { getSafeAudioUrl, getSafeImageUrl, getSafeVideoUrl } from "../../../utils/mediaWhitelist";
import { hasScorableExamQuestions } from "../../../utils/questionValidation";

export type { ArchiveData };

export type ArchiveMetadata = {
  school?: string;
  subject?: string;
  classLevel?: string;
  examType?: string;
  targetClasses?: string[];
  date?: string | number;
  participantCount?: number;
  authorId?: string;
    hasAiAnalysis?: boolean;
};

export const checkAnswerStatus = (
  q: Question,
  studentAnswers: Record<string, string>,
): string => evaluateQuestionAnswerStatus(q, studentAnswers);

export const getCalculatedStats = (r: Result, exam: Exam) => {
  const duration = r.completionTime || 0;
  const answers = r.answers || {};
  const questions = Array.isArray(exam?.questions) ? exam.questions : [];

  const preserveStoredStats = () => {
    const storedCorrect = Math.max(0, Math.round(Number(r.correctAnswers ?? 0)) || 0);
    const storedTotal = Math.max(
      storedCorrect,
      Math.round(
        Number(
          r.totalQuestions ??
            exam?.config?.scorableQuestionCount ??
            exam?.config?.totalQuestionCount ??
            0,
        ),
      ) || 0,
    );
    return {
      correct: storedCorrect,
      wrong: Math.max(0, storedTotal - storedCorrect),
      empty: 0,
      score: Math.round(Number(r.score ?? 0)) || 0,
      duration,
    };
  };

  if (!hasScorableExamQuestions(questions)) {
    return preserveStoredStats();
  }

  const answerKeys = Object.keys(answers).filter((k) => k && !k.startsWith("_"));
  if (answerKeys.length > 0 && Number(r.score ?? 0) > 0) {
    const hasIdOverlap = questions.some((q) => answerKeys.includes(q.id));
    if (!hasIdOverlap) {
      return preserveStoredStats();
    }
  }

  const grading = calculateExamScore({ ...exam, questions }, answers);
  const correct = Math.round(Number(grading.correctAnswers ?? 0)) || 0;
  const empty = Math.round(Number(grading.unansweredQuestions ?? 0)) || 0;
  const wrong = Math.max(
    0,
    Math.round(
      Number(grading.wrongAnswers ?? (grading.totalQuestions - correct - empty)),
    ) || 0,
  );

  return {
    correct,
    wrong,
    empty,
    score: Math.round(Number(grading.score ?? 0)) || 0,
    duration,
  };
};

export const formatDuration = (seconds: number | undefined | null): string => {
  if (seconds === undefined || seconds === null) return "-";
  const num = Number(seconds);
  if (!Number.isFinite(num) || num < 0) return "-";
  const s = Math.round(num);
  return `${Math.floor(s / 60)}m ${s % 60}s`;
};

/**
 * Normalizes student NISN/ID for display and export.
 * Retains the original format of NISN/ID, but ensures that if the ID (or its trailing absent number)
 * is detected between 1 and 9 (single digit under 10), it is formatted with a leading zero (01 through 09).
 *
 * Example:
 * - "8CV2SB_SD_Negeri_2_Padangsambian_6A_2" -> "8CV2SB_SD_Negeri_2_Padangsambian_6A_02"
 * - "8CV2SB_SD_Negeri_2_Padangsambian_6A_01" -> "8CV2SB_SD_Negeri_2_Padangsambian_6A_01" (unchanged)
 * - "8CV2SB_SD_Negeri_2_Padangsambian_6A_10" -> "8CV2SB_SD_Negeri_2_Padangsambian_6A_10" (unchanged)
 * - "2" -> "02"
 */
export const formatStudentIdForExport = (
  studentId: string | undefined | null,
  fallbackAbsent?: string | number | null,
): string => {
  const raw =
    studentId ||
    (fallbackAbsent !== undefined &&
    fallbackAbsent !== null &&
    String(fallbackAbsent).trim() !== ""
      ? String(fallbackAbsent)
      : "");
  if (!raw) return "-";
  const idStr = String(raw).trim();
  if (!idStr) return "-";

  // Case 1: Pure single digit between 1 and 9 (e.g. "2" -> "02")
  if (/^[1-9]$/.test(idStr)) {
    return `0${idStr}`;
  }

  // Case 2: ID ending with delimiter (_, -, %, /, :, #, ., or space) followed by single digit 1-9
  // Example: "8CV2SB_SD_Negeri_2_Padangsambian_6A_2" -> "8CV2SB_SD_Negeri_2_Padangsambian_6A_02"
  if (/([_\-%/:#\s.])([1-9])$/.test(idStr)) {
    return idStr.replace(/([_\-%/:#\s.])([1-9])$/, "$10$2");
  }

  return idStr;
};

export const normalizeQuestion = (q: any): any => {
  if (!q) {
    return {
      id: String(Math.random()),
      questionText: "",
      questionType: "MULTIPLE_CHOICE",
    };
  }

  const questionText = q.questionText || q.question_text || "";

  const questionTypeRaw =
    q.questionType || q.question_type || "MULTIPLE_CHOICE";
  let questionType: any = String(questionTypeRaw).toUpperCase().trim();
  if (questionType === "MULTIPLE-CHOICE") questionType = "MULTIPLE_CHOICE";
  if (questionType === "COMPLEX-MULTIPLE-CHOICE")
    questionType = "COMPLEX_MULTIPLE_CHOICE";
  if (questionType === "TRUE-FALSE") questionType = "TRUE_FALSE";
  if (questionType === "FILL-IN-THE-BLANK") questionType = "FILL_IN_THE_BLANK";

  const correctAnswer = q.correctAnswer || q.correct_answer || "";
  const options = q.options || q.choices || [];
  const optionImages = q.optionImages || q.option_images || [];
  const optionCharts = q.optionCharts || q.option_charts || [];
  const imageUrl = getSafeImageUrl(q.imageUrl || q.image_url) || "";
  const audioUrl = getSafeAudioUrl(q.audioUrl || q.audio_url) || "";

  const category = q.category || "";
  const level = q.level || "";
  const scoreWeight =
    typeof q.scoreWeight === "number"
      ? q.scoreWeight
      : typeof q.score_weight === "number"
        ? q.score_weight
        : 1;
  const kisiKisi = q.kisiKisi || q.kisi_kisi || "";
  const explanation =
    q.explanation ||
    q.solution ||
    q.pembahasan ||
    q.solutionSteps ||
    q.solution_steps ||
    "";

  let matchingPairs = q.matchingPairs || q.matching_pairs || [];
  if ((!matchingPairs || matchingPairs.length === 0) && questionType === "MATCHING" && correctAnswer) {
    try {
      const parsed = typeof correctAnswer === "string" ? JSON.parse(correctAnswer) : correctAnswer;
      if (Array.isArray(parsed)) {
        matchingPairs = parsed;
      }
    } catch {
      /* ignore */
    }
  }
  matchingPairs = (matchingPairs || []).map((pair: any) => ({
    left: pair.left || "",
    right: pair.right || "",
    leftChart: pair.leftChart || pair.left_chart,
    rightChart: pair.rightChart || pair.right_chart,
    weight: pair.weight,
  }));

  let trueFalseRows = q.trueFalseRows || q.true_false_rows || [];
  if ((!trueFalseRows || trueFalseRows.length === 0) && questionType === "TRUE_FALSE" && correctAnswer) {
    try {
      const parsed = typeof correctAnswer === "string" ? JSON.parse(correctAnswer) : correctAnswer;
      if (Array.isArray(parsed)) {
        trueFalseRows = parsed;
      }
    } catch {
      /* ignore */
    }
  }
  const categoryLabels = q.categoryLabels || q.category_labels;
  const firstLabel =
    categoryLabels && categoryLabels[0]
      ? String(categoryLabels[0]).toLowerCase().trim()
      : "benar";
  const TRUE_LABEL_WORDS = new Set([
    "true",
    "1",
    "benar",
    "ya",
    "sesuai",
    "fakta",
    "setuju",
  ]);
  const FALSE_LABEL_WORDS = new Set([
    "false",
    "0",
    "salah",
    "tidak",
    "tidak sesuai",
    "tidak setuju",
    "opini",
    "hoaks",
    "hoax",
    "bukan",
  ]);

  trueFalseRows = (trueFalseRows || []).map((row: any) => {
    const rawAns = row.answer;
    const strAns = String(rawAns ?? "").toLowerCase().trim();
    const isTrue =
      rawAns === true
        ? true
        : rawAns === false
          ? false
          : TRUE_LABEL_WORDS.has(strAns)
            ? true
            : FALSE_LABEL_WORDS.has(strAns)
              ? false
              : Boolean(firstLabel && !FALSE_LABEL_WORDS.has(firstLabel) && strAns === firstLabel);

    return {
      text: row.text || "",
      answer: isTrue,
      chartData: row.chartData || row.chart_data,
      trueWeight: row.trueWeight ?? row.true_weight,
      falseWeight: row.falseWeight ?? row.false_weight,
    };
  });

  const rawMaxPlays = q.maxMediaPlays ?? q.max_media_plays;
  const maxMediaPlays =
    typeof rawMaxPlays === "number" && Number.isFinite(rawMaxPlays) && rawMaxPlays > 0
      ? Math.floor(rawMaxPlays)
      : undefined;

  return {
    id: String(q.id || Math.random()),
    questionText,
    questionType,
    options,
    correctAnswer,
    imageUrl,
    audioUrl,
    listeningScript: q.listeningScript || q.listening_script,
    videoUrl: getSafeVideoUrl(q.videoUrl || q.video_url),
    maxMediaPlays,
    optionImages,
    chartData: q.chartData || q.chart_data,
    optionCharts,
    correctAnswerChart: q.correctAnswerChart || q.correct_answer_chart,
    scene3d: q.scene3d || q.scene_3d,
    visualStimulusType: q.visualStimulusType || q.visual_stimulus_type,
    category,
    level,
    scoreWeight,
    useCustomWeights: q.useCustomWeights ?? q.use_custom_weights,
    optionWeights: q.optionWeights || q.option_weights,
    kisiKisi,
    explanation,
    matchingPairs,
    trueFalseRows,
    categoryLabels,
  };
};

export const fixArchiveDataSorting = (
  data: ArchiveData,
  profile?: any,
): ArchiveData => {
  // ENRICHMENT: Normalize authorId and author_id to prevent legacy data issues
  const rawExam: any = data.exam;
  const normalizedAuthorId = rawExam.authorId || rawExam.author_id || "";
  if (normalizedAuthorId === "undefined" || normalizedAuthorId === "null") {
    rawExam.authorId = "";
  } else {
    rawExam.authorId = normalizedAuthorId;
  }

  // Normalize authorName and authorSchool
  let normalizedAuthorName = rawExam.authorName || rawExam.author_name || "";
  if (
    normalizedAuthorName === "Unknown" ||
    normalizedAuthorName === "undefined" ||
    normalizedAuthorName === "null" ||
    normalizedAuthorName === "Pengajar Utama"
  ) {
    normalizedAuthorName = "";
  }

  let normalizedAuthorSchool =
    rawExam.authorSchool || rawExam.author_school || "";
  if (
    normalizedAuthorSchool === "Unknown School" ||
    normalizedAuthorSchool === "undefined" ||
    normalizedAuthorSchool === "null" ||
    normalizedAuthorSchool === "-"
  ) {
    normalizedAuthorSchool = "";
  }

  // Auto-fix if the current user is the owner
  if (profile && rawExam.authorId === profile.id) {
    normalizedAuthorName = profile.fullName;
    normalizedAuthorSchool = profile.school;
  }

  rawExam.authorName = normalizedAuthorName;
  rawExam.authorSchool = normalizedAuthorSchool;

  // Standardize list of questions in the exam to standard casing and structures
  if (rawExam) {
    rawExam.questions = Array.isArray(rawExam.questions)
      ? rawExam.questions.map((q: any) => normalizeQuestion(q))
      : [];
  }

  const normalizedQuestions: Question[] = Array.isArray(rawExam?.questions)
    ? rawExam.questions
    : [];

  const fixedResults = (Array.isArray(data.results) ? data.results : []).map((r) => {
    const newAnswers = { ...(r.answers || {}) };
    let changed = false;

    Object.keys(newAnswers).forEach((qId) => {
      const q = normalizedQuestions.find((item) => item.id === qId);
      if (q) {
        if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
          try {
            const parsed = JSON.parse(newAnswers[qId]);
            if (Array.isArray(parsed)) {
              const originalStr = newAnswers[qId];
              parsed.sort(
                (a, b) =>
                  (q.options || []).indexOf(a) - (q.options || []).indexOf(b),
              );
              const newStr = JSON.stringify(parsed);
              if (originalStr !== newStr) {
                newAnswers[qId] = newStr;
                changed = true;
              }
            }
          } catch {
            /* ignore */
          }
        } else if (
          q.questionType === "TRUE_FALSE" ||
          q.questionType === "MATCHING"
        ) {
          try {
            const parsed = JSON.parse(newAnswers[qId]);
            if (typeof parsed === "object" && !Array.isArray(parsed)) {
              const originalStr = newAnswers[qId];
              const sortedObj: Record<number, string | boolean | number> = {};
              Object.keys(parsed)
                .map(Number)
                .sort((a, b) => a - b)
                .forEach(
                  (k) =>
                    (sortedObj[k] = (
                      parsed as Record<number, string | boolean | number>
                    )[k]),
                );
              const newStr = JSON.stringify(sortedObj);
              if (originalStr !== newStr) {
                newAnswers[qId] = newStr;
                changed = true;
              }
            }
          } catch {
            /* ignore */
          }
        }
      }
    });

    if (changed) {
      return { ...r, answers: newAnswers };
    }
    return r;
  });

  return { ...data, results: fixedResults };
};

export const optimizeExamImagesBeforeUpload = async (
  exam: Exam,
): Promise<Exam> => {
  const processHtmlString = async (html: string) => {
    if (!html || !html.includes("data:image")) return html;
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    const images = doc.getElementsByTagName("img");

    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      const src = img.getAttribute("src");

      if (src && src.startsWith("data:image")) {
        try {
          const final = await compressImage(src, 0.7, 800);
          img.setAttribute("src", final);
        } catch (e) {
          console.warn("Image opt failed, using original", e);
        }
      }
    }
    return doc.body.innerHTML;
  };

  // Deep clone to avoid mutating state directly
  const optimized = JSON.parse(JSON.stringify(exam)) as Exam;
  for (let i = 0; i < optimized.questions.length; i++) {
    const q = optimized.questions[i];
    q.questionText = await processHtmlString(q.questionText);
    if (q.options) {
      for (let j = 0; j < q.options.length; j++) {
        q.options[j] = await processHtmlString(q.options[j]);
      }
    }
  }
  return optimized;
};

export const filterEvaluationSection = (
  content: string,
  _isTKA?: boolean,
): string => {
  return content || "";
};

const INDONESIAN_MONTHS = [
  { full: "januari", short: "jan", alt: "jan", num: "1", num2: "01", en: "january" },
  { full: "februari", short: "feb", alt: "pebruari", num: "2", num2: "02", en: "february" },
  { full: "maret", short: "mar", alt: "mar", num: "3", num2: "03", en: "march" },
  { full: "april", short: "apr", alt: "apr", num: "4", num2: "04", en: "april" },
  { full: "mei", short: "mei", alt: "may", num: "5", num2: "05", en: "may" },
  { full: "juni", short: "jun", alt: "june", num: "6", num2: "06", en: "june" },
  { full: "juli", short: "jul", alt: "july", num: "7", num2: "07", en: "july" },
  { full: "agustus", short: "agu", alt: "ags", en: "august", num: "8", num2: "08" },
  { full: "september", short: "sep", alt: "sept", en: "september", num: "9", num2: "09" },
  { full: "oktober", short: "okt", alt: "oct", en: "october", num: "10", num2: "10" },
  { full: "november", short: "nov", alt: "nop", en: "november", num: "11", num2: "11" },
  { full: "desember", short: "des", alt: "dec", en: "december", num: "12", num2: "12" },
];

/**
 * Parses any date value into a local calendar Date object reliably,
 * avoiding UTC-midnight timezone shifts that could turn September 1 into August 31.
 */
export const parseArchiveDate = (raw: unknown): Date | null => {
  if (!raw) return null;
  if (typeof raw === "number") {
    const d = new Date(raw < 10000000000 ? raw * 1000 : raw);
    return isNaN(d.getTime()) ? null : d;
  }
  const str = String(raw).trim();
  if (!str || str === "-") return null;

  // 1. Format: YYYY-MM-DD or YYYY/MM/DD (e.g. 2026-09-01)
  const ymd = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (ymd) {
    const y = parseInt(ymd[1], 10);
    const m = parseInt(ymd[2], 10) - 1;
    const d = parseInt(ymd[3], 10);
    const dateObj = new Date(y, m, d);
    return isNaN(dateObj.getTime()) ? null : dateObj;
  }

  // 2. Format: DD-MM-YYYY or DD/MM/YYYY (e.g. 01-09-2026)
  const dmy = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmy) {
    const d = parseInt(dmy[1], 10);
    const m = parseInt(dmy[2], 10) - 1;
    const y = parseInt(dmy[3], 10);
    const dateObj = new Date(y, m, d);
    return isNaN(dateObj.getTime()) ? null : dateObj;
  }

  // 3. Fallback standard parse
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
};

/**
 * Resolves the single authoritative Date object for an archive.
 * Priority:
 * 1. metadata.date (Tanggal pelaksanaan ujian yang diinput/diatur pengguna)
 * 2. created_at (Fallback hanya jika metadata.date belum tercatat)
 * 3. timestamp pada nama file (Fallback terakhir)
 */
export const getArchiveEffectiveDate = (file: {
  name: string;
  created_at?: string;
  metadata?: ArchiveMetadata;
}): Date | null => {
  if (file.metadata?.date && file.metadata.date !== "-") {
    const d = parseArchiveDate(file.metadata.date);
    if (d) return d;
  }
  if (file.created_at) {
    const d = parseArchiveDate(file.created_at);
    if (d) return d;
  }
  if (file.name) {
    const match = file.name.match(/[._](\d{10,13})/);
    if (match) {
      const num = parseInt(match[1], 10);
      const ts = num < 10000000000 ? num * 1000 : num;
      const d = new Date(ts);
      if (!isNaN(d.getTime())) return d;
    }
  }
  return null;
};

/**
 * Formats the authoritative date for display on archive cards.
 */
export const formatArchiveDisplayDate = (file: {
  name: string;
  created_at?: string;
  metadata?: ArchiveMetadata;
}): string => {
  const d = getArchiveEffectiveDate(file);
  if (!d) return "-";
  return d.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

/**
 * Extracts the effective timestamp (in ms) of an archive for sorting and date matching.
 * Uses getArchiveEffectiveDate to guarantee consistent sorting and date handling.
 */
export const getArchiveEffectiveTimestamp = (file: {
  name: string;
  created_at?: string;
  metadata?: ArchiveMetadata;
}): number => {
  const d = getArchiveEffectiveDate(file);
  return d ? d.getTime() : 0;
};

/**
 * Sorts cloud archives strictly from newest date to oldest date.
 */
export const sortArchivesNewestFirst = <
  T extends { name: string; created_at?: string; metadata?: ArchiveMetadata }
>(
  archives: T[]
): T[] => {
  return [...archives].sort((a, b) => {
    const timeA = getArchiveEffectiveTimestamp(a);
    const timeB = getArchiveEffectiveTimestamp(b);
    return timeB - timeA;
  });
};

/**
 * Builds a search corpus for an archive entry including:
 * - Kode Soal (bersih tanpa hash base64 nama berkas)
 * - Nama Sekolah
 * - Mapel & Kelas & Target Kelas
 * - Jenis Evaluasi
 * - Tanggal, Bulan (nama & angka), Tahun (hanya dari tanggal resmi arsip terkait)
 */
export const buildArchiveSearchCorpus = (file: {
  name: string;
  created_at?: string;
  metadata?: ArchiveMetadata;
}): string => {
  const tokens: string[] = [];

  // 1. Kode soal (hanya exam code bersih, BUKAN string base64 metadata)
  const examCode = file.name.includes("_meta_")
    ? file.name.split("_meta_")[0].trim()
    : file.name.split("_")[0].replace(/\.json$/i, "").trim();
  if (examCode) {
    tokens.push(examCode);
  }

  // 2. Nama Sekolah
  if (file.metadata?.school && file.metadata.school !== "-") {
    tokens.push(file.metadata.school);
  }

  // 3. Mapel & Kelas & Target Kelas
  if (file.metadata?.subject && file.metadata.subject !== "-") {
    tokens.push(file.metadata.subject);
  }
  if (file.metadata?.classLevel && file.metadata.classLevel !== "-") {
    tokens.push(file.metadata.classLevel);
    tokens.push(`kelas ${file.metadata.classLevel}`);
    tokens.push(`kls ${file.metadata.classLevel}`);
  }
  if (file.metadata?.targetClasses) {
    if (Array.isArray(file.metadata.targetClasses)) {
      tokens.push(...file.metadata.targetClasses.filter(Boolean));
    } else {
      tokens.push(String(file.metadata.targetClasses));
    }
  }

  // 4. Jenis Evaluasi
  if (file.metadata?.examType && file.metadata.examType !== "-") {
    tokens.push(file.metadata.examType);
    tokens.push(`evaluasi ${file.metadata.examType}`);
    tokens.push(`ujian ${file.metadata.examType}`);
  }

  // 5. Tanggal / Bulan / Tahun yang SESUAI (hanya 1 tanggal resmi arsip)
  const effectiveDate = getArchiveEffectiveDate(file);
  if (effectiveDate) {
    const year = effectiveDate.getFullYear().toString();
    const monthIdx = effectiveDate.getMonth(); // 0 - 11
    const dateNum = effectiveDate.getDate().toString();
    const datePad = dateNum.padStart(2, "0");
    const monthInfo = INDONESIAN_MONTHS[monthIdx];

    tokens.push(year);
    tokens.push(dateNum);
    tokens.push(datePad);

    if (monthInfo) {
      tokens.push(monthInfo.full);
      tokens.push(monthInfo.short);
      if (monthInfo.alt) tokens.push(monthInfo.alt);
      if (monthInfo.en) tokens.push(monthInfo.en);
      tokens.push(monthInfo.num);
      tokens.push(monthInfo.num2);

      // Gabungan format tanggal yang umum dicari
      tokens.push(`${dateNum} ${monthInfo.full} ${year}`);
      tokens.push(`${datePad} ${monthInfo.full} ${year}`);
      tokens.push(`${dateNum} ${monthInfo.short} ${year}`);
      tokens.push(`${datePad} ${monthInfo.short} ${year}`);
      tokens.push(`${datePad}/${monthInfo.num2}/${year}`);
      tokens.push(`${datePad}-${monthInfo.num2}-${year}`);
      tokens.push(`${year}-${monthInfo.num2}-${datePad}`);
      tokens.push(`${monthInfo.full} ${year}`);
      tokens.push(`${monthInfo.short} ${year}`);
    }
  }

  return tokens.join(" ").toLowerCase();
};

/**
 * Checks if an archive matches a search query across school, subject, class, evaluation type, date, or exam code.
 */
export const matchesArchiveSearch = (
  file: {
    name: string;
    created_at?: string;
    metadata?: ArchiveMetadata;
  },
  query: string
): boolean => {
  const cleanQuery = query.trim().toLowerCase();
  if (!cleanQuery) return true;

  const corpus = buildArchiveSearchCorpus(file);
  const searchTerms = cleanQuery.split(/\s+/).filter(Boolean);

  // All typed terms must match somewhere in the corpus
  return searchTerms.every((term) => corpus.includes(term));
};
