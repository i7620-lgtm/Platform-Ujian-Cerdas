import type { Question, QuestionType } from "../../../types";
import { sanitizeQuestionFormatting } from "../formattingCleaner";
import {
  getSafeAudioUrl,
  getSafeVideoUrl,
  isExternalRehostableImageUrl,
  isWhitelistedImageUrl,
} from "../../../utils/mediaWhitelist";
import { repairAndSanitizeAiSvgInHtml } from "../../../utils/svgRepair";
import { validateAndNormalizeScene3D } from "../../../utils/scene3dValidator";
import {
  detectExplicitQuestionTypeMarker,
  ensureSpecialQuestionInstruction,
  hasMultiAnswerCueInText,
} from "../../../utils/questionTypeInstruction";
import { inferHighestWeightOptionLetter } from "../../../utils/skdCpnsPresets";

export interface ParseResult {
  success: boolean;
  questions: Question[];
  error?: string;
  totalParsed: number;
}

/**
 * Extracts and cleans JSON string from raw text that may contain markdown code blocks or conversational filler.
 */
export const extractJsonFromRawText = (rawText: string): string => {
  if (!rawText || !rawText.trim()) return "";

  let cleaned = rawText.trim();

  // Look for markdown json code block ```json ... ```
  const jsonCodeBlockMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (jsonCodeBlockMatch && jsonCodeBlockMatch[1]) {
    cleaned = jsonCodeBlockMatch[1].trim();
  } else {
    // If no explicit code block, look for array bounds [ ... ] or object bounds { ... }
    const firstBracket = cleaned.indexOf("[");
    const lastBracket = cleaned.lastIndexOf("]");

    if (firstBracket !== -1 && lastBracket > firstBracket) {
      cleaned = cleaned.substring(firstBracket, lastBracket + 1);
    } else {
      const firstBrace = cleaned.indexOf("{");
      const lastBrace = cleaned.lastIndexOf("}");
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        cleaned = cleaned.substring(firstBrace, lastBrace + 1);
      }
    }
  }

  // Remove trailing commas before closing brackets or braces (common AI JSON mistake)
  cleaned = cleaned.replace(/,\s*([\]}])/g, "$1");

  return cleaned;
};

/**
 * Escapes unescaped LaTeX single-backslash commands inside JSON string literals
 * (e.g. \frac, \times, \theta, \neq, \beta, \rightarrow, \sqrt, \leq, \geq)
 * without corrupting already-escaped backslashes (\\), valid JSON escapes (\", \/, \uXXXX),
 * or normal prose newlines (\n).
 */
export const repairInvalidJsonBackslashes = (jsonStr: string): string => {
  if (!jsonStr || !jsonStr.includes("\\")) return jsonStr;

  const latexEscapeRegexMap: Record<string, RegExp> = {
    f: /^f(?:rac|orall|lat|rown|box|colorbox)\b/,
    b: /^b(?:eta|inom|ar|egin|f|m|oldsymbol|ig|igr|igl|igskip|ot|oxed|ullet|ackslash|ecause|etween|mod|race|rack)\b/,
    t: /^t(?:imes|heta|ext|extbf|extit|extrm|extsf|exttt|an|anh|au|o|riangle|riangleleft|riangleright|op|ilde|iny|herefore|frac|ag)\b/,
    r: /^r(?:ightarrow|ightleftarrows|ightleftharpoons|ight|ho|m|angle|floor|ceil|ule|el)\b/,
    n: /^n(?:eq|otin|mid|exists|subseteq|supseteq|abla|parallel|ewline)\b/,
  };
  const mathOnlyNRegex = /^n(?:e|ot|eg|u|i)\b/;

  let out = "";
  let inString = false;
  let inMath = false;

  for (let i = 0; i < jsonStr.length; i++) {
    const ch = jsonStr[i];

    if (!inString) {
      if (ch === '"') {
        inString = true;
        inMath = false;
      }
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = false;
      inMath = false;
      out += ch;
      continue;
    }

    if (ch === "$") {
      // Handle $$ display math delimiters as a single toggle
      if (jsonStr[i + 1] === "$") {
        inMath = !inMath;
        out += "$$";
        i++;
        continue;
      }
      // Avoid toggling math mode on standalone currency values like "$5"
      const nextCh = jsonStr[i + 1] || "";
      if (inMath || !/\d/.test(nextCh)) {
        inMath = !inMath;
      }
      out += ch;
      continue;
    }

    if (ch !== "\\") {
      out += ch;
      continue;
    }

    const next = jsonStr[i + 1];
    if (next === undefined) {
      out += "\\\\";
      continue;
    }

    // Preserve already-escaped backslashes, quotes, and slashes
    if (next === "\\" || next === '"' || next === "/") {
      out += ch + next;
      i++;
      continue;
    }

    // Preserve valid \uXXXX unicode escapes; escape invalid \u commands like \underline / \uparrow
    if (next === "u") {
      const hex = jsonStr.slice(i + 2, i + 6);
      if (/^[0-9a-fA-F]{4}$/.test(hex)) {
        out += jsonStr.slice(i, i + 6);
        i += 5;
      } else {
        out += "\\\\u";
        i++;
      }
      continue;
    }

    // Track \( ... \) and \[ ... \] math delimiters for single-backslash LaTeX
    if (next === "(" || next === "[") {
      inMath = true;
      out += `\\\\${next}`;
      i++;
      continue;
    }
    if (next === ")" || next === "]") {
      inMath = false;
      out += `\\\\${next}`;
      i++;
      continue;
    }

    // Valid JSON escape letters that can collide with LaTeX commands
    if (next === "b" || next === "f" || next === "n" || next === "r" || next === "t") {
      const tail = jsonStr.slice(i + 1);
      const isLatexCmd =
        latexEscapeRegexMap[next].test(tail) ||
        (next === "n" && inMath && mathOnlyNRegex.test(tail));
      out += isLatexCmd ? `\\\\${next}` : `${ch}${next}`;
      i++;
      continue;
    }

    // Any other single backslash escape (e.g. \sqrt, \leq, \geq, \alpha, \pi, \cdot, \dfrac)
    // is invalid in JSON, so escape the backslash losslessly.
    out += `\\\\${next}`;
    i++;
  }

  return out;
};

const parseFiniteWeight = (raw: unknown): number | undefined => {
  if (raw === undefined || raw === null || typeof raw === "boolean") return undefined;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const normalized = trimmed.replace(",", ".");
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
};

/**
 * Isolates embedded SVG/img visual elements into their own centered block paragraph
 * so they never split or squeeze text inline horizontally.
 */
export const isolateVisualElementsToCenterBlock = (text: string): string => {
  if (!text) return "";
  let result = text;

  // Isolate <svg ...>...</svg>
  result = result.replace(
    /(?:<p[^>]*>)?\s*(<svg[\s\S]*?<\/svg>)\s*(?:<\/p>)?/gi,
    (_match, svgContent) => {
      return `\n\n<p style="text-align: center; margin: 12px auto; display: block;">${svgContent}</p>\n\n`;
    }
  );

  // Clean up excessive consecutive newlines
  result = result.replace(/\n{3,}/g, "\n\n").trim();
  return result;
};

/**
 * Inserts external SVG content into questionText at the optimal pedagogical position:
 * 1. At any explicit stimulus marker ([STIMULUS], [ai_svg], [GAMBAR], [DIAGRAM], [IMAGE], [VISUAL]).
 * 2. Between the introductory stimulus lead-in ("Perhatikan pengumuman berikut...", "Amatilah diagram...", etc.)
 *    and the subsequent question sentence ("Berdasarkan pengumuman tersebut...", "Siapa yang harus...", etc.).
 * 3. Fallback: appends at the end of the question text.
 */
export const insertSvgIntoQuestionText = (
  text: string,
  rawSvg: string
): string => {
  let pureSvg = (rawSvg || "").trim();
  pureSvg = pureSvg.replace(/^\s*<p[^>]*>\s*/i, "").replace(/\s*<\/p>\s*$/i, "").trim();
  if (!pureSvg || (!pureSvg.includes("<svg") && !pureSvg.includes("</svg>"))) {
    return text;
  }

  const svgParagraph = `\n\n<p style="text-align: center; margin: 12px auto; display: block;">${pureSvg}</p>\n\n`;

  // 1. Explicit stimulus placeholder token
  const placeholderRegex = /(?:<p[^>]*>)?\s*\\?\[(?:STIMULUS|ai_svg|GAMBAR|DIAGRAM|IMAGE|VISUAL)(?::\s*[^\]]*)?\\?\]\s*(?:<\/p>)?/i;
  if (placeholderRegex.test(text)) {
    return text.replace(placeholderRegex, svgParagraph);
  }

  // Common introductory stimulus pattern in assessment questions
  const introLeadInRegex = /^\s*(?:<p[^>]*>)?\s*(?:perhatikan|amatilah|cermatilah|simaklah|pelajarilah|bacalah|analisislah|tinjau|berikut\s+adalah|pada\s+(?:gambar|diagram|tabel|grafik|infografis|poster|komik|bagan)|look\s+at|observe|study\s+the|read\s+the)\b[\s\S]*?(?:!|:|\.(?=\s+[A-Z]))\s*(?:<\/p>)?/i;

  // 2a. Multi-paragraph split with \n\n
  const doubleNewlineIdx = text.indexOf("\n\n");
  if (doubleNewlineIdx !== -1) {
    const firstPart = text.substring(0, doubleNewlineIdx).trim();
    const secondPart = text.substring(doubleNewlineIdx + 2).trim();
    if (introLeadInRegex.test(firstPart) && secondPart.length > 0) {
      return `${firstPart}${svgParagraph}${secondPart}`;
    }
  }

  // 2b. HTML paragraph split </p>\s*<p>
  const htmlPBoundary = text.match(/<\/p>\s*<p[^>]*>/i);
  if (htmlPBoundary && htmlPBoundary.index !== undefined) {
    const firstPart = text.substring(0, htmlPBoundary.index + 4).trim();
    const secondPart = text.substring(htmlPBoundary.index + htmlPBoundary[0].length).trim();
    if (introLeadInRegex.test(firstPart) && secondPart.length > 0) {
      return `${firstPart}${svgParagraph}<p>${secondPart}`;
    }
  }

  // 2c. Single newline boundary \n
  const singleNewlineIdx = text.indexOf("\n");
  if (singleNewlineIdx !== -1) {
    const firstPart = text.substring(0, singleNewlineIdx).trim();
    const secondPart = text.substring(singleNewlineIdx + 1).trim();
    if (introLeadInRegex.test(firstPart) && secondPart.length > 0) {
      return `${firstPart}${svgParagraph}${secondPart}`;
    }
  }

  // 2d. Single sentence lead-in ending in !, :, or . followed by question text
  const matchLeadIn = text.match(/^\s*(?:<p[^>]*>)?\s*((?:perhatikan|amatilah|cermatilah|simaklah|pelajarilah|bacalah|analisislah|tinjau|berikut\s+adalah)\b[^!?:.]*?(?:[!:]|\.(?=\s+[A-Z])))\s*/i);
  if (matchLeadIn && matchLeadIn[1]) {
    const leadInEnd = matchLeadIn[0].length;
    const firstPart = text.substring(0, leadInEnd).trim();
    const remainingPart = text.substring(leadInEnd).trim();
    if (remainingPart.length > 0) {
      return `${firstPart}${svgParagraph}${remainingPart}`;
    }
  }

  // 3. Fallback: append at the end
  return `${text}${svgParagraph}`;
};

/**
 * Strips duplicate multiple-choice options (A. ... B. ...) that AI erroneously appended
 * to the end of the questionText when options are already present.
 */
const cleanCompareText = (raw: string): string =>
  (raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/^(?:[A-E]|[1-9])(?:[.)]|\s)\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

const getItemMatchNeedle = (raw: string): string => {
  const cleaned = cleanCompareText(raw);
  if (!cleaned) return "";
  // Use up to 24 chars or first 3 words so common single words like "air" don't cause false positives
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words.slice(0, 3).join(" ");
  }
  return cleaned.slice(0, 24);
};

const closeDanglingParagraphIfNeeded = (candidate: string, removedTail: string): string => {
  const trimmed = candidate.replace(/<p[^>]*>\s*$/i, "").trim();
  if (!trimmed) return trimmed;
  const openCount = (trimmed.match(/<p\b[^>]*>/gi) || []).length;
  const closeCount = (trimmed.match(/<\/p>/gi) || []).length;
  if (openCount > closeCount && /<\/p>\s*$/i.test(removedTail)) {
    return `${trimmed}</p>`;
  }
  return trimmed;
};

const pickFirstNonEmptyValue = (...candidates: unknown[]): unknown => {
  for (const c of candidates) {
    if (c === undefined || c === null) continue;
    if (typeof c === "string" && c.trim() === "") continue;
    return c;
  }
  return "";
};

const parseTrueFalseKey = (raw: unknown): boolean => {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") return raw === 1;
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return false;
  if (
    s === "false" ||
    s === "0" ||
    s === "s" ||
    s === "f" ||
    s.startsWith("tidak") ||
    s.startsWith("bukan") ||
    /\b(?:salah|false|incorrect|wrong|no|tidak\s+sesuai|tidak\s+benar|kurang\s+tepat|kurang\s+sesuai)\b/.test(s)
  ) {
    return false;
  }
  if (
    s === "true" ||
    s === "1" ||
    s === "b" ||
    s === "t" ||
    /\b(?:benar|sesuai|ya|yes|true|correct|right|tepat|setuju|fakta)\b/.test(s)
  ) {
    return true;
  }
  return false;
};

export const stripDuplicateOptionsFromQuestionText = (
  qText: string,
  options?: string[]
): string => {
  if (!qText || !options || options.length < 2) return qText;
  const text = qText.trim();

  // Require option A marker to start on a new line, paragraph/break tag, or immediately after : ? !
  // so inline references like "Bandingkan A. 10 dan B. 20" are never truncated.
  const startRegex = /(?:^|\n|<br\s*\/?>|<p[^>]*>|[:?!][ \t]+)(?:A\.|A\)|\[A\]|\(A\))\s+/i;
  const matchObj = startRegex.exec(text);
  if (!matchObj) return text;

  const boundaryPrefix = matchObj[0].match(/^(?:[:?!])/);
  const cutIndex = boundaryPrefix ? matchObj.index + 1 : matchObj.index;
  const substringFromA = text.substring(cutIndex);
  const isNewlineBlock = /(?:^|\n|<br\s*\/?>|<p[^>]*>)/i.test(matchObj[0]);

  // Require B marker (and for inline after punctuation, require C marker too when >= 3 options exist)
  const hasB = isNewlineBlock
    ? /(?:^|[\n\s]|<br\s*\/?>|<p[^>]*>)(?:B\.|B\)|\[B\]|\(B\))\s+/i.test(substringFromA)
    : /\s+(?:B\.|B\)|\[B\]|\(B\))\s+/i.test(substringFromA);
  if (!hasB) return text;

  if (!isNewlineBlock && options.length >= 3) {
    const hasC = /\s+(?:C\.|C\)|\[C\]|\(C\))\s+/i.test(substringFromA);
    if (!hasC) return text;
  }

  const normalizedBlock = cleanCompareText(substringFromA);
  const needleA = getItemMatchNeedle(options[0]);
  const needleB = getItemMatchNeedle(options[1]);
  if (!needleA || !needleB) return text;

  if (normalizedBlock.includes(needleA) && normalizedBlock.includes(needleB)) {
    const candidate = closeDanglingParagraphIfNeeded(text.substring(0, cutIndex), substringFromA);
    return candidate || text;
  }

  return text;
};

/**
 * Strips numbered statement lists (1. ... 2. ...) that AI erroneously appended
 * to the end of true/false questionText when statements are already in trueFalseRows.
 */
export const stripDuplicateStatementsFromQuestionText = (
  qText: string,
  tfRows?: { text: string }[]
): string => {
  if (!qText || !tfRows || tfRows.length < 2) return qText;
  const text = qText.trim();

  // Require statement "1." to start on a new line, paragraph/break tag, or immediately after : ? !
  // so prose like "Pada percobaan 1. air dipanaskan dan percobaan 2. air didinginkan..." is never truncated.
  const startRegex = /(?:^|\n|<br\s*\/?>|<p[^>]*>|[:?!][ \t]+)(?:1\.|1\)|\[1\]|\(1\))\s+/;
  const matchObj = startRegex.exec(text);
  if (!matchObj) return text;

  const boundaryPrefix = matchObj[0].match(/^(?:[:?!])/);
  const cutIndex = boundaryPrefix ? matchObj.index + 1 : matchObj.index;
  const substringFrom1 = text.substring(cutIndex);
  const isNewlineBlock = /(?:^|\n|<br\s*\/?>|<p[^>]*>)/i.test(matchObj[0]);

  const has2 = isNewlineBlock
    ? /(?:^|[\n\s]|<br\s*\/?>|<p[^>]*>)(?:2\.|2\)|\[2\]|\(2\))\s+/.test(substringFrom1)
    : /\s+(?:2\.|2\)|\[2\]|\(2\))\s+/.test(substringFrom1);
  if (!has2) return text;

  const normalizedBlock = cleanCompareText(substringFrom1);
  const needle1 = getItemMatchNeedle(tfRows[0].text || "");
  const needle2 = getItemMatchNeedle(tfRows[1].text || "");
  if (!needle1 || !needle2) return text;

  if (normalizedBlock.includes(needle1) && normalizedBlock.includes(needle2)) {
    const candidate = closeDanglingParagraphIfNeeded(text.substring(0, cutIndex), substringFrom1);
    return candidate || text;
  }

  return text;
};

/**
 * Detects dialog transcripts accidentally included in questionText (e.g. "Speaker A: ... Speaker B: ..."
 * or "Man: ... Woman: ..."), extracts them into listeningScript, and strips them from questionText
 * so students never see the listening script text.
 */
export const extractAndPurgeListeningScriptFromQuestionText = (
  qText: string,
  existingScript?: string,
  hasMediaAudio?: boolean,
): { cleanedText: string; listeningScript?: string } => {
  if (!qText) return { cleanedText: qText, listeningScript: existingScript };

  let text = qText;
  let extracted = existingScript ? existingScript.trim() : "";

  const hasAudioCueInText =
    /\[AUDIO_STIMULUS\]|<audio\b|naskah\s*(?:listening|menyimak|audio)|listening\s*script|audio\s*script|\b(?:listen\s+to\s+the\s+(?:audio|dialogue|conversation|recording)|simaklah?\s+(?:audio|rekaman)|dengarkan\s+(?:audio|rekaman|percakapan))\b/i.test(
      text,
    );
  const hasAudioContext = Boolean(hasMediaAudio || extracted || hasAudioCueInText);

  // 1. Check for explicit listening/audio wrapper tags like <div class="listening-script">...</div>
  // (Never strip generic <div class="dialog"> used in reading/TWK/TKP case passages.)
  const scriptTagMatch = text.match(
    /<(?:div|p|blockquote)[^>]*(?:listening|audio)[^>]*>([\s\S]*?)<\/(?:div|p|blockquote)>/i,
  );
  if (scriptTagMatch && scriptTagMatch[1]) {
    if (!extracted) {
      extracted = scriptTagMatch[1].replace(/<[^>]+>/g, "").trim();
    }
    text = text.replace(scriptTagMatch[0], "").trim();
  }

  // 2. Check for explicit audio/listening script headers
  const explicitHeaderRegex =
    /(?:Naskah\s*(?:Listening|Menyimak|Audio)|Listening\s*Script|Audio\s*Script|Transcript|Dialogue\s*Script)\s*:\s*\n?([\s\S]*?)(?=\n\s*(?:Pertanyaan|Question|Soal|Pilihlah|\d+\.|$))/i;
  const headerMatch = text.match(explicitHeaderRegex);
  if (headerMatch && headerMatch[1]) {
    if (!extracted) {
      extracted = headerMatch[1].trim();
    }
    text = text.replace(headerMatch[0], "").trim();
  } else if (hasAudioContext) {
    // Only strip generic Conversation:/Dialog: headers when the item actually has audio/listening context
    const genericHeaderMatch = text.match(
      /(?:Conversation|Dialog(?:ue)?)\s*:\s*\n?([\s\S]*?)(?=\n\s*(?:Pertanyaan|Question|Soal|Pilihlah|\d+\.|$))/i,
    );
    if (genericHeaderMatch && genericHeaderMatch[1]) {
      if (!extracted) {
        extracted = genericHeaderMatch[1].trim();
      }
      text = text.replace(genericHeaderMatch[0], "").trim();
    }
  }

  // 3. Only strip multi-line speaker dialog blocks when the question clearly has audio/listening context.
  // Excludes bare single-letter labels (A:/B:) so TIU Analitis "Benar/Bohong" puzzles stay intact.
  if (hasAudioContext) {
    const speakerRegex =
      /(?:^|\n)(?:(?:Speaker\s*[A-Z]|Man|Woman|Boy|Girl|Pria|Wanita|Guru|Siswa)\s*:\s*.+(?:\n(?:Speaker\s*[A-Z]|Man|Woman|Boy|Girl|Pria|Wanita|Guru|Siswa)\s*:\s*.+)+)/i;
    const speakerMatch = text.match(speakerRegex);
    if (speakerMatch && speakerMatch[0]) {
      if (!extracted) {
        extracted = speakerMatch[0].trim();
      }
      text = text.replace(speakerMatch[0], "").trim();
    }
  }

  // Clean excessive empty newlines
  text = text.replace(/\n{3,}/g, "\n\n").trim();

  return {
    cleanedText: text,
    listeningScript: extracted || undefined,
  };
};

/**
 * Normalizes question types into internal QuestionType enum with smart auto-correction.
 * If user requested only single Pilihan Ganda but AI returned PG Kompleks with a single answer key,
 * this automatically converts it into MULTIPLE_CHOICE.
 */
const normalizeQuestionType = (
  typeStr?: string,
  item?: any,
  requestedTypes?: string[]
): QuestionType => {
  // Check if answer key is multiple or single (never treat a single option containing a comma,
  // such as Indonesian decimal "1,5", as a multi-key answer)
  const rawKey = String(
    pickFirstNonEmptyValue(item?.correctAnswer, item?.kunciJawaban, item?.kunci),
  ).trim();
  const normalizedRawKey = cleanCompareText(rawKey);
  const matchesSingleOption =
    Boolean(normalizedRawKey) &&
    Array.isArray(item?.options) &&
    item.options.some((opt: unknown) => {
      const optStr = typeof opt === "string" ? opt : String((opt as any)?.text || (opt as any)?.label || "");
      return cleanCompareText(optStr) === normalizedRawKey;
    });
  const isMultiKey =
    !matchesSingleOption &&
    (rawKey.includes(",") ||
      /^[A-E]{2,5}$/.test(rawKey) ||
      /^[1-5]{2,5}$/.test(rawKey));

  const onlySingleChoiceRequested =
    requestedTypes &&
    requestedTypes.includes("Pilihan Ganda") &&
    !requestedTypes.includes("Pilihan Ganda Kompleks");

  const combinedMarkerText = [
    item?.questionText,
    item?.soal,
    item?.pertanyaan,
    item?.questionInstruction,
    item?.specialInstruction,
    item?.instruksi,
    item?.instruction,
  ]
    .filter((v) => typeof v === "string" && v.trim())
    .join("\n");

  const explicitMarker = detectExplicitQuestionTypeMarker(combinedMarkerText);
  const hasMultiCue = hasMultiAnswerCueInText(combinedMarkerText);

  if (explicitMarker) {
    if (explicitMarker === "COMPLEX_MULTIPLE_CHOICE" && onlySingleChoiceRequested && !isMultiKey) {
      return "MULTIPLE_CHOICE";
    }
    return explicitMarker;
  }

  if (!typeStr && item) {
    if (item.questionnaireFormat || item.scaleMin !== undefined || item.scaleLabels || item.isReflective) return "QUESTIONNAIRE";
    if (Array.isArray(item.trueFalseRows) || item.pernyataanKategori) return "TRUE_FALSE";
    if (Array.isArray(item.matchingPairs) || item.pasangan) return "MATCHING";
    if (item.options && item.options.length > 0) {
      if ((isMultiKey || hasMultiCue) && !onlySingleChoiceRequested) {
        return "COMPLEX_MULTIPLE_CHOICE";
      }
      return "MULTIPLE_CHOICE";
    }
    if (pickFirstNonEmptyValue(item.correctAnswer, item.kunciJawaban, item.kunci) !== "") {
      return "FILL_IN_THE_BLANK";
    }
    return "ESSAY";
  }

  const upper = (typeStr || "").toUpperCase().trim();

  // If questionnaire / angket / survei
  if (
    upper.includes("KUISIONER") ||
    upper.includes("KUESIONER") ||
    upper.includes("ANGKET") ||
    upper.includes("SURVEI") ||
    upper.includes("SURVEY") ||
    upper.includes("QUESTIONNAIRE") ||
    upper.includes("LIKERT") ||
    upper.includes("REFLEKSI")
  ) {
    return "QUESTIONNAIRE";
  }

  // If AI labeled as COMPLEX or PGK:
  if (upper.includes("COMPLEX") || upper.includes("PGK") || upper.includes("MULTI")) {
    // Auto-correct only when key is single AND there is no multi-answer cue or only single-choice was requested.
    // Never silently downgrade a genuine multi-key question (e.g. "A,B") into single-choice MULTIPLE_CHOICE.
    if (!isMultiKey && (!hasMultiCue || onlySingleChoiceRequested)) {
      return "MULTIPLE_CHOICE";
    }
    return "COMPLEX_MULTIPLE_CHOICE";
  }

  if (upper.includes("TRUE") || upper.includes("BENAR") || upper.includes("SALAH") || upper.includes("KATEGORI")) {
    return "TRUE_FALSE";
  }
  if (upper.includes("MATCH") || upper.includes("JODOH")) {
    return "MATCHING";
  }
  if (upper.includes("FILL") || upper.includes("ISIAN") || upper.includes("SINGKAT")) {
    return "FILL_IN_THE_BLANK";
  }
  if (upper.includes("ESSAY") || upper.includes("URAIAN") || upper.includes("ESAI")) {
    return "ESSAY";
  }
  if (upper.includes("INFO") || upper.includes("STIMULUS")) {
    return "INFO";
  }

  // If labeled MULTIPLE_CHOICE but has multi-key or explicit multi-answer instruction
  if (
    (isMultiKey || hasMultiCue) &&
    requestedTypes?.includes("Pilihan Ganda Kompleks") &&
    !onlySingleChoiceRequested
  ) {
    return "COMPLEX_MULTIPLE_CHOICE";
  }

  return "MULTIPLE_CHOICE";
};

/**
 * Parses raw AI text output into validated Question[] array.
 */
export const parseExternalAiOutput = (
  rawText: string,
  requestedTypes?: string[]
): ParseResult => {
  try {
    const jsonStr = extractJsonFromRawText(rawText);

    if (!jsonStr) {
      return {
        success: false,
        questions: [],
        totalParsed: 0,
        error: "Tidak dapat menemukan data JSON pada teks yang di-paste. Pastikan hasil dari AI memuat struktur JSON.",
      };
    }

    let rawData: any;
    try {
      rawData = JSON.parse(repairInvalidJsonBackslashes(jsonStr));
    } catch (e: any) {
      return {
        success: false,
        questions: [],
        totalParsed: 0,
        error: `Format JSON dari AI tidak valid: ${e?.message || "Syntax error"}. Mohon pastikan teks tidak terpotong.`,
      };
    }

    // Standardize to array
    let itemsArray: any[] = [];
    if (Array.isArray(rawData)) {
      itemsArray = rawData;
    } else if (typeof rawData === "object" && rawData !== null) {
      if (Array.isArray(rawData.questions)) itemsArray = rawData.questions;
      else if (Array.isArray(rawData.soal)) itemsArray = rawData.soal;
      else if (Array.isArray(rawData.data)) itemsArray = rawData.data;
      else itemsArray = [rawData];
    }

    if (itemsArray.length === 0) {
      return {
        success: false,
        questions: [],
        totalParsed: 0,
        error: "Data JSON ditemukan tetapi tidak berisi butir soal.",
      };
    }

    itemsArray = itemsArray.filter(
      (entry): entry is Record<string, any> => {
        if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
          return false;
        }
        const hasText = [entry.questionText, entry.soal, entry.pertanyaan, entry.stimulus].some(
          (v) => typeof v === "string" && v.trim().length > 0,
        );
        const hasStructured =
          (Array.isArray(entry.options) && entry.options.length > 0) ||
          (Array.isArray(entry.pilihan) && entry.pilihan.length > 0) ||
          (Array.isArray(entry.trueFalseRows) && entry.trueFalseRows.length > 0) ||
          (Array.isArray(entry.pernyataanKategori) && entry.pernyataanKategori.length > 0) ||
          (Array.isArray(entry.matchingPairs) && entry.matchingPairs.length > 0) ||
          (Array.isArray(entry.pasangan) && entry.pasangan.length > 0);
        const hasMedia = [
          entry.svgContent,
          entry.svg,
          entry.diagramSvg,
          entry.imageUrl,
          entry.image_url,
          entry.gambar,
          entry.audioUrl,
          entry.audio_url,
          entry.audioLink,
          entry.audio,
          entry.videoUrl,
          entry.video_url,
          entry.videoLink,
          entry.video,
          entry.listeningScript,
          entry.listening_script,
          entry.naskahAudio,
          entry.naskah_audio,
          entry.audioScript,
          entry.transcript,
          entry.dialogueScript,
        ].some((v) => typeof v === "string" && v.trim().length > 0) ||
          Boolean(entry.scene3d || entry.scene_3d || entry.visual3d || entry.model3d);
        return hasText || hasStructured || hasMedia;
      },
    );
    if (itemsArray.length === 0) {
      return {
        success: false,
        questions: [],
        totalParsed: 0,
        error: "Data JSON ditemukan tetapi tidak berisi butir soal yang valid.",
      };
    }

    const parsedQuestions: Question[] = itemsArray.map((item, index) => {
      const qType = normalizeQuestionType(
        item.questionType || item.type || item.bentukSoal || item.tipe,
        item,
        requestedTypes
      );
      const uniqueId = `q_ext_${Date.now()}_${index}_${Math.random().toString(36).substring(2, 6)}`;

      // Clean up question text
      const qText = item.questionText || item.soal || item.pertanyaan || item.stimulus || `Soal Nomor ${index + 1}`;

      // Options (clean any leading A., B., etc.)
      let opts: string[] | undefined = undefined;
      if (Array.isArray(item.options)) {
        opts = item.options.map((o: any) =>
          String(o ?? "")
            .replace(/^(?:[A-E]\.|\([A-E]\)|[A-E]\))\s*/i, "")
            .trim()
        );
      } else if (Array.isArray(item.pilihan)) {
        opts = item.pilihan.map((o: any) =>
          String(o || "")
            .replace(/^(?:[A-E]\.|\([A-E]\)|[A-E]\))\s*/i, "")
            .trim()
        );
      }

      // Check inline weights in options if item.optionWeights is not directly provided
      let extractedOptionWeights: number[] | undefined = undefined;
      if (opts && opts.length > 0) {
        const tempWeights: number[] = [];
        let foundInlineWeight = false;

        const cleanedOpts = opts.map((opt) => {
          let clean = opt;
          const match = clean.match(/(?:\[(?:bobot|skor|poin|weight):\s*(\d+(?:[.,]\d+)?)\]|\((?:bobot|skor|poin|weight):\s*(\d+(?:[.,]\d+)?)\)|\[(\d+(?:[.,]\d+)?)\])$/i);
          if (match) {
            foundInlineWeight = true;
            tempWeights.push(parseFiniteWeight(match[1] || match[2] || match[3]) ?? 0);
            clean = clean.substring(0, match.index).trim();
          } else {
            const leadMatch = clean.match(/^\[(\d+(?:[.,]\d+)?)\]\s*/);
            if (leadMatch) {
              foundInlineWeight = true;
              tempWeights.push(parseFiniteWeight(leadMatch[1]) ?? 0);
              clean = clean.substring(leadMatch[0].length).trim();
            } else {
              tempWeights.push(0);
            }
          }
          return clean;
        });

        if (foundInlineWeight) {
          opts = cleanedOpts;
          extractedOptionWeights = tempWeights;
        }
      }

      // Kategori / True-False rows (clean any leading 1., 2., etc.)
      let tfRows: { text: string; answer: boolean; trueWeight?: number; falseWeight?: number }[] | undefined = undefined;
      if (Array.isArray(item.trueFalseRows)) {
        tfRows = item.trueFalseRows.map((r: any) => {
          let text = String(r?.text || r?.statement || r?.pernyataan || r?.teks || "")
            .replace(/^(?:\d+\.|\(\d+\)|\d+\))\s*/, "")
            .trim();
          const parsedAnswer =
            r?.answer !== undefined ? parseTrueFalseKey(r.answer) : parseTrueFalseKey(r?.kunci);
          let tw = parseFiniteWeight(r?.trueWeight) ?? parseFiniteWeight(r?.bobotBenar);
          let fw = parseFiniteWeight(r?.falseWeight) ?? parseFiniteWeight(r?.bobotSalah);

          const wMatch = text.match(/\[(?:bobot|skor|poin|weight):\s*(\d+(?:[.,]\d+)?)\]|\((?:bobot|skor|poin|weight):\s*(\d+(?:[.,]\d+)?)\)/i);
          if (wMatch) {
            const w = parseFiniteWeight(wMatch[1] || wMatch[2]);
            if (w !== undefined && tw === undefined && fw === undefined) {
              if (parsedAnswer) {
                tw = w;
                fw = 0;
              } else {
                tw = 0;
                fw = w;
              }
            }
            text = text.replace(wMatch[0], "").trim();
          }

          return {
            text,
            answer: parsedAnswer,
            trueWeight: tw,
            falseWeight: fw,
          };
        });
      } else if (Array.isArray(item.pernyataanKategori)) {
        tfRows = item.pernyataanKategori.map((r: any) => {
          let text = String(r?.teks || r?.text || r?.statement || r?.pernyataan || "")
            .replace(/^(?:\d+\.|\(\d+\)|\d+\))\s*/, "")
            .trim();
          const parsedAnswer =
            r?.answer !== undefined ? parseTrueFalseKey(r.answer) : parseTrueFalseKey(r?.kunci);
          let tw = parseFiniteWeight(r?.trueWeight) ?? parseFiniteWeight(r?.bobotBenar);
          let fw = parseFiniteWeight(r?.falseWeight) ?? parseFiniteWeight(r?.bobotSalah);

          const wMatch = text.match(/\[(?:bobot|skor|poin|weight):\s*(\d+(?:[.,]\d+)?)\]|\((?:bobot|skor|poin|weight):\s*(\d+(?:[.,]\d+)?)\)/i);
          if (wMatch) {
            const w = parseFiniteWeight(wMatch[1] || wMatch[2]);
            if (w !== undefined && tw === undefined && fw === undefined) {
              if (parsedAnswer) {
                tw = w;
                fw = 0;
              } else {
                tw = 0;
                fw = w;
              }
            }
            text = text.replace(wMatch[0], "").trim();
          }

          return {
            text,
            answer: parsedAnswer,
            trueWeight: tw,
            falseWeight: fw,
          };
        });
      }

      // Matching pairs
      let mPairs: { left: string; right: string; weight?: number }[] | undefined = undefined;
      if (Array.isArray(item.matchingPairs)) {
        mPairs = item.matchingPairs.map((p: any) => ({
          left: String(p?.left || p?.kiri || "").trim(),
          right: String(p?.right || p?.kanan || "").trim(),
          weight: parseFiniteWeight(p?.weight) ?? parseFiniteWeight(p?.bobot) ?? 1,
        }));
      } else if (Array.isArray(item.pasangan)) {
        mPairs = item.pasangan.map((p: any) => ({
          left: String(p?.kiri || p?.left || "").trim(),
          right: String(p?.kanan || p?.right || "").trim(),
          weight: parseFiniteWeight(p?.weight) ?? parseFiniteWeight(p?.bobot) ?? 1,
        }));
      }

      // Correct answer string formatting (preserve numeric 0 and other falsy non-empty values)
      const rawCAnswer = pickFirstNonEmptyValue(
        item.correctAnswer,
        item.kunciJawaban,
        item.kunci,
      );
      let cAnswer = (
        typeof rawCAnswer === "object" && rawCAnswer !== null
          ? JSON.stringify(rawCAnswer)
          : String(rawCAnswer)
      ).trim();

      // If MULTIPLE_CHOICE, ensure answer is normalized to single letter if in format "A. ..."
      if (qType === "MULTIPLE_CHOICE" && cAnswer.length > 1 && !cAnswer.includes(",")) {
        const letterMatch = cAnswer.match(/^([A-E])(?:\.|:|\s|$)/i);
        if (letterMatch && letterMatch[1]) {
          cAnswer = letterMatch[1].toUpperCase();
        }
      }

      // SVG / Visual handling
      let finalQuestionText = String(qText);
      const rawSvg = item.svgContent || item.svg || item.diagramSvg || "";
      if (rawSvg && typeof rawSvg === "string" && !finalQuestionText.includes("<svg")) {
        finalQuestionText = insertSvgIntoQuestionText(finalQuestionText, rawSvg);
      } else if (!rawSvg && finalQuestionText.includes("<svg")) {
        const trailingSvgMatch = finalQuestionText.match(/^([\s\S]*?)((?:<p[^>]*>)?\s*<svg[\s\S]*?<\/svg>\s*(?:<\/p>)?)\s*$/i);
        if (trailingSvgMatch) {
          const textBefore = trailingSvgMatch[1].trim();
          const matchedSvg = trailingSvgMatch[2].trim();
          if (textBefore.length > 0) {
            finalQuestionText = insertSvgIntoQuestionText(textBefore, matchedSvg);
          }
        }
      }

      // Auto-repair unclosed SVG tags, pad clipped viewBoxes, and sanitize SMIL/SVG markup
      finalQuestionText = repairAndSanitizeAiSvgInHtml(finalQuestionText);

      // Ensure all embedded SVG and image elements are isolated into centered block paragraphs
      finalQuestionText = isolateVisualElementsToCenterBlock(finalQuestionText);

      // Declarative 3D Three.js scene validation (fail-closed)
      const rawScene3d =
        item.scene3d || item.scene_3d || item.visual3d || item.model3d;
      const validatedScene3d = validateAndNormalizeScene3D(rawScene3d);
      const inferredStimulusType = validatedScene3d
        ? "scene_3d"
        : finalQuestionText.includes("<svg")
          ? "ai_svg"
          : (item.visualStimulusType as Question["visualStimulusType"]) || undefined;

      // Strip redundant options or statements mistakenly included in questionText
      finalQuestionText = stripDuplicateOptionsFromQuestionText(finalQuestionText, opts);
      finalQuestionText = stripDuplicateStatementsFromQuestionText(finalQuestionText, tfRows);

      // Questionnaire defaults
      const isQuestionnaire = qType === "QUESTIONNAIRE";
      const qFormat = item.questionnaireFormat || (isQuestionnaire ? "scale" : undefined);
      const sMin = parseFiniteWeight(item.scaleMin) ?? (isQuestionnaire ? 1 : undefined);
      const sMax = parseFiniteWeight(item.scaleMax) ?? (isQuestionnaire ? 5 : undefined);
      const sLabels = Array.isArray(item.scaleLabels) && item.scaleLabels.length >= 2
        ? [String(item.scaleLabels[0]), String(item.scaleLabels[1])] as [string, string]
        : (isQuestionnaire ? ["Sangat Tidak Setuju", "Sangat Setuju"] as [string, string] : undefined);

      // Comprehensive explanations & steps
      const fullExplanation =
        item.explanation ||
        item.pembahasan ||
        item.pembahasanSoal ||
        item.penjelasan ||
        "";

      const fullSteps =
        item.solutionSteps ||
        item.langkahPengerjaan ||
        item.langkah ||
        item.caraPengerjaan ||
        "";

      const rawOptWeights = Array.isArray(item.optionWeights)
        ? item.optionWeights.map((w: any) => parseFiniteWeight(w) ?? 0)
        : extractedOptionWeights;

      // Untuk soal pilihan ganda berbobot (misal TKP SKD CPNS 1-5), isi atau sinkronkan kunci
      // ke opsi berbobot tertinggi bila kunci kosong atau menunjuk ke opsi berbobot lebih rendah.
      if (
        qType === "MULTIPLE_CHOICE" &&
        item.useCustomWeights !== false &&
        Array.isArray(rawOptWeights) &&
        rawOptWeights.some((w) => w > 0)
      ) {
        const maxWeight = Math.max(...rawOptWeights);
        const currentKeyIdx = cAnswer
          ? /^[A-E]$/i.test(cAnswer)
            ? cAnswer.toUpperCase().charCodeAt(0) - 65
            : Array.isArray(opts)
              ? opts.findIndex((o) => cleanCompareText(o) === cleanCompareText(cAnswer))
              : -1
          : -1;
        const currentKeyWeight =
          currentKeyIdx >= 0 && currentKeyIdx < rawOptWeights.length
            ? rawOptWeights[currentKeyIdx]
            : -Infinity;
        if (!cAnswer || currentKeyWeight < maxWeight) {
          cAnswer = inferHighestWeightOptionLetter(rawOptWeights);
        }
      }

      const tfHasExplicitWeights = Array.isArray(tfRows) && tfRows.some(r => r.trueWeight !== undefined || r.falseWeight !== undefined);
      const mPairsHasExplicitWeights = Array.isArray(mPairs) && mPairs.some(p => p.weight !== undefined);
      const optsHasExplicitWeights = Array.isArray(rawOptWeights) && rawOptWeights.length > 0;

      const hasCustomWeights =
        item.useCustomWeights !== undefined
          ? Boolean(item.useCustomWeights)
          : (optsHasExplicitWeights || tfHasExplicitWeights || mPairsHasExplicitWeights);

      // Pastikan baris Benar/Salah memiliki trueWeight & falseWeight jika status bobot aktif
      if (qType === "TRUE_FALSE" && hasCustomWeights && Array.isArray(tfRows)) {
        tfRows = tfRows.map(r => ({
          ...r,
          trueWeight: parseFiniteWeight(r.trueWeight) ?? (r.answer ? 1 : 0),
          falseWeight: parseFiniteWeight(r.falseWeight) ?? (r.answer ? 0 : 1),
        }));
      }

      // Pastikan pasangan Menjodohkan memiliki weight jika status bobot aktif
      if (qType === "MATCHING" && hasCustomWeights && Array.isArray(mPairs)) {
        mPairs = mPairs.map(p => ({
          ...p,
          weight: parseFiniteWeight(p.weight) ?? 1,
        }));
      }

      // Base question score weight should default to 1 so option weights drive the scoring
      const finalScoreWeight =
        parseFiniteWeight(item.scoreWeight) ?? parseFiniteWeight(item.bobot) ?? 1;

      // Media handling: Audio, Video, Listening Script, Image
      const rawListening =
        item.listeningScript ||
        item.listening_script ||
        item.naskahAudio ||
        item.naskah_audio ||
        item.audioScript ||
        item.transcript ||
        item.dialogueScript ||
        "";
      const finalListeningScript = typeof rawListening === "string" ? rawListening.trim() : "";

      let rawAudioUrl =
        item.audioUrl ||
        item.audio_url ||
        item.audioLink ||
        item.audio ||
        "";
      if (!rawAudioUrl && typeof finalQuestionText === "string") {
        const audioTagMatch = finalQuestionText.match(/<audio[^>]*src=["']([^"']+)["']/i);
        if (audioTagMatch && audioTagMatch[1]) {
          rawAudioUrl = audioTagMatch[1];
        }
      }
      const rawAudioUrlClean = typeof rawAudioUrl === "string" ? rawAudioUrl.trim() : "";
      const finalAudioUrl = getSafeAudioUrl(rawAudioUrlClean) || "";
      if (typeof finalQuestionText === "string" && (finalAudioUrl || finalListeningScript)) {
        if (/<audio[\s\S]*?<\/audio>|<audio[^>]*>/gi.test(finalQuestionText)) {
          finalQuestionText = finalQuestionText.replace(/<audio[\s\S]*?<\/audio>|<audio[^>]*>/gi, "\n\n[AUDIO_STIMULUS]\n\n").trim();
        }
      }

      let rawVideoUrl =
        item.videoUrl ||
        item.video_url ||
        item.videoLink ||
        item.video ||
        "";
      if (!rawVideoUrl && typeof finalQuestionText === "string") {
        const videoTagMatch = finalQuestionText.match(/<(?:video|iframe)[^>]*src=["']([^"']+)["']/i);
        if (videoTagMatch && videoTagMatch[1]) {
          rawVideoUrl = videoTagMatch[1];
        }
      }
      const rawVideoUrlClean = typeof rawVideoUrl === "string" ? rawVideoUrl.trim() : "";
      const finalVideoUrl = getSafeVideoUrl(rawVideoUrlClean) || "";
      if (rawVideoUrlClean && typeof finalQuestionText === "string") {
        finalQuestionText = finalQuestionText.replace(/<(?:video|iframe)[\s\S]*?<\/(?:video|iframe)>|<(?:video|iframe)[^>]*>/gi, "").trim();
      }
      // Extract dialog from questionText only when audio/listening context exists
      const listeningPurge = extractAndPurgeListeningScriptFromQuestionText(
        finalQuestionText,
        finalListeningScript,
        Boolean(finalAudioUrl),
      );
      finalQuestionText = listeningPurge.cleanedText;
      const safeListeningScript = listeningPurge.listeningScript || finalListeningScript || undefined;

      const normalizedCategoryLabels =
        Array.isArray(item.categoryLabels) && item.categoryLabels.length >= 2
          ? [String(item.categoryLabels[0]), String(item.categoryLabels[1])]
          : ["Benar", "Salah"];

      const rawCustomInstruction =
        item.questionInstruction ||
        item.specialInstruction ||
        item.instruksi ||
        item.instruction ||
        "";

      finalQuestionText = ensureSpecialQuestionInstruction(finalQuestionText, qType, {
        customInstruction:
          typeof rawCustomInstruction === "string" ? rawCustomInstruction : "",
        categoryLabels: normalizedCategoryLabels,
      });

      const rawImgUrl = item.imageUrl || item.image_url || item.gambar || "";
      const candidateImageUrl = typeof rawImgUrl === "string" ? rawImgUrl.trim() : "";
      const finalImageUrl =
        isWhitelistedImageUrl(candidateImageUrl) || isExternalRehostableImageUrl(candidateImageUrl)
          ? candidateImageUrl
          : "";

      return sanitizeQuestionFormatting({
        id: uniqueId,
        questionText: finalQuestionText,
        questionType: qType,
        options: opts,
        correctAnswer: isQuestionnaire ? (cAnswer || "") : cAnswer,
        trueFalseRows: tfRows,
        matchingPairs: mPairs,
        imageUrl: finalImageUrl || undefined,
        audioUrl: finalAudioUrl || undefined,
        listeningScript: safeListeningScript,
        videoUrl: finalVideoUrl || undefined,
        scene3d: validatedScene3d,
        visualStimulusType: inferredStimulusType,
        categoryLabels: normalizedCategoryLabels,
        category: item.category || item.elemen || item.topik || "",
        level: item.level || item.levelKognitif || "",
        kisiKisi: item.kisiKisi || item.indikator || "",
        hint: item.hint || item.petunjuk || "",
        explanation: String(fullExplanation).trim(),
        solutionSteps: String(fullSteps).trim(),
        scoreWeight: finalScoreWeight,
        useCustomWeights: hasCustomWeights,
        optionWeights: rawOptWeights,
        questionnaireFormat: qFormat,
        scaleMin: sMin,
        scaleMax: sMax,
        scaleLabels: sLabels,
        isReflective: isQuestionnaire ? true : Boolean(item.isReflective),
        ratingIcon: item.ratingIcon || "star",
      });
    });

    return {
      success: true,
      questions: parsedQuestions,
      totalParsed: parsedQuestions.length,
    };
  } catch (err: any) {
    return {
      success: false,
      questions: [],
      totalParsed: 0,
      error: `Gagal memproses teks AI: ${err?.message || "Error tidak diketahui"}`,
    };
  }
};
