import DOMPurify from "dompurify";
import type { Question, QuestionType, Exam, Result, ChartData } from "../../types";
import { generateGeometrySVG, parseGeometryLabels } from "./geometryUtils";
import { renderLatexToString, renderMathInHtml, normalizeLatex } from "../../utils/mathRenderer";
import { convertLlmFormattingToHtml } from "../../utils/llmTextFormatter";
import { showAlertModal } from "../../stores/feedbackStore";
import {
  isWhitelistedAudioUrl,
  isWhitelistedImageUrl,
  isWhitelistedVideoUrl,
} from "../../utils/mediaWhitelist";
import { freezeSmilInHtml, sanitizeSvgElementInDom } from "../../utils/svgRepair";
import {
  buildStaticScene3DBlueprintSvg,
  validateAndNormalizeScene3D,
} from "../../utils/scene3dValidator";
import { compileSafeMathExpression } from "../../utils/safeMathEval";

export { convertLlmFormattingToHtml };

// --- INTERFACES ---
interface VisualLine {
  text: string;
  pageIdx: number;
  top: number;
  bottom: number;
  left: number;
  width: number;
  height: number;
}

interface Anchor {
  type: "QUESTION" | "OPTION";
  id: string; // "1", "A", etc.
  pageIdx: number;
  text: string;
  x: number;
  y: number; // Top Y
  bottom: number; // Bottom Y of the anchor line
  lineHeight: number;
}

interface PageData {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

export interface CategoryStat {
  name: string;
  total: number;
  correct: number;
  percentage: number;
}

export interface StudentAnalysis {
  stats: CategoryStat[];
  weakestCategory: string | null;
  strongestCategory: string | null;
  recommendation: string;
}

export interface QuestionTypeStat {
  type: QuestionType;
  typeName: string;
  totalQuestions: number;
  totalAttempt: number;
  correct: number;
  percentage: number;
}

export const analyzeQuestionTypePerformance = (
  exam: Exam,
  results: Result | Result[],
): QuestionTypeStat[] => {
  const resultArray = Array.isArray(results) ? results : [results];
  const typeMap: Record<
    string,
    { totalQuestions: number; totalAttempt: number; correct: number }
  > = {};

  // Initialize map with all types present in exam
  exam.questions.forEach((q) => {
    if (q.questionType === "INFO" || q.questionType === "QUESTIONNAIRE") return;
    if (!typeMap[q.questionType]) {
      typeMap[q.questionType] = {
        totalQuestions: 0,
        totalAttempt: 0,
        correct: 0,
      };
    }
    typeMap[q.questionType].totalQuestions++;
  });

  const checkAnswer = (
    q: Question,
    _ans: string,
    allAnswers: Record<string, string>,
  ) => evaluateQuestionAnswerStatus(q, allAnswers) === "CORRECT";

  // Calculate stats
  resultArray.forEach((result) => {
    exam.questions.forEach((q) => {
      if (q.questionType === "INFO" || q.questionType === "QUESTIONNAIRE") return;
      if (!typeMap[q.questionType]) return; // Should be initialized, but safety check

      typeMap[q.questionType].totalAttempt++;
      if (checkAnswer(q, result.answers[q.id], result.answers)) {
        typeMap[q.questionType].correct++;
      }
    });
  });

  const getTypeName = (type: QuestionType) => {
    switch (type) {
      case "MULTIPLE_CHOICE":
        return "Pilihan Ganda";
      case "COMPLEX_MULTIPLE_CHOICE":
        return "Pilihan Ganda Kompleks";
      case "TRUE_FALSE":
        return "Benar / Salah";
      case "MATCHING":
        return "Menjodohkan";
      case "FILL_IN_THE_BLANK":
        return "Isian Singkat";
      case "ESSAY":
        return "Uraian / Esai";
      case "QUESTIONNAIRE":
        return "Kuisioner / Angket";
      default:
        return type;
    }
  };

  return Object.entries(typeMap)
    .map(([type, data]) => ({
      type: type as QuestionType,
      typeName: getTypeName(type as QuestionType),
      totalQuestions: data.totalQuestions,
      totalAttempt: data.totalAttempt,
      correct: data.correct,
      percentage:
        data.totalAttempt > 0
          ? Math.round((data.correct / data.totalAttempt) * 100)
          : 0,
    }))
    .sort((a, b) => b.percentage - a.percentage);
};

export interface ClassAnalysis {
  schoolName: string;
  className: string;
  studentCount: number;
  averageScore: number;
  averageTime: number;
  highestScore: number;
  lowestScore: number;
  passCount: number;
  passRate: number;
  questionTypeStats: QuestionTypeStat[];
  olympiadMedalCounts?: {
    gold: number;
    silver: number;
    bronze: number;
    participant: number;
  };
}

export const analyzeClassPerformance = (
  exam: Exam,
  results: Result[],
): ClassAnalysis[] => {
  const groupMap: Record<
    string,
    { schoolName: string; className: string; results: Result[] }
  > = {};

  // Group by school and class without delimiter collisions (e.g. "|" inside school name)
  results.forEach((r) => {
    const s = r.student.schoolName || "Tanpa Sekolah";
    const c = r.student.class || "Tanpa Kelas";
    const key = JSON.stringify([s, c]);
    if (!groupMap[key]) {
      groupMap[key] = { schoolName: s, className: c, results: [] };
    }
    groupMap[key].results.push(r);
  });

  const isOlympiad = !!exam.config?.isOlympiadMode;
  const correctMult = Number(exam.config?.olympiadScoring?.correctMultiplier ?? 4);
  const maxScore = isOlympiad
    ? (exam.questions
        .filter((q) => q.questionType !== "INFO" && q.questionType !== "QUESTIONNAIRE")
        .reduce((sum, q) => sum + (q.scoreWeight || 1) * correctMult, 0) || 100)
    : 100;

  return Object.values(groupMap)
    .map(({ schoolName, className, results: classResults }) => {
      const studentCount = classResults.length;
      const scores = classResults.map((r) => r.score);
      const times = classResults
        .map((r) => r.completionTime || 0)
        .filter((t) => t > 0);
      const averageScore =
        studentCount > 0
          ? Math.round(scores.reduce((a, b) => a + b, 0) / studentCount)
          : 0;
      const averageTime =
        times.length > 0
          ? Math.round(times.reduce((a, b) => a + b, 0) / times.length)
          : 0;
      const highestScore = studentCount > 0 ? Math.max(...scores) : 0;
      const lowestScore = studentCount > 0 ? Math.min(...scores) : 0;

      const rawKkm: unknown = exam.config?.kkm;
      const kkm =
        typeof rawKkm === "number" && Number.isFinite(rawKkm)
          ? rawKkm
          : typeof rawKkm === "string" && rawKkm.trim() !== "" && Number.isFinite(Number(rawKkm))
            ? Number(rawKkm)
            : 75;
      const passCount = scores.filter((s) => s >= kkm).length;
      const passRate =
        studentCount > 0 ? Math.round((passCount / studentCount) * 100) : 0;

      let olympiadMedalCounts: { gold: number; silver: number; bronze: number; participant: number } | undefined = undefined;
      if (isOlympiad) {
        let gold = 0, silver = 0, bronze = 0, participant = 0;
        scores.forEach((sc) => {
          const tier = getOlympiadMedalTier(sc, maxScore);
          if (tier.tier === "GOLD") gold++;
          else if (tier.tier === "SILVER") silver++;
          else if (tier.tier === "BRONZE") bronze++;
          else participant++;
        });
        olympiadMedalCounts = { gold, silver, bronze, participant };
      }

      // Analyze question type performance for this class specifically
      const questionTypeStats = analyzeQuestionTypePerformance(
        exam,
        classResults,
      );

      return {
        schoolName,
        className,
        studentCount,
        averageScore,
        averageTime,
        highestScore,
        lowestScore,
        passCount,
        passRate,
        questionTypeStats,
        olympiadMedalCounts,
      };
    })
    .sort((a, b) => {
      const s = a.schoolName.localeCompare(b.schoolName);
      if (s !== 0) return s;
      return a.className.localeCompare(b.className, undefined, {
        numeric: true,
      });
    });
};

// --- HELPER: Parse List (Supports JSON Array or Legacy CSV) ---
export const stripPrefix = (str: string) => {
  if (!str) return "";
  let s = str.trim();
  // Strip HTML-wrapped option prefixes like <p><strong>A.</strong> 1 : 2</p> or <b>B)</b>
  s = s
    .replace(
      /^(?:<p[^>]*>|<div[^>]*>)?\s*<(strong|b)[^>]*>\s*[A-E1-5][.)]\s*<\/\1>\s*/i,
      "",
    )
    .trim();
  // Strip plain option prefixes like "A. ", "1. ", "B)", "<p>A. " without truncating decimals (e.g. "1.5", "2.5")
  return s
    .replace(/^(?:<p[^>]*>|<div[^>]*>)?\s*[A-E1-5](?:\)\s*|\.\s+|\.(?=<))/i, "")
    .trim();
};

export const extractSmartCategory = (category?: string, subject?: string): string => {
  const cat = (category || "").trim();
  if (cat && cat.toLowerCase() !== "materi pokok" && cat.toLowerCase() !== "umum") {
    return cat;
  }

  const subj = (subject || "").trim();
  if (!subj) return "Materi Pilihan";

  // Check for separator like " - ", " : ", " / "
  const separators = [" - ", " – ", " — ", " : ", " / "];
  for (const sep of separators) {
    if (subj.includes(sep)) {
      const parts = subj.split(sep).map((p) => p.trim()).filter(Boolean);
      if (parts.length > 1) {
        const lastPart = parts[parts.length - 1];
        if (lastPart.length >= 2) return lastPart;
      }
    }
  }

  // Check for parenthesis: e.g. "Matematika SD (Rasio)"
  const parenMatch = subj.match(/\(([^)]+)\)/);
  if (parenMatch && parenMatch[1].trim().length >= 2) {
    const inside = parenMatch[1].trim();
    if (!/ulangan|harian|ujian|pts|pas|tka|anbk|asesmen/i.test(inside)) {
      return inside;
    }
  }

  return subj;
};

export interface EducationalStageSpecs {
  isEarlyElementary: boolean; // SD awal (Kelas 1-3 / Fase A-B)
  isHighSchool: boolean;      // SMA / SMK / MA (Kelas 10-12 / Fase E-F)
  isUpperElemOrMiddle: boolean; // SD akhir & SMP (Kelas 4-9 / Fase C-D)
  stageLabel: string;
  targetOptionCount: number;  // SD awal: 3, SD akhir & SMP: 4, SMA: 5
  trueFalseRowCount: number;  // SD awal: 2, SD akhir & SMP: 3, SMA: 4
  matchingPairCount: number;  // SD & SMP: 3, SMA: 4
  complexMinCorrect: number;  // 2
  complexMaxCorrect: number;  // targetOptionCount - 1
}

export const detectEducationalStage = (
  config: { subject?: string; category?: string; blueprint?: string; kisiKisi?: string }
): EducationalStageSpecs => {
  const combined = `${config.subject || ''} ${config.category || ''} ${config.blueprint || ''} ${config.kisiKisi || ''}`.toUpperCase();

  // 1. Cek SMA / SMK / MA (Fase E, Fase F, Kelas 10-12, X-XII)
  const isHigh = /\b(FASE\s*[EF]|KELAS\s*(?:10|11|12|X|XI|XII)|SMA|SMK|MA|ALIYAH)\b/i.test(combined);

  // 2. Cek SD Awal (Fase A, Fase B, Kelas 1-3)
  const isEarlyElem = !isHigh && (
    /\b(FASE\s*[AB]|KELAS\s*[1-3]|SD\s*(?:AWAL|1|2|3)|MI\s*(?:AWAL|1|2|3))\b/i.test(combined) ||
    (/\b(SD|MI)\b/i.test(combined) && /\b(KELAS\s*[1-3]|1|2|3)\b/i.test(combined) && !/\b(4|5|6|SMP|MTS)\b/i.test(combined))
  );

  if (isEarlyElem) {
    return {
      isEarlyElementary: true,
      isHighSchool: false,
      isUpperElemOrMiddle: false,
      stageLabel: "SD Awal (Fase A-B / Kelas 1-3)",
      targetOptionCount: 3,
      trueFalseRowCount: 2,
      matchingPairCount: 3,
      complexMinCorrect: 2,
      complexMaxCorrect: 2 // 3 - 1 = 2
    };
  }

  if (isHigh) {
    return {
      isEarlyElementary: false,
      isHighSchool: true,
      isUpperElemOrMiddle: false,
      stageLabel: "SMA/SMK (Fase E-F / Kelas 10-12)",
      targetOptionCount: 5,
      trueFalseRowCount: 4,
      matchingPairCount: 4,
      complexMinCorrect: 2,
      complexMaxCorrect: 4 // 5 - 1 = 4
    };
  }

  // Default: SD Akhir & SMP (Fase C-D / Kelas 4-9)
  return {
    isEarlyElementary: false,
    isHighSchool: false,
    isUpperElemOrMiddle: true,
    stageLabel: "SD Akhir & SMP (Fase C-D / Kelas 4-9)",
    targetOptionCount: 4,
    trueFalseRowCount: 3,
    matchingPairCount: 3,
    complexMinCorrect: 2,
    complexMaxCorrect: 3 // 4 - 1 = 3
  };
};

export const isAnswerMatch = (
  ans: string | undefined | null,
  opt: string | undefined | null,
  type: QuestionType,
  optionsContext?: string[],
): boolean => {
  if (!ans || !opt) return false;

  // Direct match is fastest
  if (ans === opt) return true;

  // Normalize both for comparison
  const normAns = normalize(ans, type);
  const normOpt = normalize(opt, type);

  if (normAns === normOpt && normAns.length > 0) return true;

  // Check if they match after stripping prefixes (A., B., etc.)
  const strippedAns = stripPrefix(normAns);
  const strippedOpt = stripPrefix(normOpt);

  // If both are non-empty and match after stripping prefix
  if (strippedAns === strippedOpt && strippedAns.length > 0) return true;

  // Normalisasi karakter matematika dan spasi (e.g., "$1 : 2$" vs "1 : 2" vs "$1:2$")
  const cleanMath = (s: string) =>
    s
      .replace(/^\$|\$$/g, "")
      .replace(/<[^>]*>/g, "")
      .replace(/\s+/g, "")
      .trim()
      .toLowerCase();
  const mathAns = cleanMath(strippedAns);
  const mathOpt = cleanMath(strippedOpt);
  if (mathAns === mathOpt && mathAns.length > 0) {
    return true;
  }

  // Handle letter index matching using optionsContext (A/B/C/D/E, A./B., or 0-4 <-> actual option content)
  if (optionsContext && optionsContext.length > 0) {
    const cleanPlain = (val: string) =>
      String(val || "")
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;|\u00A0/gi, " ")
        .trim();

    const trimmedAns = cleanPlain(ans);
    const trimmedOpt = cleanPlain(opt);

    const resolveOptionIndex = (token: string): number => {
      if (!token) return -1;
      // Avoid treating a numeric/letter option value (e.g. "2" or "A") as an index when it directly matches an option
      const directIdx = optionsContext.findIndex(
        (o) => cleanPlain(o).toLowerCase() === token.toLowerCase(),
      );
      if (
        directIdx !== -1 &&
        (/^[0-4]$/.test(token) || /^[A-E][.)]?$/i.test(token))
      ) {
        return directIdx;
      }
      if (/^[A-E][.)]?$/i.test(token)) {
        const idx = token.charAt(0).toUpperCase().charCodeAt(0) - 65;
        return idx >= 0 && idx < optionsContext.length ? idx : -1;
      }
      if (/^[0-4]$/.test(token)) {
        const idx = parseInt(token, 10);
        return idx >= 0 && idx < optionsContext.length ? idx : -1;
      }
      return -1;
    };

    const ansIdx = resolveOptionIndex(trimmedAns);
    const optIdx = resolveOptionIndex(trimmedOpt);

    if (ansIdx !== -1 && optIdx !== -1) {
      return ansIdx === optIdx;
    }

    if (ansIdx >= 0 && ansIdx < optionsContext.length) {
      const canonicalOpt = optionsContext[ansIdx];
      if (isAnswerMatch(canonicalOpt, opt, type)) return true;
    }

    if (optIdx >= 0 && optIdx < optionsContext.length) {
      const canonicalOpt = optionsContext[optIdx];
      if (isAnswerMatch(ans, canonicalOpt, type)) return true;
    }
  }

  // Special case for image-only answers: if both contain the same image src
  if (normAns.includes("<img") && normOpt.includes("<img")) {
    const getSrc = (html: string) => {
      const match = html.match(/src="([^"]+)"/);
      return match ? match[1] : null;
    };
    const srcAns = getSrc(normAns);
    const srcOpt = getSrc(normOpt);
    if (srcAns && srcAns === srcOpt) return true;
  }

  return false;
};

export const parseList = (
  str: string | undefined | null,
  optionsContext?: string[],
): string[] => {
  if (!str) return [];

  const resolveItemWithOptionsContext = (
    item: string,
    opts?: string[],
  ): string => {
    const trimmed = String(item || "").trim();
    if (!trimmed || !opts || opts.length === 0) return trimmed;

    const cleanToken = trimmed
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;|\u00A0/gi, " ")
      .trim();

    // If item already directly matches an option text, keep it as-is
    const directMatched = opts.some(
      (o) =>
        o === trimmed ||
        o.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().toLowerCase() ===
          cleanToken.replace(/\s+/g, " ").toLowerCase(),
    );
    if (directMatched) return trimmed;

    if (/^[A-E][.)]?$/i.test(cleanToken)) {
      const idx = cleanToken.charAt(0).toUpperCase().charCodeAt(0) - 65;
      if (idx >= 0 && idx < opts.length) return opts[idx];
    } else if (/^[0-4]$/.test(cleanToken)) {
      const idx = parseInt(cleanToken, 10);
      if (idx >= 0 && idx < opts.length) return opts[idx];
    }

    return trimmed;
  };

  const resolveArrayWithOptionsContext = (
    items: string[],
    opts?: string[],
  ): string[] =>
    items
      .map((item) => resolveItemWithOptionsContext(item, opts))
      .filter((s) => s !== "");

  // Helper to extract options from optionsContext if available
  const matchFromOptionsContext = (rawText: string, opts: string[]): string[] => {
    if (!opts || opts.length === 0) return [];

    const trimmedRaw = rawText.trim();
    const rawNoHtml = trimmedRaw
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;|\u00A0/gi, " ")
      .trim();

    // Exact match to a single option text takes priority
    const directSingle = opts.find(
      (opt) =>
        opt === trimmedRaw ||
        opt.replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00A0/gi, " ").trim() ===
          rawNoHtml,
    );
    if (directSingle) return [directSingle];

    // Pure delimited or uppercase space-separated letter/index list (e.g. "A,C", "A, C", "A C", "0, 2", "A. ||| C.", "A dan C")
    if (
      /^(?:[A-Ea-e][.)]?|[0-4])(?:\s*(?:[,;|/]|\|\|\|)\s*(?:[A-Ea-e][.)]?|[0-4]))*$/.test(
        rawNoHtml,
      ) ||
      /^[A-E][.)]?(?:\s+[A-E][.)]?)+$/.test(rawNoHtml) ||
      /^[A-E][.)]?(?:\s*(?:,|;|\/|&|\b(?:dan|and)\b)\s*[A-E][.)]?)+$/.test(
        rawNoHtml,
      )
    ) {
      const tokens = rawNoHtml
        .split(/\s*(?:[,;|/&]|\|\|\||\b(?:dan|and)\b|\s)\s*/i)
        .map((t) => t.trim())
        .filter(Boolean);
      const resolved = tokens
        .map((t) => resolveItemWithOptionsContext(t, opts))
        .filter((item, idx, arr) => item !== "" && arr.indexOf(item) === idx);
      if (resolved.length > 0) return resolved;
    }

    const matched: string[] = [];
    const rawPlain = rawText
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ");

    opts.forEach((opt, idx) => {
      const letter = String.fromCharCode(65 + idx);
      // Only match explicit letter-prefixed option markers (e.g. "A. ...", "C) ...") so prose like "Vitamin A" never false-matches
      if (
        new RegExp(`(?:^|[,;|/]|\\|\\|\\|)\\s*${letter}[.)](?=\\s|$)`).test(
          rawNoHtml,
        )
      ) {
        matched.push(opt);
        return;
      }
      if (rawText.includes(opt)) {
        matched.push(opt);
        return;
      }
      const optPlain = opt
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (optPlain.length >= 3) {
        const chunk = optPlain.slice(0, Math.min(optPlain.length, 30));
        if (rawPlain.includes(chunk)) {
          matched.push(opt);
        }
      }
    });
    return matched;
  };

  // Helper to recursively unescape stringified JSON
  const deepParse = (input: string): unknown => {
    try {
      const fixedInput = input.trim();
      try {
        const p = JSON.parse(fixedInput);
        if (typeof p === "string") return deepParse(p);
        return p;
      } catch {
        const cleaned = fixedInput
          .replace(/\n/g, "\\n")
          .replace(/\r/g, "\\r")
          .replace(/\t/g, "\\t");
        try {
          const p = JSON.parse(cleaned);
          if (typeof p === "string") return deepParse(p);
          return p;
        } catch {
          if (cleaned.includes("&quot;")) {
            const unquoted = cleaned.replace(/&quot;/g, '"');
            try {
              const p = JSON.parse(unquoted);
              if (typeof p === "string") return deepParse(p);
              return p;
            } catch {}
          }
          if (cleaned.includes('\\"')) {
            const unescaped = cleaned.replace(/\\+"/g, '"');
            try {
              const p = JSON.parse(unescaped);
              if (typeof p === "string") return deepParse(p);
              return p;
            } catch {}
          }
        }
      }
      throw new Error("Cannot JSON parse");
    } catch {
      let cleaned = input.trim();
      if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
        cleaned = cleaned.slice(1, -1);
      } else {
        if (cleaned.startsWith("[") && !cleaned.endsWith("]"))
          cleaned = cleaned.slice(1);
        if (cleaned.endsWith("]") && !cleaned.startsWith("["))
          cleaned = cleaned.slice(0, -1);
      }
      if (cleaned.startsWith('"') && cleaned.endsWith('"'))
        cleaned = cleaned.slice(1, -1);
      cleaned = cleaned.replace(/\\"/g, '"');
      return cleaned;
    }
  };

  try {
    const parsed = deepParse(str);
    if (Array.isArray(parsed)) {
      const flattened: string[] = [];
      const processItem = (item: unknown) => {
        if (typeof item === "string") {
          if (
            (item.startsWith("[") && item.endsWith("]")) ||
            (item.startsWith("{") && item.endsWith("}"))
          ) {
            try {
              const unescaped = deepParse(item);
              if (Array.isArray(unescaped)) {
                unescaped.forEach(processItem);
              } else {
                flattened.push(String(unescaped));
              }
            } catch {
              flattened.push(String(item));
            }
          } else {
            flattened.push(String(item));
          }
        } else if (Array.isArray(item)) {
          item.forEach(processItem);
        } else {
          flattened.push(String(item));
        }
      };
      parsed.forEach(processItem);
      return resolveArrayWithOptionsContext(flattened, optionsContext);
    }

    if (typeof parsed === "string") {
      if (optionsContext && optionsContext.length > 0) {
        const contextual = matchFromOptionsContext(parsed, optionsContext);
        if (contextual.length > 0) return contextual;
      }

      if (parsed.includes("|||")) {
        return resolveArrayWithOptionsContext(
          parsed
            .split("|||")
            .map((s) => s.trim())
            .filter(Boolean),
          optionsContext,
        );
      }

      if (
        parsed.startsWith("<") &&
        parsed.endsWith(">") &&
        !parsed.includes('","')
      ) {
        return [parsed.trim()];
      }

      if (parsed.includes('","') || parsed.includes('", "')) {
        return resolveArrayWithOptionsContext(
          parsed
            .split(/",\s*"/)
            .map((s) => s.replace(/^"|"$/g, "").trim())
            .filter(Boolean),
          optionsContext,
        );
      }

      if (parsed.includes("<") && parsed.includes(">")) {
        return [parsed.trim()];
      }

      return resolveArrayWithOptionsContext(
        parsed
          .split(",")
          .map((s) => {
            let trimmed = s.trim();
            if (trimmed.startsWith('"') && trimmed.endsWith('"'))
              trimmed = trimmed.slice(1, -1);
            return trimmed.replace(/\\"/g, '"');
          })
          .filter(Boolean),
        optionsContext,
      );
    }
    return [resolveItemWithOptionsContext(String(parsed), optionsContext)];
  } catch {
    /* ignore */
  }

  if (optionsContext && optionsContext.length > 0) {
    const contextual = matchFromOptionsContext(str, optionsContext);
    if (contextual.length > 0) return contextual;
  }

  if (str.includes("|||")) {
    return resolveArrayWithOptionsContext(
      str
        .split("|||")
        .map((s) => s.trim())
        .filter(Boolean),
      optionsContext,
    );
  }

  if (str.startsWith("<") && str.endsWith(">") && !str.includes('","')) {
    return [str.trim()];
  }

  if (str.includes('","') || str.includes('", "')) {
    return resolveArrayWithOptionsContext(
      str
        .replace(/^\[|\]$/g, "")
        .split(/",\s*"/)
        .map((s) => s.replace(/^"|"$/g, "").trim())
        .filter(Boolean),
      optionsContext,
    );
  }

  if (str.includes("<") && str.includes(">")) {
    return [str.trim()];
  }

  let cleanStr = str.trim();
  if (cleanStr.startsWith("[") && cleanStr.endsWith("]")) {
    cleanStr = cleanStr.slice(1, -1);
  }

  return resolveArrayWithOptionsContext(
    cleanStr
      .split(",")
      .map((s) => {
        let trimmed = s.trim();
        if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
          trimmed = trimmed.slice(1, -1);
        }
        trimmed = trimmed.replace(/\\"/g, '"');
        return trimmed;
      })
      .filter((s) => s !== ""),
    optionsContext,
  );
};

// --- HELPER: Normalize Answer String ---
const NORMALIZE_CACHE = new Map<string, string>();
const NORMALIZE_CACHE_MAX = 3000;

export const normalize = (str: string, qType: string) => {
  const s = String(str || "").trim();
  const cacheKey = `${qType}\u0000${s}`;
  const cached = NORMALIZE_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;

  let result: string;

  // For short answers, we want to be very aggressive in stripping HTML
  if (qType === "FILL_IN_THE_BLANK") {
    result = s
      .replace(/<[^>]*>?/gm, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  } else if (!s.includes("math-visual") && !s.includes("<img")) {
    let html = s
      .replace(/&nbsp;|\u00A0/g, " ")
      .replace(/>\s+</g, "><")
      .replace(/\s+/g, " ")
      .trim();

    if (
      html.startsWith("<p>") &&
      html.endsWith("</p>") &&
      (html.match(/<p>/g) || []).length === 1
    ) {
      html = html.substring(3, html.length - 4).trim();
    }
    result = html;
  } else {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(s, "text/html");
      const div = doc.body;

      div.querySelectorAll(".math-visual").forEach((el) => {
        const latex = el.getAttribute("data-latex");
        if (latex) {
          el.replaceWith(doc.createTextNode(`$${latex}$`));
        } else {
          while (el.firstChild) {
            el.parentNode?.insertBefore(el.firstChild, el);
          }
          el.parentNode?.removeChild(el);
        }
      });

      div.querySelectorAll("img").forEach((img) => {
        const src = img.getAttribute("src");
        const alt = img.getAttribute("alt");

        while (img.attributes.length > 0) {
          img.removeAttribute(img.attributes[0].name);
        }

        if (src) img.setAttribute("src", src);
        if (alt) img.setAttribute("alt", alt);
      });

      let html = div.innerHTML
        .replace(/&nbsp;|\u00A0/g, " ")
        .replace(/>\s+</g, "><")
        .replace(/\s+/g, " ")
        .trim();

      if (
        html.startsWith("<p>") &&
        html.endsWith("</p>") &&
        (html.match(/<p>/g) || []).length === 1
      ) {
        html = html.substring(3, html.length - 4).trim();
      }

      result = html;
    } catch {
      result = s.replace(/\s+/g, " ").trim();
    }
  }

  if (NORMALIZE_CACHE.size >= NORMALIZE_CACHE_MAX) {
    const firstKey = NORMALIZE_CACHE.keys().next().value;
    if (firstKey !== undefined) NORMALIZE_CACHE.delete(firstKey);
  }
  NORMALIZE_CACHE.set(cacheKey, result);
  return result;
};

export type QuestionAnswerStatus = "CORRECT" | "WRONG" | "EMPTY";

const toCanonicalComplexToken = (
  item: string,
  optionsContext?: string[],
): string => {
  if (optionsContext && optionsContext.length > 0) {
    const idx = optionsContext.findIndex((opt) =>
      isAnswerMatch(item, opt, "COMPLEX_MULTIPLE_CHOICE", optionsContext),
    );
    if (idx !== -1) {
      return `__OPT_IDX_${idx}__`;
    }
  }
  return normalize(item, "COMPLEX_MULTIPLE_CHOICE");
};

export const isComplexMultipleChoiceMatch = (
  studentAnswer: string | undefined | null,
  correctAnswer: string | undefined | null,
  optionsContext?: string[],
): boolean => {
  const sList = parseList(String(studentAnswer || ""), optionsContext);
  const cList = parseList(String(correctAnswer || ""), optionsContext);
  if (sList.length === 0 || cList.length === 0) return false;

  const sSet = new Set(
    sList.map((a) => toCanonicalComplexToken(a, optionsContext)).filter(Boolean),
  );
  const cSet = new Set(
    cList.map((a) => toCanonicalComplexToken(a, optionsContext)).filter(Boolean),
  );

  return sSet.size > 0 && sSet.size === cSet.size && [...sSet].every((x) => cSet.has(x));
};

export const parseFlexibleBool = (val: unknown): boolean | undefined => {
  if (val === true) return true;
  if (val === false) return false;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    if (s === "true" || s === "benar" || s === "1" || s === "ya") return true;
    if (s === "false" || s === "salah" || s === "0" || s === "tidak") return false;
  }
  if (val === 1) return true;
  if (val === 0) return false;
  return undefined;
};

/**
 * Evaluasi status kebenaran jawaban satu butir soal untuk semua tipe soal
 * (PG, PG Kompleks, Benar/Salah, Menjodohkan, Isian Singkat, Esai, serta koreksi manual & bobot kustom).
 */
export const evaluateQuestionAnswerStatus = (
  q: Question,
  studentAnswers: Record<string, string> | undefined | null,
): QuestionAnswerStatus => {
  const answers = studentAnswers || {};

  // 1. Hormati koreksi manual guru (_grade_*) terlebih dahulu
  const manualGradeKey = `_grade_${q.id}`;
  const manualGrade = answers[manualGradeKey];
  if (manualGrade) {
    return manualGrade === "CORRECT" ? "CORRECT" : "WRONG";
  }

  // 2. Soal non-skor tidak dievaluasi benar/salah
  if (q.questionType === "INFO" || q.questionType === "QUESTIONNAIRE") {
    return "EMPTY";
  }

  const rawAns = answers[q.id];
  if (rawAns === undefined || rawAns === null) return "EMPTY";
  const ansStr = String(rawAns).trim();
  if (ansStr === "") return "EMPTY";

  if (q.questionType === "MULTIPLE_CHOICE") {
    if (q.useCustomWeights && q.options && q.optionWeights && q.optionWeights.length > 0) {
      const maxW = Math.max(...q.optionWeights);
      if (maxW > 0) {
        const selectedIdx = q.options.findIndex((opt) =>
          isAnswerMatch(opt, ansStr, "MULTIPLE_CHOICE", q.options),
        );
        return selectedIdx !== -1 && (q.optionWeights[selectedIdx] || 0) === maxW
          ? "CORRECT"
          : "WRONG";
      }
    }
    return q.correctAnswer &&
      isAnswerMatch(q.correctAnswer, ansStr, "MULTIPLE_CHOICE", q.options)
      ? "CORRECT"
      : "WRONG";
  }

  if (q.questionType === "FILL_IN_THE_BLANK") {
    return q.correctAnswer &&
      isAnswerMatch(q.correctAnswer, ansStr, "FILL_IN_THE_BLANK", q.options)
      ? "CORRECT"
      : "WRONG";
  }

  if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
    const sList = parseList(ansStr, q.options);
    if (sList.length === 0) return "EMPTY";

    if (q.useCustomWeights && q.options && q.optionWeights && q.optionWeights.length > 0) {
      const maxQScore = q.optionWeights.reduce((sum, w) => sum + (w > 0 ? w : 0), 0);
      if (maxQScore > 0) {
        let qScore = 0;
        q.options.forEach((opt, idx) => {
          if (sList.some((s) => isAnswerMatch(s, opt, "COMPLEX_MULTIPLE_CHOICE", q.options))) {
            qScore += q.optionWeights![idx] || 0;
          }
        });
        return qScore >= maxQScore ? "CORRECT" : "WRONG";
      }
    }

    return isComplexMultipleChoiceMatch(ansStr, q.correctAnswer, q.options)
      ? "CORRECT"
      : "WRONG";
  }

  if (q.questionType === "TRUE_FALSE") {
    let rows = q.trueFalseRows;
    if ((!rows || rows.length === 0) && q.correctAnswer) {
      try {
        const parsedKey = JSON.parse(q.correctAnswer);
        if (Array.isArray(parsedKey)) rows = parsedKey;
      } catch {
        /* ignore */
      }
    }
    try {
      const ansObj = JSON.parse(ansStr);
      if (!ansObj || typeof ansObj !== "object") return "EMPTY";
      const hasNonEmptyValue = Object.values(ansObj as Record<string, unknown>).some(
        (v) => v !== null && v !== undefined && String(v).trim().length > 0,
      );
      if (!hasNonEmptyValue) return "EMPTY";
      if (!rows || rows.length === 0) return "WRONG";

      if (
        q.useCustomWeights &&
        rows.some((r) => r.trueWeight !== undefined || r.falseWeight !== undefined)
      ) {
        const maxQScore = rows.reduce(
          (sum, r) => sum + Math.max(r.trueWeight || 0, r.falseWeight || 0),
          0,
        );
        if (maxQScore > 0) {
          let qScore = 0;
          rows.forEach((row, idx) => {
            const val = parseFlexibleBool(ansObj[idx]);
            if (val === true) qScore += row.trueWeight || 0;
            else if (val === false) qScore += row.falseWeight || 0;
          });
          return qScore >= maxQScore ? "CORRECT" : "WRONG";
        }
      }

      const allCorrect = rows.every((row, idx) => {
        const studentBool = parseFlexibleBool(ansObj[idx]);
        if (studentBool === undefined) return false;
        return studentBool === Boolean(row.answer);
      });
      return allCorrect ? "CORRECT" : "WRONG";
    } catch {
      return "WRONG";
    }
  }

  if (q.questionType === "MATCHING") {
    let pairs = q.matchingPairs;
    if ((!pairs || pairs.length === 0) && q.correctAnswer) {
      try {
        const parsedKey = JSON.parse(q.correctAnswer);
        if (Array.isArray(parsedKey)) pairs = parsedKey;
      } catch {
        /* ignore */
      }
    }
    try {
      const ansObj = JSON.parse(ansStr);
      if (!ansObj || typeof ansObj !== "object") return "EMPTY";
      const hasNonEmptyValue = Object.values(ansObj as Record<string, unknown>).some(
        (v) => v !== null && v !== undefined && String(v).trim().length > 0,
      );
      if (!hasNonEmptyValue) return "EMPTY";
      if (!pairs || pairs.length === 0) return "WRONG";

      const allCorrect = pairs.every((pair, idx) => {
        if (ansObj[idx] === undefined || ansObj[idx] === null || String(ansObj[idx]).trim() === "") {
          return false;
        }
        return isAnswerMatch(String(pair.right || ""), String(ansObj[idx]), "MATCHING");
      });
      return allCorrect ? "CORRECT" : "WRONG";
    } catch {
      return "WRONG";
    }
  }

  return "WRONG";
};

/**
 * Mengubah jawaban siswa mentah (termasuk huruf opsi, array PGK, atau JSON Benar/Salah & Menjodohkan)
 * menjadi ringkasan teks bersih yang mudah dibaca oleh guru maupun AI luar.
 */
export const formatStudentAnswerSummary = (
  q: Question,
  rawAns: unknown,
): string => {
  if (rawAns === null || rawAns === undefined) return "";
  const rawStr = String(rawAns).trim();
  if (!rawStr) return "";

  const cleanText = (val: unknown): string =>
    String(val ?? "")
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " [Diagram Visual 2D] ")
      .replace(/<img\b[^>]*>/gi, " [Gambar] ")
      .replace(/<[^>]*>/g, " ")
      .replace(/&nbsp;|\u00A0/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/\s+/g, " ")
      .trim();

  if (q.questionType === "MULTIPLE_CHOICE" && q.options && q.options.length > 0) {
    const idx = q.options.findIndex((opt) =>
      isAnswerMatch(rawStr, opt, "MULTIPLE_CHOICE", q.options),
    );
    if (idx !== -1) {
      const letter = String.fromCharCode(65 + idx);
      const optPlain = cleanText(q.options[idx]);
      return optPlain ? `${letter}. ${optPlain}` : letter;
    }
  }

  if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
    const items = parseList(rawStr, q.options);
    if (items.length > 0) {
      return items.map((item) => cleanText(item)).filter(Boolean).join(", ");
    }
  }

  if (q.questionType === "TRUE_FALSE") {
    try {
      const parsed = JSON.parse(rawStr);
      if (parsed && typeof parsed === "object") {
        const trueLabel = q.categoryLabels?.[0] || "Benar";
        const falseLabel = q.categoryLabels?.[1] || "Salah";
        const rows = q.trueFalseRows || [];
        const entries =
          rows.length > 0
            ? rows.map((_, i) => {
                const b = parseFlexibleBool(parsed[i]);
                return `P${i + 1}: ${b === true ? trueLabel : b === false ? falseLabel : "-"}`;
              })
            : Object.entries(parsed).map(([k, v]) => {
                const b = parseFlexibleBool(v);
                const idxNum = Number(k);
                const labelPrefix = Number.isFinite(idxNum) ? `P${idxNum + 1}` : k;
                return `${labelPrefix}: ${b === true ? trueLabel : b === false ? falseLabel : String(v)}`;
              });
        return entries.join(", ");
      }
    } catch {
      /* fallback to cleanText */
    }
  }

  if (q.questionType === "MATCHING") {
    try {
      const parsed = JSON.parse(rawStr);
      if (parsed && typeof parsed === "object") {
        const pairs = q.matchingPairs || [];
        const entries =
          pairs.length > 0
            ? pairs.map(
                (p, i) => `${cleanText(p.left)} -> ${cleanText(parsed[i] ?? "-")}`,
              )
            : Object.entries(parsed).map(([k, v]) => `${k} -> ${cleanText(v)}`);
        return entries.join(", ");
      }
    } catch {
      /* fallback to cleanText */
    }
  }

  return cleanText(rawStr);
};

// --- ANALYTICS ENGINE (Pure Functions) ---

export const calculateAggregateStats = (exam: Exam, results: Result[]) => {
  const catMap: Record<string, { total: number; correct: number }> = {};
  const lvlMap: Record<string, { total: number; correct: number }> = {};

  // 1. Initialize Maps
  exam.questions.forEach((q) => {
    if (q.questionType === "INFO" || q.questionType === "QUESTIONNAIRE") return;
    const cat =
      q.category && q.category.trim() !== ""
        ? q.category.trim()
        : "Tanpa Kategori";
    const lvl = q.level && q.level.trim() !== "" ? q.level.trim() : "Umum";

    if (!catMap[cat]) catMap[cat] = { total: 0, correct: 0 };
    if (!lvlMap[lvl]) lvlMap[lvl] = { total: 0, correct: 0 };

    // 2. Iterate Results
    results.forEach((r) => {
      catMap[cat].total++;
      lvlMap[lvl].total++;
      if (evaluateQuestionAnswerStatus(q, r.answers) === "CORRECT") {
        catMap[cat].correct++;
        lvlMap[lvl].correct++;
      }
    });
  });

  // 3. Process to Array
  const processMap = (
    map: Record<string, { total: number; correct: number }>,
  ) =>
    Object.entries(map)
      .map(([name, data]) => ({
        name,
        percentage:
          data.total > 0 ? Math.round((data.correct / data.total) * 100) : 0,
        totalAttempt: data.total,
        totalCorrect: data.correct,
      }))
      .sort((a, b) => b.percentage - a.percentage);

  return {
    categoryStats: processMap(catMap),
    levelStats: processMap(lvlMap),
  };
};

export const parseValidKkmValue = (rawKkm: unknown): number | undefined => {
  if (typeof rawKkm === "number") {
    return Number.isFinite(rawKkm) && rawKkm > 0 ? rawKkm : undefined;
  }
  if (typeof rawKkm === "string") {
    const trimmed = rawKkm.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
};

export const analyzeStudentPerformance = (
  exam: Exam,
  result: Result,
): StudentAnalysis => {
  const statsMap: Record<string, { total: number; correct: number }> = {};

  // 1. Calculate Stats per Category
  exam.questions.forEach((q) => {
    if (q.questionType === "INFO" || q.questionType === "QUESTIONNAIRE") return;

    const category =
      q.category && q.category.trim() !== "" ? q.category.trim() : "Umum";

    if (!statsMap[category]) {
      statsMap[category] = { total: 0, correct: 0 };
    }

    statsMap[category].total += 1;

    const isCorrect = evaluateQuestionAnswerStatus(q, result.answers) === "CORRECT";

    if (isCorrect) {
      statsMap[category].correct += 1;
    }
  });

  // 2. Convert to Array & Sort
  const stats: CategoryStat[] = Object.entries(statsMap)
    .map(([name, data]) => ({
      name,
      total: data.total,
      correct: data.correct,
      percentage: Math.round((data.correct / data.total) * 100),
    }))
    .sort((a, b) => b.percentage - a.percentage); // Sort highest to lowest

  // 3. Identify Weakest/Strongest
  const strongestCategory = stats.length > 0 ? stats[0].name : null;
  const weakestCategory =
    stats.length > 0 ? stats[stats.length - 1].name : null;
  const weakestScore =
    stats.length > 0 ? stats[stats.length - 1].percentage : 0;

  // 4. Generate Recommendation
  const totalQuestionsScored = Object.values(statsMap).reduce(
    (acc, curr) => acc + curr.total,
    0,
  );
  const totalCorrectScored = Object.values(statsMap).reduce(
    (acc, curr) => acc + curr.correct,
    0,
  );
  const calculatedScore =
    totalQuestionsScored > 0
      ? Math.round((totalCorrectScored / totalQuestionsScored) * 100)
      : 0;

  const isOlympiad = !!exam.config?.isOlympiadMode;

  // Use result.score whenever it is a valid finite number (including 0 and negative Olympiad scores)
  const score =
    typeof result.score === "number" && Number.isFinite(result.score)
      ? Math.round(result.score) || 0
      : calculatedScore;

  let recommendation = "";

  if (isOlympiad) {
    const correctMult = Number(exam.config?.olympiadScoring?.correctMultiplier ?? 4);
    const wrongMult = Number(exam.config?.olympiadScoring?.wrongMultiplier ?? -1);
    const maxScore = exam.questions
      .filter((q) => q.questionType !== "INFO" && q.questionType !== "QUESTIONNAIRE")
      .reduce((sum, q) => sum + (q.scoreWeight || 1) * correctMult, 0) || 100;
    const tier = getOlympiadMedalTier(score, maxScore);

    if (tier.tier === "GOLD") {
      recommendation = `Prestasi Luar Biasa (Medali Emas 🥇). Tingkat akurasi penalaran olimpiade sangat tinggi (${Math.round((score / maxScore) * 100)}%). Pertahankan performa untuk level kompetisi nasional!`;
    } else if (tier.tier === "SILVER") {
      recommendation = `Prestasi Sangat Baik (Medali Perak 🥈). Pemahaman konsep kompetisi sudah matang (${Math.round((score / maxScore) * 100)}%). Tingkatkan ketelitian pada materi kompleks untuk merebut Emas!`;
    } else if (tier.tier === "BRONZE") {
      recommendation = `Prestasi Baik (Medali Perunggu 🥉). Konsep dasar olimpiade telah dikuasai dengan baik (${Math.round((score / maxScore) * 100)}%). Perbanyak latihan variasi soal tantangan dan manajemen waktu.`;
    } else {
      if (score < 0) {
        recommendation = `Perlu Evaluasi Taktik (Peserta 🎗️). Penalti salah (${wrongMult}) melebihi akumulasi poin benar. Berhati-hatilah dalam berspekulasi dan prioritaskan soal yang paling Anda yakini.`;
      } else {
        recommendation = `Terus Berjuang (Peserta 🎗️). Pemahaman awal telah terbangun. Perdalam latihan soal olimpiade setingkat kompetisi dan kurangi kesalahan tebakan agar tidak terkena penalti nilai.`;
      }
    }
  } else {
    const kkm = parseValidKkmValue(exam.config?.kkm) ?? null;

    if (kkm !== null) {
      // Guru secara eksplisit mengatur KKM
      if (score < kkm) {
        recommendation = `Perlu Remedial. Nilai belum mencapai KKM (${kkm}). Fokus ulangi materi yang belum tuntas.`;
      } else if (score >= 95) {
        recommendation =
          "Istimewa (Sempurna). Siap untuk materi pengayaan atau tingkat lanjut.";
      } else if (score >= 80) {
        recommendation =
          "Sangat Baik. Pertahankan prestasi dan bantu teman sebagai Tutor Sebaya.";
      } else {
        recommendation =
          weakestCategory && weakestScore < 100
            ? `Tuntas KKM. Tingkatkan pemahaman pada materi "${weakestCategory}" (${weakestScore}%).`
            : "Tuntas KKM. Terus pertahankan dan tingkatkan pemahaman materi.";
      }
    } else {
      // Guru TIDAK mengatur KKM -> Jangan tampilkan kata 'Perlu Remedial'
      if (score >= 95) {
        recommendation =
          "Istimewa (Sempurna). Pemahaman materi sangat baik dan memuaskan.";
      } else if (score >= 80) {
        recommendation =
          "Sangat Baik. Pertahankan prestasimu dan terus giat belajar.";
      } else if (score >= 60) {
        recommendation =
          weakestCategory && weakestScore < 100
            ? `Cukup Baik. Tingkatkan pemahaman pada materi "${weakestCategory}" (${weakestScore}%).`
            : "Cukup Baik. Terus tingkatkan pemahaman materi.";
      } else {
        recommendation =
          weakestCategory && weakestScore < 100
            ? `Perlu Peningkatan. Fokus pelajari materi "${weakestCategory}" (${weakestScore}%) secara lebih mendalam.`
            : "Perlu Peningkatan. Fokus ulangi dan pelajari materi dasar secara berkala.";
      }
    }
  }

  return { stats, weakestCategory, strongestCategory, recommendation };
};

// --- COMPUTER VISION HELPERS ---

// STRATEGI HIBRIDA (WebP + Smart Resize Loop)
export const compressImage = (
  dataUrl: string,
  quality = 0.7,
  maxWidth = 800,
  maxSizeBytes = 150 * 1024,
): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      let currentQuality = quality;

      // 1. Initial Resize (Dimension Cap)
      if (width > maxWidth) {
        height = Math.round((height * maxWidth) / width);
        width = maxWidth;
      }

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);

      // Fungsi proses encoding
      const process = (w: number, h: number, q: number): string => {
        canvas.width = w;
        canvas.height = h;
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, w, h);
        // Gunakan 'high' smoothing karena resolusi mungkin kecil
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, w, h);
        return canvas.toDataURL("image/webp", q);
      };

      let resultUrl = process(width, height, currentQuality);

      // 2. Iterative Compression Loop (Target Size Check)
      const targetLength = Math.ceil(maxSizeBytes * 1.37);
      let attempts = 0;
      const maxAttempts = 6;

      while (resultUrl.length > targetLength && attempts < maxAttempts) {
        if (currentQuality > 0.5) {
          currentQuality -= 0.1;
        } else {
          width = Math.floor(width * 0.9);
          height = Math.floor(height * 0.9);
        }
        resultUrl = process(width, height, currentQuality);
        attempts++;
      }

      resolve(resultUrl);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
};

export const cropImage = (
  sourceImage: CanvasImageSource,
  x: number,
  y: number,
  w: number,
  h: number,
): Promise<string> => {
  return new Promise((resolve) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx || w <= 0 || h <= 0) return resolve("");

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);

    try {
      ctx.drawImage(sourceImage, x, y, w, h, 0, 0, w, h);
      // Gunakan WebP untuk hasil crop
      resolve(canvas.toDataURL("image/webp", 0.7));
    } catch {
      resolve("");
    }
  });
};

export const addWhitePadding = (
  dataUrl: string,
  padding: number = 10,
): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height + padding * 2;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, padding);
      // Gunakan WebP
      resolve(canvas.toDataURL("image/webp", 0.7));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
};

export const refineImageContent = (dataUrl: string): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);

      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;
      const w = canvas.width;
      const h = canvas.height;

      const isInk = (idx: number) =>
        data[idx] < 200 && data[idx + 1] < 200 && data[idx + 2] < 200;

      // Despeckle logic
      const originalData = new Uint8ClampedArray(data);
      const checkOriginalInk = (idx: number) =>
        originalData[idx] < 200 &&
        originalData[idx + 1] < 200 &&
        originalData[idx + 2] < 200;

      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = (y * w + x) * 4;
          if (checkOriginalInk(idx)) {
            let neighbors = 0;
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const nIdx = ((y + dy) * w + (x + dx)) * 4;
                if (checkOriginalInk(nIdx)) neighbors++;
              }
            }
            if (neighbors < 2) {
              data[idx] = 255;
              data[idx + 1] = 255;
              data[idx + 2] = 255;
            }
          }
        }
      }

      // Edge Artifact Removal
      const edgeThreshold = 6;
      for (let x = 0; x < w; x++) {
        if (x > edgeThreshold && x < w - edgeThreshold) continue;
        let colInkCount = 0;
        for (let y = 0; y < h; y++) {
          const idx = (y * w + x) * 4;
          if (isInk(idx)) colInkCount++;
        }
        if (colInkCount > h * 0.4) {
          for (let y = 0; y < h; y++) {
            const idx = (y * w + x) * 4;
            data[idx] = 255;
            data[idx + 1] = 255;
            data[idx + 2] = 255;
          }
        }
      }

      // Re-Calculate Bounds
      let minX = w,
        maxX = 0,
        minY = h,
        maxY = 0;
      let hasContent = false;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = (y * w + x) * 4;
          if (isInk(idx)) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            hasContent = true;
          }
        }
      }

      if (!hasContent) {
        resolve(dataUrl);
        return;
      }

      ctx.putImageData(imageData, 0, 0);

      const pad = 8;
      const cropX = Math.max(0, minX - pad);
      const cropY = Math.max(0, minY - pad);
      const cropW = Math.min(w, maxX + pad) - cropX;
      const cropH = Math.min(h, maxY + pad) - cropY;

      if (cropW <= 0 || cropH <= 0) {
        resolve(dataUrl);
        return;
      }

      const finalCanvas = document.createElement("canvas");
      finalCanvas.width = cropW;
      finalCanvas.height = cropH;
      const fCtx = finalCanvas.getContext("2d");
      if (fCtx) {
        fCtx.fillStyle = "#FFFFFF";
        fCtx.fillRect(0, 0, cropW, cropH);
        fCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
        // Output WebP
        resolve(finalCanvas.toDataURL("image/webp", 0.7));
      } else {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
};

// --- PDF PROCESSING ---

export const convertPdfToImages = (
  file: File,
  scale = 2.0,
): Promise<string[]> => {
  // Increased scale for preview
  return new Promise((resolve, reject) => {
    const pdfjsLib = (
      window as unknown as {
        pdfjsLib: {
          getDocument: (opts: unknown) => { promise: Promise<unknown> };
        };
      }
    ).pdfjsLib;
    if (!pdfjsLib) return reject(new Error("Pustaka PDF belum siap."));

    const reader = new FileReader();
    reader.onload = async (e) => {
      if (!e.target?.result) return reject(new Error("Gagal membaca file."));
      try {
        // Set verbosity to 0 to suppress warnings (like "TT: undefined function: 32")
        const doc = (await pdfjsLib.getDocument({
          data: e.target.result as ArrayBuffer,
          verbosity: 0,
        }).promise) as {
          numPages: number;
          getPage: (
            i: number,
          ) => Promise<{
            getViewport: (opts: { scale: number }) => {
              height: number;
              width: number;
            };
            render: (opts: {
              canvasContext: CanvasRenderingContext2D;
              viewport: { height: number; width: number };
            }) => { promise: Promise<void> };
          }>;
        };

        const images: string[] = [];
        // Only render first few pages for preview to save memory
        const pagesToRender = Math.min(doc.numPages, 3);
        for (let i = 1; i <= pagesToRender; i++) {
          const page = await doc.getPage(i);
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          canvas.height = viewport.height;
          canvas.width = viewport.width;

          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({ canvasContext: ctx, viewport }).promise;
          // Gunakan WebP untuk preview
          images.push(canvas.toDataURL("image/webp", 0.7));
        }
        resolve(images);
      } catch {
        reject(new Error("Gagal mengonversi PDF."));
      }
    };
    reader.readAsArrayBuffer(file);
  });
};

export const extractTextFromPdf = async (file: File): Promise<string> => {
  const pdfjsLib = (
    window as unknown as {
      pdfjsLib: {
        getDocument: (opts: unknown) => {
          promise: Promise<{
            numPages: number;
            getPage: (
              i: number,
            ) => Promise<{
              getTextContent: () => Promise<{ items: { str: string }[] }>;
            }>;
          }>;
        };
      };
    }
  ).pdfjsLib;
  if (!pdfjsLib) throw new Error("Pustaka PDF belum siap.");

  // Set verbosity to 0
  const doc = await pdfjsLib.getDocument({
    data: await file.arrayBuffer(),
    verbosity: 0,
  }).promise;

  let fullText = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map((item) => item.str).join(" ");
    fullText += pageText + "\n\n";
  }
  return fullText;
};

// --- GEOMETRIC PDF PARSER ENGINE ---

export const parsePdfAndAutoCrop = async (file: File): Promise<Question[]> => {
  const pdfjsLib = (
    window as unknown as {
      pdfjsLib: {
        getDocument: (opts: unknown) => {
          promise: Promise<{
            numPages: number;
            getPage: (
              i: number,
            ) => Promise<{
              getViewport: (opts: unknown) => { width: number; height: number };
              render: (opts: unknown) => { promise: Promise<void> };
              getTextContent: () => Promise<{
                items: {
                  str: string;
                  height?: number;
                  width?: number;
                  transform: number[];
                }[];
              }>;
            }>;
          }>;
        };
      };
    }
  ).pdfjsLib;
  if (!pdfjsLib) throw new Error("Pustaka PDF belum siap.");

  // Set verbosity to 0
  const doc = await pdfjsLib.getDocument({
    data: await file.arrayBuffer(),
    verbosity: 0,
  }).promise;

  const numPages = doc.numPages;
  // High Quality Scale for Cropping
  const SCALE = 2.0;

  const pagesData: PageData[] = [];
  const allLines: VisualLine[] = [];

  // --- STEP 1: RENDER PAGES & ASSEMBLE LINES ---
  for (let i = 1; i <= numPages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: SCALE });

    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;

    pagesData.push({ canvas, width: viewport.width, height: viewport.height });

    const textContent = await page.getTextContent();

    const items = textContent.items
      .map((item) => {
        const h = (item.height || 10) * SCALE;
        const w = (item.width || 0) * SCALE;
        const pdfY = item.transform[5] * SCALE;
        const top = viewport.height - pdfY - h;
        return {
          str: item.str,
          x: item.transform[4] * SCALE,
          top: top,
          bottom: top + h,
          height: h,
          width: w,
        };
      })
      .sort((a, b) => {
        const yDiff = a.top - b.top;
        if (Math.abs(yDiff) < 5) return a.x - b.x;
        return yDiff;
      });

    let currentLine: VisualLine | null = null;
    items.forEach((item) => {
      if (item.top > viewport.height * 0.94) return; // Footer
      if (item.top < viewport.height * 0.04) return; // Header

      if (!currentLine) {
        currentLine = {
          text: item.str,
          pageIdx: i - 1,
          top: item.top,
          bottom: item.bottom,
          left: item.x,
          width: item.width,
          height: item.height,
        };
      } else {
        const verticalDist = Math.abs(item.top - currentLine.top);
        const isSameLine =
          verticalDist < Math.max(currentLine.height * 0.8, 15);
        if (isSameLine) {
          const space = item.x - (currentLine.left + currentLine.width);
          currentLine.text += (space > 4 ? " " : "") + item.str;
          currentLine.top = Math.min(currentLine.top, item.top);
          currentLine.bottom = Math.max(currentLine.bottom, item.bottom);
          currentLine.height = Math.max(currentLine.height, item.height);
          currentLine.width = item.x + item.width - currentLine.left;
        } else {
          allLines.push(currentLine);
          currentLine = {
            text: item.str,
            pageIdx: i - 1,
            top: item.top,
            bottom: item.bottom,
            left: item.x,
            width: item.width,
            height: item.height,
          };
        }
      }
    });
    if (currentLine) allLines.push(currentLine);
  }

  // --- STEP 2: DETECT ANCHORS ---
  const anchors: Anchor[] = [];
  const qRegex = /^\s*(\d+)[.)]/;
  const optRegex = /^\s*([a-eA-E])[.)]/;

  allLines.forEach((line) => {
    const text = line.text.trim();
    const qMatch = text.match(qRegex);
    const optMatch = text.match(optRegex);

    if (qMatch) {
      anchors.push({
        type: "QUESTION",
        id: qMatch[1],
        pageIdx: line.pageIdx,
        text: text,
        x: line.left,
        y: line.top,
        bottom: line.bottom,
        lineHeight: line.height,
      });
    } else if (optMatch) {
      anchors.push({
        type: "OPTION",
        id: optMatch[1].toUpperCase(),
        pageIdx: line.pageIdx,
        text: text,
        x: line.left,
        y: line.top,
        bottom: line.bottom,
        lineHeight: line.height,
      });
    }
  });

  anchors.sort((a, b) => {
    if (a.pageIdx !== b.pageIdx) return a.pageIdx - b.pageIdx;
    if (Math.abs(a.y - b.y) > 10) return a.y - b.y; // Row priority
    return a.x - b.x;
  });

  // --- STEP 3: BUILD GRID & CROP BOUNDS ---
  const questions: Question[] = [];
  let currentQObj: Partial<Question> = {};
  let currentOptions: { id: string; promise: Promise<string> }[] = [];

  const getCropRect = (anchor: Anchor) => {
    const pageData = pagesData[anchor.pageIdx];
    const PADDING = 5;
    const MIN_Y = anchor.y - PADDING;
    const MIN_X = anchor.x - PADDING;

    let limitX = pageData.width;
    if (anchor.type === "OPTION") {
      for (const other of anchors) {
        if (
          other.pageIdx === anchor.pageIdx &&
          Math.abs(other.y - anchor.y) < anchor.lineHeight * 1.5 &&
          other.x > anchor.x + 20
        ) {
          if (other.x < limitX) limitX = other.x;
        }
      }
    }
    const MAX_X = limitX;

    let limitY = pageData.height * 0.94;
    let foundBottomAnchor = false;

    for (const other of anchors) {
      if (other.pageIdx === anchor.pageIdx) {
        if (other.y > anchor.y + 10) {
          if (other.y < limitY) {
            limitY = other.y;
            foundBottomAnchor = true;
          }
        }
      }
    }
    const MAX_Y = limitY;

    return {
      x: MIN_X,
      y: MIN_Y,
      w: MAX_X - MIN_X,
      h: MAX_Y - MIN_Y,
      bottomAnchorFound: foundBottomAnchor,
    };
  };

  const processAnchorCrop = async (
    anchor: Anchor,
    index: number,
  ): Promise<string> => {
    const rect = getCropRect(anchor);
    const pageData = pagesData[anchor.pageIdx];
    let finalImage = "";

    if (rect.bottomAnchorFound || anchor.type === "OPTION") {
      finalImage = await cropImage(
        pageData.canvas,
        rect.x,
        rect.y,
        rect.w,
        rect.h,
      );
    } else {
      const h1 = pageData.height - rect.y - pageData.height * 0.05;
      const img1 = await cropImage(pageData.canvas, rect.x, rect.y, rect.w, h1);

      const nextIndex = index + 1;
      const nextAnchor = anchors[nextIndex];
      if (nextAnchor && nextAnchor.pageIdx === anchor.pageIdx + 1) {
        const page2 = pagesData[nextAnchor.pageIdx];
        const h2 = nextAnchor.y - page2.height * 0.05;
        const img2 = await cropImage(
          page2.canvas,
          0,
          page2.height * 0.05,
          page2.width,
          h2,
        );

        const canvas = document.createElement("canvas");
        const i1 = new Image();
        i1.src = img1;
        const i2 = new Image();
        i2.src = img2;
        await Promise.all([
          new Promise((r) => (i1.onload = r)),
          new Promise((r) => (i2.onload = r)),
        ]);
        canvas.width = Math.max(i1.width, i2.width);
        canvas.height = i1.height + i2.height;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(i1, 0, 0);
          ctx.drawImage(i2, 0, i1.height);
          // Use WebP for combined image
          finalImage = canvas.toDataURL("image/webp", 0.6);
        }
      } else {
        finalImage = img1;
      }
    }

    // Refinement also handles compression
    const refined = await refineImageContent(finalImage);
    return await addWhitePadding(refined, 15);
  };

  for (let i = 0; i < anchors.length; i++) {
    const anchor = anchors[i];

    if (anchor.type === "QUESTION") {
      if (currentQObj.id) {
        questions.push({
          id: currentQObj.id,
          questionText: currentQObj.questionText || "",
          questionType: currentOptions.length > 0 ? "MULTIPLE_CHOICE" : "ESSAY",
          options:
            currentOptions.length > 0
              ? await Promise.all(currentOptions.map((o) => o.promise))
              : undefined,
          correctAnswer:
            currentOptions.length > 0
              ? await currentOptions[0].promise
              : undefined,
          category: "",
          level: "",
        });
      }

      // WRAP IMAGE IN HTML TAG
      const imgData = await processAnchorCrop(anchor, i);
      currentQObj = {
        id: `q-${anchor.id}-${Date.now()}`,
        questionText: `<img src="${imgData}" alt="Soal" style="max-width: 100%; max-height: 50vh; width: auto; height: auto; object-fit: contain; border-radius: 8px; display: block; margin: 10px 0;" />`,
      };
      currentOptions = [];
    } else if (anchor.type === "OPTION") {
      if (currentQObj.id) {
        currentOptions.push({
          id: anchor.id,
          // WRAP IMAGE IN HTML TAG
          promise: processAnchorCrop(anchor, i).then((imgData) => {
            return `<img src="${imgData}" alt="Opsi" style="max-width: 100%; max-height: 50vh; width: auto; height: auto; object-fit: contain; border-radius: 6px; display: block;" />`;
          }),
        });
      }
    }
    await new Promise((r) => setTimeout(r, 0));
  }
  if (currentQObj.id) {
    questions.push({
      id: currentQObj.id,
      questionText: currentQObj.questionText || "",
      questionType: currentOptions.length > 0 ? "MULTIPLE_CHOICE" : "ESSAY",
      options:
        currentOptions.length > 0
          ? await Promise.all(currentOptions.map((o) => o.promise))
          : undefined,
      correctAnswer:
        currentOptions.length > 0 ? await currentOptions[0].promise : undefined,
      category: "",
      level: "",
    });
  }

  return questions;
};

export const parseQuestionsFromPlainText = (text: string): Question[] => {
  // ... existing function implementation ...
  if (!text || !text.trim()) return [];

  const normalizedText = text
    .replace(/\r\n/g, "\n")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, "-")
    .replace(/\u2014/g, "--");

  const lines = normalizedText.split("\n");
  const questions: Question[] = [];
  let currentQuestion: (Partial<Question> & { textParts: string[]; explicitType?: QuestionType; explicitWeight?: number }) | null =
    null;
  let currentOptions: string[] = [];
  let currentOptionWeights: number[] = [];
  let currentAnswerKey: string | undefined = undefined;

  const questionStartPattern =
    /^\s*(?:soal|no\.?|nomor)?\s*(\d+)[.)-\s]\s*(.*)/i;
  const optionStartPattern = /^\s*(?:[([])?\s*([a-eA-E])\s*(?:[)\].])\s+(.*)/;
  const answerKeyPattern =
    /^\s*(?:kunci|jawaban)(?:\s+jawaban)?\s*(?::)?\s*([a-e])\b/i;

  const finalizeCurrentQuestion = () => {
    if (currentQuestion && currentQuestion.textParts.length > 0) {
      let questionText = currentQuestion.textParts.join("\n").trim();
      let finalCorrectAnswer: string | undefined = undefined;
      let questionType: QuestionType = currentQuestion.explicitType || "ESSAY";
      let scoreWeight: number = currentQuestion.explicitWeight || 1;

      // Detect question-level weight in text e.g. [Bobot: 4] or (Bobot: 4)
      const qWeightMatch = questionText.match(/\[(?:bobot|skor|weight):\s*(\d+(?:\.\d+)?)\]|\((?:bobot|skor|weight):\s*(\d+(?:\.\d+)?)\)/i);
      if (qWeightMatch) {
        scoreWeight = parseFloat(qWeightMatch[1] || qWeightMatch[2]);
        questionText = questionText.replace(qWeightMatch[0], "").trim();
      }

      // Detect questionnaire tag in questionText e.g. [KUISIONER] or [ANGKET]
      if (/\[(?:kuisioner|angket|survei|survey|refleksi)\]/i.test(questionText)) {
        questionType = "QUESTIONNAIRE";
        questionText = questionText.replace(/\[(?:kuisioner|angket|survei|survey|refleksi)\]/gi, "").trim();
      }

      // Detect Benar/Salah tag in questionText e.g. [BENAR_SALAH] or [BENAR/SALAH]
      if (/\[(?:benar_salah|benar\/salah|true_false|true\/false)\]/i.test(questionText)) {
        questionType = "TRUE_FALSE";
        questionText = questionText.replace(/\[(?:benar_salah|benar\/salah|true_false|true\/false)\]/gi, "").trim();
      }

      // Process options & weights
      const trimmedOptions: string[] = [];
      const parsedOptionWeights: number[] = [];
      let hasCustomWeights = false;

      currentOptions.forEach((opt, idx) => {
        let cleanOpt = opt.trim();
        const leadMatch = cleanOpt.match(/^\[(\d+)\]\s*/);
        if (leadMatch) {
          const w = parseFloat(leadMatch[1]);
          parsedOptionWeights.push(w);
          hasCustomWeights = true;
          cleanOpt = cleanOpt.substring(leadMatch[0].length).trim();
        } else {
          const optWeightMatch = cleanOpt.match(/(?:\[(?:bobot|skor|weight):\s*(\d+(?:\.\d+)?)\]|\((?:bobot|skor|weight):\s*(\d+(?:\.\d+)?)\)|\[(\d+)\])$/i);
          if (optWeightMatch) {
            const w = parseFloat(optWeightMatch[1] || optWeightMatch[2] || optWeightMatch[3]);
            parsedOptionWeights.push(w);
            hasCustomWeights = true;
            cleanOpt = cleanOpt.substring(0, optWeightMatch.index).trim();
          } else {
            parsedOptionWeights.push(currentOptionWeights[idx] || 0);
          }
        }
        trimmedOptions.push(cleanOpt);
      });

      if (hasCustomWeights && !qWeightMatch) {
        scoreWeight = 1;
      }

      if (questionType === "QUESTIONNAIRE") {
        questions.push({
          id: `q${questions.length + 1}-${Date.now()}`,
          questionText,
          questionType: "QUESTIONNAIRE",
          options: trimmedOptions.length > 0 ? trimmedOptions : [
            "Sangat Tidak Setuju",
            "Tidak Setuju",
            "Ragu-ragu / Netral",
            "Setuju",
            "Sangat Setuju"
          ],
          correctAnswer: "",
          isReflective: true,
          questionnaireFormat: "scale",
          scaleMin: 1,
          scaleMax: 5,
          scaleLabels: ["Sangat Tidak Setuju", "Sangat Setuju"],
          ratingIcon: "star",
          scoreWeight,
          useCustomWeights: hasCustomWeights,
          optionWeights: hasCustomWeights ? parsedOptionWeights : undefined,
          imageUrl: undefined,
          optionImages: undefined,
          category: "",
          level: "",
        });
      } else if (questionType === "TRUE_FALSE") {
        const rows = (trimmedOptions.length > 0 ? trimmedOptions : ["Pernyataan 1", "Pernyataan 2"]).map((opt, idx) => {
          let isTrue = true;
          let rowText = opt;
          if (/\((?:benar|b|true|t)\)$/i.test(rowText)) {
            isTrue = true;
            rowText = rowText.replace(/\((?:benar|b|true|t)\)$/i, "").trim();
          } else if (/\((?:salah|s|false|f)\)$/i.test(rowText)) {
            isTrue = false;
            rowText = rowText.replace(/\((?:salah|s|false|f)\)$/i, "").trim();
          }
          return {
            text: rowText,
            answer: isTrue,
            trueWeight: hasCustomWeights ? (parsedOptionWeights[idx] || (isTrue ? 1 : 0)) : (isTrue ? 1 : 0),
            falseWeight: hasCustomWeights ? (isTrue ? 0 : 1) : 0,
          };
        });

        questions.push({
          id: `q${questions.length + 1}-${Date.now()}`,
          questionText,
          questionType: "TRUE_FALSE",
          trueFalseRows: rows,
          categoryLabels: ["Benar", "Salah"],
          scoreWeight,
          useCustomWeights: hasCustomWeights,
          imageUrl: undefined,
          optionImages: undefined,
          category: "",
          level: "",
        });
      } else {
        if (trimmedOptions.length > 0) {
          questionType = "MULTIPLE_CHOICE";
          if (currentAnswerKey) {
            const keyChar = currentAnswerKey.trim().toLowerCase();
            const keyIndex = keyChar.charCodeAt(0) - "a".charCodeAt(0);
            if (keyIndex >= 0 && keyIndex < trimmedOptions.length) {
              finalCorrectAnswer = trimmedOptions[keyIndex];
            }
          }
        } else if (currentAnswerKey) {
          questionType = "FILL_IN_THE_BLANK";
          finalCorrectAnswer = currentAnswerKey.trim();
        }

        questions.push({
          id: `q${questions.length + 1}-${Date.now()}`,
          questionText,
          questionType,
          options: trimmedOptions.length > 0 ? trimmedOptions : undefined,
          correctAnswer: finalCorrectAnswer,
          scoreWeight,
          useCustomWeights: hasCustomWeights,
          optionWeights: hasCustomWeights ? parsedOptionWeights : undefined,
          imageUrl: undefined,
          optionImages: undefined,
          category: "",
          level: "",
        });
      }
    }
    currentQuestion = null;
    currentOptions = [];
    currentOptionWeights = [];
    currentAnswerKey = undefined;
  };

  lines.forEach((line) => {
    const trimmedLine = line.trim();
    if (!trimmedLine) return;

    const questionMatch = line.match(questionStartPattern);
    const optionMatch = line.match(optionStartPattern);
    const answerKeyMatch = line.match(answerKeyPattern);

    if (questionMatch) {
      finalizeCurrentQuestion();
      const qContent = questionMatch[2] ? questionMatch[2].trim() : "";
      currentQuestion = { textParts: qContent ? [qContent] : [] };
    } else if (optionMatch && currentQuestion) {
      currentOptions.push(optionMatch[2].trim());
    } else if (answerKeyMatch && currentQuestion) {
      currentAnswerKey = answerKeyMatch[1];
    } else if (currentQuestion) {
      if (currentOptions.length > 0) {
        currentOptions[currentOptions.length - 1] += "\n" + trimmedLine;
      } else {
        currentQuestion.textParts.push(line.trimEnd());
      }
    }
  });
  finalizeCurrentQuestion();
  return questions;
};

export const generateExamCode = () => {
  const chars = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const length = 6;
  let code = "";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint8Array(length);
    crypto.getRandomValues(buf);
    for (let i = 0; i < length; i++) {
      code += chars[buf[i] % chars.length];
    }
    return code;
  }
  for (let i = 0; i < length; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
};

export interface OlympiadMedalTier {
  tier: "GOLD" | "SILVER" | "BRONZE" | "PARTICIPANT";
  label: string;
  medal: string;
  minPct: number;
  maxPct: number;
  badgeClass: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  description: string;
}

export const getOlympiadMedalTier = (score: number, maxScore: number): OlympiadMedalTier => {
  const pct = maxScore > 0 ? (score / maxScore) * 100 : 0;
  if (pct >= 85) {
    return {
      tier: "GOLD",
      label: "Medali Emas",
      medal: "🥇",
      minPct: 85,
      maxPct: 100,
      badgeClass: "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-700",
      bgClass: "bg-amber-500",
      textClass: "text-amber-600 dark:text-amber-400",
      borderClass: "border-amber-300 dark:border-amber-700",
      description: "Prestasi Luar Biasa (High Distinction). Tingkat akurasi penalaran olimpiade sangat tinggi dan konsisten.",
    };
  }
  if (pct >= 70) {
    return {
      tier: "SILVER",
      label: "Medali Perak",
      medal: "🥈",
      minPct: 70,
      maxPct: 84.9,
      badgeClass: "bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600",
      bgClass: "bg-slate-400",
      textClass: "text-slate-600 dark:text-slate-300",
      borderClass: "border-slate-300 dark:border-slate-600",
      description: "Prestasi Sangat Baik (Distinction). Penguasaan strategi pemecahan masalah dan logika olimpiade tinggi.",
    };
  }
  if (pct >= 50) {
    return {
      tier: "BRONZE",
      label: "Medali Perunggu",
      medal: "🥉",
      minPct: 50,
      maxPct: 69.9,
      badgeClass: "bg-orange-100 text-orange-900 border-orange-300 dark:bg-orange-950/40 dark:text-orange-200 dark:border-orange-700",
      bgClass: "bg-orange-500",
      textClass: "text-orange-600 dark:text-orange-400",
      borderClass: "border-orange-300 dark:border-orange-700",
      description: "Prestasi Baik (Credit / Merit). Konsep dasar kompetisi olimpiade telah dikuasai dengan baik.",
    };
  }
  return {
    tier: "PARTICIPANT",
    label: "Peserta",
    medal: "🎗️",
    minPct: 0,
    maxPct: 49.9,
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800",
    bgClass: "bg-sky-500",
    textClass: "text-sky-600 dark:text-sky-400",
    borderClass: "border-sky-200 dark:border-sky-800",
    description: "Peserta / Honorable Mention. Perlu penguatan strategi pengerjaan dan meminimalisir penalti jawaban salah.",
  };
};

/**
 * Calculates the exam score based on student answers and exam configuration.
 * Handles standard scoring, weighted scoring, Olympiad mode penalty multipliers, and manual grades.
 */
export const calculateExamScore = (
  exam: Exam,
  answers: Record<string, string>,
) => {
  let correctCount = 0;
  let wrongCount = 0;
  let unansweredCount = 0;
  let totalScore = 0;
  let maxPossibleScore = 0;
  let minPossibleScore = 0;
  let olympiadCorrectScore = 0;
  let olympiadWrongPenalty = 0;
  let olympiadEmptyScore = 0;

  const safeQuestions = Array.isArray(exam?.questions) ? exam.questions : [];
  const safeAnswers = answers && typeof answers === "object" ? answers : {};
  const scorableQuestions = safeQuestions.filter(
    (q): q is Question =>
      Boolean(q) && q.questionType !== "INFO" && q.questionType !== "QUESTIONNAIRE",
  );

  const isOlympiad = !!exam?.config?.isOlympiadMode;
  const correctMult = Number(exam?.config?.olympiadScoring?.correctMultiplier ?? 4);
  const wrongMult = Number(exam?.config?.olympiadScoring?.wrongMultiplier ?? -1);
  const emptyMult = Number(exam?.config?.olympiadScoring?.emptyMultiplier ?? 0);

  const isAnswerEmpty = (ans: string | undefined | null, q: Question): boolean => {
    if (ans === undefined || ans === null) return true;
    const str = String(ans).trim();
    if (str === "") return true;

    if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
      return parseList(str, q.options).length === 0;
    }
    if (q.questionType === "TRUE_FALSE") {
      try {
        const obj = JSON.parse(str);
        if (!obj || typeof obj !== "object") return true;
        const vals = Array.isArray(obj) ? obj : Object.values(obj);
        if (vals.length === 0) return true;
        return vals.every((v) => parseFlexibleBool(v) === undefined);
      } catch {
        return true;
      }
    }
    if (q.questionType === "MATCHING") {
      try {
        const obj = JSON.parse(str);
        if (!obj || typeof obj !== "object") return true;
        const vals = Array.isArray(obj) ? obj : Object.values(obj);
        if (vals.length === 0) return true;
        return vals.every((v) => v === undefined || v === null || String(v).trim() === "");
      } catch {
        return true;
      }
    }
    return false;
  };

  scorableQuestions.forEach((q: Question) => {
    const weight = q.scoreWeight || 1;
    const studentAnswer = safeAnswers[q.id];
    const empty = isAnswerEmpty(studentAnswer, q);
    const useCustomWeights = !!q.useCustomWeights;
    const manualGradeKey = `_grade_${q.id}`;
    const manualGrade = safeAnswers[manualGradeKey];

    if (useCustomWeights) {
      if (q.questionType === "MULTIPLE_CHOICE") {
        const weights = q.optionWeights || [];
        const maxQScore = weights.length > 0 ? Math.max(...weights) : weight;
        maxPossibleScore += maxQScore;

        if (manualGrade) {
          if (manualGrade === "CORRECT") {
            totalScore += maxQScore;
            correctCount++;
          } else {
            wrongCount++;
          }
          return;
        }

        if (empty) {
          unansweredCount++;
        } else if (q.options) {
          const selectedIdx = q.options.findIndex(opt => isAnswerMatch(opt, studentAnswer, q.questionType, q.options));
          if (selectedIdx !== -1 && maxQScore > 0) {
            const w = weights[selectedIdx] || 0;
            totalScore += w;
            if (w >= maxQScore) {
              correctCount++;
            } else if (w > 0) {
              correctCount += (w / maxQScore);
              wrongCount += (1 - (w / maxQScore));
            } else {
              wrongCount++;
            }
          } else {
            if (selectedIdx !== -1) totalScore += (weights[selectedIdx] || 0);
            wrongCount++;
          }
        } else {
          wrongCount++;
        }
      } else if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
        const weights = q.optionWeights || [];
        const maxQScore = weights.reduce((sum, w) => sum + (w > 0 ? w : 0), 0) || weight;
        maxPossibleScore += maxQScore;

        if (manualGrade) {
          if (manualGrade === "CORRECT") {
            totalScore += maxQScore;
            correctCount++;
          } else {
            wrongCount++;
          }
          return;
        }

        if (empty) {
          unansweredCount++;
        } else if (q.options) {
          const studentList = parseList(studentAnswer, q.options);
          let qScore = 0;
          q.options.forEach((opt, idx) => {
            const isSelected = studentList.some(s => isAnswerMatch(s, opt, q.questionType, q.options));
            if (isSelected) {
              qScore += (weights[idx] || 0);
            }
          });
          totalScore += qScore;
          if (qScore >= maxQScore && maxQScore > 0) {
            correctCount++;
          } else if (qScore > 0 && maxQScore > 0) {
            correctCount += (qScore / maxQScore);
            wrongCount += (1 - (qScore / maxQScore));
          } else {
            wrongCount++;
          }
        } else {
          wrongCount++;
        }
      } else if (q.questionType === "TRUE_FALSE") {
        let rows = q.trueFalseRows || [];
        if (rows.length === 0 && q.correctAnswer) {
          try {
            const parsedKey = JSON.parse(q.correctAnswer);
            if (Array.isArray(parsedKey)) rows = parsedKey;
          } catch {
            /* ignore */
          }
        }
        const maxQScore = rows.reduce((sum, r) => sum + Math.max(r.trueWeight || 0, r.falseWeight || 0), 0) || weight;
        maxPossibleScore += maxQScore;

        if (manualGrade) {
          if (manualGrade === "CORRECT") {
            totalScore += maxQScore;
            correctCount++;
          } else {
            wrongCount++;
          }
          return;
        }

        if (empty) {
          unansweredCount++;
        } else {
          try {
            const ansObj = JSON.parse(studentAnswer);
            if (!ansObj || typeof ansObj !== "object") {
              wrongCount++;
            } else {
              let qScore = 0;
              rows.forEach((row, idx) => {
                const val = parseFlexibleBool(ansObj[idx]);
                if (val === true) qScore += (row.trueWeight || 0);
                else if (val === false) qScore += (row.falseWeight || 0);
              });
              totalScore += qScore;
              if (qScore >= maxQScore && maxQScore > 0) {
                correctCount++;
              } else if (qScore > 0 && maxQScore > 0) {
                correctCount += (qScore / maxQScore);
                wrongCount += (1 - (qScore / maxQScore));
              } else {
                wrongCount++;
              }
            }
          } catch {
            wrongCount++;
          }
        }
      } else if (q.questionType === "MATCHING") {
        let pairs = q.matchingPairs || [];
        if (pairs.length === 0 && q.correctAnswer) {
          try {
            const parsedKey = JSON.parse(q.correctAnswer);
            if (Array.isArray(parsedKey)) pairs = parsedKey;
          } catch {
            /* ignore */
          }
        }
        const maxQScore = pairs.reduce((sum, p) => sum + (p.weight || 0), 0) || weight;
        maxPossibleScore += maxQScore;

        if (manualGrade) {
          if (manualGrade === "CORRECT") {
            totalScore += maxQScore;
            correctCount++;
          } else {
            wrongCount++;
          }
          return;
        }

        if (empty) {
          unansweredCount++;
        } else {
          try {
            const ansObj = JSON.parse(studentAnswer);
            if (!ansObj || typeof ansObj !== "object") {
              wrongCount++;
            } else {
              let qScore = 0;
              pairs.forEach((pair, idx) => {
                if (
                  ansObj[idx] === undefined ||
                  ansObj[idx] === null ||
                  String(ansObj[idx]).trim() === ""
                ) {
                  return;
                }
                if (isAnswerMatch(String(pair.right || ""), String(ansObj[idx]), q.questionType)) {
                  qScore += (pair.weight || 0);
                }
              });
              totalScore += qScore;
              if (qScore >= maxQScore && maxQScore > 0) {
                correctCount++;
              } else if (qScore > 0 && maxQScore > 0) {
                correctCount += (qScore / maxQScore);
                wrongCount += (1 - (qScore / maxQScore));
              } else {
                wrongCount++;
              }
            }
          } catch {
            wrongCount++;
          }
        }
      } else {
        // Fallback for other types if useCustomWeights enabled (e.g. ESSAY, FILL_IN_THE_BLANK)
        maxPossibleScore += weight;
        if (
          (q.questionType === "ESSAY" || q.questionType === "FILL_IN_THE_BLANK") &&
          manualGrade
        ) {
          if (manualGrade === "CORRECT") {
            totalScore += weight;
            correctCount++;
          } else {
            wrongCount++;
          }
        } else if (empty) {
          unansweredCount++;
        } else if (
          q.correctAnswer &&
          isAnswerMatch(q.correctAnswer, studentAnswer, q.questionType, q.options)
        ) {
          totalScore += weight;
          correctCount++;
        } else {
          wrongCount++;
        }
      }
      return;
    }

    if (isOlympiad) {
      maxPossibleScore += (correctMult * weight);
      minPossibleScore += (wrongMult * weight);
    } else {
      maxPossibleScore += weight;
    }

    // Check if teacher has manually graded this question
    if (manualGrade) {
      if (manualGrade === "CORRECT") {
        correctCount++;
        const gained = isOlympiad ? (correctMult * weight) : weight;
        totalScore += gained;
        if (isOlympiad) olympiadCorrectScore += gained;
      } else {
        wrongCount++;
        if (isOlympiad) {
          const penalty = wrongMult * weight;
          totalScore += penalty;
          olympiadWrongPenalty += penalty;
        }
      }
      return;
    }

    if (empty) {
      unansweredCount++;
      if (isOlympiad) {
        const eScore = emptyMult * weight;
        totalScore += eScore;
        olympiadEmptyScore += eScore;
      }
      return;
    }

    let isCorrect = false;
    if (
      q.questionType === "MULTIPLE_CHOICE" ||
      q.questionType === "FILL_IN_THE_BLANK"
    ) {
      if (
        q.correctAnswer &&
        isAnswerMatch(q.correctAnswer, studentAnswer, q.questionType, q.options)
      ) {
        isCorrect = true;
      }
    } else if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
      const studentList = parseList(studentAnswer, q.options);
      const correctList = parseList(q.correctAnswer, q.options);
      if (correctList.length > 0 && studentList.length > 0) {
        const allStudentMatchKey = studentList.every((sItem) =>
          correctList.some((cItem) =>
            isAnswerMatch(cItem, sItem, q.questionType, q.options),
          ),
        );
        const allKeyMatchedByStudent = correctList.every((cItem) =>
          studentList.some((sItem) =>
            isAnswerMatch(cItem, sItem, q.questionType, q.options),
          ),
        );
        if (allStudentMatchKey && allKeyMatchedByStudent) {
          isCorrect = true;
        }
      }
    } else if (q.questionType === "TRUE_FALSE") {
      let rows = q.trueFalseRows;
      if ((!rows || rows.length === 0) && q.correctAnswer) {
        try {
          const parsedKey = JSON.parse(q.correctAnswer);
          if (Array.isArray(parsedKey)) rows = parsedKey;
        } catch {
          /* ignore */
        }
      }
      if (rows && rows.length > 0) {
        try {
          const ansObj = JSON.parse(studentAnswer);
          if (ansObj && typeof ansObj === "object") {
            const allCorrect = rows.every(
              (row: { answer: boolean | string | number }, idx: number) => {
                const studentBool = parseFlexibleBool(ansObj[idx]);
                const expectedBool = parseFlexibleBool(row?.answer);
                if (studentBool === undefined || expectedBool === undefined) {
                  return false;
                }
                return studentBool === expectedBool;
              },
            );
            if (allCorrect) isCorrect = true;
          }
        } catch {
          /* ignore */
        }
      }
    } else if (q.questionType === "MATCHING") {
      let pairs = q.matchingPairs;
      if ((!pairs || pairs.length === 0) && q.correctAnswer) {
        try {
          const parsedKey = JSON.parse(q.correctAnswer);
          if (Array.isArray(parsedKey)) pairs = parsedKey;
        } catch {
          /* ignore */
        }
      }
      if (pairs && pairs.length > 0) {
        try {
          const ansObj = JSON.parse(studentAnswer);
          if (ansObj && typeof ansObj === "object") {
            const allCorrect = pairs.every(
              (pair: { right: string }, idx: number) => {
                if (
                  ansObj[idx] === undefined ||
                  ansObj[idx] === null ||
                  String(ansObj[idx]).trim() === ""
                ) {
                  return false;
                }
                return isAnswerMatch(
                  String(pair.right || ""),
                  String(ansObj[idx]),
                  q.questionType,
                );
              },
            );
            if (allCorrect) isCorrect = true;
          }
        } catch {
          /* ignore */
        }
      }
    }

    if (isCorrect) {
      correctCount++;
      const gained = isOlympiad ? (correctMult * weight) : weight;
      totalScore += gained;
      if (isOlympiad) olympiadCorrectScore += gained;
    } else {
      wrongCount++;
      if (isOlympiad) {
        const penalty = wrongMult * weight;
        totalScore += penalty;
        olympiadWrongPenalty += penalty;
      }
    }
  });

  // Ensure rounded counts always reconcile cleanly with total scorable questions
  const roundedUnansweredCount = Math.round(unansweredCount) || 0;
  const attemptedCount = Math.max(0, scorableQuestions.length - roundedUnansweredCount);
  const roundedCorrectCount = Math.min(
    attemptedCount,
    Math.max(0, Math.round(correctCount) || 0),
  );
  const roundedWrongCount = Math.max(0, attemptedCount - roundedCorrectCount);

  const correctScore = isOlympiad
    ? Math.round(olympiadCorrectScore) || 0
    : roundedCorrectCount;
  const wrongPenalty = isOlympiad
    ? Math.round(olympiadWrongPenalty) || 0
    : 0;
  const emptyScore = isOlympiad
    ? Math.round(olympiadEmptyScore) || 0
    : 0;

  const finalScore = isOlympiad
    ? Math.round(totalScore) || 0
    : (maxPossibleScore > 0 ? Math.max(0, Math.round((totalScore / maxPossibleScore) * 100) || 0) : 0);

  const roundedMaxScore = isOlympiad ? Math.round(maxPossibleScore) || 0 : 100;
  const roundedMinScore = isOlympiad ? Math.round(minPossibleScore) || 0 : 0;

  return {
    score: finalScore,
    correctAnswers: roundedCorrectCount,
    wrongAnswers: roundedWrongCount,
    unansweredQuestions: roundedUnansweredCount,
    totalQuestions: scorableQuestions.length,
    maxScore: roundedMaxScore,
    minScore: roundedMinScore,
    isOlympiadMode: isOlympiad,
    correctScore,
    wrongPenalty,
    emptyScore,
    olympiadScoring: isOlympiad ? { correctMultiplier: correctMult, wrongMultiplier: wrongMult, emptyMultiplier: emptyMult } : undefined,
    olympiadTier: isOlympiad ? getOlympiadMedalTier(finalScore, roundedMaxScore) : undefined,
  };
};

// Clean orphaned or escaped SVG tags that leaked into text, while safely preserving all valid SVG markup
export const cleanOrphanedSvgMarkup = (html: string): string => {
  if (!html) return html || "";

  // 1. Temporarily extract all valid, complete <svg ...>...</svg> blocks to protect them completely
  const validSvgs: string[] = [];
  let cleaned = html.replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, (match) => {
    const placeholder = `%%%PROTECTED_SVG_BLOCK_${validSvgs.length}%%%`;
    validSvgs.push(match);
    return placeholder;
  });

  // 2. Remove escaped or unescaped orphan code blocks or paragraphs containing leaked SVG fragments outside of valid SVGs
  cleaned = cleaned.replace(
    /(?:<pre[^>]*>)?(?:<code[^>]*>)?(?:<p[^>]*>)?\s*(?:&lt;|<)\s*(?:g|path|rect|polygon)\b[\s\S]*?(?:&lt;|<)\s*\/\s*svg\s*(?:&gt;|>)\s*(?:<\/p>)?(?:<\/code>)?(?:<\/pre>)?/gi,
    "",
  );

  // 3. Remove standalone leaked closing svg tags like </svg> or &lt;/svg&gt; outside of valid SVGs
  cleaned = cleaned.replace(
    /(?:<p[^>]*>)?\s*(?:&lt;|<)\s*\/\s*svg\s*(?:&gt;|>)\s*(?:<\/p>)?/gi,
    "",
  );

  // 4. Restore protected valid SVGs intact
  validSvgs.forEach((svg, i) => {
    cleaned = cleaned.replace(`%%%PROTECTED_SVG_BLOCK_${i}%%%`, svg);
  });

  return cleaned;
};

// Repair any geometry SVGs that were previously stripped of their labels or truncated
export const repairGeometrySvgInHtml = (html: string): string => {
  if (!html) return html || "";

  const extractQuestionLabels = (): Record<string, string> => {
    const labs: Record<string, string> = {
      bottom_width: "12 cm",
      bottom_depth: "8 cm",
      bottom_height: "10 cm",
      top_height: "6 cm"
    };
    const pM = html.match(/panjang\s*(\d+(?:[.,]\d+)?\s*(?:cm|m|mm)?)/i);
    const lM = html.match(/lebar\s*(\d+(?:[.,]\d+)?\s*(?:cm|m|mm)?)/i);
    const tLimasM = html.match(/tinggi\s*limas\s*(\d+(?:[.,]\d+)?\s*(?:cm|m|mm)?)/i);
    const tBalokM = html.match(/(?:dan\s*)?tinggi(?:\s*balok)?\s*(\d+(?:[.,]\d+)?\s*(?:cm|m|mm)?)/i);

    if (pM) labs.bottom_width = pM[1].trim();
    if (lM) labs.bottom_depth = lM[1].trim();
    if (tBalokM) labs.bottom_height = tBalokM[1].trim();
    if (tLimasM) labs.top_height = tLimasM[1].trim();
    return labs;
  };

  let repaired = html;

  // 1. If HTML has an SVG without </svg> closing tag, ensure it is closed properly
  repaired = repaired.replace(/(<svg\b[^>]*>(?:(?!<\/svg>)[\s\S])*?)(<\/span>|<\/p>|<\/div>|$)/gi, (m, p1, p2) => {
    if (!p1.includes("</svg>")) {
      return `${p1}</svg>${p2}`;
    }
    return m;
  });

  // 2. If HTML contains a geometry shape where labels (<g> or <text>) were stripped by past bugs or needs re-hydration to the new external label layout
  repaired = repaired.replace(/(<span[^>]*class="[^"]*geometry-shape[^"]*"[^>]*>)([\s\S]*?)(<\/span>)/gi, (match, openSpan, innerContent, closeSpan) => {
    // Check if openSpan has data-shape
    const shapeMatch = openSpan.match(/data-shape="([^"]+)"/);
    const labelsMatch = openSpan.match(/data-labels="([^"]+)"/);
    if (shapeMatch) {
      const shape = shapeMatch[1];
      let labels = {};
      try {
        labels = JSON.parse(decodeURIComponent(labelsMatch ? labelsMatch[1] : "{}"));
      } catch {
        labels = {};
      }
      const svg = generateGeometrySVG(shape, labels, "#e2e8f0", "#0f172a", false, true, true);
      return `<span class="geometry-shape" contenteditable="false" data-shape="${shape}" data-labels="${encodeURIComponent(JSON.stringify(labels))}" style="display: block; max-width: 250px; margin: 0.35rem auto; text-align: center; line-height: 1;">${svg}</span>`;
    }

    // Only re-hydrate to combined_cuboid_pyramid if the element is specifically a legacy truncated combined cuboid pyramid
    if (
      innerContent.includes('t_limas') ||
      innerContent.includes('combined_cuboid_pyramid') ||
      (html.includes("miniatur rumah") && html.includes("limas") && html.includes("balok"))
    ) {
      const defaultLabels = extractQuestionLabels();
      const svg = generateGeometrySVG("combined_cuboid_pyramid", defaultLabels, "#e2e8f0", "#0f172a", false, true, true);
      return `<span class="geometry-shape" contenteditable="false" data-shape="combined_cuboid_pyramid" data-labels="${encodeURIComponent(JSON.stringify(defaultLabels))}" style="display: block; max-width: 250px; margin: 0.35rem auto; text-align: center; line-height: 1;">${svg}</span>`;
    }

    if (innerContent.includes("<text") && innerContent.includes("</svg>")) {
      return match;
    }

    return match;
  });

  // 3. Also check bare SVGs without .geometry-shape span
  repaired = repaired.replace(/(<svg\b[^>]*viewBox="(?:0 0 220 220|0 0 240 \d+)"[^>]*>)([\s\S]*?)(<\/svg>|$)/gi, (match, openSvg, innerSvg, closeSvg) => {
    // If it already has complete text labels and closing svg tag, keep it as is
    if (innerSvg.includes("<text") && closeSvg.includes("</svg>")) {
      return match;
    }
    if (
      innerSvg.includes('t_limas') ||
      (html.includes("miniatur rumah") && html.includes("limas") && html.includes("balok"))
    ) {
      const defaultLabels = extractQuestionLabels();
      const svg = generateGeometrySVG("combined_cuboid_pyramid", defaultLabels, "#e2e8f0", "#0f172a", false, true, true);
      return `<span class="geometry-shape" contenteditable="false" data-shape="combined_cuboid_pyramid" data-labels="${encodeURIComponent(JSON.stringify(defaultLabels))}" style="display: block; max-width: 250px; margin: 0.35rem auto; text-align: center; line-height: 1;">${svg}</span>`;
    }
    return match;
  });

  return repaired;
};

const SANITIZE_HTML_CACHE = new Map<string, string>();
const SANITIZE_HTML_CACHE_MAX = 600;

const DOMPURIFY_CONFIG = {
  USE_PROFILES: { html: true, svg: true, svgFilters: true },
  ADD_TAGS: [
    "audio",
    "video",
    "source",
    "code",
    "pre",
    "s",
    "del",
    "blockquote",
    "ul",
    "ol",
    "li",
    // Verified native SVG SMIL animation & vector aesthetics tags
    "animate",
    "animateTransform",
    "animateMotion",
    "set",
    "mpath",
    "defs",
    "linearGradient",
    "radialGradient",
    "stop",
    "filter",
    "feDropShadow",
    "feGaussianBlur",
    "feOffset",
    "feMerge",
    "feMergeNode",
    "marker",
    "pattern",
    "clipPath",
    "mask",
  ],
  ADD_ATTR: [
    "controls",
    "preload",
    "playsinline",
    "loop",
    "muted",
    "poster",
    "contenteditable",
    "data-latex",
    "data-shape",
    "data-labels",
    "data-lang",
    "data-uc-canvas-bg",
    "target",
    "rel",
    "role",
    "aria-label",
    "aria-hidden",
    "preserveAspectRatio",
    "viewBox",
    "markerWidth",
    "markerHeight",
    "markerUnits",
    "refX",
    "refY",
    "orient",
    "marker-end",
    "marker-start",
    "marker-mid",
    "stroke-dasharray",
    "stroke-linecap",
    "stroke-linejoin",
    "dominant-baseline",
    "text-anchor",
    "paint-order",
    "rx",
    "ry",
    "opacity",
    "fill-opacity",
    "stroke-opacity",
    "gradientUnits",
    "gradientTransform",
    "offset",
    "stop-color",
    "stop-opacity",
    "stdDeviation",
    "dx",
    "dy",
    "flood-color",
    "flood-opacity",
    "patternUnits",
    "clip-path",
    "filter",
    "mask",
    "font-size",
    "font-weight",
    "font-family",
    "letter-spacing",
    "text-decoration",
    // SMIL animation attributes (event handlers & unsafe external links blocked separately)
    "attributeName",
    "attributeType",
    "from",
    "to",
    "by",
    "values",
    "keyTimes",
    "keySplines",
    "calcMode",
    "dur",
    "begin",
    "end",
    "repeatCount",
    "repeatDur",
    "additive",
    "accumulate",
    "path",
    "rotate",
    "keyPoints",
    "xlink:href",
  ],
  FORBID_TAGS: [
    "script",
    "iframe",
    "object",
    "embed",
    "applet",
    "meta",
    "link",
    "base",
    "style",
    "foreignObject",
    "form",
    "input",
    "textarea",
    "select",
    "option",
    "button",
  ],
  FORBID_ATTR: [
    "onerror",
    "onload",
    "onclick",
    "onmouseover",
    "onmouseout",
    "onmouseenter",
    "onmouseleave",
    "onfocus",
    "onblur",
    "onchange",
    "onsubmit",
    "onkeydown",
    "onkeyup",
    "onkeypress",
    "onbegin",
    "onend",
    "onrepeat",
    "onactivate",
    "onzoom",
    "onresize",
    "onscroll",
    "onunload",
    "formaction",
    "srcdoc",
  ],
  ALLOWED_URI_REGEXP:
    /^(?:(?:https?|mailto|tel|blob):|data:(?:image\/(?:png|jpe?g|gif|webp|bmp|avif)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+)[;,]|#[a-zA-Z_][\w-]*|[^a-z]|[a-z0-9+.-]+(?:[^a-z0-9+.-:]|$))/i,
};

const hashSvgScopeSeed = (input: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
};

export interface SanitizeHtmlOptions {
  forPrint?: boolean;
}

export const sanitizeHtml = (
  html: string,
  options?: SanitizeHtmlOptions,
): string => {
  if (!html) return "";
  const forPrint = Boolean(options?.forPrint);
  const cacheKey = forPrint ? `__PRINT__:${html}` : html;
  const cached = SANITIZE_HTML_CACHE.get(cacheKey);
  if (cached !== undefined) return cached;

  const workingInput = forPrint ? freezeSmilInHtml(html) : html;

  // Step 1: Pre-sanitize untrusted HTML with DOMPurify before formatting & KaTeX processing
  const preSanitized =
    typeof window !== "undefined"
      ? DOMPurify.sanitize(workingInput, DOMPURIFY_CONFIG)
      : workingInput
          .replace(/<\s*(script|style|iframe|object|embed|applet|meta|link|base|form)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
          .replace(/<\s*(script|style|iframe|object|embed|applet|meta|link|base|form)\b[^>]*\/?>/gi, "")
          .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
          .replace(/\s+(href|src|xlink:href)\s*=\s*(["'])\s*(?:javascript|vbscript):[^"']*\2/gi, "");

  // Step 2: Convert LLM/AI markdown formatting (**bold**, *italic*, _underline_, `code`, lists, etc.)
  const formattedHtml = convertLlmFormattingToHtml(preSanitized, {
    convertNewlines: !preSanitized.includes("<p>") && !preSanitized.includes("<div>") && !preSanitized.includes("<br"),
  });

  // Step 3: Pre-process any raw LaTeX / math markers ($...$, $$...$$, \(...\), \[...\])
  const mathProcessed = renderMathInHtml(formattedHtml);

  if (typeof window === "undefined" || typeof DOMParser === "undefined") {
    return mathProcessed;
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(mathProcessed, "text/html");

  const isMath = (el: Element) =>
    el.classList.contains("math-visual") ||
    el.closest(".math-visual") !== null ||
    el.classList.contains("katex") ||
    el.closest(".katex") !== null ||
    el.classList.contains("katex-html") ||
    el.closest(".katex-html") !== null ||
    el.classList.contains("katex-mathml") ||
    el.closest(".katex-mathml") !== null ||
    el.classList.contains("math-fallback") ||
    el.closest(".math-fallback") !== null ||
    el.tagName.toLowerCase() === "math" ||
    el.closest("math") !== null ||
    el.classList.contains("MathJax") ||
    el.closest(".MathJax") !== null ||
    el.classList.contains("mjx-container") ||
    el.closest(".mjx-container") !== null ||
    el.classList.contains("math-tex") ||
    el.closest(".math-tex") !== null;

  const isGeometry = (el: Element) =>
    el.classList.contains("geometry-shape") ||
    el.closest(".geometry-shape") !== null ||
    el.tagName.toLowerCase() === "svg" ||
    el.closest("svg") !== null;

  const isAksaraBali = (el: Element) =>
    el.classList.contains("aksara-bali") ||
    (el instanceof HTMLElement &&
      el.style.fontFamily.includes("Noto Sans Balinese"));

  doc.body.querySelectorAll("*").forEach((el) => {
    const tagLower = el.tagName.toLowerCase();

    // Strict media whitelist enforcement (fail-closed for img, audio, video, source)
    if (tagLower === "img") {
      const src = el.getAttribute("src") || "";
      if (!isWhitelistedImageUrl(src)) {
        el.remove();
        return;
      }
    } else if (tagLower === "audio") {
      const src = el.getAttribute("src");
      if (src !== null && !isWhitelistedAudioUrl(src)) {
        el.remove();
        return;
      }
    } else if (tagLower === "video") {
      const src = el.getAttribute("src");
      if (src !== null && !isWhitelistedVideoUrl(src)) {
        el.remove();
        return;
      }
      const poster = el.getAttribute("poster");
      if (poster && !isWhitelistedImageUrl(poster)) {
        el.removeAttribute("poster");
      }
    } else if (tagLower === "source") {
      const src = el.getAttribute("src") || "";
      const parentTag = el.parentElement?.tagName.toLowerCase();
      const allowed =
        parentTag === "video"
          ? isWhitelistedVideoUrl(src)
          : isWhitelistedAudioUrl(src);
      if (!allowed) {
        el.remove();
        return;
      }
    }

    // Enforce safe external link attributes
    if (el.tagName === "A") {
      const target = el.getAttribute("target");
      if (target === "_blank") {
        el.setAttribute("rel", "noopener noreferrer");
      }
    }

    if (!isMath(el) && !isGeometry(el)) {
      if (el instanceof HTMLElement) {
        // Remove color and background-color styles
        el.style.color = "";
        el.style.backgroundColor = "";

        // Remove font-size, font-family, and line-height to allow app to control text size
        el.style.fontSize = "";
        if (!isAksaraBali(el) && el.tagName !== "CODE" && el.tagName !== "PRE") {
          el.style.fontFamily = "";
        }
        el.style.lineHeight = "";

        // Remove theme-specific classes (Tailwind), preserving intentional code/list classes
        if (el.tagName !== "CODE" && el.tagName !== "PRE" && el.tagName !== "UL" && el.tagName !== "OL" && el.tagName !== "LI") {
          const classes = Array.from(el.classList);
          classes.forEach((cls) => {
            if (
              cls.startsWith("dark:") ||
              cls.includes("slate-") ||
              cls.includes("gray-") ||
              cls.includes("zinc-") ||
              cls.includes("neutral-") ||
              cls.includes("stone-") ||
              cls.includes("text-white") ||
              cls.includes("text-black") ||
              cls.includes("bg-white") ||
              cls.includes("bg-black")
            ) {
              el.classList.remove(cls);
            }
          });
        }

        if (el.getAttribute("style") === "") el.removeAttribute("style");
        if (el.getAttribute("class") === "") el.removeAttribute("class");

        // Clean up table elements to rely on style.css and prevent distorted vertical text
        if (
          ["TABLE", "THEAD", "TBODY", "TR", "TH", "TD"].includes(el.tagName)
        ) {
          el.removeAttribute("class");
          if (el instanceof HTMLElement) {
            el.style.writingMode = "";
            el.style.textOrientation = "";
            el.style.letterSpacing = "";
            el.style.wordBreak = "";
          }
        }
      }
      // Remove legacy attributes
      el.removeAttribute("color");
      el.removeAttribute("bgcolor");
    }
  });

  // Wrap tables in a responsive container on screen views (skip on static print views)
  if (!forPrint) {
    doc.body.querySelectorAll("table").forEach((table) => {
      if (
        table.parentElement &&
        (table.parentElement.classList.contains("overflow-x-auto") ||
          table.parentElement.classList.contains("table-responsive-wrapper"))
      ) {
        return;
      }
      const wrapper = doc.createElement("div");
      wrapper.className =
        "table-responsive-wrapper max-w-full overflow-x-auto my-3 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs custom-scrollbar";
      table.parentNode?.insertBefore(wrapper, table);
      wrapper.appendChild(table);
    });
  }

  // Sanitize SVG elements (enforce internal #id href only, pad clipped viewBox, strip SMIL & scope IDs on print)
  const printScopeSeed = forPrint ? hashSvgScopeSeed(html) : "";
  doc.body.querySelectorAll("svg").forEach((svgNode, svgIdx) => {
    sanitizeSvgElementInDom(svgNode as unknown as SVGSVGElement, {
      forPrint,
      scopeIdPrefix: forPrint ? `svgp-${printScopeSeed}-${svgIdx}-` : undefined,
    });
  });

  const repaired = repairGeometrySvgInHtml(
    cleanOrphanedSvgMarkup(doc.body.innerHTML),
  );

  // Step 3: Post-sanitize final markup with DOMPurify to guarantee strict whitelist compliance
  let finalHtml = DOMPurify.sanitize(repaired, DOMPURIFY_CONFIG);
  if (forPrint) {
    finalHtml = freezeSmilInHtml(finalHtml);
  }

  if (SANITIZE_HTML_CACHE.size >= SANITIZE_HTML_CACHE_MAX) {
    const oldestKey = SANITIZE_HTML_CACHE.keys().next().value;
    if (oldestKey !== undefined) SANITIZE_HTML_CACHE.delete(oldestKey);
  }
  SANITIZE_HTML_CACHE.set(cacheKey, finalHtml);
  return finalHtml;
};

// --- MARKDOWN CONVERTER ---

export const htmlToMarkdown = (html: string): string => {
  if (!html) return "";
  let markdown = html;

  if (typeof window !== "undefined" && typeof DOMParser !== "undefined") {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(`<body>${markdown}</body>`, "text/html");

      // 1. Math: cleanly replace .math-visual elements using DOM nodes to prevent trailing unclosed span artifacts
      doc.querySelectorAll(".math-visual").forEach((el) => {
        const latex = el.getAttribute("data-latex") || "";
        const isBlock = (el as HTMLElement).style.display === "block";
        const textNode = doc.createTextNode(isBlock ? `$$${latex}$$` : `$${latex}$`);
        el.parentNode?.replaceChild(textNode, el);
      });

      // 1b. Geometry: preserve [GEOMETRY:shape:labels]
      doc.querySelectorAll(".geometry-shape").forEach((el) => {
        const shape = el.getAttribute("data-shape");
        const labelsAttr = el.getAttribute("data-labels");
        if (shape) {
          let labelsStr = "{}";
          try {
            labelsStr = labelsAttr ? decodeURIComponent(labelsAttr) : "{}";
          } catch {
            labelsStr = labelsAttr || "{}";
          }
          const textNode = doc.createTextNode(`[GEOMETRY:${shape}:${labelsStr}]`);
          el.parentNode?.replaceChild(textNode, el);
        }
      });

      markdown = doc.body.innerHTML;
    } catch {
      // fallback to regex below
    }
  }

  // 1. Math (Inline Regex Fallback)
  // From: <span class="math-visual" ... data-latex="\frac{1}{2}">...</span>
  // To: $\frac{1}{2}$
  const mathRegex =
    /(?:&#8203;|\u200B)?<span[^>]*class="math-visual"[^>]*data-latex="([^"]*)"[^>]*>.*?<\/span>(?:&#8203;|\u200B)?/g;
  markdown = markdown.replace(mathRegex, (match, latex) => {
    return `$${latex.replace(/&quot;/g, '"')}$`;
  });

  // 2. Images
  // From: <img src="..." alt="..." />
  // To: ![alt](src)
  const imgRegex = /<img[^>]+src="([^"]+)"[^>]*alt="([^"]*)"[^>]*\/?>/g;
  markdown = markdown.replace(imgRegex, (match, src, alt) => {
    return `![${alt}](${src})`;
  });

  // 3. Audio (Custom)
  // From: <audio ... src="..."></audio>
  // To: [[audio:src]]
  const audioRegex = /<audio[^>]+src="([^"]+)"[^>]*>.*?<\/audio>/g;
  markdown = markdown.replace(audioRegex, (match, src) => {
    return `[[audio:${src}]]`;
  });

  // 3b. Links
  // From: <a href="url">text</a>
  // To: [text](url)
  markdown = markdown.replace(/<a\s+[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gi, (match, href, text) => {
    const cleanText = text.replace(/<[^>]+>/g, "").trim() || href;
    return `[${cleanText}](${href})`;
  });

  // 4. Basic Formatting
  markdown = markdown
    .replace(/<b>(.*?)<\/b>/g, "**$1**")
    .replace(/<strong>(.*?)<\/strong>/g, "**$1**")
    .replace(/<i>(.*?)<\/i>/g, "*$1*")
    .replace(/<em>(.*?)<\/em>/g, "*$1*")
    .replace(/<u>(.*?)<\/u>/g, "__$1__")
    .replace(/<s>(.*?)<\/s>/g, "~~$1~~")
    .replace(/<strike>(.*?)<\/strike>/g, "~~$1~~")
    .replace(/<sup>(.*?)<\/sup>/g, "^$1^")
    .replace(/<sub>(.*?)<\/sub>/g, "~$1~");

  // 5. Lists
  markdown = markdown.replace(/<ul>(.*?)<\/ul>/gs, (match, content) => {
    return content.replace(/<li>(.*?)<\/li>/g, "- $1\n");
  });
  markdown = markdown.replace(/<ol>(.*?)<\/ol>/gs, (match, content) => {
    let i = 1;
    return content.replace(/<li>(.*?)<\/li>/g, () => `${i++}. $1\n`);
  });

  // 6. Tables (Simple conversion)
  // Note: Complex tables might need a more robust library, but this covers basic usage
  // This is a simplified placeholder. For full table support, we'd need a DOM parser approach.
  // For now, let's keep tables as HTML if they are complex, or try to strip them if simple.
  // Given the complexity, let's leave tables as HTML for now to prevent data loss,
  // or use a dedicated library if requested.
  // However, the user asked for markdown. Let's try a basic DOM parser approach for robustness.

  // We already handled special tags (math, img, audio) via regex above,
  // so 'markdown' string currently has mixed HTML and Markdown.
  // To be safe and simple for this iteration without breaking the existing regex replacements:
  // We will just clean up the remaining block tags.

  markdown = markdown
    .replace(/<p>(.*?)<\/p>/g, "$1\n\n")
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<div>(.*?)<\/div>/g, "$1\n");

  return markdown.trim();
};

import { marked } from "marked";

export const markdownToHtml = (markdown: string): string => {
  if (!markdown) return "";

  let processedMarkdown = markdown;

  // If markdown contains existing .math-visual spans from previous passes, convert them to $...$ first
  // so marked can parse markdown cleanly without mangling nested KaTeX spans
  if (processedMarkdown.includes("math-visual")) {
    processedMarkdown = htmlToMarkdown(processedMarkdown);
  }

  // 1. Extract Math to prevent ANY replacements from messing it up
  const mathBlocks: string[] = [];
  processedMarkdown = processedMarkdown.replace(
    /\$\$([\s\S]+?)\$\$/g,
    (match, latex) => {
      const placeholder = `%%%MATH_BLOCK_${mathBlocks.length}%%%`;
      mathBlocks.push(latex);
      return placeholder;
    },
  );
  processedMarkdown = processedMarkdown.replace(
    /\\\[([\s\S]+?)\\\]/g,
    (match, latex) => {
      const placeholder = `%%%MATH_BLOCK_${mathBlocks.length}%%%`;
      mathBlocks.push(latex);
      return placeholder;
    },
  );

  const mathInlines: string[] = [];
  processedMarkdown = processedMarkdown.replace(
    /\$([^$\n]+?)\$/g,
    (match, latex) => {
      const placeholder = `%%%MATH_INLINE_${mathInlines.length}%%%`;
      mathInlines.push(latex);
      return placeholder;
    },
  );
  processedMarkdown = processedMarkdown.replace(
    /\\\(([\s\S]+?)\\\)/g,
    (match, latex) => {
      const placeholder = `%%%MATH_INLINE_${mathInlines.length}%%%`;
      mathInlines.push(latex);
      return placeholder;
    },
  );

  // Also catch un-delimited LaTeX fractions, roots, or units that might appear in AI-generated options
  processedMarkdown = processedMarkdown.replace(
    /(?:^|\s)((\d+[\d.,]*\s*)?\\(?:text|mathrm)\{[^}]+\}\^[0-9]+|\\frac\{[^}]+\}\{[^}]+\}|\\sqrt(?:\[[^\]]+\])?\{[^}]+\})(?:$|\s)/g,
    (match, latex) => {
      const placeholder = `%%%MATH_INLINE_${mathInlines.length}%%%`;
      mathInlines.push(latex.trim());
      const prefix = match.startsWith(" ") ? " " : "";
      const suffix = match.endsWith(" ") ? " " : "";
      return `${prefix}${placeholder}${suffix}`;
    },
  );

  // 2. Extract Geometry (tags, spans, and SVGs) so marked never treats them as code blocks
  const geometryBlocks: string[] = [];
  processedMarkdown = processedMarkdown.replace(
    /<span[^>]*class="[^"]*geometry-shape[^"]*"[^>]*>[\s\S]*?<\/span>/gi,
    (match) => {
      const placeholder = `%%%GEOMETRY_BLOCK_${geometryBlocks.length}%%%`;
      geometryBlocks.push(match);
      return placeholder;
    },
  );
  processedMarkdown = processedMarkdown.replace(
    /<svg[^>]*>[\s\S]*?<\/svg>/gi,
    (match) => {
      const placeholder = `%%%GEOMETRY_BLOCK_${geometryBlocks.length}%%%`;
      geometryBlocks.push(match);
      return placeholder;
    },
  );

  const geometryPlaceholders: Array<{ shape: string; labelsStr: string; match: string }> = [];
  processedMarkdown = processedMarkdown.replace(
    /\[GEOMETRY:([a-zA-Z0-9_-]+)(?:[:|]([\s\S]*?))?\]/gi,
    (match, shape, labelsStr) => {
      const placeholder = `%%%GEOMETRY_TAG_${geometryPlaceholders.length}%%%`;
      geometryPlaceholders.push({ shape, labelsStr: labelsStr || "{}", match });
      return placeholder;
    },
  );

  // 3. Extract Audio
  const audios: string[] = [];
  processedMarkdown = processedMarkdown.replace(
    /\[\[audio:([^\]]+)\]\]/g,
    (match, src) => {
      const placeholder = `%%%AUDIO_${audios.length}%%%`;
      audios.push(src);
      return placeholder;
    },
  );

  // Fix literal \n that might come from AI JSON parsing (only applies to non-math text)
  processedMarkdown = processedMarkdown.replace(/\\n/g, "\n");

  // Fix trailing double pipes in table rows (AI hallucination fix)
  processedMarkdown = processedMarkdown.replace(/\|\|[ \t]*$/gm, "|");

  // Remove blank lines between table rows (AI hallucination fix)
  let previousMarkdown;
  do {
    previousMarkdown = processedMarkdown;
    processedMarkdown = processedMarkdown.replace(
      /(\|[^\n]*\|)\n\n+(\|[^\n]*\|)/g,
      "$1\n$2",
    );
  } while (processedMarkdown !== previousMarkdown);

  // Ensure blank lines before markdown tables
  processedMarkdown = processedMarkdown.replace(
    /(^|\n)(?![ \t]*\|)([^\n]+)\n([ \t]*\|)/g,
    "$1$2\n\n$3",
  );

  // Fix tables that might have missing leading/trailing pipes
  processedMarkdown = processedMarkdown.replace(
    /^([ \t]*[^|\n]+(?:\|[^|\n]+)+[ \t]*)$/gm,
    (match) => {
      if (match.includes("|") && !match.trim().startsWith("|")) {
        return `| ${match.trim()} |`;
      }
      return match;
    },
  );

  // Ensure table headers have the separator row if missing
  const lines = processedMarkdown.split("\n");
  for (let i = 0; i < lines.length - 1; i++) {
    const currentLine = lines[i].trim();
    const nextLine = lines[i + 1].trim();
    if (
      currentLine.startsWith("|") &&
      currentLine.endsWith("|") &&
      currentLine.includes("|")
    ) {
      if (!nextLine.startsWith("|") || !nextLine.includes("-")) {
        if (
          nextLine.startsWith("|") &&
          (i === 0 || !lines[i - 1].trim().startsWith("|"))
        ) {
          const colCount = currentLine.split("|").length - 2;
          const separator = `|${" --- |".repeat(colCount)}`;
          lines.splice(i + 1, 0, separator);
        }
      }
    }
  }
  processedMarkdown = lines.join("\n");

  // 3. Convert LLM formatting (**bold**, *italic*, _underline_) and parse with marked
  processedMarkdown = convertLlmFormattingToHtml(processedMarkdown);
  let html = marked.parse(processedMarkdown) as string;

  // 4. Restore Audio
  audios.forEach((src, i) => {
    html = html.replace(
      `%%%AUDIO_${i}%%%`,
      `<br/><audio controls src="${src}" style="max-width: 100%; display: block; margin: 8px 0;"></audio><br/>`,
    );
  });

  // 5. Restore Math
  const renderMath = (latex: string, displayMode: boolean) => {
    const clean = normalizeLatex(latex);
    const rendered = renderLatexToString(clean, displayMode);
    return `&#8203;<span class="math-visual" style="display: ${displayMode ? "block" : "inline-block"};${displayMode ? "" : " vertical-align: baseline;"}" contenteditable="false" data-latex="${clean.replace(/"/g, "&quot;")}">${rendered}</span>&#8203;`;
  };

  mathBlocks.forEach((latex, i) => {
    html = html.replace(`%%%MATH_BLOCK_${i}%%%`, renderMath(latex, true));
  });

  mathInlines.forEach((latex, i) => {
    html = html.replace(`%%%MATH_INLINE_${i}%%%`, renderMath(latex, false));
  });

  // 6. Restore Geometry
  geometryBlocks.forEach((geo, i) => {
    html = html.replace(`%%%GEOMETRY_BLOCK_${i}%%%`, geo);
  });

  geometryPlaceholders.forEach(({ shape, labelsStr, match }, i) => {
    try {
      const labels = parseGeometryLabels(labelsStr);
      const svg = generateGeometrySVG(shape, labels, "#e2e8f0", "#0f172a", false, true, true);
      const span = `<span class="geometry-shape" contenteditable="false" data-shape="${shape}" data-labels="${encodeURIComponent(JSON.stringify(labels))}" style="display: inline-block; vertical-align: middle; margin: 0 0.5rem; text-align: center; line-height: 1;">${svg}</span>`;
      html = html.replace(`%%%GEOMETRY_TAG_${i}%%%`, span);
    } catch {
      html = html.replace(`%%%GEOMETRY_TAG_${i}%%%`, match);
    }
  });

  return repairGeometrySvgInHtml(cleanOrphanedSvgMarkup(html.trim()));
};

export const minifyExamHtml = (html: string | undefined | null): string => {
  if (!html) return html || "";
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");

    // 1. Ensure KaTeX/Math content retains visual rendering
    // Do not empty innerHTML as it causes math formulas/units to disappear in editors and preview cards
    doc.querySelectorAll(".math-visual[data-latex]").forEach((el) => {
      // Keep rendered content intact
    });

    // 2. Clean Chart Placeholders
    doc.querySelectorAll(".chart-placeholder").forEach((el) => {
      el.removeAttribute("style");
      el.innerHTML = "📊 Diagram";
    });

    // 3. Remove Tailwind CSS variables from inline styles
    doc.querySelectorAll("*").forEach((el) => {
      if (el instanceof HTMLElement) {
        const style = el.style;
        const propsToRemove: string[] = [];
        for (let i = 0; i < style.length; i++) {
          const prop = style[i];
          if (prop && prop.startsWith("--tw-")) {
            propsToRemove.push(prop);
          }
        }
        propsToRemove.forEach((prop) => style.removeProperty(prop));

        if (el.getAttribute("style") === "") {
          el.removeAttribute("style");
        }
      }
    });

    return doc.body.innerHTML;
  } catch {
    return html; // Fallback if parsing fails
  }
};

export const cleanupQuestionContent = (q: any): any => {
  const qClean = { ...q };
  if (qClean.questionText)
    qClean.questionText = minifyExamHtml(qClean.questionText);
  if (qClean.correctAnswer) {
    if (qClean.questionType === "COMPLEX_MULTIPLE_CHOICE") {
      const parsed = parseList(qClean.correctAnswer, qClean.options);
      qClean.correctAnswer = JSON.stringify(
        (parsed || []).map((opt: string) => minifyExamHtml(opt))
      );
    } else {
      qClean.correctAnswer = minifyExamHtml(qClean.correctAnswer);
    }
  }
  if (qClean.options && Array.isArray(qClean.options)) {
    qClean.options = qClean.options.map((opt: string) => minifyExamHtml(opt));
  }
  if (qClean.trueFalseRows && Array.isArray(qClean.trueFalseRows)) {
    qClean.trueFalseRows = qClean.trueFalseRows.map((row: any) => ({
      ...row,
      text: minifyExamHtml(row.text),
    }));
  }
  if (qClean.matchingPairs && Array.isArray(qClean.matchingPairs)) {
    qClean.matchingPairs = qClean.matchingPairs.map((pair: any) => ({
      ...pair,
      left: minifyExamHtml(pair.left),
      right: minifyExamHtml(pair.right),
    }));
  }
  return qClean;
};

export const generateQuestionsPDF = async (exam: Exam): Promise<void> => {
  try {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      await showAlertModal({
        title: "Pop-up Diblokir",
        message: "Pop-up blocker mencegah pembukaan tab baru. Mohon izinkan pop-up untuk situs ini.",
        tone: "warning",
      });
      return;
    }

    const escapePdfHtml = (value: unknown): string =>
      String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

    const escapePdfScriptJson = (value: unknown): string =>
      JSON.stringify(value)
        .replace(/</g, "\\u003c")
        .replace(/>/g, "\\u003e")
        .replace(/&/g, "\\u0026")
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029");

    const safePdfColor = (raw: unknown, fallback: string): string => {
      const s = String(raw || "").trim();
      if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
      if (/^(?:rgb|hsl)a?\(\s*[0-9.,%\s]+\)$/.test(s)) return s;
      if (/^[a-zA-Z]{3,20}$/.test(s)) return s;
      return fallback;
    };

    const allowedChartTypes = new Set(["bar", "line", "pie", "doughnut", "radar", "polarArea", "bubble", "scatter"]);

    let chartCounter = 0;
    let chartScripts = "";

    const injectChart = (chartData: ChartData | undefined | null, html: string): string => {
      let processedHtml = html || "";
      if (/\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]/i.test(processedHtml)) {
        processedHtml = processedHtml.replace(
          /(?:<p>)?\s*\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]\s*(?:<\/p>)?/gi,
          '<span class="chart-placeholder" data-chart="true"></span>'
        );
      }
      if (chartData) {
        chartCounter++;
        const canvasId = `pdf-chart-${chartCounter}`;

        const typedData = chartData;

        if (typedData.type === "venn") {
          const COLORS = ["#0088FE", "#00C49F", "#FFBB28"];
          const labels = typedData.labels || [];
          const d = typedData.datasets?.[0]?.data || [];

          let svgContent = "";
          if (labels.length <= 2) {
            const vA = d[0] ?? "";
            const vB = d[1] ?? "";
            const vAB = d[2] ?? "";
            const vOuter = d[3] ?? "";
            const vTotal = d[4] ?? "";
            svgContent = `
                            <svg viewBox="0 0 400 300" style="width: 100%; max-width: 600px; height: auto;">
                                <rect x="10" y="10" width="380" height="280" fill="none" stroke="#1e293b" stroke-width="2" />
                                <text x="20" y="30" fill="#1e293b" font-weight="bold" font-size="16">S${vTotal !== "" ? ` = ${escapePdfHtml(vTotal)}` : ""}</text>
                                <text x="360" y="270" text-anchor="middle" fill="#000" font-weight="bold" font-size="18">${escapePdfHtml(vOuter)}</text>
                                <circle cx="160" cy="150" r="100" fill="${COLORS[0]}" fill-opacity="0.5" stroke="${COLORS[0]}" stroke-width="2" />
                                <circle cx="240" cy="150" r="100" fill="${COLORS[1]}" fill-opacity="0.5" stroke="${COLORS[1]}" stroke-width="2" />
                                <text x="110" y="70" text-anchor="middle" fill="#1e293b" font-weight="bold" font-size="16">${escapePdfHtml(labels[0] || "A")}</text>
                                <text x="290" y="70" text-anchor="middle" fill="#1e293b" font-weight="bold" font-size="16">${escapePdfHtml(labels[1] || "B")}</text>
                                <text x="120" y="155" text-anchor="middle" fill="#000" font-weight="bold" font-size="20">${escapePdfHtml(vA)}</text>
                                <text x="280" y="155" text-anchor="middle" fill="#000" font-weight="bold" font-size="20">${escapePdfHtml(vB)}</text>
                                <text x="200" y="155" text-anchor="middle" fill="#000" font-weight="bold" font-size="20">${escapePdfHtml(vAB)}</text>
                            </svg>
                        `;
          } else {
            const vA = d[0] ?? "";
            const vB = d[1] ?? "";
            const vC = d[2] ?? "";
            const vAB = d[3] ?? "";
            const vAC = d[4] ?? "";
            const vBC = d[5] ?? "";
            const vABC = d[6] ?? "";
            const vOuter = d[7] ?? "";
            const vTotal = d[8] ?? "";
            svgContent = `
                            <svg viewBox="0 0 400 400" style="width: 100%; max-width: 600px; height: auto;">
                                <rect x="10" y="10" width="380" height="380" fill="none" stroke="#1e293b" stroke-width="2" />
                                <text x="20" y="30" fill="#1e293b" font-weight="bold" font-size="16">S${vTotal !== "" ? ` = ${escapePdfHtml(vTotal)}` : ""}</text>
                                <text x="360" y="370" text-anchor="middle" fill="#000" font-weight="bold" font-size="18">${escapePdfHtml(vOuter)}</text>
                                <circle cx="160" cy="160" r="90" fill="${COLORS[0]}" fill-opacity="0.5" stroke="${COLORS[0]}" stroke-width="2" />
                                <circle cx="240" cy="160" r="90" fill="${COLORS[1]}" fill-opacity="0.5" stroke="${COLORS[1]}" stroke-width="2" />
                                <circle cx="200" cy="230" r="90" fill="${COLORS[2]}" fill-opacity="0.5" stroke="${COLORS[2]}" stroke-width="2" />
                                <text x="100" y="80" text-anchor="middle" fill="#1e293b" font-weight="bold" font-size="16">${escapePdfHtml(labels[0] || "A")}</text>
                                <text x="300" y="80" text-anchor="middle" fill="#1e293b" font-weight="bold" font-size="16">${escapePdfHtml(labels[1] || "B")}</text>
                                <text x="200" y="350" text-anchor="middle" fill="#1e293b" font-weight="bold" font-size="16">${escapePdfHtml(labels[2] || "C")}</text>
                                <text x="130" y="150" text-anchor="middle" fill="#000" font-weight="bold" font-size="18">${escapePdfHtml(vA)}</text>
                                <text x="270" y="150" text-anchor="middle" fill="#000" font-weight="bold" font-size="18">${escapePdfHtml(vB)}</text>
                                <text x="200" y="270" text-anchor="middle" fill="#000" font-weight="bold" font-size="18">${escapePdfHtml(vC)}</text>
                                <text x="200" y="135" text-anchor="middle" fill="#000" font-weight="bold" font-size="14">${escapePdfHtml(vAB)}</text>
                                <text x="155" y="210" text-anchor="middle" fill="#000" font-weight="bold" font-size="14">${escapePdfHtml(vAC)}</text>
                                <text x="245" y="210" text-anchor="middle" fill="#000" font-weight="bold" font-size="14">${escapePdfHtml(vBC)}</text>
                                <text x="200" y="185" text-anchor="middle" fill="#000" font-weight="bold" font-size="16">${escapePdfHtml(vABC)}</text>
                            </svg>
                        `;
          }

          const newHtml = `<div class="chart-wrapper" style="text-align: center;">${typedData.title ? `<h3>${escapePdfHtml(typedData.title)}</h3>` : ""}${svgContent}</div>`;
          if (processedHtml.includes("chart-placeholder")) {
            processedHtml = processedHtml.replace(
              /<span[^>]*class="[^"]*chart-placeholder[^"]*"[^>]*>.*?<\/span>/g,
              newHtml,
            );
          } else {
            processedHtml += newHtml;
          }
        } else if (typedData.type === "relation") {
          const domainName = typedData.labels?.[0] || "A";
          const codomainName = typedData.labels?.[1] || "B";
          const domainItems = typedData.datasets?.[0]?.data || [];
          const codomainItems = typedData.datasets?.[1]?.data || [];
          const relationships = typedData.datasets?.[2]?.data || [];

          const svgW = 400;
          const svgH = Math.max(
            300,
            Math.max(domainItems.length, codomainItems.length) * 40 + 100,
          );
          const domainX = 100;
          const codomainX = 300;
          const ovalWidth = 100;
          const ovalHeight = svgH - 60;

          const getY = (index: number, total: number) => {
            if (total === 1) return svgH / 2 + 10;
            const startY = 80;
            const endY = svgH - 50;
            return startY + (index * (endY - startY)) / (total - 1);
          };

          let pathsHtml = "";
          relationships.forEach((rel: string) => {
            const pts = String(rel).split("-");
            if (pts.length === 2) {
              const dIdx = parseInt(pts[0], 10);
              const cIdx = parseInt(pts[1], 10);
              if (
                dIdx >= 0 &&
                dIdx < domainItems.length &&
                cIdx >= 0 &&
                cIdx < codomainItems.length
              ) {
                const startY = getY(dIdx, domainItems.length);
                const endY = getY(cIdx, codomainItems.length);
                pathsHtml += `<path d="M ${domainX + 15} ${startY} C ${domainX + 60} ${startY}, ${codomainX - 60} ${endY}, ${codomainX - 15} ${endY}" fill="none" stroke="#1e293b" stroke-width="1.5" marker-end="url(#arrowhead-${chartCounter})" />`;
              }
            }
          });

          let itemsHtml = "";
          domainItems.forEach((item: string, i: number) => {
            const y = getY(i, domainItems.length);
            itemsHtml += `<text x="${domainX - 10}" y="${y + 5}" text-anchor="end" fill="#000" font-weight="600" font-size="14">${escapePdfHtml(item)}</text><circle cx="${domainX + 10}" cy="${y}" r="4" fill="#334155" />`;
          });
          codomainItems.forEach((item: string, i: number) => {
            const y = getY(i, codomainItems.length);
            itemsHtml += `<circle cx="${codomainX - 10}" cy="${y}" r="4" fill="#334155" /><text x="${codomainX + 10}" y="${y + 5}" text-anchor="start" fill="#000" font-weight="600" font-size="14">${escapePdfHtml(item)}</text>`;
          });

          const svgContent = `
                        <svg viewBox="0 0 ${svgW} ${svgH}" style="width: 100%; max-width: 600px; height: auto;">
                            <defs>
                                <marker id="arrowhead-${chartCounter}" markerWidth="6" markerHeight="5" refX="5" refY="2.5" orient="auto">
                                    <polygon points="0 0, 6 2.5, 0 5" fill="#1e293b" />
                                </marker>
                            </defs>
                            <ellipse cx="${domainX}" cy="${svgH / 2 + 10}" rx="${ovalWidth / 2}" ry="${ovalHeight / 2}" fill="#e2e8f0" fill-opacity="0.5" stroke="#94a3b8" stroke-width="2" />
                            <ellipse cx="${codomainX}" cy="${svgH / 2 + 10}" rx="${ovalWidth / 2}" ry="${ovalHeight / 2}" fill="#e2e8f0" fill-opacity="0.5" stroke="#94a3b8" stroke-width="2" />
                            <text x="${domainX}" y="30" text-anchor="middle" fill="#1e293b" font-weight="bold" font-size="16">${escapePdfHtml(domainName)}</text>
                            <text x="${codomainX}" y="30" text-anchor="middle" fill="#1e293b" font-weight="bold" font-size="16">${escapePdfHtml(codomainName)}</text>
                            ${pathsHtml}
                            ${itemsHtml}
                        </svg>
                    `;
          const newHtml = `<div class="chart-wrapper" style="text-align: center;">${typedData.title ? `<h3>${escapePdfHtml(typedData.title)}</h3>` : ""}${svgContent}</div>`;
          if (processedHtml.includes("chart-placeholder")) {
            processedHtml = processedHtml.replace(
              /<span[^>]*class="[^"]*chart-placeholder[^"]*"[^>]*>.*?<\/span>/g,
              newHtml,
            );
          } else {
            processedHtml += newHtml;
          }
        } else if (typedData.type === "cartesian") {
          const config = {
            xMin: -10,
            xMax: 10,
            yMin: -10,
            yMax: 10,
            xStep: 1,
            yStep: 1,
            ...(typedData.cartesianConfig || {}),
          };
          const w = 400;
          const h = 400;
          const padding = 20;
          const graphW = w - 2 * padding;
          const graphH = h - 2 * padding;

          const xRange = config.xMax - config.xMin || 1;
          const yRange = config.yMax - config.yMin || 1;

          const mapX = (x: number) =>
            padding + ((x - config.xMin) / xRange) * graphW;
          const mapY = (y: number) =>
            h - padding - ((y - config.yMin) / yRange) * graphH;

          // Origin coords in SVG (clamped inside graph bounds)
          const originX = Math.min(w - padding, Math.max(padding, mapX(0)));
          const originY = Math.min(h - padding, Math.max(padding, mapY(0)));
          const showOriginZero =
            config.xMin <= 0 &&
            config.xMax >= 0 &&
            config.yMin <= 0 &&
            config.yMax >= 0;

          // Tick generation
          const xTicks = [];
          for (
            let i = Math.ceil(config.xMin);
            i <= Math.floor(config.xMax);
            i += config.xStep || 1
          ) {
            xTicks.push(i);
          }
          const yTicks = [];
          for (
            let MathI = Math.ceil(config.yMin);
            MathI <= Math.floor(config.yMax);
            MathI += config.yStep || 1
          ) {
            yTicks.push(MathI);
          }

          let gridHtml = "";
          xTicks.forEach((x) => {
            gridHtml += `<line x1="${mapX(x)}" y1="${padding}" x2="${mapX(x)}" y2="${h - padding}" stroke="#f1f5f9" stroke-width="1" />`;
          });
          yTicks.forEach((y) => {
            gridHtml += `<line x1="${padding}" y1="${mapY(y)}" x2="${w - padding}" y2="${mapY(y)}" stroke="#f1f5f9" stroke-width="1" />`;
          });

          const axesHtml = `
                       <line x1="${padding}" y1="${originY}" x2="${w - padding + 10}" y2="${originY}" stroke="#334155" stroke-width="2" marker-end="url(#arrowX-${chartCounter})" />
                       <line x1="${originX}" y1="${h - padding}" x2="${originX}" y2="${padding - 10}" stroke="#334155" stroke-width="2" marker-end="url(#arrowY-${chartCounter})" />
                       <text x="${w - padding + 5}" y="${originY + 15}" font-size="14" font-weight="bold" fill="#334155" font-style="italic">X</text>
                       <text x="${originX - 15}" y="${padding - 5}" font-size="14" font-weight="bold" fill="#334155" font-style="italic">Y</text>
                    `;

          let ticksHtml = "";
          xTicks.forEach((x) => {
            if (x !== 0) {
              ticksHtml += `<line x1="${mapX(x)}" y1="${originY - 3}" x2="${mapX(x)}" y2="${originY + 3}" stroke="#334155" stroke-width="1.5" /><text x="${mapX(x)}" y="${originY + 14}" font-size="10" text-anchor="middle" fill="#64748b" font-weight="600">${x}</text>`;
            }
          });
          yTicks.forEach((y) => {
            if (y !== 0) {
              ticksHtml += `<line x1="${originX - 3}" y1="${mapY(y)}" x2="${originX + 3}" y2="${mapY(y)}" stroke="#334155" stroke-width="1.5" /><text x="${originX - 6}" y="${mapY(y) + 3}" font-size="10" text-anchor="end" fill="#64748b" font-weight="600">${y}</text>`;
            }
          });
          if (showOriginZero) {
            ticksHtml += `<text x="${originX - 6}" y="${originY + 12}" font-size="10" text-anchor="end" fill="#64748b" font-weight="600">0</text>`;
          }

          let datasetsHtml = "";
          const cartesianColors = [
            "#0088FE",
            "#00C49F",
            "#FFBB28",
            "#FF8042",
            "#8884d8",
            "#82ca9d",
          ];
          (typedData.datasets || []).forEach((ds: any, dIdx: number) => {
            const fallbackColor = cartesianColors[dIdx % cartesianColors.length];
            const color = safePdfColor(
              ds.borderColor?.[0] || ds.backgroundColor?.[0],
              fallbackColor,
            );
            const fillColor = safePdfColor(ds.fillColor, `${color}25`);
            const strokeWidth = Number(ds.lineWidth) || (ds.isPolygon ? 2 : 2.5);
            const dashAttr = ds.lineStyle === "dashed" ? ' stroke-dasharray="6,4"' : ds.lineStyle === "dotted" ? ' stroke-dasharray="2,3"' : "";

            // CIRCLE
            if (ds.isCircle && ds.circleRadius && ds.circleRadius > 0) {
              const rawCenter = (ds.data?.[0] as any) || { x: 0, y: 0 };
              const cx = Number(rawCenter.x) || 0;
              const cy = Number(rawCenter.y) || 0;
              const rVal = Number(ds.circleRadius) || 0;
              const rxPx = (rVal / xRange) * graphW;
              const ryPx = (rVal / yRange) * graphH;
              const cPxX = mapX(cx);
              const cPxY = mapY(cy);
              const ePxX = mapX(cx + rVal);
              datasetsHtml += `
                <ellipse cx="${cPxX}" cy="${cPxY}" rx="${rxPx}" ry="${ryPx}" fill="${fillColor}" stroke="${color}" stroke-width="${strokeWidth}"${dashAttr} />
                <line x1="${cPxX}" y1="${cPxY}" x2="${ePxX}" y2="${cPxY}" stroke="${color}" stroke-width="1.5" stroke-dasharray="3,3" />
                <text x="${(cPxX + ePxX) / 2}" y="${cPxY - 4}" font-size="10" font-weight="bold" fill="${color}" text-anchor="middle">r = ${escapePdfHtml(rVal)}</text>
                <circle cx="${cPxX}" cy="${cPxY}" r="3.5" fill="${color}" stroke="#fff" stroke-width="1" />
                <text x="${cPxX + 6}" y="${cPxY + 12}" font-size="10" font-weight="bold" fill="${color}">${escapePdfHtml(rawCenter.label || `P(${cx}, ${cy})`)}</text>
              `;
              return;
            }

            // FUNCTION
            let isFuncPlot = false;
            let points: any[] = [];
            const functionSegments: { x: number; y: number }[][] = [];
            if (ds.isFunction && ds.functionStr) {
              isFuncPlot = true;
              const startX = typeof ds.domainMin === "number" ? Math.max(config.xMin, ds.domainMin) : config.xMin;
              const endX = typeof ds.domainMax === "number" ? Math.min(config.xMax, ds.domainMax) : config.xMax;
              const step = (endX - startX) / 180;
              let currentSegment: { x: number; y: number }[] = [];
              let prevY: number | null = null;
              const calc = compileSafeMathExpression(ds.functionStr);
              if (calc) {
                for (let x = startX; x <= endX + step * 0.5; x += step) {
                  try {
                    const y = Number(calc(x));
                    const isOutOfFarBounds =
                      isNaN(y) ||
                      !isFinite(y) ||
                      Math.abs(y) > Math.max(Math.abs(config.yMax), Math.abs(config.yMin)) * 4;
                    const isAsymptoteJump =
                      prevY !== null &&
                      Math.abs(y - prevY) > yRange * 0.8 &&
                      ((y > 0 && prevY < 0) || (y < 0 && prevY > 0));
                    if (isOutOfFarBounds || isAsymptoteJump) {
                      if (currentSegment.length > 1) {
                        functionSegments.push(currentSegment);
                      }
                      currentSegment = [];
                      prevY = null;
                    } else {
                      currentSegment.push({ x, y });
                      points.push({ x, y });
                      prevY = y;
                    }
                  } catch {
                    if (currentSegment.length > 1) {
                      functionSegments.push(currentSegment);
                    }
                    currentSegment = [];
                    prevY = null;
                  }
                }
              }
              if (currentSegment.length > 1) {
                functionSegments.push(currentSegment);
              }
            } else {
              points = (ds.data || []).map((p: any) => {
                if (typeof p === "object" && p !== null && "x" in p && "y" in p) {
                  return { x: Number(p.x) || 0, y: Number(p.y) || 0, label: p.label, pointStyle: p.pointStyle, color: p.color };
                }
                if (Array.isArray(p) && p.length >= 2) return { x: Number(p[0]) || 0, y: Number(p[1]) || 0 };
                return { x: 0, y: 0 };
              });
            }

            if ((!points || points.length === 0) && functionSegments.length === 0) return;

            // POLYGON
            if (ds.isPolygon && points.length >= 3) {
              const polyPointsStr = points.map((pt) => `${mapX(pt.x)},${mapY(pt.y)}`).join(" ");
              datasetsHtml += `<polygon points="${polyPointsStr}" fill="${fillColor}" stroke="${color}" stroke-width="${strokeWidth}"${dashAttr} stroke-linejoin="round" />`;
              points.forEach((pt: any, pIdx: number) => {
                const ptColor = safePdfColor(pt.color, color);
                const vLabel = pt.label || (points.length <= 8 ? String.fromCharCode(65 + pIdx) : "");
                datasetsHtml += `<circle cx="${mapX(pt.x)}" cy="${mapY(pt.y)}" r="4" fill="${pt.pointStyle === "hollow" ? "#fff" : ptColor}" stroke="${ptColor}" stroke-width="1.5" />`;
                if (vLabel) {
                  datasetsHtml += `<text x="${mapX(pt.x) + 6}" y="${mapY(pt.y) - 6}" font-size="11" font-weight="bold" fill="${ptColor}">${escapePdfHtml(vLabel)}</text>`;
                }
              });
              if (ds.label && ds.label !== `Dataset ${dIdx + 1}`) {
                const cX = points.reduce((acc, p) => acc + p.x, 0) / points.length;
                const cY = points.reduce((acc, p) => acc + p.y, 0) / points.length;
                datasetsHtml += `<text x="${mapX(cX)}" y="${mapY(cY)}" font-size="10" font-weight="bold" fill="${color}" text-anchor="middle">${escapePdfHtml(ds.label)}</text>`;
              }
              return;
            }

            // LINE / FUNCTION
            if (isFuncPlot) {
              functionSegments.forEach((seg) => {
                datasetsHtml += `<polyline points="${seg.map((pt) => `${mapX(pt.x)},${mapY(pt.y)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"${dashAttr} stroke-linecap="round" stroke-linejoin="round" />`;
              });
            } else if ((ds.showLine || ds.kind === "line") && points.length > 1) {
              datasetsHtml += `<polyline points="${points.map((pt) => `${mapX(pt.x)},${mapY(pt.y)}`).join(" ")}" fill="none" stroke="${color}" stroke-width="${strokeWidth}"${dashAttr} stroke-linecap="round" stroke-linejoin="round" />`;
            }

            // POINTS
            if (!isFuncPlot) {
              points.forEach((pt: any) => {
                if (pt.pointStyle === "none") return;
                const ptColor = safePdfColor(pt.color, color);
                if (pt.pointStyle === "hollow") {
                  datasetsHtml += `<circle cx="${mapX(pt.x)}" cy="${mapY(pt.y)}" r="4.5" fill="#fff" stroke="${ptColor}" stroke-width="2" />`;
                } else {
                  datasetsHtml += `<circle cx="${mapX(pt.x)}" cy="${mapY(pt.y)}" r="4.5" fill="${ptColor}" stroke="#fff" stroke-width="1.5" />`;
                }
                const labelText = pt.label || `(${pt.x}, ${pt.y})`;
                datasetsHtml += `<text x="${mapX(pt.x) + 6}" y="${mapY(pt.y) - 6}" font-size="11" font-weight="bold" fill="${ptColor}">${escapePdfHtml(labelText)}</text>`;
              });
            }

            if (
              ds.label &&
              ds.label !== `Dataset ${dIdx + 1}` &&
              ds.label !== "Titik Data" &&
              points.length > 0
            ) {
              const midPt = points[Math.floor(points.length / 2)];
              if (midPt) {
                datasetsHtml += `<text x="${mapX(midPt.x)}" y="${mapY(midPt.y) - 10}" font-size="11" font-weight="bold" fill="${color}" text-anchor="middle">${escapePdfHtml(ds.label)}</text>`;
              }
            }
          });

          const svgContent = `
                        <svg viewBox="0 0 ${w} ${h}" style="width: 100%; max-width: 600px; height: auto; background-color: white; border: 1px solid #e2e8f0; border-radius: 8px;">
                            <defs>
                                <marker id="arrowX-${chartCounter}" markerWidth="6" markerHeight="5" refX="5" refY="2.5" orient="auto">
                                    <polygon points="0 0, 6 2.5, 0 5" fill="#334155" />
                                </marker>
                                <marker id="arrowY-${chartCounter}" markerWidth="6" markerHeight="5" refX="5" refY="2.5" orient="auto">
                                    <polygon points="0 0, 6 2.5, 0 5" fill="#334155" />
                                </marker>
                            </defs>
                            ${gridHtml}
                            ${axesHtml}
                            ${ticksHtml}
                            ${datasetsHtml}
                        </svg>
                    `;
          const newHtml = `<div class="chart-wrapper" style="text-align: center;">${typedData.title ? `<h3>${escapePdfHtml(typedData.title)}</h3>` : ""}${svgContent}</div>`;
          if (processedHtml.includes("chart-placeholder")) {
            processedHtml = processedHtml.replace(
              /<span[^>]*class="[^"]*chart-placeholder[^"]*"[^>]*>.*?<\/span>/g,
              newHtml,
            );
          } else {
            processedHtml += newHtml;
          }
        } else {
          const canvasHtml = `<div class="chart-wrapper" style="height: 350px; width: 100%; max-width: 750px; margin: 20px auto;"><canvas id="${canvasId}"></canvas></div>`;

          if (processedHtml.includes("chart-placeholder")) {
            processedHtml = processedHtml.replace(
              /<span[^>]*class="[^"]*chart-placeholder[^"]*"[^>]*>.*?<\/span>/g,
              canvasHtml,
            );
          } else {
            processedHtml += canvasHtml;
          }

          const safeChartType = allowedChartTypes.has(String(typedData.type || ""))
            ? String(typedData.type)
            : "bar";
          const labelsStr = escapePdfScriptJson(typedData.labels || []);
          const datasetsStr = escapePdfScriptJson(
            typedData.datasets?.map((ds: any, idx: number) => {
              const colors = [
                "#0088FE",
                "#00C49F",
                "#FFBB28",
                "#FF8042",
                "#8884d8",
                "#82ca9d",
              ];
              const color = colors[idx % colors.length];
              return {
                label: ds.label,
                data: ds.data,
                backgroundColor:
                  ds.backgroundColor ||
                  (safeChartType === "pie" ? colors : color),
                borderColor: ds.borderColor || color,
                borderWidth: 1,
              };
            }) || [],
          );

          chartScripts += `
                        Chart.register(ChartDataLabels);
                        new Chart(document.getElementById(${escapePdfScriptJson(canvasId)}), {
                            type: ${escapePdfScriptJson(safeChartType)},
                            data: {
                                labels: ${labelsStr},
                                datasets: ${datasetsStr}
                            },
                            options: {
                                responsive: true,
                                maintainAspectRatio: false,
                                animation: false,
                                plugins: {
                                    title: { display: ${!!typedData.title}, text: ${escapePdfScriptJson(typedData.title || "")} },
                                    legend: { position: 'bottom' },
                                    datalabels: {
                                        color: '${safeChartType === "pie" ? "#fff" : "#000"}',
                                        font: { weight: 'bold', size: 12 },
                                        display: true,
                                        align: '${safeChartType === "pie" ? "center" : "end"}',
                                        anchor: '${safeChartType === "pie" ? "center" : "end"}',
                                        formatter: function(value) { return value; }
                                    }
                                }
                            }
                        });
                    `;
        }
      }
      processedHtml = processedHtml.replace(
        /<span[^>]*class="[^"]*chart-placeholder[^"]*"[^>]*>.*?<\/span>/g,
        "",
      );
      return processedHtml;
    };

    // Get all stylesheets from current document to ensure KaTeX and Tailwind are applied
    const styleTags = Array.from(
      document.querySelectorAll('style, link[rel="stylesheet"]'),
    )
      .map((el) => el.outerHTML)
      .join("\n");

    let htmlContent = `
        <!DOCTYPE html>
        <html lang="id">
        <head>
            <meta charset="UTF-8">
            <title>Naskah Soal UjianCerdas - ${escapePdfHtml(exam.config.examType ? exam.config.examType + " - " : "")}${escapePdfHtml(exam.config.subject || "Ujian")} - ${escapePdfHtml(exam.code)}</title>
            <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
            <script src="https://cdn.jsdelivr.net/npm/chartjs-plugin-datalabels@2.2.0"></script>
            <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.18.7/dist/katex.min.css">
            ${styleTags}
            <style>
                @page { margin: 20mm; }
                body { font-family: 'Inter', 'Segoe UI', 'Segoe UI Symbol', 'Noto Sans', 'Arial Unicode MS', sans-serif; background: white; color: black; padding: 0; margin: 0; }
                .print-container { max-width: 100%; margin: 0 auto; }
                .header { text-align: center; margin-bottom: 30px; border-bottom: 2px solid black; padding-bottom: 10px; }
                .header h1 { margin: 0 0 10px 0; font-size: 24px; text-transform: uppercase; font-weight: 800; }
                .meta-info { display: flex; justify-content: space-between; font-size: 14px; margin-bottom: 10px; }
                .question-item { margin-bottom: 24px; page-break-inside: avoid; }
                .question-text { font-size: 14px; margin-bottom: 10px; display: flex; align-items: flex-start; gap: 12px; }
                .question-text > span.font-bold { min-width: 20px; text-align: right; margin-top: 2px; }
                .question-text > .prose { flex: 1; }
                .options-container { margin-left: 36px; font-size: 14px; }
                .option-item { margin-bottom: 8px; display: flex; align-items: baseline; gap: 12px; }
                .option-item > span.font-bold { min-width: 20px; text-align: right; }
                .option-item > .prose { flex: 1; }
                .option-item > .prose p { display: inline; margin: 0; }
                .answer-key { page-break-before: always; }
                .chart-wrapper { width: 100%; max-width: 420px; max-height: 240px; margin: 12px auto; page-break-inside: avoid; display: flex; justify-content: center; overflow: hidden; }
                .chart-wrapper canvas, .chart-wrapper svg { max-width: 100% !important; max-height: 230px !important; width: auto !important; height: auto !important; }
                img, svg:not(.katex *):not(.lucide) { max-width: 100% !important; width: auto !important; max-height: 240px !important; height: auto !important; object-fit: contain !important; margin: 6px auto !important; display: block !important; page-break-inside: avoid !important; }
                p:has(> img), p:has(> svg) { margin-top: 4px !important; margin-bottom: 4px !important; text-align: center !important; }
                table { border-collapse: collapse; width: 100%; max-width: 100%; margin: 8px 0; table-layout: auto; word-break: break-word; overflow-x: auto; }
                table, th, td { border: 1px solid #ddd; padding: 6px 8px; word-break: break-word; }
                .prose { max-width: none !important; }
                blockquote { border-left: 3px solid #cbd5e1; padding-left: 1rem; color: #475569; font-style: italic; margin: 1em 0; }
                blockquote[style*="margin"] { border-left: 3px solid #cbd5e1 !important; padding-left: 1rem !important; }
                .math-visual { font-size: 1em !important; vertical-align: baseline !important; line-height: normal !important; }
                .katex { font-size: 1.10em !important; line-height: 1.2 !important; text-indent: 0 !important; }
                .katex .katex { font-size: 1em !important; }
                .katex .msupsub .katex-sizing.reset-size6.size3,
                .katex .msupsub .sizing.reset-size6.size3,
                .katex .op-limits .katex-sizing.reset-size6.size3,
                .katex .op-limits .sizing.reset-size6.size3,
                .katex .katex-sizing.reset-size6.size3,
                .katex .sizing.reset-size6.size3 { font-size: 0.68em !important; }
                .katex .msupsub .katex-sizing.reset-size6.size1,
                .katex .msupsub .sizing.reset-size6.size1,
                .katex .op-limits .katex-sizing.reset-size6.size1,
                .katex .op-limits .sizing.reset-size6.size1,
                .katex .sqrt .root .katex-sizing.reset-size6.size3,
                .katex .sqrt .root .sizing.reset-size6.size3,
                .katex .sqrt .root .katex-sizing.reset-size6.size1,
                .katex .sqrt .root .sizing.reset-size6.size1,
                .katex .katex-sizing.reset-size6.size1,
                .katex .sizing.reset-size6.size1 { font-size: 0.54em !important; }
                .prose p:has(.math-visual), .wysiwyg-content p:has(.math-visual) { line-height: 1.75 !important; }
            </style>
        </head>
        <body class="bg-white text-black p-8">
            <div class="print-container">
                <div class="header">
                    <h1>NASKAH SOAL UJIAN</h1>
                    <div class="meta-info">
                        <div><strong>Mata Pelajaran:</strong> ${escapePdfHtml(exam.config.subject || "-")}</div>
                        <div><strong>Kelas:</strong> ${escapePdfHtml(exam.config.classLevel || "-")}</div>
                        <div><strong>Jenis Ujian:</strong> ${escapePdfHtml(exam.config.examType || "-")}</div>
                    </div>
                </div>
                
                <div class="questions-list">
        `;

    const scorableQuestions = exam.questions.filter(
      (q) => q.questionType !== "INFO",
    );

    scorableQuestions.forEach((q, index) => {
      htmlContent += `<div class="question-item">`;

      let questionHtml = renderMathInHtml(sanitizeHtml(q.questionText || "", { forPrint: true }));
      questionHtml = injectChart(q.chartData, questionHtml);
      if (q.scene3d) {
        const safeScene = validateAndNormalizeScene3D(q.scene3d);
        if (safeScene) {
          const titleLine = safeScene.title
            ? `<div style="font-size: 11px; font-weight: 700; color: #334155; margin-bottom: 4px;">${escapePdfHtml(safeScene.title)}</div>`
            : "";
          const captionLine = safeScene.caption
            ? `<div style="font-size: 10px; color: #64748b; margin-top: 4px; font-style: italic;">${escapePdfHtml(safeScene.caption)}</div>`
            : "";
          questionHtml += `<div style="margin: 10px auto; padding: 8px; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff; text-align: center; page-break-inside: avoid;">${titleLine}${buildStaticScene3DBlueprintSvg(safeScene)}${captionLine}</div>`;
        }
      }

      htmlContent += `<div class="question-text flex gap-4"><span class="font-bold">${index + 1}.</span> <div class="wysiwyg-content prose prose-sm max-w-none text-black flex-1">${questionHtml}</div></div>`;

      htmlContent += `<div class="options-container">`;
      if (
        q.questionType === "MULTIPLE_CHOICE" ||
        q.questionType === "COMPLEX_MULTIPLE_CHOICE"
      ) {
        if (q.options) {
          q.options.forEach((opt, optIdx) => {
            let optHtml = renderMathInHtml(sanitizeHtml(opt || "", { forPrint: true }));
            if (q.optionCharts && q.optionCharts[optIdx]) {
              optHtml = injectChart(q.optionCharts[optIdx], optHtml);
            }
            htmlContent += `<div class="option-item flex items-baseline gap-3">
                            <span class="font-bold">${String.fromCharCode(65 + optIdx)}.</span> 
                            <div class="wysiwyg-content option-content prose prose-sm max-w-none text-black flex-1">${optHtml}</div>
                        </div>`;
          });
        }
      } else if (q.questionType === "TRUE_FALSE") {
        if (q.trueFalseRows) {
          const tfTrue = (q.categoryLabels && q.categoryLabels[0]) || "Benar";
          const tfFalse = (q.categoryLabels && q.categoryLabels[1]) || "Salah";
          htmlContent += `<table class="w-full mt-2 mb-4 border border-slate-300">
                        <thead>
                            <tr class="bg-slate-100">
                                <th class="p-2 border border-slate-300 text-left">Pernyataan</th>
                                <th class="p-2 border border-slate-300 w-24 text-center">${escapePdfHtml(tfTrue)}</th>
                                <th class="p-2 border border-slate-300 w-24 text-center">${escapePdfHtml(tfFalse)}</th>
                            </tr>
                        </thead>
                        <tbody>`;
          q.trueFalseRows.forEach((row) => {
            let rowHtml = renderMathInHtml(sanitizeHtml(row.text || "", { forPrint: true }));
            if (row.chartData) {
              rowHtml = injectChart(row.chartData, rowHtml);
            }
            htmlContent += `<tr>
                            <td class="p-2 border border-slate-300"><div class="wysiwyg-content prose prose-sm max-w-none text-black">${rowHtml}</div></td>
                            <td class="p-2 border border-slate-300 text-center"><div class="w-4 h-4 border border-black rounded-sm mx-auto"></div></td>
                            <td class="p-2 border border-slate-300 text-center"><div class="w-4 h-4 border border-black rounded-sm mx-auto"></div></td>
                        </tr>`;
          });
          htmlContent += `</tbody></table>`;
        }
      } else if (q.questionType === "MATCHING") {
        if (q.matchingPairs) {
          htmlContent += `<div class="mt-2 space-y-4">`;
          q.matchingPairs.forEach((pair) => {
            let leftHtml = renderMathInHtml(sanitizeHtml(pair.left || "", { forPrint: true }));
            if (pair.leftChart)
              leftHtml = injectChart(pair.leftChart, leftHtml);

            htmlContent += `<div class="flex items-center gap-4">
                            <div class="flex-1 p-3 border border-slate-300 rounded-lg"><div class="wysiwyg-content prose prose-sm max-w-none text-black">${leftHtml}</div></div>
                            <div class="font-bold mx-2">......</div>
                            <div class="flex-1 border-b border-slate-400"></div>
                        </div>`;
          });
          htmlContent += `</div>`;
        }
      } else if (
        q.questionType === "FILL_IN_THE_BLANK" ||
        q.questionType === "ESSAY"
      ) {
        htmlContent += `<div class="mt-4 mb-4">
                    <strong>Jawaban:</strong>
                    <div class="w-full h-32 border border-slate-300 rounded-lg mt-2"></div>
                </div>`;
      } else if (q.questionType === "QUESTIONNAIRE") {
        if (q.questionnaireFormat === "scale") {
          htmlContent += `<div class="mt-2 flex items-center justify-between gap-2 max-w-md p-2 border border-slate-200 rounded">
            <span class="text-xs font-semibold">${escapePdfHtml(q.scaleLabels?.[0] || "1")}</span>
            <div class="flex gap-2">${Array.from({ length: (q.scaleMax ?? 5) - (q.scaleMin ?? 1) + 1 }, (_, i) => `<span class="w-7 h-7 border border-slate-400 rounded flex items-center justify-center font-bold text-xs">${(q.scaleMin ?? 1) + i}</span>`).join("")}</div>
            <span class="text-xs font-semibold">${escapePdfHtml(String(q.scaleLabels?.[1] || (q.scaleMax ?? 5)))}</span>
          </div>`;
        } else if (q.questionnaireFormat === "choice" && q.options) {
          q.options.forEach((opt) => {
            const optHtml = renderMathInHtml(sanitizeHtml(opt || "", { forPrint: true }));
            htmlContent += `<div class="option-item flex gap-3">
              <span class="w-4 h-4 rounded-full border border-black inline-block mt-1"></span>
              <div class="wysiwyg-content option-content prose prose-sm max-w-none text-black flex-1">${optHtml}</div>
            </div>`;
          });
        } else if (q.questionnaireFormat === "rating") {
          htmlContent += `<div class="mt-2 flex gap-2">${[1, 2, 3, 4, 5].map((s) => `<span class="w-7 h-7 border border-amber-400 rounded flex items-center justify-center text-amber-500 font-bold">★ ${s}</span>`).join("")}</div>`;
        } else {
          htmlContent += `<div class="mt-3 mb-2"><div class="w-full h-24 border border-slate-300 rounded p-2 text-slate-400 text-xs italic">[ Area Isian Refleksi / Respon Siswa ]</div></div>`;
        }
      }
      htmlContent += `</div></div>`; // End options-container and question-item
    });

    // Answer Key
    htmlContent += `
                </div>
                
                <div class="answer-key">
                    <div class="header" style="margin-top: 40px;">
                        <h1>KUNCI JAWABAN</h1>
                    </div>
                    <div class="grid grid-cols-2 gap-x-8 gap-y-6 text-sm mt-6">
        `;

    scorableQuestions.forEach((q, index) => {
      let ansStr = "";
      if (q.questionType === "QUESTIONNAIRE") {
        ansStr = "<em>Angket / Refleksi Non-Skor (Menghimpun respon siswa)</em>";
      } else if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
        ansStr = parseList(q.correctAnswer || "")
          .map((s) => renderMathInHtml(sanitizeHtml(String(s), { forPrint: true })))
          .join(", ");
      } else if (q.questionType === "TRUE_FALSE") {
        if (q.trueFalseRows) {
          const tfTrue = (q.categoryLabels && q.categoryLabels[0]) || "Benar";
          const tfFalse = (q.categoryLabels && q.categoryLabels[1]) || "Salah";
          ansStr = q.trueFalseRows
            .map(
              (r) =>
                `${renderMathInHtml(sanitizeHtml(r.text || "", { forPrint: true }))}: <strong>${r.answer ? escapePdfHtml(tfTrue) : escapePdfHtml(tfFalse)}</strong>`,
            )
            .join("<br/>");
        }
      } else if (q.questionType === "MATCHING") {
        if (q.matchingPairs) {
          ansStr = q.matchingPairs
            .map(
              (p) =>
                `${renderMathInHtml(sanitizeHtml(p.left || "", { forPrint: true }))} &rarr; ${renderMathInHtml(sanitizeHtml(p.right || "", { forPrint: true }))}`,
            )
            .join("<br/>");
        }
      } else if (q.correctAnswer) {
        if (Array.isArray(q.correctAnswer)) {
          ansStr = q.correctAnswer
            .map((a) => renderMathInHtml(sanitizeHtml(String(a), { forPrint: true })))
            .join(", ");
        } else {
          ansStr = renderMathInHtml(sanitizeHtml(String(q.correctAnswer), { forPrint: true }));
        }
      } else {
        ansStr = "<em>Koreksi Manual</em>";
      }

      if (q.correctAnswerChart) {
        ansStr = injectChart(q.correctAnswerChart, ansStr);
      }

      htmlContent += `<div class="mb-2"><div class="font-bold mb-1">${index + 1}.</div> <div class="wysiwyg-content prose prose-sm max-w-none text-black">${ansStr}</div></div>`;
    });

    htmlContent += `
                    </div>
                </div>
            </div>
            <script src="https://cdn.jsdelivr.net/npm/katex@0.18.7/dist/katex.min.js"></script>
            <script>
                // Initialize charts
                ${chartScripts}
            </script>
            <script>
                // Wait for images and fonts to load before printing
                window.onload = () => {
                    // Render KaTeX Equations
                    if (window.katex) {
                        document.querySelectorAll('.math-visual[data-latex]').forEach(el => {
                            try {
                                const latex = el.getAttribute('data-latex');
                                if (latex && (!el.querySelector('.katex') || el.innerHTML.trim() === '')) {
                                    const isBlock = el.style.display === 'block';
                                    el.innerHTML = window.katex.renderToString(latex, {
                                        throwOnError: false,
                                        displayMode: isBlock
                                    });
                                }
                            } catch (e) {
                                console.error('KaTeX error:', e);
                            }
                        });
                    }

                    setTimeout(() => {
                        window.print();
                    }, 500);
                };
            </script>
        </body>
        </html>
        `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  } catch (e) {
    console.error("Gagal membuat naskah soal", e);
    await showAlertModal({
      title: "Gagal Membuat Dokumen",
      message: "Terjadi kesalahan saat membuat dokumen soal.",
      tone: "danger",
    });
  }
};

export { calculateTimeLeft, type ExamTimeState } from "./timeUtils";
