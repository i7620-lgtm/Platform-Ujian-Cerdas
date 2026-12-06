import type { ExamConfig, IndonesianTimezone, Question } from "../../types";
import { getTimezoneOffsetHours } from "../../utils/timezoneUtils";

export interface FormalIdentityField {
  label: string;
  value?: string | number | null;
}

export interface ExamDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dayOfWeek: number; // 0 (Minggu) - 6 (Sabtu)
}

const INDONESIAN_DAYS = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
] as const;

const INDONESIAN_MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
] as const;

export function isPrintInfoItem(q: any): boolean {
  if (!q) return false;
  const t = (q.questionType || q.type || "").toString().trim().toUpperCase();
  return t === "INFO" || t === "KETERANGAN" || t === "INFORMASI";
}

function getPrimaryExamDateRaw(config?: Partial<ExamConfig> | null): string | null {
  if (!config) return null;
  const isPR = (config.examMode || "").trim().toUpperCase() === "PR";
  const raw = isPR
    ? config.endDate || config.startDate || config.date
    : config.startDate || config.date || config.endDate;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function extractExamDateParts(
  config?: Partial<ExamConfig> | null,
): ExamDateParts | null {
  const raw = getPrimaryExamDateRaw(config);
  if (!raw) return null;

  // Format plain date YYYY-MM-DD (input[type="date"] standard)
  const plainMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (plainMatch) {
    const year = Number(plainMatch[1]);
    const month = Number(plainMatch[2]);
    const day = Number(plainMatch[3]);
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      !Number.isInteger(day) ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      return null;
    }
    const utcCheck = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
    if (
      utcCheck.getUTCFullYear() !== year ||
      utcCheck.getUTCMonth() + 1 !== month ||
      utcCheck.getUTCDate() !== day
    ) {
      return null;
    }
    return {
      year,
      month,
      day,
      dayOfWeek: utcCheck.getUTCDay(),
    };
  }

  // ISO timestamp or date-time string: project into exam's Indonesian timezone
  const parsedMs = Date.parse(raw);
  if (!Number.isFinite(parsedMs)) return null;

  const tz: IndonesianTimezone = config?.timezone || "WIB";
  const offsetMs = getTimezoneOffsetHours(tz) * 3600_000;
  const shifted = new Date(parsedMs + offsetMs);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    dayOfWeek: shifted.getUTCDay(),
  };
}

/**
 * Menghasilkan Tahun Ajaran Indonesia (mulai Juli: Juli-Des = Y/(Y+1), Jan-Jun = (Y-1)/Y)
 * hanya bila guru telah melengkapi konfigurasi tanggal ujian atau academicYear eksplisit.
 */
export function formatExamAcademicYear(
  config?: Partial<ExamConfig> | null,
): string | null {
  if (!config) return null;
  const explicitYear = (
    (config as Record<string, unknown>).academicYear ||
    (config as Record<string, unknown>).tahunAjaran ||
    ""
  )
    .toString()
    .trim();
  if (explicitYear) return explicitYear;

  const parts = extractExamDateParts(config);
  if (!parts) return null;

  const startYear = parts.month >= 7 ? parts.year : parts.year - 1;
  return `${startYear}/${startYear + 1}`;
}

/**
 * Memformat Hari, Tanggal dalam bahasa Indonesia (mis. "Selasa, 1 Desember 2026")
 * berdasarkan tanggal yang dikonfigurasi pada soal. Mengembalikan "" bila belum diatur.
 */
export function formatExamIndonesianDayDate(
  config?: Partial<ExamConfig> | null,
): string {
  const parts = extractExamDateParts(config);
  if (!parts) return "";
  const dayName = INDONESIAN_DAYS[parts.dayOfWeek] || "";
  const monthName = INDONESIAN_MONTHS[parts.month - 1] || "";
  if (!dayName || !monthName) return "";
  return `${dayName}, ${parts.day} ${monthName} ${parts.year}`;
}

/**
 * Memformat alokasi waktu ujian dari konfigurasi soal untuk tampilan kop cetak.
 */
export function formatExamTimeAllocation(
  config?: Partial<ExamConfig> | null,
): string {
  if (!config) return "";
  const isPR = (config.examMode || "").trim().toUpperCase() === "PR";
  const startTime = (config.startTime || "").trim();
  const endTime = (config.endTime || "").trim();
  const tz = config.timezone ? ` ${config.timezone}` : "";
  const duration =
    typeof config.timeLimit === "number" && Number.isFinite(config.timeLimit) && config.timeLimit > 0
      ? Math.round(config.timeLimit)
      : 0;

  if (isPR) {
    if (duration > 0 && endTime) {
      return `${duration} Menit (Batas ${endTime}${tz})`;
    }
    if (duration > 0) return `${duration} Menit`;
    if (endTime) return `Maksimal ${endTime}${tz}`;
    return "";
  }

  if (startTime && endTime) {
    const windowStr = `${startTime} – ${endTime}${tz}`;
    return duration > 0 ? `${windowStr} (${duration} Menit)` : windowStr;
  }

  if (duration > 0) return `${duration} Menit`;
  if (startTime) return `${startTime}${tz}`;
  return "";
}

export type AnswerSheetQuestionType =
  | "MULTIPLE_CHOICE"
  | "COMPLEX_MULTIPLE_CHOICE"
  | "TRUE_FALSE"
  | "MATCHING"
  | "FILL_IN_THE_BLANK"
  | "ESSAY"
  | "QUESTIONNAIRE";

export interface AnswerSheetItem {
  id: string;
  questionNumber: number;
  type: AnswerSheetQuestionType;
  optionLetters: string[];
  trueFalseRowCount: number;
  categoryLabels: [string, string];
  matchingPairCount: number;
}

export interface AnswerSheetSection {
  type: AnswerSheetQuestionType;
  romanNumeral: string;
  title: string;
  instruction: string;
  items: AnswerSheetItem[];
}

export interface AnswerSheetData {
  totalQuestions: number;
  sections: AnswerSheetSection[];
}

const SECTION_META: Record<
  AnswerSheetQuestionType,
  { title: string; instruction: string }
> = {
  MULTIPLE_CHOICE: {
    title: "Pilihan Ganda",
    instruction:
      "Berilah tanda silang (X) atau lingkari satu huruf jawaban yang paling tepat.",
  },
  COMPLEX_MULTIPLE_CHOICE: {
    title: "Pilihan Ganda Kompleks",
    instruction:
      "Berilah tanda centang (✓) atau silang (X) pada lebih dari satu pilihan jawaban yang benar.",
  },
  TRUE_FALSE: {
    title: "Benar / Salah (Kategori)",
    instruction:
      "Berilah tanda silang (X) atau centang (✓) pada kolom pilihan yang sesuai untuk setiap pernyataan.",
  },
  MATCHING: {
    title: "Menjodohkan",
    instruction:
      "Tuliskan huruf pasangan jawaban yang paling tepat pada kotak di sebelah nomor pernyataan.",
  },
  FILL_IN_THE_BLANK: {
    title: "Isian Singkat",
    instruction:
      "Tuliskan jawaban singkat dengan jelas dan tepat pada kolom yang tersedia.",
  },
  ESSAY: {
    title: "Uraian",
    instruction:
      "Tuliskan jawaban beserta langkah penyelesaian secara jelas dan rapi pada ruang yang tersedia.",
  },
  QUESTIONNAIRE: {
    title: "Kuesioner / Angket",
    instruction:
      "Pilih atau tuliskan tanggapan yang paling sesuai dengan pendapat Anda.",
  },
};

const ROMAN_NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];

function toOptionLetters(count: number): string[] {
  const safeCount = Math.max(1, Math.min(26, Math.round(count)));
  return Array.from({ length: safeCount }, (_, i) => String.fromCharCode(65 + i));
}

function normalizeAnswerSheetType(rawType: unknown): AnswerSheetQuestionType {
  const t = String(rawType || "MULTIPLE_CHOICE")
    .trim()
    .toUpperCase();
  if (
    t === "MULTIPLE_CHOICE" ||
    t === "COMPLEX_MULTIPLE_CHOICE" ||
    t === "TRUE_FALSE" ||
    t === "MATCHING" ||
    t === "FILL_IN_THE_BLANK" ||
    t === "ESSAY" ||
    t === "QUESTIONNAIRE"
  ) {
    return t;
  }
  return "MULTIPLE_CHOICE";
}

/**
 * Mengelompokkan seluruh butir soal (selain kartu INFO) menjadi struktur Lembar Jawaban
 * dengan menjaga nomor urut asli setiap soal agar selaras 1:1 dengan Naskah Soal.
 */
export function buildAnswerSheetData(questions: Question[] = []): AnswerSheetData {
  const sectionBuckets = new Map<AnswerSheetQuestionType, AnswerSheetItem[]>();
  const sectionOrder: AnswerSheetQuestionType[] = [];

  let questionNumber = 0;

  for (let idx = 0; idx < questions.length; idx++) {
    const q = questions[idx];
    if (!q || isPrintInfoItem(q)) continue;
    questionNumber += 1;

    const qType = normalizeAnswerSheetType(
      (q as unknown as { questionType?: string; type?: string }).questionType ||
        (q as unknown as { type?: string }).type,
    );

    const optCount =
      Array.isArray(q.options) && q.options.length > 0
        ? q.options.length
        : qType === "MULTIPLE_CHOICE" || qType === "COMPLEX_MULTIPLE_CHOICE"
          ? 4
          : 0;

    const categoryLabels: [string, string] = [
      (q.categoryLabels && q.categoryLabels[0]) || "Benar",
      (q.categoryLabels && q.categoryLabels[1]) || "Salah",
    ];

    const item: AnswerSheetItem = {
      id: q.id || `q-${idx + 1}`,
      questionNumber,
      type: qType,
      optionLetters: optCount > 0 ? toOptionLetters(optCount) : [],
      trueFalseRowCount: Array.isArray(q.trueFalseRows)
        ? q.trueFalseRows.length
        : 0,
      categoryLabels,
      matchingPairCount: Array.isArray(q.matchingPairs)
        ? q.matchingPairs.length
        : 0,
    };

    if (!sectionBuckets.has(qType)) {
      sectionBuckets.set(qType, []);
      sectionOrder.push(qType);
    }
    sectionBuckets.get(qType)!.push(item);
  }

  const sections: AnswerSheetSection[] = sectionOrder.map((type, sIdx) => ({
    type,
    romanNumeral: ROMAN_NUMERALS[sIdx] || String(sIdx + 1),
    title: SECTION_META[type].title,
    instruction: SECTION_META[type].instruction,
    items: sectionBuckets.get(type) || [],
  }));

  return {
    totalQuestions: questionNumber,
    sections,
  };
}

/**
 * Membagi daftar butir soal menjadi N kolom berurutan dari atas ke bawah per kolom
 * sehingga seluruh kolom terisi merata dan urutan nomor mengalir vertikal terlebih dahulu.
 */
export function splitIntoVerticalColumns<T>(
  items: T[],
  columnCount: number,
): T[][] {
  const safeCols = Math.max(1, Math.floor(columnCount));
  if (items.length === 0) return [];
  const total = items.length;
  const base = Math.floor(total / safeCols);
  const remainder = total % safeCols;
  const columns: T[][] = [];
  let offset = 0;

  for (let col = 0; col < safeCols; col++) {
    const size = base + (col < remainder ? 1 : 0);
    if (size > 0) {
      columns.push(items.slice(offset, offset + size));
      offset += size;
    }
  }

  return columns;
}

export function formatFormalExamTypeTitle(examType?: string): string {
  const raw = (examType || "").trim();
  if (!raw || raw.toLowerCase() === "lainnya") {
    return "ASESMEN PEMBELAJARAN";
  }

  const normalized = raw.toUpperCase();
  switch (normalized) {
    case "SAS":
      return "SUMATIF AKHIR SEMESTER (SAS)";
    case "STS":
      return "SUMATIF TENGAH SEMESTER (STS)";
    case "UAS":
      return "UJIAN AKHIR SEMESTER (UAS)";
    case "UTS":
      return "UJIAN TENGAH SEMESTER (UTS)";
    case "PAS":
      return "PENILAIAN AKHIR SEMESTER (PAS)";
    case "PTS":
      return "PENILAIAN TENGAH SEMESTER (PTS)";
    case "TKA":
      return "TES KEMAMPUAN AKADEMIK (TKA)";
    case "ULANGAN HARIAN":
      return "ULANGAN HARIAN";
    case "KUIS":
      return "KUIS PEMBELAJARAN";
    case "LATIHAN":
      return "LATIHAN SOAL";
    case "TUGAS":
      return "TUGAS TERSTRUKTUR";
    case "OLIMPIADE":
      return "OLIMPIADE AKADEMIK";
    default:
      return normalized;
  }
}

export function generateDynamicPetunjukUmum(questions: Question[] = []): string[] {
  const instructions: string[] = [
    "Tulislah nama lengkap, kelas, dan nomor urut Anda pada lembar jawaban yang tersedia.",
    "Periksa dan bacalah setiap butir soal dengan cermat dan saksama sebelum menjawab.",
    "Kerjakan lebih dahulu butir soal yang Anda anggap paling mudah.",
  ];

  const activeTypes = new Set<string>();
  questions.forEach((q) => {
    if (isPrintInfoItem(q)) return;
    const type = ((q as any)?.questionType || (q as any)?.type || "MULTIPLE_CHOICE")
      .toString()
      .trim()
      .toUpperCase();
    activeTypes.add(type);
  });

  if (activeTypes.has("MULTIPLE_CHOICE")) {
    instructions.push(
      "Untuk soal Pilihan Ganda, berilah tanda silang (X) pada salah satu huruf pilihan jawaban (A, B, C, atau D) yang paling tepat pada lembar jawaban.",
    );
  }

  if (activeTypes.has("COMPLEX_MULTIPLE_CHOICE")) {
    instructions.push(
      "Untuk soal Pilihan Ganda Kompleks, berilah tanda silang (X) atau tanda centang (✓) pada lebih dari satu pilihan jawaban yang benar sesuai perintah soal.",
    );
  }

  if (activeTypes.has("TRUE_FALSE")) {
    instructions.push(
      "Untuk soal Benar/Salah (Kategori), tentukan pilihan pada setiap pernyataan yang tersedia sesuai petunjuk pada kolom jawaban.",
    );
  }

  if (activeTypes.has("MATCHING")) {
    instructions.push(
      "Untuk soal Menjodohkan, pasangkan setiap pernyataan pada lajur kiri dengan pasangan jawaban yang paling tepat pada lajur kanan.",
    );
  }

  if (activeTypes.has("FILL_IN_THE_BLANK")) {
    instructions.push(
      "Untuk soal Isian Singkat, tuliskan jawaban yang singkat, jelas, dan tepat pada tempat atau lembar jawaban yang disediakan.",
    );
  }

  if (activeTypes.has("ESSAY")) {
    instructions.push(
      "Untuk soal Uraian, tuliskan jawaban beserta langkah penyelesaian atau penjelasan secara runtut dan jelas pada lembar jawaban.",
    );
  }

  instructions.push(
    "Laporkan kepada guru atau pengawas apabila terdapat lembar soal yang kurang jelas, rusak, atau tidak lengkap.",
    "Periksalah kembali seluruh pekerjaan Anda sebelum lembar soal dan lembar jawaban diserahkan kepada guru atau pengawas.",
  );

  return instructions;
}

export function shouldRenderTwoColumns(
  options?: string[],
  maxPlainLength = 32,
): boolean {
  if (!options || options.length <= 1) return false;
  return options.every((opt) => {
    if (!opt) return true;
    const plain = opt.replace(/<[^>]*>/g, "").trim();
    return plain.length <= maxPlainLength;
  });
}

export interface PrintDensityMetrics {
  mode: "standard" | "compact";
  lineHeight: number;
  printFontPt: number;
  pageMarginCss: string;
  paragraphGapPx: number;
  cardGapPx: number;
}

export function getPrintDensityMetrics(isCompactPaper: boolean): PrintDensityMetrics {
  if (isCompactPaper) {
    return {
      mode: "compact",
      lineHeight: 1.05,
      printFontPt: 9,
      pageMarginCss: "8mm 11mm 8mm 11mm",
      paragraphGapPx: 1,
      cardGapPx: 6,
    };
  }
  return {
    mode: "standard",
    lineHeight: 1.45,
    printFontPt: 10,
    pageMarginCss: "12mm 14mm 12mm 14mm",
    paragraphGapPx: 4,
    cardGapPx: 12,
  };
}

