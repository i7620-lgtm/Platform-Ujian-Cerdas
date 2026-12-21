import { useState, useMemo, useEffect, useCallback } from "react";
import type { Question, Result } from "../../../types";
import { evaluateQuestionAnswerStatus } from "../examUtils";
import { showAlertModal } from "../../../stores/feedbackStore";

interface UseQuestionAnalysisItemLogicProps {
  q: Question;
  stats: { correctRate: number };
  examResults: Result[];
  onUpdateKey?: (qId: string, newKey: string) => Promise<void>;
}

export const useQuestionAnalysisItemLogic = ({
  q,
  stats,
  examResults,
  onUpdateKey,
}: UseQuestionAnalysisItemLogicProps) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isEditingKey, setIsEditingKey] = useState(false);

  // Initialize tempKey based on question type
  const getInitialKey = useCallback(() => {
    if (q.questionType === "TRUE_FALSE") {
      if (q.trueFalseRows && q.trueFalseRows.length > 0)
        return JSON.stringify(q.trueFalseRows);
      // Fallback: try to parse correctAnswer if it looks like JSON array
      if (q.correctAnswer && q.correctAnswer.startsWith("["))
        return q.correctAnswer;
      return "[]";
    }
    if (q.questionType === "MATCHING") {
      if (q.matchingPairs && q.matchingPairs.length > 0)
        return JSON.stringify(q.matchingPairs);
      // Fallback: try to parse correctAnswer if it looks like JSON array
      if (q.correctAnswer && q.correctAnswer.startsWith("["))
        return q.correctAnswer;
      return "[]";
    }
    return q.correctAnswer || "";
  }, [q]);

  const initialKey = getInitialKey();
  const [prevInitialKey, setPrevInitialKey] = useState(initialKey);
  const [tempKey, setTempKey] = useState(initialKey);
  const [isSaving, setIsSaving] = useState(false);

  // Update tempKey when q changes (e.g. after save)
  if (initialKey !== prevInitialKey) {
    setPrevInitialKey(initialKey);
    setTempKey(initialKey);
  }

  const handleSaveKey = async () => {
    if (onUpdateKey) {
      setIsSaving(true);
      try {
        await onUpdateKey(q.id, tempKey);
        setIsEditingKey(false);
      } catch (e) {
        await showAlertModal({
          title: "Gagal Memperbarui Kunci",
          message: "Gagal memperbarui kunci jawaban.",
          tone: "danger",
        });
        console.error(e);
      } finally {
        setIsSaving(false);
      }
    }
  };

  const difficultyColor =
    stats.correctRate >= 80
      ? "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800"
      : stats.correctRate >= 50
        ? "bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-900/30 dark:text-orange-400 dark:border-orange-800"
        : "bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-400 dark:border-rose-800";

  const difficultyLabel =
    stats.correctRate >= 80
      ? "Mudah"
      : stats.correctRate >= 50
        ? "Sedang"
        : "Sulit";

  const distribution = useMemo(() => {
    const counts: Record<string, number> = {};
    let totalAnswered = 0;

    examResults.forEach((r) => {
      const ans = r.answers[q.id];
      if (ans) {
        const normalizedAns = String(ans).trim();
        counts[normalizedAns] = (counts[normalizedAns] || 0) + 1;
        totalAnswered++;
      }
    });
    return { counts, totalAnswered, totalStudents: examResults.length };
  }, [examResults, q.id]);

  const isCorrectAnswer = (ans: string) => {
    if (!ans) return false;
    return evaluateQuestionAnswerStatus(q, { [q.id]: ans }) === "CORRECT";
  };

  return {
    isExpanded,
    setIsExpanded,
    isEditingKey,
    setIsEditingKey,
    tempKey,
    setTempKey,
    isSaving,
    handleSaveKey,
    difficultyColor,
    difficultyLabel,
    distribution,
    isCorrectAnswer,
    getInitialKey,
  };
};
