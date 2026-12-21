import { useEffect, useMemo, useCallback, useRef, useState } from "react";
import type { Exam, Result, Question, TeacherProfile } from "../../../../types";
import { storageService } from "../../../../services/storage";
import {
  calculateAggregateStats,
  analyzeQuestionTypePerformance,
  calculateExamScore,
  evaluateQuestionAnswerStatus,
  normalize,
} from "../../examUtils";
import { showAlertModal, showConfirmModal, showToast } from "../../../../stores/feedbackStore";
import {
  compareAbsentByDigits,
  compareClassNames,
  createAbsentDigitResolver,
  extractCleanClassLabel,
  normalizeClassToken,
  normalizeTextToken,
} from "../../../../utils/studentIdentity";
import {
  analyzeExamSubmissionDrainState,
  type ExamSubmissionDrainState,
} from "../../../../utils/syncQueueUtils";
import {
  hasScorableExamQuestions,
  hasValidExamQuestions,
} from "../../../../utils/questionValidation";

interface UseFinishedExamModalProps {
  exam: Exam;
  teacherProfile: TeacherProfile;
  isOpen: boolean;
}

export const useFinishedExamModal = ({
  exam,
  isOpen,
}: UseFinishedExamModalProps) => {
  const [displayExam, setDisplayExam] = useState<Exam | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSilentRefreshing, setIsSilentRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<"ANALYSIS" | "STUDENTS">(
    "ANALYSIS",
  );
  const [selectedClass, setSelectedClass] = useState("ALL");
  const [expandedStudent, setExpandedStudent] = useState<string | null>(null);
  const [gradingStates, setGradingStates] = useState<Record<string, "CORRECT" | "WRONG">>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const resultsRef = useRef<Result[]>(results);
  useEffect(() => {
    resultsRef.current = results;
  }, [results]);
  const gradingStatesRef = useRef<Record<string, "CORRECT" | "WRONG">>({});
  const studentSaveQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const hasGradedChangesRef = useRef(false);

  const resetStore = useCallback(() => {
    setDisplayExam(null);
    setResults([]);
    setIsLoading(true);
    setActiveTab("ANALYSIS");
    setSelectedClass("ALL");
    setExpandedStudent(null);
    setGradingStates({});
    gradingStatesRef.current = {};
    studentSaveQueueRef.current.clear();
    hasGradedChangesRef.current = false;
  }, []);

  const [prevExamCode, setPrevExamCode] = useState(exam?.code);
  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);

  if (isOpen !== prevIsOpen || exam?.code !== prevExamCode) {
    setPrevIsOpen(isOpen);
    setPrevExamCode(exam?.code);
    if (isOpen) {
      setDisplayExam(exam);
      setActiveTab("ANALYSIS");
      setSelectedClass("ALL");
      setExpandedStudent(null);
      setGradingStates({});
    } else {
      setDisplayExam(null);
      setResults([]);
      setIsLoading(true);
      setActiveTab("ANALYSIS");
      setSelectedClass("ALL");
      setExpandedStudent(null);
      setGradingStates({});
    }
  }

  useEffect(() => {
    gradingStatesRef.current = {};
    studentSaveQueueRef.current.clear();
    hasGradedChangesRef.current = false;
  }, [isOpen, exam?.code]);

  const activeDisplayExam = displayExam || exam;

  const ungradedCount = useMemo(() => {
    if (!activeDisplayExam) return 0;
    const essayQuestions = activeDisplayExam.questions.filter(
      (q) =>
        q.questionType === "ESSAY" || q.questionType === "FILL_IN_THE_BLANK",
    );
    if (essayQuestions.length === 0) return 0;
    return results.filter((r) =>
      essayQuestions.some((q) => !r.answers[`_grade_${q.id}`]),
    ).length;
  }, [results, activeDisplayExam]);

  const activeDisplayExamRef = useRef<Exam | null>(activeDisplayExam);
  const activeDisplayExamCodeRef = useRef<string>(exam?.code || "");
  useEffect(() => {
    activeDisplayExamRef.current = activeDisplayExam;
    activeDisplayExamCodeRef.current = activeDisplayExam?.code || "";
  }, [activeDisplayExam]);

  const fetchData = useCallback(async (examCodeOverride?: string, options?: { silent?: boolean }) => {
    const targetCode = examCodeOverride || activeDisplayExamCodeRef.current;
    if (!targetCode) return;
    const isSilent = Boolean(options?.silent);
    if (isSilent) {
      setIsSilentRefreshing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const currentExamSnapshot = activeDisplayExamRef.current;
      const needsQuestionHydration = Boolean(
        currentExamSnapshot &&
        currentExamSnapshot.code === targetCode &&
        (currentExamSnapshot.questionsDeferred ||
          !hasValidExamQuestions(currentExamSnapshot.questions))
      );
      const examHydrationPromise = needsQuestionHydration && currentExamSnapshot
        ? storageService.ensureExamQuestions(currentExamSnapshot)
        : Promise.resolve(currentExamSnapshot);

      const [hydratedExam, data] = await Promise.all([
        examHydrationPromise,
        storageService.getResults(targetCode, undefined),
      ]);

      if (hydratedExam && hydratedExam.code === targetCode) {
        setDisplayExam(hydratedExam);
      }

      const effectiveExam =
        hydratedExam && hydratedExam.code === targetCode
          ? hydratedExam
          : currentExamSnapshot;
      const getDigits = createAbsentDigitResolver(
        data,
        effectiveExam?.config?.targetClasses,
      );

      // SORTING LOGIC: Sort by School, then Class, then by Absent Number (leftmost N digits)
      const sortedData = [...data].sort((a, b) => {
        const schoolA = normalizeTextToken(a.student.schoolName);
        const schoolB = normalizeTextToken(b.student.schoolName);
        const schoolCompare = schoolA.localeCompare(schoolB, undefined, {
          numeric: true,
          sensitivity: "base",
        });
        if (schoolCompare !== 0) return schoolCompare;

        const c = compareClassNames(
          a.student.class,
          b.student.class,
          a.student.schoolName,
          b.student.schoolName,
        );
        if (c !== 0) return c;

        const absCompare = compareAbsentByDigits(
          a.student.absentNumber,
          b.student.absentNumber,
          getDigits(a.student.class, a.student.schoolName),
          getDigits(b.student.class, b.student.schoolName),
        );
        if (absCompare !== 0) return absCompare;

        return (a.student.fullName || "").localeCompare(
          b.student.fullName || "",
          undefined,
          { sensitivity: "base" },
        );
      });

      setResults(sortedData);
      setNowMs(Date.now());
    } catch (error) {
      console.error("Failed to fetch results", error);
    } finally {
      setIsLoading(false);
      setIsSilentRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (isOpen && exam?.code) {
      void Promise.resolve().then(() => {
        if (!cancelled) {
          fetchData(exam.code);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [fetchData, isOpen, exam?.code]);

  const drainState: ExamSubmissionDrainState = useMemo(
    () => analyzeExamSubmissionDrainState(activeDisplayExam, results, nowMs),
    [activeDisplayExam, results, nowMs],
  );

  // Ticker 5 detik & auto-refresh ringan setiap 15 detik khusus 1 akun guru selama masa tunggu pasca-ujian
  useEffect(() => {
    if (!isOpen || !activeDisplayExam?.code) return;
    if (!drainState.shouldShowPostExamWaitingBanner && !drainState.shouldAutoRefreshResults) return;

    const clockInterval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 5000);

    let refreshInterval: number | undefined;
    if (drainState.shouldAutoRefreshResults) {
      refreshInterval = window.setInterval(() => {
        if (!document.hidden) {
          fetchData(activeDisplayExam.code, { silent: true });
        }
      }, 15000);
    }

    return () => {
      window.clearInterval(clockInterval);
      if (refreshInterval !== undefined) {
        window.clearInterval(refreshInterval);
      }
    };
  }, [
    isOpen,
    activeDisplayExam?.code,
    drainState.shouldShowPostExamWaitingBanner,
    drainState.shouldAutoRefreshResults,
    fetchData,
  ]);

  const handleUpdateKey = async (qId: string, newKey: string) => {
    const confirmed = await showConfirmModal({
      title: "Ubah Kunci Jawaban?",
      message: "Apakah Anda yakin ingin mengubah kunci jawaban? Nilai semua siswa akan dihitung ulang.",
      tone: "warning",
      confirmLabel: "Ubah Kunci",
    });
    if (!confirmed) return;
    try {
      await storageService.updateExamAnswerKey(
        activeDisplayExam.code,
        qId,
        newKey,
      );

      // Update local state for questions
      setDisplayExam((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          questions: prev.questions.map((q) => {
            if (q.id === qId) {
              if (q.questionType === "TRUE_FALSE") {
                try {
                  return { ...q, trueFalseRows: JSON.parse(newKey) };
                } catch {
                  return q;
                }
              } else if (q.questionType === "MATCHING") {
                try {
                  return { ...q, matchingPairs: JSON.parse(newKey) };
                } catch {
                  return q;
                }
              } else {
                return { ...q, correctAnswer: newKey };
              }
            }
            return q;
          }),
        };
      });

      // Refresh results to get new scores
      await fetchData();

      showToast("Kunci jawaban berhasil diperbarui.", "success");
    } catch (e) {
      console.error(e);
      await showAlertModal({
        title: "Gagal Memperbarui Kunci",
        message: "Gagal memperbarui kunci jawaban: " + (e as Error).message,
        tone: "danger",
      });
    }
  };

  const handleDeleteResult = async (studentId: string, studentName: string) => {
    const confirmed = await showConfirmModal({
      title: "Hapus Hasil Ujian Siswa?",
      message: `Hapus hasil ujian siswa "${studentName}"? Data yang dihapus tidak dapat dikembalikan.`,
      tone: "danger",
      confirmLabel: "Hapus Siswa",
    });
    if (!confirmed) return;

    try {
      await storageService.deleteStudentResult(
        activeDisplayExam.code,
        studentId,
      );
      setResults((prev) => prev.filter((r) => r.student.studentId !== studentId));
      showToast(`Hasil ujian "${studentName}" berhasil dihapus.`, "success");
    } catch (e) {
      console.error("Gagal menghapus data:", e);
      await showAlertModal({
        title: "Gagal Menghapus Data",
        message: "Gagal menghapus data siswa.",
        tone: "danger",
      });
    }
  };

  const checkAnswerStatus = useCallback(
    (q: Question, studentAnswers: Record<string, string>) =>
      evaluateQuestionAnswerStatus(q, studentAnswers),
    [],
  );

  const computeStudentStats = useCallback(
    (r: Result) => {
      if (!hasScorableExamQuestions(activeDisplayExam?.questions)) {
        const storedScore = Math.round(Number(r.score ?? 0)) || 0;
        const storedCorrect = Math.round(Number(r.correctAnswers ?? 0)) || 0;
        const storedTotal = Math.max(
          storedCorrect,
          Math.round(Number(r.totalQuestions ?? 0)) || 0,
        );
        return {
          correct: storedCorrect,
          wrong: Math.max(0, storedTotal - storedCorrect),
          empty: 0,
          score: storedScore,
          duration: r.completionTime || 0,
          olympiadTier: undefined,
          maxScore: 100,
          minScore: 0,
          correctScore: 0,
          wrongPenalty: 0,
          emptyScore: 0,
        };
      }
      const grading = calculateExamScore(activeDisplayExam, r.answers || {});
      const duration = r.completionTime || 0;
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
        olympiadTier: grading.olympiadTier,
        maxScore: Math.round(Number(grading.maxScore ?? 100)) || 0,
        minScore: Math.round(Number(grading.minScore ?? 0)) || 0,
        correctScore: Math.round(Number(grading.correctScore ?? 0)) || 0,
        wrongPenalty: Math.round(Number(grading.wrongPenalty ?? 0)) || 0,
        emptyScore: Math.round(Number(grading.emptyScore ?? 0)) || 0,
      };
    },
    [activeDisplayExam],
  );

  const studentStatsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeStudentStats>>();
    for (const r of results) {
      map.set(r.student.studentId, computeStudentStats(r));
    }
    return map;
  }, [results, computeStudentStats]);

  const getCalculatedStats = useCallback(
    (r: Result) =>
      studentStatsMap.get(r.student.studentId) ?? computeStudentStats(r),
    [studentStatsMap, computeStudentStats],
  );

  const totalStudents = results.length;

  const calculatedResults = useMemo(() => {
    return results.map((r) => getCalculatedStats(r).score);
  }, [results, getCalculatedStats]);

  const averageScore = useMemo(() => {
    return totalStudents > 0
      ? Math.round(
          calculatedResults.reduce((acc, s) => acc + s, 0) / totalStudents,
        )
      : 0;
  }, [calculatedResults, totalStudents]);

  const highestScore = useMemo(() => {
    return totalStudents > 0 ? Math.max(...calculatedResults) : 0;
  }, [calculatedResults, totalStudents]);

  const lowestScore = useMemo(() => {
    return totalStudents > 0 ? Math.min(...calculatedResults) : 0;
  }, [calculatedResults, totalStudents]);

  const validCompletionTimes = useMemo(() => {
    return results
      .filter(
        (r) => r.completionTime !== undefined && r.completionTime !== null,
      )
      .map((r) => r.completionTime as number);
  }, [results]);

  const averageCompletionTime = useMemo(() => {
    return validCompletionTimes.length > 0
      ? Math.round(
          validCompletionTimes.reduce((acc, val) => acc + val, 0) /
            validCompletionTimes.length,
        )
      : 0;
  }, [validCompletionTimes]);

  const formatDuration = useCallback((seconds: number | undefined | null) => {
    if (seconds === undefined || seconds === null) return "-";
    const s = Math.round(seconds);
    return `${Math.floor(s / 60)}m ${s % 60}s`;
  }, []);

  const uniqueClasses = useMemo(() => {
    const classMap = new Map<string, string>();
    for (const r of results) {
      const cleanCls =
        extractCleanClassLabel(r.student.class, r.student.schoolName) || "Lainnya";
      const tok = normalizeClassToken(cleanCls) || cleanCls.toLowerCase();
      if (!classMap.has(tok)) {
        classMap.set(tok, cleanCls);
      }
    }
    return Array.from(classMap.values()).sort((a, b) =>
      compareClassNames(a, b),
    );
  }, [results]);

  const filteredResults = useMemo(() => {
    if (selectedClass === "ALL") return results;
    const selectedTok =
      normalizeClassToken(selectedClass) || selectedClass.toLowerCase();
    return results.filter((r) => {
      const cleanCls =
        extractCleanClassLabel(r.student.class, r.student.schoolName) || "Lainnya";
      const rowTok = normalizeClassToken(cleanCls) || cleanCls.toLowerCase();
      return cleanCls === selectedClass || rowTok === selectedTok;
    });
  }, [results, selectedClass]);

  const { categoryStats, levelStats } = useMemo(() => {
    return calculateAggregateStats(activeDisplayExam, results);
  }, [activeDisplayExam, results]);

  const questionTypeStats = useMemo(() => {
    return analyzeQuestionTypePerformance(activeDisplayExam, results);
  }, [activeDisplayExam, results]);

  const questionStats = useMemo(() => {
    return activeDisplayExam.questions
      .filter((q) => q.questionType !== "INFO")
      .map((q) => {
        let correctCount = 0;
        results.forEach((r) => {
          if (checkAnswerStatus(q, r.answers) === "CORRECT") {
            correctCount++;
          }
        });
        return {
          id: q.id,
          correctRate:
            totalStudents > 0
              ? Math.round((correctCount / totalStudents) * 100)
              : 0,
        };
      });
  }, [results, activeDisplayExam, totalStudents, checkAnswerStatus]);

  const toggleStudent = useCallback(
    (id: string) => {
      if (expandedStudent === id) setExpandedStudent(null);
      else setExpandedStudent(id);
    },
    [expandedStudent],
  );

  const rateQuestion = async (
    studentResult: Result,
    qId: string,
    isCorrect: boolean,
  ) => {
    const studentId = studentResult.student.studentId;
    const lockKey = `${studentId}::${qId}`;
    if (gradingStatesRef.current[lockKey]) return;

    const gradeValue: "CORRECT" | "WRONG" = isCorrect ? "CORRECT" : "WRONG";
    const gradeField = `_grade_${qId}`;

    const latestStudent =
      resultsRef.current.find((r) => r.student.studentId === studentId) ||
      studentResult;
    const hadPrevGrade = Object.prototype.hasOwnProperty.call(
      latestStudent.answers || {},
      gradeField,
    );
    const prevGrade = latestStudent.answers?.[gradeField];

    gradingStatesRef.current = {
      ...gradingStatesRef.current,
      [lockKey]: gradeValue,
    };
    setGradingStates((prev) => ({ ...prev, [lockKey]: gradeValue }));

    setResults((prev) =>
      prev.map((r) => {
        if (r.student.studentId !== studentId) return r;
        const mergedAnswers = {
          ...(r.answers || {}),
          [gradeField]: gradeValue,
        };
        const regrading = calculateExamScore(activeDisplayExam, mergedAnswers);
        return {
          ...r,
          answers: mergedAnswers,
          score: regrading.score,
          correctAnswers: regrading.correctAnswers,
        };
      }),
    );

    const prevTail = studentSaveQueueRef.current.get(studentId) || Promise.resolve();
    const saveTask = prevTail
      .catch(() => {})
      .then(async () => {
        try {
          const currentStudent =
            resultsRef.current.find((r) => r.student.studentId === studentId) ||
            latestStudent;
          const payloadAnswers = {
            ...(currentStudent.answers || {}),
            [gradeField]: gradeValue,
          };
          const regrading = calculateExamScore(activeDisplayExam, payloadAnswers);

          const saved = await storageService.gradeManualQuestion({
            examCode: activeDisplayExam.code,
            studentId,
            resultId: currentStudent.id ?? currentStudent.student.resultId,
            questionId: qId,
            isCorrect,
            nextAnswers: payloadAnswers,
            nextScore: regrading.score,
            nextCorrectAnswers: regrading.correctAnswers,
            totalQuestions: regrading.totalQuestions,
          });

          hasGradedChangesRef.current = true;

          setResults((prev) =>
            prev.map((r) => {
              if (r.student.studentId !== studentId) return r;
              const pendingOtherGrades: Record<string, string> = {};
              for (const [k, v] of Object.entries(r.answers || {})) {
                if (k.startsWith("_grade_") && k !== gradeField) {
                  const otherQId = k.slice("_grade_".length);
                  if (gradingStatesRef.current[`${studentId}::${otherQId}`]) {
                    pendingOtherGrades[k] = v;
                  }
                }
              }
              const syncedAnswers = {
                ...(r.answers || {}),
                ...(saved.answers || {}),
                ...pendingOtherGrades,
                [gradeField]: saved.answers?.[gradeField] ?? gradeValue,
              };
              const hasOtherPending = Object.keys(pendingOtherGrades).length > 0;
              const recalc = hasOtherPending
                ? calculateExamScore(activeDisplayExam, syncedAnswers)
                : null;
              return {
                ...r,
                id: saved.id ?? r.id,
                student: saved.id
                  ? { ...r.student, resultId: saved.id }
                  : r.student,
                answers: syncedAnswers,
                score: recalc ? recalc.score : saved.score,
                correctAnswers: recalc
                  ? recalc.correctAnswers
                  : saved.correctAnswers,
              };
            }),
          );

          showToast(
            `Nilai esai (${isCorrect ? "Benar" : "Salah"}) berhasil disimpan.`,
            "success",
          );
        } catch (e) {
          console.error("Grading failed", e);
          setResults((prev) =>
            prev.map((r) => {
              if (r.student.studentId !== studentId) return r;
              const rolledBackAnswers = { ...(r.answers || {}) };
              if (hadPrevGrade && prevGrade !== undefined) {
                rolledBackAnswers[gradeField] = prevGrade;
              } else {
                delete rolledBackAnswers[gradeField];
              }
              const rolledBackScore = calculateExamScore(
                activeDisplayExam,
                rolledBackAnswers,
              );
              return {
                ...r,
                answers: rolledBackAnswers,
                score: rolledBackScore.score,
                correctAnswers: rolledBackScore.correctAnswers,
              };
            }),
          );

          await showAlertModal({
            title: "Gagal Menyimpan Nilai",
            message:
              e instanceof Error && e.message
                ? e.message
                : "Gagal menyimpan nilai koreksi manual siswa.",
            tone: "danger",
          });
        } finally {
          const nextStates = { ...gradingStatesRef.current };
          delete nextStates[lockKey];
          gradingStatesRef.current = nextStates;
          setGradingStates((prev) => {
            if (!prev[lockKey]) return prev;
            const copy = { ...prev };
            delete copy[lockKey];
            return copy;
          });
        }
      });

    studentSaveQueueRef.current.set(studentId, saveTask);
    await saveTask;
  };

  const consumeGradedChanges = useCallback(() => {
    const changed = hasGradedChangesRef.current;
    hasGradedChangesRef.current = false;
    return changed;
  }, []);

  const isOlympiad = !!activeDisplayExam?.config?.isOlympiadMode;
  const olympiadMedalDistribution = useMemo(() => {
    if (!isOlympiad || results.length === 0) return null;
    let gold = 0, silver = 0, bronze = 0, participant = 0;
    const statsList = results.map((r) => getCalculatedStats(r));
    statsList.forEach((st) => {
      if (st.olympiadTier?.tier === "GOLD") gold++;
      else if (st.olympiadTier?.tier === "SILVER") silver++;
      else if (st.olympiadTier?.tier === "BRONZE") bronze++;
      else participant++;
    });
    const total = results.length;
    return {
      gold: { count: gold, pct: Math.round((gold / total) * 100) },
      silver: { count: silver, pct: Math.round((silver / total) * 100) },
      bronze: { count: bronze, pct: Math.round((bronze / total) * 100) },
      participant: { count: participant, pct: Math.round((participant / total) * 100) },
      maxPossibleScore: Math.round(Number(statsList[0]?.maxScore ?? 100)) || 0,
      minPossibleScore: Math.round(Number(statsList[0]?.minScore ?? 0)) || 0,
    };
  }, [isOlympiad, results, getCalculatedStats]);

  return {
    displayExam: activeDisplayExam,
    results,
    isLoading,
    isSilentRefreshing,
    drainState,
    activeTab,
    selectedClass,
    expandedStudent,
    ungradedCount,
    totalStudents,
    averageScore,
    highestScore,
    lowestScore,
    averageCompletionTime,
    uniqueClasses,
    filteredResults,
    categoryStats,
    levelStats,
    questionTypeStats,
    questionStats,
    olympiadMedalDistribution,
    setActiveTab,
    setSelectedClass,
    fetchData,
    handleUpdateKey,
    handleDeleteResult,
    normalize,
    checkAnswerStatus,
    getCalculatedStats,
    formatDuration,
    toggleStudent,
    rateQuestion,
    gradingStates,
    consumeGradedChanges,
  };
};
