import React from "react";
import type { ArchiveData, TeacherProfile, Result, Exam } from "../../../types";
import {
  getCalculatedStats,
  checkAnswerStatus,
  fixArchiveDataSorting,
  formatArchiveDisplayDate,
} from "../archive/archiveUtils";
import { calculateAggregateStats, analyzeQuestionTypePerformance } from "../examUtils";
import { extractExamCodeFromArchiveFilename } from "../../../services/archive";
import { storageService } from "../../../services/storage";
import type { AnalysisTargetItem } from "../archive/AiAnalysisTargetModal";
import { deduplicateStudentResults } from "../archive/archivePromptBuilder";
import { showAlertModal, showToast } from "../../../stores/feedbackStore";
import {
  hasScorableExamQuestions,
  hasValidExamQuestions,
} from "../../../utils/questionValidation";
import {
  recoverArchiveQuestionsFromSource,
  tryAutoRecoverArchiveData,
} from "../archive/archiveRecoveryUtils";
import type { OtherCloudArchiveOption } from "../archive/ArchiveMissingQuestionsCard";
import {
  compareAbsentByDigits,
  compareClassNames,
  createAbsentDigitResolver,
  extractCleanClassLabel,
  normalizeClassToken,
  normalizeTextToken,
} from "../../../utils/studentIdentity";

interface UseArchiveViewerLogicProps {
  archiveViewer: any;
  
  teacherProfile: TeacherProfile | null;
}

export const useArchiveViewerLogic = ({ archiveViewer, teacherProfile }: UseArchiveViewerLogicProps) => {
  const [selectedAiSubTab, setActiveAiSubTab] = React.useState<string>("OVERALL");
  const [isTargetModalOpen, setIsTargetModalOpen] = React.useState(false);
  const [analysisTargets, setAnalysisTargets] = React.useState<AnalysisTargetItem[]>([]);
  const [isRecoveringQuestions, setIsRecoveringQuestions] = React.useState(false);
  const [recoveredIdentity, setRecoveredIdentity] = React.useState<string | null>(null);

  const {
    archiveData,
    error,
    fixMessage,
    activeTab,
    selectedClass,
    selectedSchool,
    expandedStudent,
    cloudArchives,
    isLoadingCloud,
    loadingMessage,
    sourceType,
    userRole,
    showEditMetadata,
    currentCloudFilename,
    setError,
    setArchiveData,
    setActiveTab,
    setSelectedClass,
    setSelectedSchool,
    setExpandedStudent,
    setSourceType,
    setShowEditMetadata,
    setFixMessage,
    loadCloudList,
    loadFromCloud,
    handleDeleteArchive,
    handleUploadToCloud,
    handleReclaimArchive,
    resetView,
    handlePrint,
    handleDownloadQuestionsPDF,
    handleDownloadExcel,
    handleUpdateKey,
    checkIsNoAuthor,
    setUserRole,
    setIsLoadingCloud,
    setLoadingMessage,
  } = archiveViewer;

  React.useEffect(() => {
    loadCloudList();
    storageService
      .getCurrentUser()
      .then((u) => setUserRole(u?.accountType || null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasRepairedArchiveRef = React.useRef<string | null>(null);
  const hasAutoAttemptedRecoveryRef = React.useRef<string | null>(null);
  const lastLoadedIdentityRef = React.useRef<string | null>(null);

  const currentArchiveIdentity = archiveData
    ? `${archiveData.exam?.code || ""}__${sourceType || ""}__${currentCloudFilename || "LOCAL"}`
    : null;
  const isRecoveredUnsaved = Boolean(
    archiveData &&
      sourceType === "CLOUD" &&
      currentArchiveIdentity &&
      recoveredIdentity === currentArchiveIdentity,
  );

  // Reset recovery/repair refs when switching to another archive or closing preview
  React.useEffect(() => {
    if (!currentArchiveIdentity) {
      hasRepairedArchiveRef.current = null;
      hasAutoAttemptedRecoveryRef.current = null;
      lastLoadedIdentityRef.current = null;
      return;
    }
    if (lastLoadedIdentityRef.current !== currentArchiveIdentity) {
      lastLoadedIdentityRef.current = currentArchiveIdentity;
      hasRepairedArchiveRef.current = null;
      hasAutoAttemptedRecoveryRef.current = null;
    }
  }, [currentArchiveIdentity]);

  // Auto fix mismatches or auto-recover missing questions safely without zeroing student scores
  React.useEffect(() => {
    if (!archiveData) return;
    const archiveKey = `${archiveData.exam?.code || ""}_${archiveData.results.length}`;
    const questions = Array.isArray(archiveData.exam?.questions)
      ? archiveData.exam.questions
      : [];

    if (!hasValidExamQuestions(questions)) {
      if (hasAutoAttemptedRecoveryRef.current === archiveKey) return;
      hasAutoAttemptedRecoveryRef.current = archiveKey;

      let cancelled = false;
      Promise.resolve().then(() => {
        if (!cancelled) setIsRecoveringQuestions(true);
      });
      tryAutoRecoverArchiveData(archiveData)
        .then((res) => {
          if (cancelled) return;
          if (res.recovered) {
            const normalizedRecovered = fixArchiveDataSorting(
              res.archiveData,
              teacherProfile,
            );
            hasRepairedArchiveRef.current = `${normalizedRecovered.exam.code}_${normalizedRecovered.results.length}`;
            setArchiveData(normalizedRecovered);
            if (sourceType === "CLOUD") {
              setRecoveredIdentity(
                `${normalizedRecovered.exam.code}__${sourceType}__${currentCloudFilename || "LOCAL"}`,
              );
            }
            setFixMessage(
              `Berhasil memulihkan ${res.restoredCount || normalizedRecovered.exam.questions.length} butir soal secara otomatis dari ${res.sourceLabel}.`,
            );
          }
        })
        .catch(() => {
          /* ignore background recovery failure */
        })
        .finally(() => {
          if (!cancelled) {
            setIsRecoveringQuestions(false);
          }
        });

      return () => {
        cancelled = true;
      };
    }

    if (!hasScorableExamQuestions(questions)) {
      return;
    }

    if (hasRepairedArchiveRef.current === archiveKey) return;

    let mismatchCount = 0;
    const fixedResults = archiveData.results.map((r) => {
      const stats = getCalculatedStats(r, archiveData.exam);

      if (stats.score !== r.score || stats.correct !== r.correctAnswers) {
        mismatchCount++;
        return {
          ...r,
          score: stats.score,
          correctAnswers: stats.correct,
          totalQuestions:
            (stats.empty || 0) + (stats.wrong || 0) + (stats.correct || 0),
        };
      }
      return r;
    });

    hasRepairedArchiveRef.current = archiveKey;

    if (mismatchCount > 0) {
      setFixMessage(
        `Ditemukan ${mismatchCount} data nilai tidak sinkron. File perbaikan telah diunduh otomatis.`,
      );

      const enrichedExam: Exam = {
        ...archiveData.exam,
        authorName: archiveData.exam.authorName || "Unknown",
        authorSchool: archiveData.exam.authorSchool || "Unknown School",
        createdAt: archiveData.exam.createdAt || new Date().toISOString(),
        status: archiveData.exam.status || "PUBLISHED",
        config: {
          ...archiveData.exam.config,
        },
      };
      const enrichedResults: Result[] = fixedResults;

      const fixedArchive = {
        ...archiveData,
        exam: enrichedExam,
        results: enrichedResults,
        version: "2.0",
        repairedAt: new Date().toISOString(),
      };

      setArchiveData(fixArchiveDataSorting(fixedArchive, teacherProfile));

      const jsonString = JSON.stringify(fixedArchive);
      const blob = new Blob([jsonString], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `CORRECTED_ARSIP_${archiveData.exam.code}_${Date.now()}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }
  }, [archiveData, sourceType, currentCloudFilename, teacherProfile, setFixMessage, setArchiveData]);

  // Single-pass memoized scoring for all students (O(1) fast lookup across tabs)
  const studentStatsMap = React.useMemo(() => {
    const map = new Map<
      string,
      { correct: number; wrong: number; empty: number; score: number; duration: number }
    >();
    if (!archiveData) return map;

    const { exam, results } = archiveData;
    results.forEach((r) => {
      map.set(r.student.studentId, getCalculatedStats(r, exam));
    });
    return map;
  }, [archiveData]);

  // Sorting & filters memoized
  const sortedResults = React.useMemo(() => {
    if (!archiveData) return [];
    const getDigits = createAbsentDigitResolver(
      archiveData.results,
      archiveData.exam?.config?.targetClasses,
    );
    return [...archiveData.results].sort((a, b) => {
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
  }, [archiveData]);

  const uniqueSchools = React.useMemo<string[]>(() => {
    if (!archiveData) return [];
    const schools = new Set(
      archiveData.results.map((r) => r.student.schoolName || "Tanpa Sekolah"),
    );
    return (Array.from(schools) as string[]).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
    );
  }, [archiveData]);

  const uniqueClasses = React.useMemo<string[]>(() => {
    if (!archiveData) return [];
    let results = archiveData.results;
    if (selectedSchool !== "ALL") {
      results = results.filter(
        (r) => (r.student.schoolName || "Tanpa Sekolah") === selectedSchool,
      );
    }
    const classMap = new Map<string, string>();
    for (const r of results) {
      const cleanCls =
        extractCleanClassLabel(r.student.class, r.student.schoolName) || "Tanpa Kelas";
      const tok = normalizeClassToken(cleanCls) || cleanCls.toLowerCase();
      if (!classMap.has(tok)) {
        classMap.set(tok, cleanCls);
      }
    }
    return Array.from(classMap.values()).sort((a, b) => compareClassNames(a, b));
  }, [archiveData, selectedSchool]);

  const filteredResults = React.useMemo(() => {
    let results = sortedResults;
    if (selectedSchool !== "ALL") {
      results = results.filter(
        (r) => (r.student.schoolName || "Tanpa Sekolah") === selectedSchool,
      );
    }
    if (selectedClass !== "ALL") {
      const selectedTok =
        normalizeClassToken(selectedClass) || selectedClass.toLowerCase();
      results = results.filter((r) => {
        const cleanCls =
          extractCleanClassLabel(r.student.class, r.student.schoolName) || "Tanpa Kelas";
        const rowTok = normalizeClassToken(cleanCls) || cleanCls.toLowerCase();
        return cleanCls === selectedClass || rowTok === selectedTok;
      });
    }
    return results;
  }, [sortedResults, selectedSchool, selectedClass]);

  // Statistics aggregates memoized
  const questionAnalysisData = React.useMemo(() => {
    if (!archiveData) return [];
    const { exam } = archiveData;
    const totalStudents = filteredResults.length;

    return exam.questions
      .filter((q) => q.questionType !== "INFO")
      .map((q) => {
        let correctCount = 0;
        const answerCounts: Record<string, number> = {};

        filteredResults.forEach((r) => {
          const ans = r.answers[q.id];
          const status = checkAnswerStatus(q, r.answers);

          if (status === "CORRECT") {
            correctCount = correctCount + 1;
          }

          if (ans) {
            const current = answerCounts[ans] || 0;
            answerCounts[ans] = current + 1;
          }
        });

        return {
          id: q.id,
          correctRate:
            totalStudents > 0
              ? Math.round((correctCount / totalStudents) * 100)
              : 0,
          distribution: answerCounts,
          options: q.questionType === "MULTIPLE_CHOICE" ? q.options : undefined,
        };
      });
  }, [archiveData, filteredResults]);

  const questionStats = React.useMemo(() => {
    if (!archiveData) return [];
    return archiveData.exam.questions
      .filter((q) => q.questionType !== "INFO")
      .map((q) => {
        let correctCount = 0;
        filteredResults.forEach((r) => {
          if (checkAnswerStatus(q, r.answers) === "CORRECT") {
            correctCount = correctCount + 1;
          }
        });
        return {
          id: q.id,
          correctRate:
            filteredResults.length > 0
              ? Math.round((correctCount / filteredResults.length) * 100)
              : 0,
        };
      });
  }, [archiveData, filteredResults]);

  const { categoryStats, levelStats } = React.useMemo(() => {
    if (!archiveData) return { categoryStats: [], levelStats: [] };
    return calculateAggregateStats(archiveData.exam, filteredResults);
  }, [archiveData, filteredResults]);

  const questionTypeStats = React.useMemo(() => {
    if (!archiveData) return [];
    return analyzeQuestionTypePerformance(archiveData.exam, filteredResults);
  }, [archiveData, filteredResults]);

  const classAnalysisData = React.useMemo(() => {
    if (!archiveData) return [];
    const results = filteredResults;

    const schools = Array.from(
      new Set(results.map((r) => r.student.schoolName || "Tanpa Sekolah")),
    ).sort();
    const finalDetails: any[] = [];

    schools.forEach((schoolName) => {
      const schoolResults = results.filter(
        (r) => (r.student.schoolName || "Tanpa Sekolah") === schoolName,
      );
      const classesOfSchool = Array.from(
        new Set(schoolResults.map((r) => r.student.class)),
      ).sort();

      classesOfSchool.forEach((className) => {
        const classResults = schoolResults.filter(
          (r) => r.student.class === className,
        );
        const scores = classResults.map(
          (r) => Math.round(Number(studentStatsMap.get(r.student.studentId)?.score ?? (r.score || 0))) || 0,
        );
        const times = classResults
          .map((r) => studentStatsMap.get(r.student.studentId)?.duration ?? (r.completionTime || 0))
          .filter((t) => t > 0);

        const averageScore =
          classResults.length > 0
            ? Math.round(
                scores.reduce((a, b) => a + b, 0) / classResults.length,
              ) || 0
            : 0;
        const averageTime =
          times.length > 0
            ? Math.round(times.reduce((a, b) => a + b, 0) / times.length)
            : 0;
        const lowestScore = classResults.length > 0 ? Math.round(Math.min(...scores)) || 0 : 0;
        const highestScore = classResults.length > 0 ? Math.round(Math.max(...scores)) || 0 : 0;

        const passCount = scores.filter(
          (s) => s >= (archiveData.exam.config.kkm || 75),
        ).length;
        const passRate =
          classResults.length > 0
            ? Math.round((passCount / classResults.length) * 100)
            : 0;

        const qtStats = analyzeQuestionTypePerformance(
          archiveData.exam,
          classResults,
        );

        finalDetails.push({
          schoolName,
          className,
          studentCount: classResults.length,
          averageScore,
          averageTime,
          lowestScore,
          highestScore,
          passRate,
          passCount,
          questionTypeStats: qtStats,
        });
      });
    });
    return finalDetails;
  }, [archiveData, filteredResults, studentStatsMap]);

  const isNoAuthor = checkIsNoAuthor();

  const { exam, results } = archiveData || { exam: null, results: null };
  const totalStudentsDisplay =
    selectedSchool === "ALL" &&
    selectedClass === "ALL" &&
    exam?.config?.manualParticipantCount
      ? exam?.config?.manualParticipantCount
      : filteredResults.length;
  const realStudentCount = filteredResults.length;
  const averageScore =
    realStudentCount > 0
      ? Math.round(
          filteredResults.reduce(
            (acc, r) =>
              acc +
              (Math.round(
                Number(studentStatsMap.get(r.student.studentId)?.score ?? r.score ?? 0),
              ) || 0),
            0,
          ) / realStudentCount,
        ) || 0
      : 0;
  const highestScore =
    realStudentCount > 0
      ? Math.round(
          Math.max(
            ...filteredResults.map(
              (r) =>
                Math.round(
                  Number(studentStatsMap.get(r.student.studentId)?.score ?? r.score ?? 0),
                ) || 0,
            ),
          ),
        ) || 0
      : 0;
  const lowestScore =
    realStudentCount > 0
      ? Math.round(
          Math.min(
            ...filteredResults.map(
              (r) =>
                Math.round(
                  Number(studentStatsMap.get(r.student.studentId)?.score ?? r.score ?? 0),
                ) || 0,
            ),
          ),
        ) || 0
      : 0;
  const validCompletionTimes = filteredResults
    .filter((r) => r.completionTime !== undefined && r.completionTime !== null)
    .map((r) => r.completionTime as number);
  const averageCompletionTime =
    validCompletionTimes.length > 0
      ? Math.round(
          validCompletionTimes.reduce((acc, val) => acc + val, 0) /
            validCompletionTimes.length,
        )
      : 0;

  // Keep activeAiSubTab valid and derive aiAnalysisResult without effect cascading renders
  const { activeAiSubTab, aiAnalysisResult } = React.useMemo(() => {
    const analyses = archiveData?.ai_analyses;
    if (!analyses) {
      return { activeAiSubTab: selectedAiSubTab, aiAnalysisResult: null as string | null };
    }
    const availableKeys = Object.keys(analyses);
    if (availableKeys.length === 0) {
      return { activeAiSubTab: selectedAiSubTab, aiAnalysisResult: null as string | null };
    }
    const resolvedKey =
      selectedAiSubTab && analyses[selectedAiSubTab]
        ? selectedAiSubTab
        : availableKeys.includes("OVERALL")
          ? "OVERALL"
          : availableKeys[0];
    return {
      activeAiSubTab: resolvedKey,
      aiAnalysisResult: analyses[resolvedKey] || null,
    };
  }, [archiveData, selectedAiSubTab]);

  const saveArchiveToCloudSilently = React.useCallback(async (updatedData: ArchiveData) => {
    if (sourceType !== "CLOUD" || !currentCloudFilename) return;
    try {
      const jsonString = JSON.stringify(updatedData);
      const newFilename = await storageService.uploadArchive(
        updatedData.exam.code,
        jsonString,
        {
          school: updatedData.exam.authorSchool,
          subject: updatedData.exam.config.subject,
          classLevel: updatedData.exam.config.classLevel,
          examType: updatedData.exam.config.examType,
          targetClasses: updatedData.exam.config.targetClasses,
          date: updatedData.exam.config.date,
          participantCount: updatedData.results.length,
          authorId: updatedData.exam.authorId,
          hasAiAnalysis: Boolean(updatedData.ai_analyses && Object.keys(updatedData.ai_analyses).length > 0),
        }
      );
      if (newFilename !== currentCloudFilename) {
        try {
          await storageService.deleteArchive(currentCloudFilename);
        } catch (delErr) {
          console.warn("Failed to delete legacy archive on update", delErr);
        }
        if (archiveViewer.setCurrentCloudFilename) {
          archiveViewer.setCurrentCloudFilename(newFilename);
        }
        if (archiveViewer.loadCloudList) {
          archiveViewer.loadCloudList();
        }
      }
    } catch (cloudSaveErr) {
      console.warn("Failed to silently auto-save AI analysis to cloud:", cloudSaveErr);
    }
  }, [sourceType, currentCloudFilename, archiveViewer]);

  const handleOpenAiTargetModal = React.useCallback(() => {
    if (!archiveData || !archiveData.results || archiveData.results.length === 0) {
      void showAlertModal({
        title: "Data Siswa Kosong",
        message: "Tidak ada data hasil siswa pada arsip ini untuk dianalisis.",
        tone: "info",
      });
      return;
    }

    const { deduped: uniqueResults } = deduplicateStudentResults(
      archiveData.exam,
      archiveData.results,
    );

    // Map unique combinations of (schoolName, className)
    const schoolClassMap = new Map<string, { schoolName: string; className: string; count: number }>();

    uniqueResults.forEach((r) => {
      const c = String(r.student?.class || r.student?.className || "").trim();
      if (!c) return;
      const s = String(r.student?.schoolName || archiveData.exam.authorSchool || "Sekolah").trim();
      const comboKey = `${s}___${c}`;

      if (!schoolClassMap.has(comboKey)) {
        schoolClassMap.set(comboKey, { schoolName: s, className: c, count: 0 });
      }
      schoolClassMap.get(comboKey)!.count += 1;
    });

    const uniqueSchoolsSet = new Set(Array.from(schoolClassMap.values()).map((v) => v.schoolName));
    const hasMultipleSchools = uniqueSchoolsSet.size > 1;

    const targets: AnalysisTargetItem[] = [];

    // General Analysis (OVERALL)
    targets.push({
      key: "OVERALL",
      label: "Analisis Umum (Semua Kelas)",
      isOverall: true,
      studentCount: uniqueResults.length,
    });

    // Class & School Specific Analyses
    Array.from(schoolClassMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: "base" }))
      .forEach(([, group]) => {
        const label = hasMultipleSchools
          ? `Kelas ${group.className} (${group.schoolName})`
          : `Kelas ${group.className}`;

        targets.push({
          key: `school_${group.schoolName}_class_${group.className}`,
          label,
          isOverall: false,
          className: group.className,
          schoolName: group.schoolName,
          studentCount: group.count,
        });
      });

    setAnalysisTargets(targets);
    setIsTargetModalOpen(true);
  }, [archiveData]);

  const handleGenerateAI = React.useCallback(() => {
    handleOpenAiTargetModal();
  }, [handleOpenAiTargetModal]);

  const handleSaveImportedAnalysisBatch = React.useCallback(
    async (analysesMap: Record<string, string>, primaryTargetKey: string) => {
      if (!archiveData) return;

      const currentAnalyses = archiveData.ai_analyses || {};
      const updatedAnalyses = {
        ...currentAnalyses,
        ...analysesMap,
      };

      const updatedData: ArchiveData = {
        ...archiveData,
        ai_analyses: updatedAnalyses,
      };

      setArchiveData(updatedData);
      archiveViewer.setActiveTab("AI_ANALYSIS");
      setActiveAiSubTab(primaryTargetKey || Object.keys(analysesMap)[0] || "OVERALL");

      await saveArchiveToCloudSilently(updatedData);
    },
    [archiveData, archiveViewer, saveArchiveToCloudSilently, setArchiveData]
  );

  const handleSaveImportedAnalysis = React.useCallback(
    async (targetKey: string, content: string) => {
      await handleSaveImportedAnalysisBatch({ [targetKey]: content }, targetKey);
    },
    [handleSaveImportedAnalysisBatch]
  );

  const hasMissingQuestions = Boolean(
    archiveData && !hasValidExamQuestions(archiveData.exam?.questions),
  );

  const otherCloudArchives = React.useMemo<OtherCloudArchiveOption[]>(() => {
    if (!archiveData || !Array.isArray(cloudArchives)) return [];
    const currentCode = String(archiveData.exam?.code || "").trim().toUpperCase();
    const currentSubject = String(archiveData.exam?.config?.subject || "")
      .trim()
      .toLowerCase();

    const filtered = cloudArchives.filter((item: any) => {
      if (!item?.name) return false;
      if (currentCloudFilename && item.name === currentCloudFilename) return false;
      const code = extractExamCodeFromArchiveFilename(item.name);
      return !currentCode || code !== currentCode;
    });

    const sorted = [...filtered].sort((a: any, b: any) => {
      const aSameSubj =
        String(a.metadata?.subject || "").trim().toLowerCase() === currentSubject
          ? 0
          : 1;
      const bSameSubj =
        String(b.metadata?.subject || "").trim().toLowerCase() === currentSubject
          ? 0
          : 1;
      return aSameSubj - bSameSubj;
    });

    return sorted.map((item: any) => {
      const code = extractExamCodeFromArchiveFilename(item.name);
      const subject = item.metadata?.subject || "Ujian";
      const dateStr = formatArchiveDisplayDate(item);
      const school = item.metadata?.school ? ` • ${item.metadata.school}` : "";
      return {
        name: item.name,
        label: `${subject} (${code}) — ${dateStr}${school}`,
      };
    });
  }, [archiveData, cloudArchives, currentCloudFilename]);

  const applyRecoveredArchive = React.useCallback(
    (recoveredArchive: ArchiveData, message: string) => {
      const normalized = fixArchiveDataSorting(recoveredArchive, teacherProfile);
      hasRepairedArchiveRef.current = `${normalized.exam.code}_${normalized.results.length}`;
      setArchiveData(normalized);
      setRecoveredIdentity(
        sourceType === "CLOUD"
          ? `${normalized.exam.code}__${sourceType}__${currentCloudFilename || "LOCAL"}`
          : null,
      );
      setFixMessage(message);
      showToast(message, "success");
    },
    [teacherProfile, setArchiveData, sourceType, currentCloudFilename, setFixMessage],
  );

  const handleAutoRetryRecoverQuestions = React.useCallback(async () => {
    if (!archiveData || isRecoveringQuestions) return;
    setIsRecoveringQuestions(true);
    try {
      const res = await tryAutoRecoverArchiveData(archiveData);
      if (res.recovered) {
        applyRecoveredArchive(
          res.archiveData,
          `Berhasil memulihkan ${res.restoredCount || res.archiveData.exam.questions.length} butir soal dari ${res.sourceLabel}.`,
        );
      } else {
        showToast(
          "Naskah soal belum ditemukan di cache lokal atau server. Gunakan file JSON atau arsip Cloud sumber.",
          "info",
        );
      }
    } finally {
      setIsRecoveringQuestions(false);
    }
  }, [archiveData, isRecoveringQuestions, applyRecoveredArchive]);

  const handleRecoverQuestionsFromFile = React.useCallback(
    async (file: File) => {
      if (!archiveData || isRecoveringQuestions) return;
      setIsRecoveringQuestions(true);
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const res = recoverArchiveQuestionsFromSource(archiveData, parsed);
        if (!res.ok || !res.archiveData) {
          await showAlertModal({
            title: "Pemulihan Soal Gagal",
            message:
              res.reason ||
              "File JSON tidak memiliki naskah soal yang valid untuk dipulihkan.",
            tone: "danger",
          });
          return;
        }
        const remapNote =
          res.matchMode === "DUPLICATE_INDEX_ID"
            ? " (ID soal duplikasi berhasil disambungkan ulang)"
            : "";
        applyRecoveredArchive(
          res.archiveData,
          `Berhasil memulihkan ${res.restoredCount} butir soal dari berkas "${file.name}"${remapNote}.`,
        );
      } catch {
        await showAlertModal({
          title: "Berkas Tidak Valid",
          message:
            "Gagal membaca file JSON sumber. Pastikan berkas tersebut berformat JSON yang benar.",
          tone: "danger",
        });
      } finally {
        setIsRecoveringQuestions(false);
      }
    },
    [archiveData, isRecoveringQuestions, applyRecoveredArchive],
  );

  const handleRecoverQuestionsFromCloudArchive = React.useCallback(
    async (filename: string) => {
      if (!archiveData || !filename || isRecoveringQuestions) return;
      setIsRecoveringQuestions(true);
      try {
        const sourcePayload = await storageService.downloadArchive(filename);
        const res = recoverArchiveQuestionsFromSource(archiveData, sourcePayload);
        if (!res.ok || !res.archiveData) {
          await showAlertModal({
            title: "Arsip Sumber Tidak Memiliki Soal",
            message:
              res.reason ||
              "Arsip Cloud yang dipilih juga tidak memiliki data soal.",
            tone: "warning",
          });
          return;
        }
        const sourceCode = extractExamCodeFromArchiveFilename(filename);
        const remapNote =
          res.matchMode === "DUPLICATE_INDEX_ID"
            ? " (ID soal duplikasi berhasil disambungkan ulang)"
            : "";
        applyRecoveredArchive(
          res.archiveData,
          `Berhasil memulihkan ${res.restoredCount} butir soal dari arsip Cloud ${sourceCode}${remapNote}.`,
        );
      } catch {
        await showAlertModal({
          title: "Gagal Mengunduh Arsip Sumber",
          message: "Gagal mengunduh arsip Cloud sumber untuk pemulihan soal.",
          tone: "danger",
        });
      } finally {
        setIsRecoveringQuestions(false);
      }
    },
    [archiveData, isRecoveringQuestions, applyRecoveredArchive],
  );

  const handleSaveRecoveredArchiveToCloud = React.useCallback(async () => {
    if (!archiveData || !archiveViewer.syncArchiveToCloud) return;
    const saved = await archiveViewer.syncArchiveToCloud(archiveData, {
      registerStats: true,
    });
    if (saved) {
      setRecoveredIdentity(null);
      setFixMessage("");
    }
  }, [archiveData, archiveViewer, setFixMessage]);

  return {
    handleSaveImportedAnalysis,
    handleSaveImportedAnalysisBatch,
    aiAnalysisResult,
    activeAiSubTab,
    setActiveAiSubTab,
    isTargetModalOpen,
    setIsTargetModalOpen,
    analysisTargets,
    handleOpenAiTargetModal,
    archiveViewer,
    sortedResults,
    uniqueSchools,
    uniqueClasses,
    filteredResults,
    questionAnalysisData,
    questionStats,
    categoryStats,
    levelStats,
    questionTypeStats,
    classAnalysisData,
    isNoAuthor,
    totalStudentsDisplay,
    realStudentCount,
    averageScore,
    highestScore,
    lowestScore,
    averageCompletionTime,
    handleGenerateAI,
    studentStatsMap,
    hasMissingQuestions,
    isRecoveringQuestions,
    isRecoveredUnsaved,
    otherCloudArchives,
    handleAutoRetryRecoverQuestions,
    handleRecoverQuestionsFromFile,
    handleRecoverQuestionsFromCloudArchive,
    handleSaveRecoveredArchiveToCloud,
  };
};
