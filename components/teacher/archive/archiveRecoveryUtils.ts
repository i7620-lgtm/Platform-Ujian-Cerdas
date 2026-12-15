import type { Exam, Question, Result } from "../../../types";
import type { ArchiveData } from "./archiveUtils";
import { normalizeQuestion } from "./archiveUtils";
import { calculateExamScore } from "../examUtils";
import { examService } from "../../../services/exam";
import { offlineService } from "../../../services/offline";
import { supabase } from "../../../lib/supabase";
import {
  hasScorableExamQuestions,
  hasValidExamQuestions,
} from "../../../utils/questionValidation";

export interface ArchiveRecoveryResult {
  ok: boolean;
  archiveData?: ArchiveData;
  restoredCount?: number;
  matchMode?: "EXACT_ID" | "DUPLICATE_INDEX_ID" | "SOURCE_AS_IS";
  matchedAnswerIdsCount?: number;
  recalibratedScores?: boolean;
  reason?: string;
}

export const extractCandidateQuestionsFromUnknown = (raw: unknown): Question[] => {
  if (!raw) return [];

  let candidates: unknown[] = [];
  if (Array.isArray(raw)) {
    candidates = raw;
  } else if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const examObj =
      obj.exam && typeof obj.exam === "object"
        ? (obj.exam as Record<string, unknown>)
        : null;

    if (examObj && Array.isArray(examObj.questions)) {
      candidates = examObj.questions;
    } else if (Array.isArray(obj.questions)) {
      candidates = obj.questions;
    } else if (examObj && Array.isArray(examObj.soal)) {
      candidates = examObj.soal;
    } else if (Array.isArray(obj.soal)) {
      candidates = obj.soal;
    } else if (examObj && Array.isArray(examObj.items)) {
      candidates = examObj.items;
    }
  }

  if (!Array.isArray(candidates) || candidates.length === 0) return [];
  const normalized = candidates.map((item) => normalizeQuestion(item)) as Question[];
  return hasValidExamQuestions(normalized) ? normalized : [];
};

const collectUniqueResultQuestionIds = (results: Result[]): string[] => {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const r of results || []) {
    const answers = r?.answers || {};
    for (const key of Object.keys(answers)) {
      if (!key || key.startsWith("_")) continue;
      if (!seen.has(key)) {
        seen.add(key);
        ordered.push(key);
      }
    }
  }
  return ordered;
};

const parseClonedQuestionIndex = (qId: string): number | null => {
  // Matches IDs produced by cloneExamIntoEditor: q-<timestamp>-<index>-<random>
  const match = String(qId).match(/^q-\d{10,}-(\d+)-[a-z0-9]+$/i);
  if (!match) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export const recoverArchiveQuestionsFromSource = (
  brokenArchive: ArchiveData,
  sourcePayload: unknown,
): ArchiveRecoveryResult => {
  const candidateQuestions = extractCandidateQuestionsFromUnknown(sourcePayload);
  if (!hasValidExamQuestions(candidateQuestions)) {
    return {
      ok: false,
      reason:
        "Berkas atau arsip sumber tidak memiliki daftar soal yang valid.",
    };
  }

  const results = Array.isArray(brokenArchive.results)
    ? brokenArchive.results
    : [];
  const resultIds = collectUniqueResultQuestionIds(results);
  const candidateIdSet = new Set(candidateQuestions.map((q) => q.id));
  const exactMatches = resultIds.filter((id) => candidateIdSet.has(id));

  let restoredQuestions: Question[] = candidateQuestions.map((q) => ({ ...q }));
  let matchMode: "EXACT_ID" | "DUPLICATE_INDEX_ID" | "SOURCE_AS_IS" =
    "SOURCE_AS_IS";

  if (exactMatches.length > 0) {
    matchMode = "EXACT_ID";
  } else if (resultIds.length > 0) {
    // Attempt deterministic mapping via cloned question ID pattern (q-<ts>-<idx>-<rand>)
    const clonedIndexEntries = resultIds
      .map((id) => ({ id, idx: parseClonedQuestionIndex(id) }))
      .filter(
        (entry): entry is { id: string; idx: number } =>
          entry.idx !== null && entry.idx < candidateQuestions.length,
      );

    if (clonedIndexEntries.length > 0) {
      const remapped = candidateQuestions.map((q) => ({ ...q }));
      const mappedTargets = new Set<number>();
      let validMappings = 0;

      for (const { id, idx } of clonedIndexEntries) {
        if (mappedTargets.has(idx)) continue;
        const targetQ = remapped[idx];
        if (!targetQ || targetQ.questionType === "INFO") continue;
        remapped[idx] = { ...targetQ, id };
        mappedTargets.add(idx);
        validMappings += 1;
      }

      if (validMappings > 0) {
        restoredQuestions = remapped;
        matchMode = "DUPLICATE_INDEX_ID";
      }
    }
  }

  const restoredIdSet = new Set(restoredQuestions.map((q) => q.id));
  const matchedAnswerIdsCount = resultIds.filter((id) =>
    restoredIdSet.has(id),
  ).length;

  const nextExam: Exam = {
    ...brokenArchive.exam,
    questions: restoredQuestions,
    questionsDeferred: false,
    config: {
      ...brokenArchive.exam.config,
      totalQuestionCount: restoredQuestions.length,
      scorableQuestionCount: restoredQuestions.filter(
        (q) => q.questionType !== "INFO",
      ).length,
    },
  };

  // Only recalibrate student scores if restored questions genuinely match student answers;
  // otherwise keep existing stored scores intact so scores are never zeroed out.
  const canSafelyRecalibrate =
    hasScorableExamQuestions(restoredQuestions) &&
    (resultIds.length === 0 || matchedAnswerIdsCount > 0);

  const nextResults = canSafelyRecalibrate
    ? results.map((r) => {
        const answers = r.answers || {};
        const hasMatchedAnswerForStudent = Object.keys(answers).some(
          (k) => !k.startsWith("_") && restoredIdSet.has(k),
        );
        if (!hasMatchedAnswerForStudent && Number(r.score ?? 0) > 0) {
          return r;
        }
        const grading = calculateExamScore(nextExam, answers);
        return {
          ...r,
          score: Math.round(Number(grading.score ?? 0)) || 0,
          correctAnswers: Math.round(Number(grading.correctAnswers ?? 0)) || 0,
          totalQuestions: grading.totalQuestions,
        };
      })
    : results;

  return {
    ok: true,
    archiveData: {
      ...brokenArchive,
      exam: nextExam,
      results: nextResults,
    },
    restoredCount: restoredQuestions.length,
    matchMode,
    matchedAnswerIdsCount,
    recalibratedScores: canSafelyRecalibrate,
  };
};

export const tryAutoRecoverArchiveData = async (
  archiveData: ArchiveData,
): Promise<{
  recovered: boolean;
  archiveData: ArchiveData;
  sourceLabel?: string;
  restoredCount?: number;
}> => {
  if (!archiveData?.exam) {
    return { recovered: false, archiveData };
  }

  if (hasValidExamQuestions(archiveData.exam.questions)) {
    return { recovered: false, archiveData };
  }

  // 1. Check alternate keys inside the raw archive object itself
  const altQuestions = extractCandidateQuestionsFromUnknown(archiveData);
  if (hasValidExamQuestions(altQuestions)) {
    const recovered = recoverArchiveQuestionsFromSource(archiveData, altQuestions);
    if (recovered.ok && recovered.archiveData) {
      return {
        recovered: true,
        archiveData: recovered.archiveData,
        sourceLabel: "Struktur cadangan arsip",
        restoredCount: recovered.restoredCount,
      };
    }
  }

  const cleanCode = String(archiveData.exam.code || "").trim().toUpperCase();
  if (!cleanCode) {
    return { recovered: false, archiveData };
  }

  // 2. Check teacher's local IndexedDB/memory exam cache
  try {
    const localExams = await examService.getLocalTeacherExamsAsync();
    const localMatch = localExams[cleanCode];
    if (localMatch && hasValidExamQuestions(localMatch.questions)) {
      const recovered = recoverArchiveQuestionsFromSource(archiveData, localMatch);
      if (recovered.ok && recovered.archiveData) {
        return {
          recovered: true,
          archiveData: recovered.archiveData,
          sourceLabel: "Cache lokal perangkat",
          restoredCount: recovered.restoredCount,
        };
      }
    }
  } catch {
    /* ignore */
  }

  // 3. Check offline_exam_<CODE> cache
  try {
    const offlineExam = (await offlineService.getLocalProgress(
      `offline_exam_${cleanCode}`,
    )) as Exam | null;
    if (offlineExam && hasValidExamQuestions(offlineExam.questions)) {
      const recovered = recoverArchiveQuestionsFromSource(archiveData, offlineExam);
      if (recovered.ok && recovered.archiveData) {
        return {
          recovered: true,
          archiveData: recovered.archiveData,
          sourceLabel: "Cache ujian offline perangkat",
          restoredCount: recovered.restoredCount,
        };
      }
    }
  } catch {
    /* ignore */
  }

  // 4. Check if SQL row in Supabase still exists with questions
  try {
    const { data, error } = await supabase
      .from("exams")
      .select("questions")
      .eq("code", cleanCode)
      .maybeSingle();
    const dbQuestions = (data as { questions?: unknown } | null)?.questions;
    if (!error && hasValidExamQuestions(dbQuestions)) {
      const recovered = recoverArchiveQuestionsFromSource(archiveData, dbQuestions);
      if (recovered.ok && recovered.archiveData) {
        return {
          recovered: true,
          archiveData: recovered.archiveData,
          sourceLabel: "Database server ujian",
          restoredCount: recovered.restoredCount,
        };
      }
    }
  } catch {
    /* ignore */
  }

  return { recovered: false, archiveData };
};
