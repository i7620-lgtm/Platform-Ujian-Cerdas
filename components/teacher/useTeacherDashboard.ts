import { useEffect, useMemo, useCallback, useState } from "react";
import type {
  Exam,
  Question,
  ExamConfig,
  Result,
  TeacherProfile,
  TeacherView,
} from "../../types";
import { generateExamCode, sanitizeHtml, parseList } from "./examUtils";
import { storageService } from "../../services/storage";
import { useExamEditorStore, DEFAULT_EXAM_CONFIG } from "../../stores/examEditorStore";
import { useTeacherDashboardStore } from "../../stores/teacherDashboardStore";
import { useArchiveExam } from "./useArchiveExam";
import { getExamDates } from "./timeUtils";
import {
  formatDateInIndonesianTimezone,
  formatTimeInIndonesianTimezone,
  toAbsoluteUtcTimestamp,
} from "../../utils/timezoneUtils";
import { showAlertModal, showConfirmModal, showToast } from "../../stores/feedbackStore";

export type { TeacherView };

interface UseTeacherDashboardParams {
  teacherProfile: TeacherProfile;
  addExam: (newExam: Exam) => Promise<void> | void;
  updateExam: (updatedExam: Exam) => Promise<void> | void;
  deleteExam: (code: string) => Promise<void>;
  exams: Record<string, Exam>;
  results: Result[];
  onRefreshExams: (force?: boolean) => Promise<void>;
  onRefreshResults: (force?: boolean) => Promise<void>;
  onRefreshOngoingCounts?: (force?: boolean) => Promise<void>;
}

export const useTeacherDashboard = ({
  teacherProfile,
  addExam,
  updateExam,
  deleteExam,
  exams,
  results,
  onRefreshExams,
  onRefreshResults,
  onRefreshOngoingCounts,
}: UseTeacherDashboardParams) => {
  // Use Zustand store for UI states directly
  const {
    view,
    setView,
    isLoadingArchive,
    setIsLoadingArchive,
    selectedOngoingExam,
    setSelectedOngoingExam,
    selectedFinishedExam,
    setSelectedFinishedExam,
    isEditModalOpen,
    setIsEditModalOpen,
    editingExam,
    setEditingExam,
    isInviteOpen,
    setIsInviteOpen,
    isMainGuideModalOpen,
    setIsMainGuideModalOpen,
    resetKey,
    incrementResetKey,
    generatedCode,
    setGeneratedCode,
    manualMode,
    setManualMode,
    isSavingExam,
    setIsSavingExam,
  } = useTeacherDashboardStore();

  const questions = useExamEditorStore((state) => state.questions);
  const config = useExamEditorStore((state) => state.config);
  const setQuestions = useExamEditorStore((state) => state.setQuestions);
  const setConfig = useExamEditorStore((state) => state.setConfig);

  // Logic for Organizer Name in Invitations
  const organizerName =
    teacherProfile.accountType === "super_admin"
      ? "Developer"
      : teacherProfile.accountType === "admin_sekolah"
        ? teacherProfile.school
        : teacherProfile.fullName;

  const accountType = teacherProfile.accountType || "guru";

  // 1. Automatic data refreshing when tab / view changes (respects 45s TTL cache)
  useEffect(() => {
    if (
      view === "ONGOING" ||
      view === "UPCOMING_EXAMS" ||
      view === "FINISHED_EXAMS" ||
      view === "DRAFTS"
    ) {
      onRefreshExams(false);
    }
    if (view === "ONGOING") {
      if (onRefreshOngoingCounts) {
        onRefreshOngoingCounts(false);
      } else {
        onRefreshResults(false);
      }
    }
    if (view === "ANALYTICS") {
      onRefreshResults(false);
    }
  }, [view, onRefreshExams, onRefreshResults, onRefreshOngoingCounts]);

  // 2. Prevent accidental data loss
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if ((view === "UPLOAD" && questions.length > 0) || isEditModalOpen) {
        const message =
          'Anda memiliki pekerjaan yang belum disimpan. Klik "Simpan Draf" atau "Perbarui Draf" agar pekerjaan Anda tidak hilang.';
        e.preventDefault();
        e.returnValue = message;
        return message;
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [view, questions.length, isEditModalOpen]);

  // 3. Question generation callbacks
  const handleQuestionsGenerated = (
    newQuestions: Question[],
    mode: "manual" | "auto",
  ) => {
    if (newQuestions.length === 0 && mode === "manual") {
      setManualMode(true);
    } else {
      setQuestions([...questions, ...newQuestions]);
      setManualMode(true);
      if (mode === "auto" && newQuestions.length > 0) {
        setTimeout(() => {
          const firstNewQuestionId = newQuestions[0].id;
          const element = document.getElementById(firstNewQuestionId);
          if (element) {
            element.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        }, 300);
      }
    }
  };

  // 4. Reset entire exam forms
  const resetForm = () => {
    setQuestions([]);
    setGeneratedCode("");
    setManualMode(false);
    setEditingExam(null);

    const tz = DEFAULT_EXAM_CONFIG.timezone || "WIB";
    const nowMs = Date.now();
    const today = formatDateInIndonesianTimezone(nowMs, tz);
    const tomorrow = formatDateInIndonesianTimezone(nowMs + 86400_000, tz);

    setConfig({
      ...DEFAULT_EXAM_CONFIG,
      startDate: today,
      endDate: tomorrow,
      date: today,
    });
    incrementResetKey();
  };

  // 5. Form saving logic (DRAFT / PUBLISHED)
  const handleSaveExam = async (status: "PUBLISHED" | "DRAFT") => {
    if (status === "PUBLISHED" && questions.length === 0) {
      await showAlertModal({
        title: "Tidak Ada Soal",
        message: "Tambahkan minimal satu soal sebelum menerbitkan ujian.",
        tone: "warning",
      });
      return;
    }

    if (isSavingExam) return;
    setIsSavingExam(true);

    try {
      // Sanitize all questions before saving to ensure no theme-specific styles are stored
      const sanitizedQuestions = questions.map((q) => {
        let sanitizedCorrectAnswer = q.correctAnswer;
        if (q.correctAnswer) {
          if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
            const parsed = parseList(q.correctAnswer, q.options);
            sanitizedCorrectAnswer = JSON.stringify(
              (parsed || []).map((opt) => sanitizeHtml(opt)),
            );
          } else if (q.questionType === "MULTIPLE_CHOICE") {
            try {
              const parsed = JSON.parse(q.correctAnswer);
              if (Array.isArray(parsed)) {
                // If it's an array (e.g. changed from COMPLEX), take first element
                sanitizedCorrectAnswer =
                  parsed.length > 0 ? sanitizeHtml(parsed[0]) : "";
              } else {
                sanitizedCorrectAnswer = sanitizeHtml(q.correctAnswer);
              }
            } catch {
              sanitizedCorrectAnswer = sanitizeHtml(q.correctAnswer);
            }
          } else {
            sanitizedCorrectAnswer = sanitizeHtml(q.correctAnswer);
          }
        }

        return {
          ...q,
          questionText: sanitizeHtml(q.questionText),
          options: q.options
            ? q.options.map((opt) => sanitizeHtml(opt))
            : undefined,
          correctAnswer: sanitizedCorrectAnswer,
          trueFalseRows: q.trueFalseRows
            ? q.trueFalseRows.map((row) => ({
                ...row,
                text: sanitizeHtml(row.text),
              }))
            : undefined,
          matchingPairs: q.matchingPairs
            ? q.matchingPairs.map((pair) => ({
                ...pair,
                left: sanitizeHtml(pair.left),
                right: sanitizeHtml(pair.right),
              }))
            : undefined,
          explanation: q.explanation ? sanitizeHtml(q.explanation) : undefined,
          hint: q.hint ? sanitizeHtml(q.hint) : undefined,
          solutionSteps: q.solutionSteps
            ? q.solutionSteps.map((step) => sanitizeHtml(step))
            : undefined,
        };
      });

      const code = editingExam ? editingExam.code : (generatedCode || generateExamCode());
      const now = new Date();
      const examTz = config.timezone || "WIB";
      const todayDateStr = formatDateInIndonesianTimezone(now, examTz);
      const readableDate = now.toLocaleString("id-ID").replace(/\//g, "-");

      let dateToUse = (config.startDate || config.date || "").split("T")[0];
      if (!dateToUse) dateToUse = todayDateStr;

      let startTime = config.startTime || "08:00";
      let endTime = config.endTime || "10:00";
      const isPR = (config.examMode || "").trim().toUpperCase() === "PR";
      if (isPR) {
        endTime = config.endTime || "23:59";
      }

      let endDateToUse = (config.endDate || dateToUse).split("T")[0];
      if (!endDateToUse) endDateToUse = dateToUse;

      // AUTOMATIC TIME ADJUSTMENT for PUBLISHED exam:
      // If publishing for today and the configured endTime has already passed,
      // adjust startTime to current time and endTime to ensure the exam is ONGOING right now!
      if (status === "PUBLISHED") {
        const curEndEpoch = toAbsoluteUtcTimestamp(endDateToUse, endTime, examTz, true);
        if (now.getTime() > curEndEpoch) {
          startTime = formatTimeInIndonesianTimezone(now, examTz);
          dateToUse = todayDateStr;

          if (isPR) {
            endTime = "23:59";
            endDateToUse = todayDateStr;
          } else {
            const limitMinutes =
              config.timeLimit && config.timeLimit > 0
                ? config.timeLimit
                : 120;
            const autoEndMs = now.getTime() + limitMinutes * 60000;
            endDateToUse = formatDateInIndonesianTimezone(autoEndMs, examTz);
            endTime = formatTimeInIndonesianTimezone(autoEndMs, examTz);
          }
        }
      }

      const startEpoch = toAbsoluteUtcTimestamp(dateToUse, startTime, examTz, false);
      const isoStart = Number.isFinite(startEpoch)
        ? new Date(startEpoch).toISOString()
        : now.toISOString();

      const endEpoch = toAbsoluteUtcTimestamp(endDateToUse, endTime, examTz, true);
      const isoEnd = Number.isFinite(endEpoch)
        ? new Date(endEpoch).toISOString()
        : new Date(now.getTime() + 86400000).toISOString();

      const examData: Exam = {
        code,
        authorId: teacherProfile.id,
        authorSchool: teacherProfile.school,
        questions: sanitizedQuestions,
        config: {
          ...config,
          date: isoStart,
          startDate: isoStart,
          endDate: isoEnd,
          startTime: isPR ? (startTime || "00:00") : startTime,
          endTime: endTime,
        },
        createdAt: editingExam?.createdAt || String(readableDate),
        status,
      };

      const finalExamData: Exam = {
        ...examData,
        config: {
          ...examData.config,
          ...(isPR
            ? {
                detectBehavior: false,
                continueWithPermission: false,
                trackLocation: false,
                allowOvertime: false,
              }
            : !(Number(examData.config.timeLimit) > 0)
              ? { allowOvertime: false }
              : {}),
          isFinished: false, // Reset on save/publish to ensure it's not stuck in finished state
        },
      };

      if (editingExam) {
        await updateExam(finalExamData);
        setIsEditModalOpen(false);
        setEditingExam(null);
      } else {
        await addExam(finalExamData);
        if (status === "PUBLISHED") setGeneratedCode(code);
      }

      if (status === "DRAFT") {
        setView("DRAFTS");
        resetForm();
      } else {
        // User preference: "Langsung simpan dan beralih otomatis ke tab ujian berlangsung"
        const nowMs = now.getTime();
        if (nowMs >= startEpoch && nowMs <= endEpoch) {
          setView("ONGOING");
        } else if (nowMs < startEpoch) {
          setView("UPCOMING_EXAMS");
        } else {
          setView("ONGOING"); // Default to ongoing for newly published exams
        }
        resetForm();
      }
    } catch (err: any) {
      if (err?.message === "Penyimpanan dibatalkan oleh pengguna") {
        return;
      }
      console.error("Gagal menyimpan ujian:", err);
      await showAlertModal({
        title: "Gagal Menyimpan Ujian",
        message: "Terjadi kendala saat menyimpan ujian ke server. Data Anda tetap tersimpan di editor, silakan coba lagi.",
        tone: "danger",
      });
    } finally {
      setIsSavingExam(false);
    }
  };

  // 6. Delete Exam Action
  const handleDeleteExam = async (exam: Exam) => {
    const examTitle = exam.config?.subject
      ? `${exam.config.subject} (${exam.code})`
      : exam.code;
    const confirmed = await showConfirmModal({
      title: "Hapus Ujian?",
      message: `Hapus ujian "${examTitle}" secara permanen? Semua data terkait ujian ini akan ikut terhapus.`,
      tone: "danger",
      confirmLabel: "Hapus Ujian",
    });
    if (confirmed) {
      await deleteExam(exam.code);
      showToast(`Ujian "${examTitle}" berhasil dihapus.`, "success");
    }
  };

  // Shared helper for duplicating an existing exam or reusing an archived exam
  const cloneExamIntoEditor = (sourceExam: Exam) => {
    const newExamCode = generateExamCode();
    const clonedQuestions = (sourceExam.questions || []).map((q, idx) => ({
      ...JSON.parse(JSON.stringify(q)),
      id: `q-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 7)}`,
    }));

    const today = new Date();
    const tomorrow = new Date(today.getTime() + 86400000);
    const localDate = today.toLocaleDateString("en-CA");
    const localTomorrow = tomorrow.toLocaleDateString("en-CA");

    const rawConfig = JSON.parse(JSON.stringify(sourceExam.config || {}));
    delete (rawConfig as any).code;
    delete (rawConfig as any).examCode;
    delete (rawConfig as any).version;

    const newConfig = {
      ...rawConfig,
      date: localDate,
      startDate: localDate,
      endDate: localTomorrow,
      isFinished: false,
      collaborators: [],
      registeredStudents: Array.isArray(rawConfig.registeredStudents)
        ? rawConfig.registeredStudents.map((s: any) => ({
            ...s,
            exam_code: newExamCode,
          }))
        : [],
    };

    setQuestions(clonedQuestions);
    setConfig(newConfig);
    setManualMode(true);
    setEditingExam(null);
    setGeneratedCode(newExamCode);
    setView("UPLOAD");
    incrementResetKey();
  };

  // Shared helper to hydrate an exam's ISO schedule fields back into local editor inputs
  const prepareExamConfigForEditor = (examConfig: ExamConfig): ExamConfig => {
    let localStartDate = examConfig.startDate || examConfig.date;
    let localEndDate = examConfig.endDate;
    let localStartTime = examConfig.startTime;
    let localEndTime = examConfig.endTime;

    if (localStartDate && localStartDate.includes("T")) {
      const d = new Date(localStartDate);
      if (!isNaN(d.getTime())) {
        localStartDate = d.toLocaleDateString("en-CA");
        localStartTime = d.toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        });
      }
    }

    if (localEndDate && localEndDate.includes("T")) {
      const d = new Date(localEndDate);
      if (!isNaN(d.getTime())) {
        localEndDate = d.toLocaleDateString("en-CA");
        localEndTime = d.toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        });
      }
    }

    const isEditPR = (examConfig.examMode || "").trim().toUpperCase() === "PR";
    if (isEditPR) {
      localEndTime = examConfig.endTime || localEndTime || "23:59";
    }

    return {
      ...examConfig,
      date: localStartDate,
      startDate: localStartDate,
      endDate: localEndDate,
      startTime: localStartTime,
      endTime: localEndTime,
    };
  };

  // 7. Duplicate Exam Action
  const handleDuplicateExam = async (exam: Exam) => {
    const fullExam = await storageService.ensureExamQuestions(exam);
    cloneExamIntoEditor(fullExam);
  };

  // 8. Reuse Exam from Archive
  const handleReuseExam = (examToReuse: Exam) => {
    cloneExamIntoEditor(examToReuse);
  };

  // 8.5 Continue Draft
  const handleContinueDraft = async (exam: Exam) => {
    const fullExam = await storageService.ensureExamQuestions(exam);
    setEditingExam(fullExam);
    setQuestions(fullExam.questions);
    setConfig(prepareExamConfigForEditor(fullExam.config));
    setManualMode(true);
    setView("UPLOAD");
  };

  // 8.6 Edit Exam Modal
  const handleEditExamModal = async (exam: Exam) => {
    const fullExam = await storageService.ensureExamQuestions(exam, { refreshConfig: true });
    setEditingExam(fullExam);
    setQuestions(fullExam.questions);
    setConfig(prepareExamConfigForEditor(fullExam.config));
    setIsEditModalOpen(true);
  };

  // 9. Process/Archive Exam
  const { handleArchiveExam } = useArchiveExam(
    teacherProfile,
    deleteExam,
    onRefreshExams,
    setIsLoadingArchive,
  );

  // 10. Cancel Creation/Editing Handler
  const handleCancel = () => {
    setEditingExam(null);
    setManualMode(false);
    setQuestions([]);
    incrementResetKey();
  };

  // 11. Compile filtered exam lists
  const [nowTimestamp, setNowTimestamp] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNowTimestamp(Date.now()), 60000);
    return () => clearInterval(interval);
  }, []);

  const allExamsArray = useMemo(() => Object.values(exams), [exams]);
  const publishedExams = useMemo(
    () => allExamsArray.filter((e) => e.status !== "DRAFT"),
    [allExamsArray],
  );
  const draftExams = useMemo(
    () => allExamsArray.filter((e) => e.status === "DRAFT"),
    [allExamsArray],
  );

  const ongoingExams = useMemo(() => {
    return publishedExams.filter((exam) => {
      const isFinished = Boolean(exam.config?.isFinished);
      if (isFinished) return false;
      const { start, end } = getExamDates(exam);
      return (
        nowTimestamp >= start.getTime() &&
        nowTimestamp <= end.getTime()
      );
    });
  }, [publishedExams, nowTimestamp]);

  const upcomingExams = useMemo(() => {
    return publishedExams
      .filter((exam) => {
        const isFinished = Boolean(exam.config?.isFinished);
        if (isFinished) return false;
        const { start } = getExamDates(exam);
        return start.getTime() > nowTimestamp;
      })
      .sort((a, b) => {
        return (
          getExamDates(a).start.getTime() - getExamDates(b).start.getTime()
        );
      });
  }, [publishedExams, nowTimestamp]);

  const finishedExams = useMemo(() => {
    return publishedExams
      .filter((exam) => {
        const isFinished = Boolean(exam.config?.isFinished);
        const { end } = getExamDates(exam);
        return end.getTime() < nowTimestamp || isFinished;
      })
      .sort((a, b) => {
        return getExamDates(b).end.getTime() - getExamDates(a).end.getTime();
      });
  }, [publishedExams, nowTimestamp]);

  return {
    // States
    view,
    setView,
    isLoadingArchive,
    selectedOngoingExam,
    setSelectedOngoingExam,
    selectedFinishedExam,
    setSelectedFinishedExam,
    isEditModalOpen,
    setIsEditModalOpen,
    editingExam,
    setEditingExam,
    isInviteOpen,
    setIsInviteOpen,
    isMainGuideModalOpen,
    setIsMainGuideModalOpen,
    resetKey,
    generatedCode,
    manualMode,
    isSavingExam,
    organizerName,
    accountType,
    questions,

    // Filtered Lists
    ongoingExams,
    upcomingExams,
    finishedExams,
    draftExams,

    // Handlers
    handleQuestionsGenerated,
    resetForm,
    handleSaveExam,
    handleDeleteExam,
    handleDuplicateExam,
    handleReuseExam,
    handleContinueDraft,
    handleEditExamModal,
    handleArchiveExam,
    handleCancel,
  };
};
