import type { QuestionType } from "../types";

export interface QuestionTypeMarkerMeta {
  type: QuestionType;
  shortLabel: string;
  defaultInstruction: string;
  promptRule: string;
  markerTagExample: string;
}

export const QUESTION_TYPE_MARKER_META: Record<QuestionType, QuestionTypeMarkerMeta> = {
  MULTIPLE_CHOICE: {
    type: "MULTIPLE_CHOICE",
    shortLabel: "PG",
    defaultInstruction: "",
    promptRule:
      'Pilihan Ganda biasa (1 kunci benar, mis. `"A"`). JANGAN menambahkan teks seperti "pilih lebih dari satu jawaban".',
    markerTagExample: "",
  },
  COMPLEX_MULTIPLE_CHOICE: {
    type: "COMPLEX_MULTIPLE_CHOICE",
    shortLabel: "PG Kompleks",
    defaultInstruction: "Pilih lebih dari satu jawaban yang benar",
    promptRule:
      'Pilihan Ganda Kompleks / MCMA (2 atau lebih kunci benar, mis. `"A,C"`). WAJIB cantumkan teks khusus `<i>(Pilih lebih dari satu jawaban yang benar)</i>` di akhir `questionText` (atau pada field `"questionInstruction"`).',
    markerTagExample: "[PGK]",
  },
  TRUE_FALSE: {
    type: "TRUE_FALSE",
    shortLabel: "Benar/Salah",
    defaultInstruction: "Tentukan Benar atau Salah untuk setiap pernyataan",
    promptRule:
      'PGK Kategori / Benar-Salah (baris di `trueFalseRows`). WAJIB cantumkan teks khusus `<i>(Tentukan Benar atau Salah untuk setiap pernyataan)</i>` (atau sesuaikan dengan `categoryLabels`, mis. Sesuai/Tidak Sesuai).',
    markerTagExample: "[BENAR/SALAH]",
  },
  MATCHING: {
    type: "MATCHING",
    shortLabel: "Menjodohkan",
    defaultInstruction: "Pasangkan setiap pernyataan di kiri dengan jawaban yang tepat di kanan",
    promptRule:
      'Menjodohkan (pasangan di `matchingPairs`). WAJIB cantumkan teks khusus `<i>(Pasangkan setiap pernyataan di kiri dengan jawaban yang tepat di kanan)</i>` di akhir `questionText`.',
    markerTagExample: "[MENJODOHKAN]",
  },
  FILL_IN_THE_BLANK: {
    type: "FILL_IN_THE_BLANK",
    shortLabel: "Isian Singkat",
    defaultInstruction: "Tuliskan jawaban singkat yang tepat",
    promptRule:
      'Isian Singkat. WAJIB cantumkan teks khusus `<i>(Tuliskan jawaban singkat yang tepat)</i>` di akhir `questionText`.',
    markerTagExample: "[ISIAN SINGKAT]",
  },
  ESSAY: {
    type: "ESSAY",
    shortLabel: "Esai/Uraian",
    defaultInstruction: "Jawablah dengan uraian yang jelas dan lengkap",
    promptRule:
      'Esai / Uraian terbuka. WAJIB cantumkan teks khusus `<i>(Jawablah dengan uraian yang jelas dan lengkap)</i>` di akhir `questionText`.',
    markerTagExample: "[ESAI]",
  },
  QUESTIONNAIRE: {
    type: "QUESTIONNAIRE",
    shortLabel: "Kuisioner",
    defaultInstruction: "Tidak ada jawaban benar atau salah — pilih sesuai pendapat Anda",
    promptRule:
      'Kuisioner / Angket / Refleksi non-skor. WAJIB cantumkan teks khusus `<i>(Tidak ada jawaban benar atau salah — pilih sesuai pendapat Anda)</i>` di akhir `questionText`.',
    markerTagExample: "[KUISIONER]",
  },
  INFO: {
    type: "INFO",
    shortLabel: "Info/Stimulus",
    defaultInstruction: "Bacalah informasi berikut untuk menjawab soal terkait",
    promptRule:
      'Blok informasi / stimulus bacaan tanpa jawaban. Cantumkan teks khusus `<i>(Bacalah informasi berikut untuk menjawab soal terkait)</i>`.',
    markerTagExample: "[INFO]",
  },
};

/**
 * Regex matching raw bracketed question-type marker tags that external AI might emit.
 * Intentionally excludes visual/audio placeholders like [STIMULUS], [AUDIO_STIMULUS], [GAMBAR], etc.
 */
const EXPLICIT_TYPE_MARKER_PATTERNS: Array<{ type: QuestionType; regex: RegExp }> = [
  {
    type: "COMPLEX_MULTIPLE_CHOICE",
    regex: /\[(?:PGK(?:\s*[-_]?\s*MCMA)?|PG\s*[-_]?\s*KOMPLEKS|PILIHAN\s+GANDA\s+KOMPLEKS|COMPLEX_MULTIPLE_CHOICE|PILIH\s+LEBIH\s+DARI\s+SATU(?:\s+JAWABAN)?|MULTI(?:PLE)?\s*[-_]?\s*ANSWER)\]/i,
  },
  {
    type: "TRUE_FALSE",
    regex: /\[(?:BENAR\s*[/-]\s*SALAH|TRUE\s*[/_-]\s*FALSE|PGK\s*[-_]?\s*KATEGORI|KATEGORI\s+BENAR\s*[/-]\s*SALAH|SESUAI\s*[/-]\s*TIDAK\s+SESUAI)\]/i,
  },
  {
    type: "MATCHING",
    regex: /\[(?:MENJODOHKAN|MATCHING|PASANGKAN)\]/i,
  },
  {
    type: "FILL_IN_THE_BLANK",
    regex: /\[(?:ISIAN\s+SINGKAT|ISIAN|FILL_IN_THE_BLANK|SHORT\s*[-_]?\s*ANSWER)\]/i,
  },
  {
    type: "ESSAY",
    regex: /\[(?:ESAI|ESSAY|URAIAN|ESAI\s*[/-]\s*URAIAN)\]/i,
  },
  {
    type: "QUESTIONNAIRE",
    regex: /\[(?:KUISIONER|KUESIONER|ANGKET|SURVEI|SURVEY|QUESTIONNAIRE|REFLEKSI)\]/i,
  },
  {
    type: "INFO",
    regex: /\[(?:INFO|STIMULUS_INFO|INFO_SOAL|INFORMASI)\]/i,
  },
];

const EXPLICIT_MARKER_UNION = EXPLICIT_TYPE_MARKER_PATTERNS.map((p) => p.regex.source).join("|");

const STANDALONE_MARKER_PARAGRAPH_REGEX = new RegExp(
  `<p[^>]*>\\s*(?:${EXPLICIT_MARKER_UNION})\\s*(?:[-–—:]\\s*)?<\\/p>\\s*`,
  "gi",
);

const WRAPPED_INLINE_MARKER_REGEX = new RegExp(
  `<(b|strong|i|em|u|span)\\b[^>]*>\\s*(?:${EXPLICIT_MARKER_UNION})\\s*(?:[-–—:]\\s*)?<\\/\\1>[\\t ]*`,
  "gi",
);

const INLINE_STRIP_MARKER_REGEX = new RegExp(
  `(?:${EXPLICIT_MARKER_UNION})[\\t ]*`,
  "gi",
);

const NATURAL_COMPLEX_MC_REGEX =
  /pilih(?:lah)?\s+(?:lebih\s+dari\s+satu|semua|beberapa|tepat\s+(?:dua|2|tiga|3|empat|4)|dua|2|tiga|3|empat|4)\s+(?:jawaban|pernyataan|opsi|pilihan)|(?:jawaban|pernyataan|pilihan|opsi)\s+(?:yang\s+)?benar\s+(?:dapat|bisa|boleh)?\s*lebih\s+dari\s+satu|(?:boleh|dapat|bisa)\s+memilih\s+lebih\s+dari\s+satu\s+(?:jawaban|pernyataan|opsi|pilihan)|lebih\s+dari\s+satu\s+(?:jawaban|pilihan|opsi)\s+(?:yang\s+)?benar|centang(?:lah)?\s+(?:pada\s+)?(?:setiap|semua|lebih\s+dari\s+satu)/i;

const INSTRUCTION_CHECK_PATTERNS: Partial<Record<QuestionType, RegExp>> = {
  COMPLEX_MULTIPLE_CHOICE: NATURAL_COMPLEX_MC_REGEX,
  TRUE_FALSE:
    /tentukan(?:lah)?\s+(?:benar\s*(?:atau|\/)\s*salah|sesuai\s*(?:atau|\/)\s*tidak\s+sesuai|ya\s*(?:atau|\/)\s*tidak|fakta\s*(?:atau|\/)\s*opini|setuju\s*(?:atau|\/)\s*tidak\s+setuju)|pilih(?:lah)?\s+(?:benar\s*(?:atau|\/)\s*salah|sesuai\s*(?:atau|\/)\s*tidak\s+sesuai)/i,
  MATCHING:
    /(?:pasangkan|jodohkan)(?:lah)?\s+(?:setiap|item|pernyataan|kolom|bagian|kata|konsep|gambar)|cocokkan(?:lah)?\s+(?:setiap|item|pernyataan|kolom|pasangan)/i,
  FILL_IN_THE_BLANK:
    /tuliskan?\s+jawaban\s+singkat|jawaban\s+singkat\s+yang\s+tepat|isi(?:lah)?\s+(?:titik-titik|bagian\s+yang\s+kosong|kolom\s+dengan\s+singkat)/i,
  ESSAY:
    /uraian\s+(?:yang\s+)?(?:jelas|lengkap)|jawablah\s+(?:dengan|secara)\s+(?:uraian|lengkap|jelas)|jelaskan(?:lah)?\s+(?:secara|dengan)\s+(?:lengkap|rinci|jelas)|sertakan\s+langkah\s+(?:penyelesaian|pengerjaan)/i,
  QUESTIONNAIRE:
    /tidak\s+ada\s+jawaban\s+(?:benar|salah)|sesuai\s+(?:dengan\s+)?(?:pendapat|perasaan|pengalaman)\s+(?:anda|kamu|mu)/i,
  INFO:
    /(?:bacalah|baca|cermatilah)\s+(?:teks|informasi|stimulus|bacaan)\s+berikut\s+untuk\s+menjawab/i,
};

function stripHtmlTags(raw: string): string {
  return (raw || "")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Detects an explicit bracketed question-type marker tag (e.g. [PGK], [BENAR/SALAH], [MENJODOHKAN])
 * inside raw text or an instruction field.
 */
export function detectExplicitQuestionTypeMarker(rawText?: string): QuestionType | null {
  if (!rawText) return null;
  for (const entry of EXPLICIT_TYPE_MARKER_PATTERNS) {
    if (entry.regex.test(rawText)) {
      return entry.type;
    }
  }
  return null;
}

/**
 * Detects whether a question text naturally instructs choosing multiple answers (PGK MCMA).
 */
export function hasMultiAnswerCueInText(rawText?: string): boolean {
  if (!rawText) return false;
  return NATURAL_COMPLEX_MC_REGEX.test(stripHtmlTags(rawText));
}

/**
 * Removes raw technical bracket markers (e.g. [PGK], [BENAR/SALAH], [ESAI]) from questionText
 * while leaving visual/audio stimulus placeholders intact.
 */
export function stripExplicitQuestionTypeMarkers(rawText: string): string {
  if (!rawText) return "";
  return rawText
    .replace(STANDALONE_MARKER_PARAGRAPH_REGEX, "")
    .replace(WRAPPED_INLINE_MARKER_REGEX, "")
    .replace(INLINE_STRIP_MARKER_REGEX, "")
    .replace(/^(<p[^>]*>\s*)[-–—:]\s*/i, "$1")
    .replace(/^\s*[-–—:]\s*/, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Builds the default student-facing instruction line for a special question type.
 * For TRUE_FALSE, dynamically incorporates custom categoryLabels when provided.
 */
export function getDefaultQuestionInstruction(
  questionType: QuestionType,
  categoryLabels?: string[],
): string {
  if (questionType === "TRUE_FALSE" && Array.isArray(categoryLabels) && categoryLabels.length >= 2) {
    const labelA = String(categoryLabels[0] || "").trim() || "Benar";
    const labelB = String(categoryLabels[1] || "").trim() || "Salah";
    return `Tentukan ${labelA} atau ${labelB} untuk setiap pernyataan`;
  }
  return QUESTION_TYPE_MARKER_META[questionType]?.defaultInstruction || "";
}

/**
 * Returns true if questionText already contains an instruction phrase appropriate for questionType.
 */
export function hasQuestionTypeInstruction(
  questionText: string | undefined,
  questionType: QuestionType,
  categoryLabels?: string[],
): boolean {
  const plain = stripHtmlTags(questionText || "");
  if (!plain) return false;

  if (questionType === "TRUE_FALSE" && Array.isArray(categoryLabels) && categoryLabels.length >= 2) {
    const a = String(categoryLabels[0] || "").trim().toLowerCase();
    const b = String(categoryLabels[1] || "").trim().toLowerCase();
    const lowerPlain = plain.toLowerCase();
    if (a && b && lowerPlain.includes(a) && lowerPlain.includes(b) && /(?:tentukan|pilih|kategori)/.test(lowerPlain)) {
      return true;
    }
  }

  const pattern = INSTRUCTION_CHECK_PATTERNS[questionType];
  if (!pattern) return false;
  return pattern.test(plain);
}

/**
 * Cleans explicit bracket markers from questionText and ensures special question types
 * display a clear, readable italic instruction line (without ever duplicating existing text
 * or adding multi-answer wording to single-choice MULTIPLE_CHOICE).
 */
export function ensureSpecialQuestionInstruction(
  questionText: string,
  questionType: QuestionType,
  options?: {
    customInstruction?: string;
    categoryLabels?: string[];
  },
): string {
  const cleanedBase = stripExplicitQuestionTypeMarkers(questionText || "");
  if (questionType === "MULTIPLE_CHOICE") {
    return cleanedBase;
  }

  const customClean = stripExplicitQuestionTypeMarkers(options?.customInstruction || "")
    .replace(/^\(([\s\S]*)\)$/, "$1")
    .trim();

  // If AI provided an explicit instruction field, check if it's already embedded in text
  const plainBase = stripHtmlTags(cleanedBase).toLowerCase();
  if (customClean) {
    if (plainBase.includes(customClean.toLowerCase())) {
      return cleanedBase;
    }
    if (
      questionType === "COMPLEX_MULTIPLE_CHOICE" &&
      !hasMultiAnswerCueInText(customClean) &&
      !hasMultiAnswerCueInText(cleanedBase)
    ) {
      const combined = `${customClean} — ${QUESTION_TYPE_MARKER_META.COMPLEX_MULTIPLE_CHOICE.defaultInstruction}`;
      return cleanedBase ? `${cleanedBase}\n\n<i>(${combined})</i>` : `<i>(${combined})</i>`;
    }
    return cleanedBase ? `${cleanedBase}\n\n<i>(${customClean})</i>` : `<i>(${customClean})</i>`;
  }

  if (hasQuestionTypeInstruction(cleanedBase, questionType, options?.categoryLabels)) {
    return cleanedBase;
  }

  const fallbackInstruction = getDefaultQuestionInstruction(questionType, options?.categoryLabels);
  if (!fallbackInstruction) {
    return cleanedBase;
  }

  return cleanedBase
    ? `${cleanedBase}\n\n<i>(${fallbackInstruction})</i>`
    : `<i>(${fallbackInstruction})</i>`;
}
