import type { Exam, Result } from "../../../types";
import {
  cleanAlienStudentsFromClassReport,
  extractTargetStats,
  sanitizeAiReportContent,
  type AnalysisTargetOption,
} from "./archivePromptBuilder";

export interface ParsedAiBatchResult {
  isValid: boolean;
  detectedAnalyses: Record<string, string>;
  count: number;
  targetLabels: string[];
  hasMalformedJsonError: boolean;
  malformedErrorMessage?: string;
  usedManualFallback: boolean;
}

const unescapeJsonStringContent = (raw: string): string => {
  if (!raw) return "";
  return raw.replace(/\\(r\n|r|n|t|"|\\|\/)/g, (_match, seq: string) => {
    switch (seq) {
      case "r\n":
      case "r":
      case "n":
        return "\n";
      case "t":
        return "\t";
      case '"':
        return '"';
      case "\\":
        return "\\";
      case "/":
        return "/";
      default:
        return seq;
    }
  });
};

const normalizeDecodedMarkdown = (text: string): string => {
  let decoded = text;
  // Jika masih terdapat escape literal \n (mis. akibat double-escaping dari AI luar), konversikan ke baris baru asli
  if (
    decoded.includes("\\n") &&
    (!decoded.includes("\n") || /\\n\s*(?:#{1,6}\s|[-*]\s|\d+\.\s|\|)/.test(decoded))
  ) {
    decoded = unescapeJsonStringContent(decoded);
  }
  return sanitizeAiReportContent(decoded);
};

const repairCommonJsonGlitches = (jsonText: string): string => {
  const cleaned = jsonText
    .replace(/^\uFEFF/, "")
    .replace(/[\u200B-\u200D]/g, "")
    .trim();

  let out = "";
  let inString = false;
  let escaped = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];

    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === "\\") {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        out += ch;
        inString = false;
        continue;
      }
      if (ch === "\r") {
        if (cleaned[i + 1] === "\n") i++;
        out += "\\n";
        continue;
      }
      if (ch === "\n") {
        out += "\\n";
        continue;
      }
      if (ch === "\t") {
        out += "\\t";
        continue;
      }
      out += ch;
    } else {
      if (ch === '"') {
        inString = true;
        out += ch;
        continue;
      }
      // Hapus trailing comma sebelum } atau ]
      if (ch === ",") {
        let j = i + 1;
        while (j < cleaned.length && /\s/.test(cleaned[j])) j++;
        if (cleaned[j] === "}" || cleaned[j] === "]") {
          continue;
        }
      }
      out += ch;
    }
  }

  return out;
};

const tryParseJsonObject = (candidate: string): Record<string, unknown> | null => {
  const attempts = [candidate.trim(), repairCommonJsonGlitches(candidate)];
  for (const attempt of attempts) {
    if (!attempt.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(attempt);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Lanjut ke kandidat/tahap berikutnya
    }
  }
  return null;
};

const extractBalancedBraceObjects = (text: string): string[] => {
  const blocks: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start !== -1) {
          blocks.push(text.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }

  // Jika ada objek JSON yang terpotong di tengah (belum sempat menutup '}')
  if (depth > 0 && start !== -1) {
    blocks.push(text.slice(start));
  }

  return blocks;
};

const extractJsonObjectCandidates = (raw: string): string[] => {
  const candidates: string[] = [];

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)\s*```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(raw)) !== null) {
    const inner = match[1].trim();
    if (inner.includes("{")) {
      const balanced = extractBalancedBraceObjects(inner);
      if (balanced.length > 0) {
        candidates.push(...balanced);
      } else {
        candidates.push(inner);
      }
    }
  }

  if (candidates.length === 0) {
    const balancedFromRaw = extractBalancedBraceObjects(raw);
    candidates.push(...balancedFromRaw);
  }

  return candidates;
};

const isPlausibleTargetKey = (
  key: string,
  targets: AnalysisTargetOption[],
): boolean => {
  const trimmed = key.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed) return false;
  if (lower === "overall" || lower === "umum" || lower === "analisis umum") return true;
  if (lower.startsWith("school_") || lower.startsWith("class_")) return true;
  return targets.some(
    (t) =>
      t.key.toLowerCase() === lower ||
      t.label.toLowerCase() === lower ||
      (t.className && t.className.toLowerCase() === lower),
  );
};

/**
 * Pemulih berbasis jangkar TARGET KEY: tetap mengekstrak isi laporan Markdown secara utuh
 * walaupun JSON berisi tanda kutip ganda (") tak ter-escape atau terpotong sebelum kurung tutup.
 */
const extractTargetsByKeyAnchors = (
  candidate: string,
  targets: AnalysisTargetOption[],
): Record<string, string> => {
  const recovered: Record<string, string> = {};
  const anchorRegex = /(?:^|[{,\r\n]\s*)"([^"\r\n]{2,140})"\s*:\s*"/g;

  const anchors: { key: string; matchStart: number; valueStart: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(candidate)) !== null) {
    const key = match[1].trim();
    if (!isPlausibleTargetKey(key, targets)) continue;
    anchors.push({
      key,
      matchStart: match.index,
      valueStart: match.index + match[0].length,
    });
  }

  if (anchors.length === 0) return recovered;

  for (let i = 0; i < anchors.length; i++) {
    const current = anchors[i];
    const nextStart = i + 1 < anchors.length ? anchors[i + 1].matchStart : candidate.length;
    let rawSlice = candidate.slice(current.valueStart, nextStart);

    // Bersihkan penutup string JSON pada akhir entri (atau akhir objek)
    rawSlice = rawSlice
      .replace(/\s*```[\s\S]*$/, "")
      .replace(/"\s*,?\s*$/, "")
      .replace(/"\s*\}\s*$/, "")
      .trim();

    if (rawSlice.length < 15) continue;
    const unescaped = unescapeJsonStringContent(rawSlice);
    if (unescaped.trim().length >= 15) {
      recovered[current.key] = unescaped;
    }
  }

  return recovered;
};

const resolveTargetForKey = (
  key: string,
  targets: AnalysisTargetOption[],
): AnalysisTargetOption | undefined => {
  const exact = targets.find((t) => t.key === key || t.key.toLowerCase() === key.toLowerCase());
  if (exact) return exact;

  const lowerKey = key.toLowerCase().trim();
  if (lowerKey === "overall" || lowerKey === "umum" || lowerKey.includes("analisis umum")) {
    return targets.find((t) => t.isOverall || t.key === "OVERALL");
  }

  const structuredMatch = key.match(/^school_(.*)_class_(.*)$/i);
  if (structuredMatch) {
    const schoolLower = structuredMatch[1].trim().toLowerCase();
    const classLower = structuredMatch[2].trim().toLowerCase();
    const bySchoolAndClass = targets.find(
      (t) =>
        t.className?.toLowerCase() === classLower &&
        (!t.schoolName || t.schoolName.toLowerCase() === schoolLower),
    );
    if (bySchoolAndClass) return bySchoolAndClass;
  }

  // Prioritaskan kecocokan sekolah + kelas sekaligus agar "6A" di sekolah berbeda tidak tertukar
  const schoolAndClassMatches = targets.filter((t) => {
    if (!t.className || !t.schoolName) return false;
    return (
      lowerKey.includes(t.schoolName.toLowerCase()) &&
      lowerKey.includes(t.className.toLowerCase())
    );
  });
  if (schoolAndClassMatches.length === 1) return schoolAndClassMatches[0];

  const classMatches = targets.filter((t) => {
    if (!t.className) return false;
    const cName = t.className.toLowerCase();
    return lowerKey === cName || lowerKey === `class_${cName}` || lowerKey.includes(cName);
  });
  if (classMatches.length === 1) return classMatches[0];

  return undefined;
};

export const looksLikeRawJsonPayload = (raw: string): boolean => {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^\s*(?:```(?:json)?\s*)?\{\s*"(?:OVERALL|school_|class_|[A-Za-z0-9_.-]{2,80})"\s*:/i.test(trimmed)) {
    return true;
  }
  if (/\{\s*"OVERALL"\s*:/i.test(trimmed) || /"\s*school_[^"\n]+_class_[^"\n]+"\s*:/i.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith("{") && trimmed.includes("\\n")) {
    return true;
  }
  return false;
};

/**
 * Mengurai balasan AI luar (satu maupun multi-target JSON, JSON dengan teks pengantar,
 * JSON terpotong/berkutip tak ter-escape, atau Markdown tunggal) menjadi peta laporan bersih.
 */
export function parseAiBatchResponse(
  rawText: string,
  targets: AnalysisTargetOption[],
  exam: Exam,
  results: Result[],
  manualTargetKey: string,
): ParsedAiBatchResult {
  const raw = rawText.trim();
  if (!raw) {
    return {
      isValid: false,
      detectedAnalyses: {},
      count: 0,
      targetLabels: [],
      hasMalformedJsonError: false,
      usedManualFallback: false,
    };
  }

  const detectedAnalyses: Record<string, string> = {};
  const candidates = extractJsonObjectCandidates(raw);

  const registerEntry = (rawKey: string, val: unknown) => {
    const contentStr = typeof val === "string" ? val : JSON.stringify(val, null, 2);
    if (!contentStr || contentStr.trim().length < 15) return;

    let cleanContent = normalizeDecodedMarkdown(contentStr);
    const matchedTarget = resolveTargetForKey(rawKey, targets);

    if (matchedTarget) {
      if (!matchedTarget.isOverall && matchedTarget.key !== "OVERALL") {
        const targetStats = extractTargetStats(exam, results, matchedTarget);
        const allowedNames = [
          ...targetStats.tierPerluBimbingan,
          ...targetStats.tierDasar,
          ...targetStats.tierCakap,
          ...targetStats.tierMahir,
          ...(targetStats.unattemptedRoster || []),
        ];
        cleanContent = cleanAlienStudentsFromClassReport(cleanContent, allowedNames);
      }
      detectedAnalyses[matchedTarget.key] = cleanContent;
    } else {
      detectedAnalyses[rawKey] = cleanContent;
    }
  };

  for (const candidate of candidates) {
    const parsedObj = tryParseJsonObject(candidate);
    if (parsedObj) {
      Object.entries(parsedObj).forEach(([k, v]) => registerEntry(k, v));
      continue;
    }

    // Fallback pemulihan jika JSON memiliki tanda kutip tak ter-escape atau terpotong
    const recoveredEntries = extractTargetsByKeyAnchors(candidate, targets);
    Object.entries(recoveredEntries).forEach(([k, v]) => registerEntry(k, v));
  }

  if (Object.keys(detectedAnalyses).length > 0) {
    const keys = Object.keys(detectedAnalyses);
    return {
      isValid: true,
      detectedAnalyses,
      count: keys.length,
      targetLabels: keys.map((k) => targets.find((t) => t.key === k)?.label || k),
      hasMalformedJsonError: false,
      usedManualFallback: false,
    };
  }

  // Tolak keras payload yang jelas berbentuk JSON namun rusak total agar tidak tersimpan mentah sebagai Markdown!
  if (looksLikeRawJsonPayload(raw)) {
    return {
      isValid: false,
      detectedAnalyses: {},
      count: 0,
      targetLabels: [],
      hasMalformedJsonError: true,
      malformedErrorMessage:
        "Format JSON balasan AI tampak rusak atau terpotong sehingga belum bisa diurai otomatis. Pastikan Anda menyalin seluruh balasan AI dari '{' hingga '}' penutup (atau minta AI melanjutkan/memperbaiki JSON-nya).",
      usedManualFallback: false,
    };
  }

  // Hanya jalankan fallback teks tunggal jika input benar-benar Markdown biasa (bukan JSON mentah)
  if (raw.length > 20) {
    let singleClean = normalizeDecodedMarkdown(raw);
    const manualTarget = targets.find((t) => t.key === manualTargetKey);
    if (manualTarget && !manualTarget.isOverall && manualTarget.key !== "OVERALL") {
      const targetStats = extractTargetStats(exam, results, manualTarget);
      const allowedNames = [
        ...targetStats.tierPerluBimbingan,
        ...targetStats.tierDasar,
        ...targetStats.tierCakap,
        ...targetStats.tierMahir,
        ...(targetStats.unattemptedRoster || []),
      ];
      singleClean = cleanAlienStudentsFromClassReport(singleClean, allowedNames);
    }
    detectedAnalyses[manualTargetKey] = singleClean;
    const keys = Object.keys(detectedAnalyses);
    return {
      isValid: true,
      detectedAnalyses,
      count: keys.length,
      targetLabels: keys.map((k) => targets.find((t) => t.key === k)?.label || k),
      hasMalformedJsonError: false,
      usedManualFallback: true,
    };
  }

  return {
    isValid: false,
    detectedAnalyses: {},
    count: 0,
    targetLabels: [],
    hasMalformedJsonError: false,
    usedManualFallback: false,
  };
}
