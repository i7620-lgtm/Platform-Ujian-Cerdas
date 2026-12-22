import type { ExamConfig, Question } from "../types";

export type BankSoalLevelCategory = "mudah" | "sedang" | "sulit" | "unassigned";

const MUDAH_EXACT = new Set(["mudah", "lots", "1", "l1", "easy", "rendah", "c1", "c2"]);
const SEDANG_EXACT = new Set(["sedang", "mots", "2", "l2", "medium", "menengah", "c3", "c4"]);
const SULIT_EXACT = new Set(["sulit", "hots", "3", "l3", "hard", "tinggi", "c5", "c6"]);

/**
 * Classifies a question's `level` string into Mudah / Sedang / Sulit / unassigned.
 * Supports editor free-text, AI prompt presets ("Level 1 - Pemahaman", "Level 3 - Penalaran"),
 * TKA shorthand ("L1", "L2", "L3"), Bloom's taxonomy ("C1"–"C6"), and LOTS/MOTS/HOTS labels.
 */
export function getBankSoalLevelCategory(level?: string): BankSoalLevelCategory {
  if (!level || typeof level !== "string") return "unassigned";
  const normalized = level.toLowerCase().trim();
  if (!normalized) return "unassigned";

  if (MUDAH_EXACT.has(normalized)) return "mudah";
  if (SEDANG_EXACT.has(normalized)) return "sedang";
  if (SULIT_EXACT.has(normalized)) return "sulit";

  // Match structured prefixes & keywords with word boundaries (avoids "level 10" matching "level 1")
  if (/\b(?:hots|sulit|hard|tinggi)\b/.test(normalized)) return "sulit";
  if (/\b(?:mots|sedang|medium|menengah)\b/.test(normalized)) return "sedang";
  if (/\b(?:lots|mudah|easy|rendah)\b/.test(normalized)) return "mudah";

  if (/\b(?:level\s*3|l\s*3|c\s*5|c\s*6)\b/.test(normalized)) return "sulit";
  if (/\b(?:level\s*2|l\s*2|c\s*3|c\s*4)\b/.test(normalized)) return "sedang";
  if (/\b(?:level\s*1|l\s*1|c\s*1|c\s*2)\b/.test(normalized)) return "mudah";

  if (/\b(?:penalaran|menganalisis|mengevaluasi|mencipta|kreasi)\b/.test(normalized)) {
    return "sulit";
  }
  if (/\b(?:penerapan|aplikasi|mengaplikasikan)\b/.test(normalized)) {
    return "sedang";
  }
  if (/\b(?:mengingat|memahami|pemahaman|fakta|konsep)\b/.test(normalized)) {
    return "mudah";
  }

  return "unassigned";
}

function shuffleWithRng<T>(items: T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Selects a balanced subset of questions when Bank Soal mode is active.
 * - Counts only gradable questions (excludes INFO stimulus blocks & QUESTIONNAIRE surveys).
 * - Keeps an INFO stimulus block attached right before any selected question that followed it.
 * - Always appends QUESTIONNAIRE items at the end so surveys never consume the question quota.
 * - Normalizes proportions if they do not sum to 100%, and fills deficits from remaining gradable items.
 */
export function selectBankSoalQuestions(
  questions: Question[],
  config: ExamConfig,
  rng: () => number = Math.random,
): Question[] {
  if (!config.useBankSoal) {
    return questions;
  }

  const rawCount = Number(config.bankSoalCount);
  if (!Number.isFinite(rawCount) || rawCount <= 0) {
    return questions;
  }

  const totalNeeded = Math.floor(rawCount);
  const infoMap = new Map<string, Question>();
  const questionToInfoId = new Map<string, string>();
  const gradable: Question[] = [];
  const questionnaires: Question[] = [];

  let activeInfoId: string | null = null;
  for (const q of questions) {
    if (q.questionType === "INFO") {
      infoMap.set(q.id, q);
      activeInfoId = q.id;
      continue;
    }
    if (q.questionType === "QUESTIONNAIRE") {
      questionnaires.push(q);
      continue;
    }
    gradable.push(q);
    if (activeInfoId) {
      questionToInfoId.set(q.id, activeInfoId);
    }
  }

  if (totalNeeded >= gradable.length) {
    return questions;
  }

  const rawProps = config.bankSoalProportions || { mudah: 30, sedang: 50, sulit: 20 };
  const pMudah = Math.max(0, Number(rawProps.mudah) || 0);
  const pSedang = Math.max(0, Number(rawProps.sedang) || 0);
  const pSulit = Math.max(0, Number(rawProps.sulit) || 0);
  const propSum = pMudah + pSedang + pSulit;

  let targetMudah: number;
  let targetSedang: number;
  let targetSulit: number;

  if (propSum <= 0) {
    targetMudah = Math.round(totalNeeded * 0.3);
    targetSedang = Math.round(totalNeeded * 0.5);
    targetSulit = totalNeeded - targetMudah - targetSedang;
  } else {
    targetMudah = Math.round((pMudah / propSum) * totalNeeded);
    targetSedang = Math.round((pSedang / propSum) * totalNeeded);
    targetSulit = Math.round((pSulit / propSum) * totalNeeded);
  }

  let currentTotal = targetMudah + targetSedang + targetSulit;
  while (currentTotal < totalNeeded) {
    targetSedang++;
    currentTotal++;
  }
  while (currentTotal > totalNeeded) {
    if (targetSedang > 0) targetSedang--;
    else if (targetMudah > 0) targetMudah--;
    else targetSulit--;
    currentTotal--;
  }

  const shuffledMudah = shuffleWithRng(
    gradable.filter((q) => getBankSoalLevelCategory(q.level) === "mudah"),
    rng,
  );
  const shuffledSedang = shuffleWithRng(
    gradable.filter((q) => getBankSoalLevelCategory(q.level) === "sedang"),
    rng,
  );
  const shuffledSulit = shuffleWithRng(
    gradable.filter((q) => getBankSoalLevelCategory(q.level) === "sulit"),
    rng,
  );
  const shuffledUnassigned = shuffleWithRng(
    gradable.filter((q) => getBankSoalLevelCategory(q.level) === "unassigned"),
    rng,
  );

  const selectedGradable: Question[] = [];
  const take = (pool: Question[], count: number): number => {
    if (count <= 0) return 0;
    const taken = pool.splice(0, count);
    selectedGradable.push(...taken);
    return count - taken.length;
  };

  const deficit =
    take(shuffledMudah, targetMudah) +
    take(shuffledSedang, targetSedang) +
    take(shuffledSulit, targetSulit);

  if (deficit > 0) {
    const remaining = shuffleWithRng(
      [...shuffledMudah, ...shuffledSedang, ...shuffledSulit, ...shuffledUnassigned],
      rng,
    );
    take(remaining, deficit);
  }

  // Re-attach preceding INFO stimulus blocks (avoiding duplicate INFO cards)
  const result: Question[] = [];
  const addedInfoIds = new Set<string>();
  for (const q of selectedGradable) {
    const infoId = questionToInfoId.get(q.id);
    if (infoId && !addedInfoIds.has(infoId)) {
      const infoItem = infoMap.get(infoId);
      if (infoItem) {
        result.push(infoItem);
        addedInfoIds.add(infoId);
      }
    }
    result.push(q);
  }

  // Always preserve non-scored questionnaire items at the end
  if (questionnaires.length > 0) {
    result.push(...questionnaires);
  }

  return result;
}

/**
 * Parses a JSON-serialized `_qOrder` array from server/local answers.
 */
export function parseStoredQuestionOrder(raw?: string | null): string[] | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const item of parsed) {
      if (typeof item === "string") {
        const clean = item.trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          ids.push(clean);
        }
      }
    }
    return ids.length > 0 ? ids : null;
  } catch {
    return null;
  }
}

/**
 * Serializes a question order list into a deduplicated JSON string for `_qOrder`.
 */
export function serializeQuestionOrder(ids: string[]): string {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const id of ids) {
    const trimmed = String(id || "").trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      clean.push(trimmed);
    }
  }
  return JSON.stringify(clean);
}

/**
 * Resolves the ordered question list for a student from a stored `qOrder`.
 * - When `config.useBankSoal` is true: strictly returns ONLY questions whose IDs are in `qOrder`,
 *   preventing unselected bank questions from leaking back on page refresh, resume, or result view.
 * - When `config.useBankSoal` is false/unset: preserves legacy behavior (appends newly added items).
 */
export function resolveOrderedQuestions(
  questions: Question[],
  qOrder: string[],
  config?: Pick<ExamConfig, "useBankSoal">,
): Question[] {
  if (!Array.isArray(qOrder) || qOrder.length === 0) {
    return questions;
  }

  const questionMap = new Map(questions.map((q) => [q.id, q]));
  const orderedQuestions: Question[] = [];

  for (const qid of qOrder) {
    const q = questionMap.get(qid);
    if (q) {
      orderedQuestions.push(q);
      questionMap.delete(qid);
    }
  }

  if (config?.useBankSoal) {
    // Safety fallback if every ID in qOrder was deleted by the teacher
    return orderedQuestions.length > 0 ? orderedQuestions : questions;
  }

  questionMap.forEach((q) => orderedQuestions.push(q));
  return orderedQuestions;
}

export interface BankSoalProportions {
  mudah: number;
  sedang: number;
  sulit: number;
}

export interface BankSoalStockSummary {
  totalGradable: number;
  infoCount: number;
  questionnaireCount: number;
  stock: {
    mudah: number;
    sedang: number;
    sulit: number;
    unassigned: number;
  };
  targets: {
    mudah: number;
    sedang: number;
    sulit: number;
  };
  deficits: {
    mudah: number;
    sedang: number;
    sulit: number;
  };
  effectiveDrawCount: number;
  proportionSum: number;
  isCountExceedingStock: boolean;
  hasAnyDeficit: boolean;
}

/**
 * Normalizes Mudah / Sedang / Sulit percentages so their rounded integers sum strictly to 100.
 */
export function normalizeBankSoalProportions(
  raw?: Partial<BankSoalProportions> | null,
): BankSoalProportions {
  const m = Math.max(0, Number(raw?.mudah) || 0);
  const s = Math.max(0, Number(raw?.sedang) || 0);
  const h = Math.max(0, Number(raw?.sulit) || 0);
  const sum = m + s + h;

  if (sum <= 0) {
    return { mudah: 30, sedang: 50, sulit: 20 };
  }

  let mudah = Math.round((m / sum) * 100);
  let sedang = Math.round((s / sum) * 100);
  let sulit = Math.round((h / sum) * 100);

  let total = mudah + sedang + sulit;
  while (total < 100) {
    sedang++;
    total++;
  }
  while (total > 100) {
    if (sedang > 0) sedang--;
    else if (mudah > 0) mudah--;
    else sulit--;
    total--;
  }

  return { mudah, sedang, sulit };
}

/**
 * Computes real question stock counts, target draw per difficulty level, and deficit warnings
 * for the teacher Bank Soal settings panel.
 */
export function computeBankSoalStockSummary(
  questions: Question[],
  config: Pick<ExamConfig, "bankSoalCount" | "bankSoalProportions">,
): BankSoalStockSummary {
  const stock = { mudah: 0, sedang: 0, sulit: 0, unassigned: 0 };
  let infoCount = 0;
  let questionnaireCount = 0;
  let totalGradable = 0;

  for (const q of questions || []) {
    if (q.questionType === "INFO") {
      infoCount++;
      continue;
    }
    if (q.questionType === "QUESTIONNAIRE") {
      questionnaireCount++;
      continue;
    }
    totalGradable++;
    const cat = getBankSoalLevelCategory(q.level);
    stock[cat]++;
  }

  const rawProps = config.bankSoalProportions || { mudah: 30, sedang: 50, sulit: 20 };
  const pMudah = Math.max(0, Number(rawProps.mudah) || 0);
  const pSedang = Math.max(0, Number(rawProps.sedang) || 0);
  const pSulit = Math.max(0, Number(rawProps.sulit) || 0);
  const proportionSum = pMudah + pSedang + pSulit;

  const rawCount = Number(config.bankSoalCount);
  const requestedCount = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;
  const isCountExceedingStock = totalGradable > 0 && requestedCount > totalGradable;
  const effectiveDrawCount =
    requestedCount <= 0 ? totalGradable : Math.min(requestedCount, totalGradable);

  let targets = { mudah: 0, sedang: 0, sulit: 0 };
  if (effectiveDrawCount > 0) {
    if (proportionSum <= 0) {
      const m = Math.round(effectiveDrawCount * 0.3);
      const s = Math.round(effectiveDrawCount * 0.5);
      targets = { mudah: m, sedang: s, sulit: effectiveDrawCount - m - s };
    } else {
      let mudah = Math.round((pMudah / proportionSum) * effectiveDrawCount);
      let sedang = Math.round((pSedang / proportionSum) * effectiveDrawCount);
      let sulit = Math.round((pSulit / proportionSum) * effectiveDrawCount);
      let total = mudah + sedang + sulit;
      while (total < effectiveDrawCount) {
        sedang++;
        total++;
      }
      while (total > effectiveDrawCount) {
        if (sedang > 0) sedang--;
        else if (mudah > 0) mudah--;
        else sulit--;
        total--;
      }
      targets = { mudah, sedang, sulit };
    }
  }

  const deficits = {
    mudah: Math.max(0, targets.mudah - stock.mudah),
    sedang: Math.max(0, targets.sedang - stock.sedang),
    sulit: Math.max(0, targets.sulit - stock.sulit),
  };

  return {
    totalGradable,
    infoCount,
    questionnaireCount,
    stock,
    targets,
    deficits,
    effectiveDrawCount,
    proportionSum,
    isCountExceedingStock,
    hasAnyDeficit: deficits.mudah > 0 || deficits.sedang > 0 || deficits.sulit > 0,
  };
}

