import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import type { Exam, Student, Result, Question, ResultStatus } from "../../types";
import { storageService } from "../../services/storage";
import { examService } from "../../services/exam";
import { supabase } from "../../lib/supabase";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { sanitizeHtml } from "../teacher/examUtils";
import { useExamAntiCheat } from "../../hooks/useExamAntiCheat";
import { getOvertimeGraceStatus, isOvertimeAllowedForExam } from "../../utils/scheduleUtils";
import { measureClientBandwidthBytes, detectClientDevice, countIntegrityViolations } from "../../utils/telemetryUtils";
import { useTursoSessionStore } from "../../stores/tursoSessionStore";
import { clearExamMediaPlayCounts } from "../../utils/mediaPlayLimit";
import { enrichAccessibleMathHtml } from "../../utils/mathRenderer";
import { safeLocalStorage, safeSessionStorage } from "../../utils/legacyPolyfills";
import {
  formatSessionStartTimeForDisplay,
  hasQuestionAnswers,
  isLocalProgressCompatibleWithSession,
  shouldRefreshStartTimeOnStart,
} from "../../utils/examSessionGuard";
import { getServerNowMs } from "../../utils/serverClock";
import { serializeQuestionOrder } from "../../utils/bankSoal";

export const sortSubItemAnswerObject = (
  parsed: Record<string, unknown>,
): Record<string, unknown> => {
  const sortedObj: Record<string, unknown> = {};
  const numericKeys: Array<{ raw: string; num: number }> = [];
  const otherKeys: string[] = [];

  for (const raw of Object.keys(parsed)) {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num)) {
        numericKeys.push({ raw, num });
        continue;
      }
    }
    otherKeys.push(raw);
  }

  numericKeys
    .sort((a, b) => a.num - b.num)
    .forEach(({ raw }) => {
      sortedObj[raw] = parsed[raw];
    });
  otherKeys
    .sort((a, b) => a.localeCompare(b))
    .forEach((raw) => {
      sortedObj[raw] = parsed[raw];
    });

  return sortedObj;
};

export interface ExamDialogState {
  isOpen: boolean;
  variant: "confirm" | "info" | "warning" | "error";
  title: string;
  message: string;
  unansweredItems?: { id: string; num: number }[];
  confirmLabel?: string;
  cancelLabel?: string;
  isLoading?: boolean;
  closeOnBackdrop?: boolean;
  action?: "confirm_submit" | "exit_to_home";
}

interface UseStudentExamLogicProps {
  exam: Exam;
  student: Student;
  initialData?: Result | null;
  onSubmit: (
    answers: Record<string, string>,
    timeLeft: number,
    status?: ResultStatus,
    logs?: string[],
    location?: string,
    grading?: Record<string, unknown>,
  ) => void;
  onUpdate?: (answers: Record<string, string>, timeLeft: number) => void;
  onBack?: () => void;
}

const getQuestionAnswersSignature = (ans?: Record<string, string> | null): string => {
  if (!ans) return "{}";
  const keys = Object.keys(ans)
    .filter((k) => !k.startsWith("_"))
    .sort();
  const clean: Record<string, string> = {};
  for (const k of keys) {
    clean[k] = ans[k];
  }
  return JSON.stringify(clean);
};

const isQuestionValueAnswered = (q: Question, ans: string | undefined): boolean => {
  if (!ans) return false;
  if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
    try {
      const parsed = JSON.parse(ans);
      return Array.isArray(parsed) && parsed.length > 0;
    } catch {
      return false;
    }
  }
  if (q.questionType === "TRUE_FALSE") {
    try {
      const parsed = JSON.parse(ans);
      const rowCount = q.trueFalseRows?.length || 0;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || rowCount === 0) {
        return false;
      }
      const answeredCount = Object.values(parsed as Record<string, unknown>).filter(
        (v) => v !== null && v !== undefined && String(v).trim().length > 0,
      ).length;
      return answeredCount >= rowCount;
    } catch {
      return false;
    }
  }
  if (q.questionType === "MATCHING") {
    try {
      const parsed = JSON.parse(ans);
      const pairCount = q.matchingPairs?.length || 0;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || pairCount === 0) {
        return false;
      }
      const answeredCount = Object.values(parsed as Record<string, unknown>).filter(
        (v) => v !== null && v !== undefined && String(v).trim().length > 0,
      ).length;
      return answeredCount >= pairCount;
    } catch {
      return false;
    }
  }
  return ans.trim().length > 0;
};

export const useStudentExamLogic = ({
  exam,
  student,
  initialData,
  onSubmit,
  onUpdate: _onUpdate,
  onBack,
}: UseStudentExamLogicProps) => {
  const STORAGE_KEY = `exam_local_${exam.code}_${student.studentId}`;
  const CACHED_EXAM_KEY = `exam_def_${exam.code}`;

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [userLocation, setUserLocation] = useState<string>("");
  const [examDialog, setExamDialog] = useState<ExamDialogState>({
    isOpen: false,
    variant: "info",
    title: "",
    message: "",
  });

  const [isNavOpen, setIsNavOpen] = useState(false);
  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [showConfigIntro, setShowConfigIntro] = useState<boolean>(() => {
    // Mode Pratinjau Guru: selalu tampilkan layar persiapan agar guru dapat menguji alurnya
    if (student.class === "PREVIEW" || student.studentId.includes("PREVIEW")) {
      return true;
    }
    // Jika siswa sedang melanjutkan ujian yang sudah dijawab sebelumnya (resume mid-exam), langsung buka lembar soal
    if (hasQuestionAnswers(initialData?.answers)) {
      return false;
    }
    try {
      const localRaw = safeLocalStorage.getItem(`exam_local_${exam.code}_${student.studentId}`);
      if (localRaw) {
        const parsed = JSON.parse(localRaw);
        if (
          isLocalProgressCompatibleWithSession(parsed, initialData?.id, student.fullName) &&
          hasQuestionAnswers(parsed?.answers)
        ) {
          return false;
        }
      }
    } catch {
      // ignore
    }
    return true;
  });
  const [liveAnnouncement, setLiveAnnouncement] = useState<{
    id: number;
    message: string;
    priority: "polite" | "assertive";
  }>({ id: 0, message: "", priority: "polite" });
  const announcementSeqRef = useRef(0);
  const lastSaveAnnounceAtRef = useRef(0);
  const hasPendingSaveAnnounceRef = useRef(false);

  const announce = useCallback(
    (message: string, priority: "polite" | "assertive" = "polite") => {
      const cleanMsg = message.trim();
      if (!cleanMsg) return;
      announcementSeqRef.current += 1;
      setLiveAnnouncement({
        id: announcementSeqRef.current,
        message: cleanMsg,
        priority,
      });
    },
    [],
  );

  const [activeExam, setActiveExam] = useState<Exam>(exam);
  const lastConfigJsonRef = useRef<string>(JSON.stringify(exam.config));
  const latestVersionRef = useRef<number>(
    typeof exam.version === "number"
      ? exam.version
      : (typeof exam.config?.version === "number" ? exam.config.version : 1)
  );

  // Grace Period Banner State (ketika jam sesi berakhir tetapi siswa masih dalam ujian dengan sisa waktu)
  const [isSessionGracePeriodActive, setIsSessionGracePeriodActive] = useState(false);
  const [sessionEndTime, setSessionEndTime] = useState<string>("");
  const hasTriggeredTeacherStopRef = useRef(false);

  const answersRef = useRef<Record<string, string>>({});
  const logRef = useRef<string[]>(initialData?.activityLog || []);
  const isSubmittingRef = useRef(false);
  const timeLeftRef = useRef(0);
  const lastBroadcastTimeRef = useRef<number>(0);
  const examRoomChannelRef = useRef<RealtimeChannel | null>(null);
  const lastSyncedSignatureRef = useRef<string>(
    getQuestionAnswersSignature(initialData?.answers)
  );
  const lastServerSyncAtRef = useRef<number>(0);
  const isStateLoadedRef = useRef<boolean>(false);
  const studentResultIdRef = useRef<number | undefined>(student.resultId ?? initialData?.id);
  const isAutoSavingRef = useRef(false);
  const autoSaveFailureCountRef = useRef(0);
  const nextAutoSaveRetryAtRef = useRef(0);
  const dirtyVersionRef = useRef(0);
  const lastSyncedDirtyVersionRef = useRef(0);
  const localSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLastQRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastServerSyncAtRef.current === 0) {
      lastServerSyncAtRef.current = Date.now();
    }
  }, []);

  useEffect(() => {
    const nextId = student.resultId ?? initialData?.id;
    if (typeof nextId === "number" && nextId > 0) {
      studentResultIdRef.current = nextId;
    }
  }, [student.resultId, initialData?.id]);

  const [matchingOptionsMap] = useState<Record<string, string[]>>(() => {
    const map: Record<string, string[]> = {};
    activeExam?.questions.forEach((q) => {
      if (q.questionType === "MATCHING" && q.matchingPairs) {
        const opts = q.matchingPairs.map((p) => p.right);
        for (let i = opts.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [opts[i], opts[j]] = [opts[j], opts[i]];
        }
        map[q.id] = opts;
      }
    });
    return map;
  });

  // Monitoring Status
  const isPR = (activeExam.config.examMode || "").trim().toUpperCase() === "PR";
  const isMonitoring = activeExam.config.detectBehavior && !isPR;
  const monitoringLabel = activeExam.config.continueWithPermission
    ? "Diawasi & Terkunci"
    : "Diawasi Sistem";

  const isAnswered = useCallback(
    (q: Question, currentAnswers: Record<string, string>) =>
      isQuestionValueAnswered(q, currentAnswers[q.id]),
    [],
  );

  const flushLocalProgress = useCallback(() => {
    if (localSaveTimerRef.current) {
      clearTimeout(localSaveTimerRef.current);
      localSaveTimerRef.current = null;
    }
    if (student.class === "PREVIEW") {
      pendingLastQRef.current = null;
      return;
    }
    storageService
      .saveLocalProgress(STORAGE_KEY, {
        answers: answersRef.current,
        logs: logRef.current,
        resultId: studentResultIdRef.current,
        studentName: student.fullName,
        lastUpdated: Date.now(),
      })
      .catch(() => {});

    const pendingLastQ = pendingLastQRef.current;
    if (pendingLastQ) {
      pendingLastQRef.current = null;
      safeLocalStorage.setItem(
        `exam_last_q_${activeExam.code}_${student.studentId}`,
        pendingLastQ,
      );
    }
  }, [STORAGE_KEY, activeExam.code, student.class, student.fullName, student.studentId]);

  const scheduleLocalSave = useCallback(
    (qId: string, delayMs: number) => {
      pendingLastQRef.current = qId;
      hasPendingSaveAnnounceRef.current = true;
      if (localSaveTimerRef.current) {
        clearTimeout(localSaveTimerRef.current);
      }
      localSaveTimerRef.current = setTimeout(() => {
        localSaveTimerRef.current = null;
        flushLocalProgress();
        if (hasPendingSaveAnnounceRef.current) {
          hasPendingSaveAnnounceRef.current = false;
          const nowMs = Date.now();
          if (nowMs - lastSaveAnnounceAtRef.current >= 15000) {
            lastSaveAnnounceAtRef.current = nowMs;
            announce("Jawaban tersimpan.");
          }
        }
      }, delayMs);
    },
    [flushLocalProgress, announce],
  );

  const executeSubmit = useCallback(
    async (status: ResultStatus = "completed") => {
      if (isSubmittingRef.current) return;

      flushLocalProgress();
      setIsSubmitting(true);
      isSubmittingRef.current = true;

      // PADA MODE PR: Status tidak boleh force_closed (selalu completed jika selesai/ditutup)
      const currentIsPR = (activeExam.config.examMode || "").trim().toUpperCase() === "PR";
      const resolvedStatus = (currentIsPR && status === "force_closed") ? "completed" : status;

      try {
        if (resolvedStatus === "completed" || resolvedStatus === "force_closed") {
          const startTimeStr = answersRef.current["_startTime"];
          const hasStartedOrAnswered =
            answersRef.current["_examStarted"] === "1" ||
            hasQuestionAnswers(answersRef.current);
          if (startTimeStr && hasStartedOrAnswered) {
            const startTime = parseInt(startTimeStr, 10);
            if (!isNaN(startTime) && startTime > 0) {
              const durationInSeconds = Math.max(
                0,
                Math.floor((Date.now() - startTime) / 1000),
              );
              answersRef.current["_duration"] = durationInSeconds.toString();
            }
          }

          // Catat telemetri transfer kuota riil, perangkat/OS siswa, dan pelanggaran integritas
          try {
            const measuredBytes = measureClientBandwidthBytes();
            const device = detectClientDevice();
            const violations = countIntegrityViolations(logRef.current);
            const submissionHour = new Date().getHours();

            answersRef.current["_bandwidthBytes"] = measuredBytes.toString();
            answersRef.current["_os"] = device.os;
            answersRef.current["_device"] = device.deviceType;
            answersRef.current["_browser"] = device.browser;
            answersRef.current["_tabSwitches"] = violations.toString();
            answersRef.current["_submissionHour"] = submissionHour.toString();
          } catch (telemetryErr) {
            console.warn("Gagal merekam telemetri:", telemetryErr);
          }
        }

        const scorableCount = activeExam.questions.filter(
          (q) => q.questionType !== "INFO" && q.questionType !== "QUESTIONNAIRE",
        ).length;
        await onSubmit(
          answersRef.current,
          timeLeftRef.current,
          resolvedStatus,
          logRef.current,
          userLocation,
          { totalQuestions: scorableCount },
        );

        if (examRoomChannelRef.current) {
          examRoomChannelRef.current
            .send({
              type: "broadcast",
              event: "student_submitted",
              payload: { studentId: student.studentId, status: resolvedStatus },
            })
            .catch(() => {});
        }

        await storageService.waitForQueueSaved();

        if (
          resolvedStatus === "force_closed" &&
          !currentIsPR &&
          activeExam.config.detectBehavior &&
          activeExam.config.continueWithPermission
        ) {
          safeLocalStorage.setItem(`exam_lock_${activeExam.code}_${student.studentId}`, "1");
          await storageService.saveLocalProgress(STORAGE_KEY, {
            answers: answersRef.current,
            logs: logRef.current,
            status: "force_closed",
            resultId: studentResultIdRef.current,
            lastUpdated: Date.now(),
          });
        } else {
          await storageService.clearLocalProgress(STORAGE_KEY);
          clearExamMediaPlayCounts(activeExam.code, student.studentId);
        }

        safeLocalStorage.removeItem(`exam_last_q_${activeExam.code}_${student.studentId}`);

        await useTursoSessionStore.getState().clearExamKey(activeExam.code);

        setExamDialog((prev) => ({ ...prev, isOpen: false }));
      } catch (error) {
        console.error("Submit error:", error);
        hasTriggeredTeacherStopRef.current = false;
        setIsSubmitting(false);
        isSubmittingRef.current = false;
        setExamDialog({
          isOpen: true,
          variant: "error",
          title: "Gagal Mengirim Jawaban",
          message:
            "Terjadi kendala saat mengirim jawaban ke server. Jawaban Anda masih tersimpan aman di perangkat. Pastikan internet stabil lalu coba lagi.",
          confirmLabel: "Mengerti",
          closeOnBackdrop: true,
        });
      }
    },
    [activeExam, onSubmit, userLocation, STORAGE_KEY, student.studentId, flushLocalProgress],
  );

  const handleSubmit = useCallback(
    async (isAuto = false, status: ResultStatus = "completed") => {
      if (isSubmittingRef.current) return;

      if (!isAuto) {
        setHasAttemptedSubmit(true);
        const unansweredItems: { id: string; num: number }[] = [];
        let displayNum = 0;
        activeExam.questions.forEach((q) => {
          if (q.questionType === "INFO") return;
          displayNum++;
          if (!isAnswered(q, answersRef.current)) {
            unansweredItems.push({ id: q.id, num: displayNum });
          }
        });

        const unansweredCount = unansweredItems.length;
        const isOlympiadMode = Boolean(activeExam.config?.isOlympiadMode);

        setExamDialog({
          isOpen: true,
          variant: unansweredCount > 0 ? "warning" : "confirm",
          title:
            unansweredCount > 0
              ? `${unansweredCount} Soal Belum Dijawab`
              : "Kumpulkan Jawaban Ujian?",
          message:
            unansweredCount > 0
              ? isOlympiadMode
                ? `Masih ada ${unansweredCount} soal yang kosong (tanpa penalti poin). Yakin ingin mengumpulkan jawaban sekarang?`
                : `Masih ada ${unansweredCount} soal yang belum dijawab atau belum lengkap. Yakin ingin mengumpulkan sekarang?`
              : "Pastikan seluruh jawaban sudah sesuai sebelum dikumpulkan. Anda tidak dapat mengubah jawaban setelah ujian dikumpulkan.",
          unansweredItems: unansweredCount > 0 ? unansweredItems : undefined,
          confirmLabel: "Ya, Kumpulkan",
          cancelLabel: "Periksa Kembali",
          closeOnBackdrop: true,
        });
        return;
      }

      await executeSubmit(status);
    },
    [activeExam.questions, activeExam.config, executeSubmit, isAnswered],
  );

  const triggerTeacherForceStop = useCallback(
    (message: string, status: ResultStatus = "completed") => {
      if (
        hasTriggeredTeacherStopRef.current ||
        isSubmittingRef.current ||
        student.class === "PREVIEW"
      ) {
        return;
      }
      hasTriggeredTeacherStopRef.current = true;
      setExamDialog({
        isOpen: true,
        variant: "warning",
        title: "Ujian Dihentikan oleh Guru",
        message,
        confirmLabel: "Mengumpulkan Jawaban...",
        isLoading: true,
        closeOnBackdrop: false,
      });
      executeSubmit(status);
    },
    [executeSubmit, student.class],
  );

  const exitHeldSessionToHome = useCallback(() => {
    try {
      safeLocalStorage.removeItem("ujiancerdas_active_exam_session");
      safeSessionStorage.removeItem("is_exam_in_progress");
    } catch {
      // ignore
    }
    setExamDialog((prev) => ({ ...prev, isOpen: false, action: undefined }));
    onBack?.();
  }, [onBack]);

  const handleHoldEmptyExpiredSession = useCallback(
    ({ startTimeMs }: { deadlineMs: number; startTimeMs: number | null }) => {
      if (isSubmittingRef.current) return;
      const tz = activeExam.config.timezone || "WIB";
      const startDetail =
        startTimeMs && startTimeMs > 0
          ? ` (tercatat dimulai pada ${formatSessionStartTimeForDisplay(startTimeMs, tz)})`
          : "";
      setExamDialog({
        isOpen: true,
        variant: "warning",
        title: "Sesi Ujian Ditahan",
        message:
          `Waktu ujian untuk sesi ini${startDetail} terdeteksi sudah habis sebelum ada jawaban yang tersimpan.\n\n` +
          `Untuk mencegah nilai otomatis menjadi 0, sistem menahan pengumpulan jawaban. Periksa pengaturan tanggal dan jam di HP Anda, lalu hubungi guru atau pengawas untuk memeriksa sesi Anda.`,
        confirmLabel: "Kembali ke Beranda",
        closeOnBackdrop: false,
        action: "exit_to_home",
      });
    },
    [activeExam.config.timezone],
  );

  const closeExamDialog = useCallback(() => {
    if (examDialog.action === "exit_to_home") {
      exitHeldSessionToHome();
      return;
    }
    setExamDialog((prev) => (prev.isLoading ? prev : { ...prev, isOpen: false }));
  }, [examDialog.action, exitHeldSessionToHome]);

  const confirmExamDialog = useCallback(() => {
    if (examDialog.action === "exit_to_home") {
      exitHeldSessionToHome();
      return;
    }
    setExamDialog((prev) => ({
      ...prev,
      isOpen: false,
    }));
    executeSubmit("completed");
  }, [examDialog.action, executeSubmit, exitHeldSessionToHome]);

  const permissionGraceUntilRef = useRef(0);

  const {
    getTimeLeft,
    subscribeTimeLeft,
    activateKioskSession,
    reenterKioskFullscreen,
    kioskViolationOverlay,
    kioskStatusNotice,
    dismissKioskStatusNotice,
  } = useExamAntiCheat({
    student,
    exam: activeExam,
    initialData,
    storageKey: STORAGE_KEY,
    answersRef,
    logRef,
    timeLeftRef,
    onForceSubmit: handleSubmit,
    onTeacherForceStop: triggerTeacherForceStop,
    onHoldEmptyExpiredSession: handleHoldEmptyExpiredSession,
    onBeforeFlush: flushLocalProgress,
    isSubmitting,
    isIntroOpen: showConfigIntro,
    permissionGraceUntilRef,
  });

  const announced5MinRef = useRef(false);
  const announced1MinRef = useRef(false);
  const announced0SecRef = useRef(false);

  useEffect(() => {
    if (showConfigIntro) return;
    const unsubscribe = subscribeTimeLeft((seconds) => {
      if (seconds === Infinity) return;
      if (seconds <= 0 && !announced0SecRef.current) {
        announced0SecRef.current = true;
        announce("Waktu ujian habis. Jawaban sedang dikumpulkan.", "assertive");
      } else if (seconds > 0 && seconds <= 60 && !announced1MinRef.current) {
        announced1MinRef.current = true;
        announced5MinRef.current = true;
        announce("Perhatian, sisa waktu ujian tinggal 1 menit.", "assertive");
      } else if (seconds > 60 && seconds <= 300 && !announced5MinRef.current) {
        announced5MinRef.current = true;
        announce("Perhatian, sisa waktu ujian tinggal 5 menit.", "polite");
      }
    });
    return unsubscribe;
  }, [subscribeTimeLeft, showConfigIntro, announce]);

  const handleStartExam = useCallback(() => {
    const currentAnswers = answersRef.current;
    if (shouldRefreshStartTimeOnStart(currentAnswers)) {
      const serverNow = getServerNowMs();
      const nowStr = serverNow.toString();
      const updated: Record<string, string> = {
        ...currentAnswers,
        _startTime: nowStr,
        _examStarted: "1",
      };
      answersRef.current = updated;
      setAnswers(updated);
      if (student.class !== "PREVIEW") {
        storageService
          .saveLocalProgress(STORAGE_KEY, {
            answers: updated,
            logs: logRef.current,
            resultId: studentResultIdRef.current,
            studentName: student.fullName,
            lastUpdated: Date.now(),
          })
          .catch(() => {});
        if (typeof navigator === "undefined" || navigator.onLine !== false) {
          storageService
            .autoSaveStudentAnswers({
              resultId: studentResultIdRef.current,
              examCode: activeExam.code,
              studentId: student.studentId,
              studentName: student.fullName,
              className: student.class,
              schoolName: student.schoolName || "",
              answers: updated,
            })
            .then((res) => {
              if (res.lockedStatus && !isSubmittingRef.current) {
                handleSubmit(true, res.lockedStatus);
                return;
              }
              if (res.ok) {
                lastServerSyncAtRef.current = Date.now();
                if (typeof res.resultId === "number" && res.resultId > 0) {
                  studentResultIdRef.current = res.resultId;
                }
              }
            })
            .catch(() => {});
        }
      }
    } else if (currentAnswers["_examStarted"] !== "1") {
      const updated = { ...currentAnswers, _examStarted: "1" };
      answersRef.current = updated;
      setAnswers(updated);
    }
    setShowConfigIntro(false);
  }, [
    STORAGE_KEY,
    activeExam.code,
    handleSubmit,
    student.class,
    student.fullName,
    student.schoolName,
    student.studentId,
  ]);

  useEffect(() => {
    return () => {
      if (!isSubmittingRef.current) {
        flushLocalProgress();
      }
    };
  }, [flushLocalProgress]);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let resultChannel: ReturnType<typeof supabase.channel> | null = null;
    // HARD BLOCK: Ensure Realtime is ONLY enabled if disableRealtime is explicitly false.
    // This prevents students in "Normal Mode" from consuming Realtime Concurrent Peak Connections.
    const isRealtimeEnabled = exam.config.disableRealtime === false;

    if (isRealtimeEnabled) {
      const channelName = `exam-room-${exam.code}`;
      channel = supabase
        .channel(channelName, {
          config: { presence: { key: student.studentId } },
        })
        .on("broadcast", { event: "force_submit_exam" }, (payload) => {
          // If studentId is provided in payload, only submit if it matches current student
          if (
            payload.payload?.studentId &&
            payload.payload.studentId !== student.studentId
          )
            return;

          triggerTeacherForceStop(
            "Ujian telah dihentikan oleh Guru. Jawaban Anda sedang dikumpulkan otomatis.",
            "completed",
          );
        })
        .subscribe(async (status) => {
          if (status === "SUBSCRIBED") {
            await channel
              ?.track({
                studentId: student.studentId,
                onlineAt: new Date().toISOString(),
              })
              .catch(() => {});
          }
        });

      examRoomChannelRef.current = channel;

      if (student.resultId) {
        resultChannel = supabase
          .channel(`student-result-status-${student.resultId}`)
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "results",
              filter: `id=eq.${student.resultId}`,
            },
            (payload) => {
              const newStatus = payload.new.status as ResultStatus;
              if (
                (newStatus === "completed" || newStatus === "force_closed") &&
                !isSubmittingRef.current &&
                student.class !== "PREVIEW"
              ) {
                triggerTeacherForceStop(
                  "Ujian telah dihentikan oleh Guru. Jawaban Anda sedang dikumpulkan otomatis.",
                  newStatus,
                );
              }
            },
          )
          .subscribe();
      }
    }
    return () => {
      if (channel) supabase.removeChannel(channel);
      if (resultChannel) supabase.removeChannel(resultChannel);
    };
  }, [
    exam.code,
    exam.config.disableRealtime,
    student.studentId,
    student.class,
    student.resultId,
    triggerTeacherForceStop,
  ]);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    // HARD BLOCK: Ensure Realtime is ONLY enabled if disableRealtime is explicitly false.
    const isRealtimeEnabled = exam.config.disableRealtime === false;

    const applyVersionBundleUpdate = (newVersion?: number) => {
      if (typeof newVersion !== "number" || newVersion <= latestVersionRef.current) {
        return;
      }
      latestVersionRef.current = newVersion;
      examService
        .fetchLatestQuestionsBundleForStudent(exam.code, newVersion)
        .then((questions) => {
          if (questions && Array.isArray(questions)) {
            setActiveExam((current) => {
              const qMap = new Map(questions.map((q: Question) => [q.id, q]));
              const updated = current.questions.map((q) => (qMap.get(q.id) as Question) || q);
              storageService.saveLocalProgress(`edge_bundle_${exam.code}`, {
                version: newVersion,
                questions: updated,
                savedAt: Date.now(),
              }).catch(() => {});
              return {
                ...current,
                questions: updated,
                version: newVersion,
                config: { ...current.config, version: newVersion },
              };
            });
          }
        })
        .catch(() => {});
    };

    if (isRealtimeEnabled) {
      channel = supabase
        .channel(`exam-config-${exam.code}`)
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "exams",
            filter: `code=eq.${exam.code}`,
          },
          (payload) => {
            const newConfig = payload.new.config;
            if (newConfig) {
              const nextConfigJson = JSON.stringify(newConfig);
              if (nextConfigJson !== lastConfigJsonRef.current) {
                lastConfigJsonRef.current = nextConfigJson;
                setActiveExam((prev) => ({ ...prev, config: newConfig }));
              }
            }
            const newVersion = typeof newConfig?.version === "number"
              ? newConfig.version
              : (typeof payload.new.version === "number" ? payload.new.version : undefined);
            applyVersionBundleUpdate(newVersion);
          },
        )
        .subscribe();
    }

    let pollTimeout: NodeJS.Timeout;
    let isPolling = true;
    let pollCycleCount = 0;

    const pollData = async () => {
      if (!isPolling) return;
      pollCycleCount++;
      if (
        student.class !== "PREVIEW" &&
        typeof navigator !== "undefined" &&
        navigator.onLine !== false
      ) {
        try {
          // Check live exam status & config via Turso Read-Only first (fallback Vercel Edge / Supabase)
          const liveExamMeta = await storageService.checkLiveExamStatusForStudent(exam.code);
          if (liveExamMeta) {
            if (liveExamMeta.status === "closed" && !isSubmittingRef.current) {
              const currentIsPR = (activeExam.config.examMode || "").trim().toUpperCase() === "PR";
              triggerTeacherForceStop(
                "Ujian telah ditutup oleh Guru. Jawaban Anda sedang dikumpulkan otomatis.",
                currentIsPR ? "completed" : "force_closed",
              );
              return;
            }
            if (liveExamMeta.config) {
              const nextConfigJson = JSON.stringify(liveExamMeta.config);
              if (nextConfigJson !== lastConfigJsonRef.current) {
                lastConfigJsonRef.current = nextConfigJson;
                setActiveExam((prev) => ({ ...prev, config: liveExamMeta.config as Exam["config"] }));
              }
              const nextVersion = typeof liveExamMeta.config.version === "number"
                ? liveExamMeta.config.version
                : undefined;
              applyVersionBundleUpdate(nextVersion);
            }
          }

          // Lightweight status-only check on student result row every 3rd poll (~3m) to minimize Supabase egress
          // (autoSaveStudentAnswers also checks lockedStatus every 60s when dirty)
          if (student.resultId && pollCycleCount % 3 === 0) {
            const { data: resultData } = await supabase
              .from("results")
              .select("status")
              .eq("id", student.resultId)
              .maybeSingle();
            const currentIsPR = (activeExam.config.examMode || "").trim().toUpperCase() === "PR";
            const shouldStop = resultData && (
              resultData.status === "completed" ||
              (!currentIsPR && resultData.status === "force_closed")
            );
            if (shouldStop && !isSubmittingRef.current) {
              triggerTeacherForceStop(
                "Ujian telah dihentikan oleh Guru. Jawaban Anda sedang dikumpulkan otomatis.",
                resultData.status,
              );
              return;
            }
          }
        } catch {
          /* ignore */
        }
      }

      // Calculate next interval based on time left + jitter to avoid thundering herd
      const jitterMs = Math.floor(Math.random() * 8000);
      let nextInterval = 60000 + jitterMs; // ~1 minute default
      if (timeLeftRef.current !== undefined && timeLeftRef.current <= 300) {
        nextInterval = 15000 + Math.floor(Math.random() * 4000); // ~15 seconds near finish
      }

      if (isPolling) {
        pollTimeout = setTimeout(pollData, nextInterval);
      }
    };

    // Start polling with jitter
    pollTimeout = setTimeout(pollData, 60000 + Math.floor(Math.random() * 8000));

    return () => {
      isPolling = false;
      if (channel) supabase.removeChannel(channel);
      clearTimeout(pollTimeout);
    };
  }, [
    exam.code,
    exam.config.disableRealtime,
    student.resultId,
    student.class,
    triggerTeacherForceStop,
    activeExam.config.examMode,
  ]);

  const isLoadedRef = useRef(false);
  const prevStorageKeyRef = useRef(STORAGE_KEY);
  const loadPromiseRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    if (prevStorageKeyRef.current !== STORAGE_KEY) {
      const oldKey = prevStorageKeyRef.current;
      const newKey = STORAGE_KEY;
      prevStorageKeyRef.current = STORAGE_KEY;

      const copyData = async () => {
        if (loadPromiseRef.current) {
          await loadPromiseRef.current;
        }
        storageService.saveLocalProgress(newKey, {
          answers: answersRef.current,
          logs: logRef.current,
          resultId: studentResultIdRef.current,
          studentName: student.fullName,
          lastUpdated: Date.now(),
        });
        storageService.clearLocalProgress(oldKey);
      };
      copyData();
    }
  }, [STORAGE_KEY, student.fullName]);

  useEffect(() => {
    const loadState = async () => {
      if (isLoadedRef.current) return;
      isLoadedRef.current = true;

      loadPromiseRef.current = (async () => {
        try {
          try {
            safeLocalStorage.setItem(CACHED_EXAM_KEY, JSON.stringify(exam));
          } catch {
            /* ignore */
          }
          const getOrCreateDeviceId = () => {
            let devId = safeLocalStorage.getItem("deviceId");
            if (!devId) {
              devId = `${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 10)}`;
              safeLocalStorage.setItem("deviceId", devId);
            }
            return devId;
          };

          const rawLocalData = (await storageService.getLocalProgress(
            STORAGE_KEY,
          )) as {
            answers?: Record<string, string>;
            logs?: string[];
            resultId?: number;
            studentName?: string;
            status?: string;
          } | null;

          const isLocalCompatible = isLocalProgressCompatibleWithSession(
            rawLocalData,
            initialData?.id,
            student.fullName,
          );
          if (rawLocalData && !isLocalCompatible) {
            storageService.clearLocalProgress(STORAGE_KEY).catch(() => {});
          }
          const localData = isLocalCompatible ? rawLocalData : null;

          if (localData) {
            if (typeof localData.resultId === "number" && localData.resultId > 0 && !studentResultIdRef.current) {
              studentResultIdRef.current = localData.resultId;
            }
            const loadedAnswers = { ...(localData.answers || {}) };
            // Fix sorting for old data
            Object.keys(loadedAnswers).forEach((qId) => {
              const q = activeExam.questions.find((q) => q.id === qId);
              if (q) {
                if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
                  try {
                    const parsed = JSON.parse(loadedAnswers[qId]);
                    if (Array.isArray(parsed)) {
                      parsed.sort(
                        (a, b) =>
                          (q.options || []).indexOf(a) -
                          (q.options || []).indexOf(b),
                      );
                      loadedAnswers[qId] = JSON.stringify(parsed);
                    }
                  } catch {
                    /* ignore */
                  }
                } else if (
                  q.questionType === "TRUE_FALSE" ||
                  q.questionType === "MATCHING"
                ) {
                  try {
                    const parsed = JSON.parse(loadedAnswers[qId]);
                    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                      loadedAnswers[qId] = JSON.stringify(
                        sortSubItemAnswerObject(parsed as Record<string, unknown>),
                      );
                    }
                  } catch {
                    /* ignore */
                  }
                }
              }
            });
            const deviceId = getOrCreateDeviceId();
            if (!loadedAnswers["_startTime"] && hasQuestionAnswers(loadedAnswers)) {
              loadedAnswers["_startTime"] = Date.now().toString();
              loadedAnswers["_examStarted"] = "1";
            }
            if (
              !loadedAnswers["_deviceId"] ||
              (initialData?.status === "in_progress" &&
                (!initialData.answers?._deviceId || initialData.answers._deviceId === deviceId))
            ) {
              loadedAnswers["_deviceId"] = deviceId;
            }
            if (initialData?.status === "in_progress" && localData.status === "force_closed") {
              storageService
                .saveLocalProgress(STORAGE_KEY, {
                  answers: loadedAnswers,
                  logs: localData.logs,
                  resultId: localData.resultId || studentResultIdRef.current,
                  studentName: student.fullName,
                  status: "in_progress",
                  lastUpdated: Date.now(),
                })
                .catch(() => {});
            }
            if (
              activeExam.config.useBankSoal &&
              !loadedAnswers["_qOrder"] &&
              activeExam.questions.length > 0
            ) {
              loadedAnswers["_qOrder"] = serializeQuestionOrder(
                activeExam.questions.map((q) => q.id),
              );
            }
            setAnswers(loadedAnswers);
            answersRef.current = loadedAnswers;
            if (
              student.class !== "PREVIEW" &&
              !student.studentId.includes("PREVIEW") &&
              hasQuestionAnswers(loadedAnswers)
            ) {
              setShowConfigIntro(false);
            }
            if (localData.logs) logRef.current = localData.logs;
            const serverSig = initialData?.id
              ? getQuestionAnswersSignature(initialData.answers)
              : "{}";
            const localSig = getQuestionAnswersSignature(loadedAnswers);
            lastSyncedSignatureRef.current = serverSig;
            if (localSig !== serverSig) {
              dirtyVersionRef.current = 1;
              lastSyncedDirtyVersionRef.current = 0;
            } else {
              dirtyVersionRef.current = 0;
              lastSyncedDirtyVersionRef.current = 0;
            }
            return;
          }
          if (initialData?.answers) {
            const loadedAnswers = { ...initialData.answers };
            // Fix sorting for old data
            Object.keys(loadedAnswers).forEach((qId) => {
              const q = activeExam.questions.find((q) => q.id === qId);
              if (q) {
                if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
                  try {
                    const parsed = JSON.parse(loadedAnswers[qId]);
                    if (Array.isArray(parsed)) {
                      parsed.sort(
                        (a, b) =>
                          (q.options || []).indexOf(a) -
                          (q.options || []).indexOf(b),
                      );
                      loadedAnswers[qId] = JSON.stringify(parsed);
                    }
                  } catch {
                    /* ignore */
                  }
                } else if (
                  q.questionType === "TRUE_FALSE" ||
                  q.questionType === "MATCHING"
                ) {
                  try {
                    const parsed = JSON.parse(loadedAnswers[qId]);
                    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                      loadedAnswers[qId] = JSON.stringify(
                        sortSubItemAnswerObject(parsed as Record<string, unknown>),
                      );
                    }
                  } catch {
                    /* ignore */
                  }
                }
              }
            });
            const deviceId = getOrCreateDeviceId();
            if (!loadedAnswers["_startTime"] && hasQuestionAnswers(loadedAnswers)) {
              loadedAnswers["_startTime"] = Date.now().toString();
              loadedAnswers["_examStarted"] = "1";
            }
            if (!loadedAnswers["_deviceId"]) {
              loadedAnswers["_deviceId"] = deviceId;
            }
            if (
              activeExam.config.useBankSoal &&
              !loadedAnswers["_qOrder"] &&
              activeExam.questions.length > 0
            ) {
              loadedAnswers["_qOrder"] = serializeQuestionOrder(
                activeExam.questions.map((q) => q.id),
              );
            }
            setAnswers(loadedAnswers);
            answersRef.current = loadedAnswers;
            lastSyncedSignatureRef.current = getQuestionAnswersSignature(loadedAnswers);
            dirtyVersionRef.current = 0;
            lastSyncedDirtyVersionRef.current = 0;
          } else {
            const deviceId = getOrCreateDeviceId();
            const loadedAnswers: Record<string, string> = {
              _enteredAt: Date.now().toString(),
              _examStarted: "0",
              _deviceId: deviceId,
              ...(activeExam.config.useBankSoal && activeExam.questions.length > 0
                ? {
                    _qOrder: serializeQuestionOrder(
                      activeExam.questions.map((q) => q.id),
                    ),
                  }
                : {}),
            };
            setAnswers(loadedAnswers);
            answersRef.current = loadedAnswers;
            lastSyncedSignatureRef.current = "{}";
            dirtyVersionRef.current = 0;
            lastSyncedDirtyVersionRef.current = 0;
          }
        } finally {
          isStateLoadedRef.current = true;
        }
      })();
      await loadPromiseRef.current;
    };
    loadState();
  }, [STORAGE_KEY, CACHED_EXAM_KEY, initialData, exam, activeExam.config.useBankSoal, activeExam.questions, student.class, student.fullName, student.studentId]);

  useEffect(() => {
    isSubmittingRef.current = isSubmitting;
  }, [isSubmitting]);

  // Adaptive Dirty-Checked Server Auto-Save:
  // - Normal phase: min 60s wait since session start / last server sync AND only sends if question answers changed
  // - Critical phase (remaining time <= 5% of total exam duration): reduces wait to 20s with identical dirty-check rules
  useEffect(() => {
    if (student.class === "PREVIEW") return;

    const baseCooldownMs = Math.max(
      60000,
      (Number(activeExam.config.autoSaveInterval) || 60) * 1000,
    );

    const runAutoSave = async () => {
      if (!isStateLoadedRef.current || isSubmittingRef.current || isAutoSavingRef.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;

      const currentDirtyVersion = dirtyVersionRef.current;
      // Strict O(1) dirty check: no change since last sync -> zero CPU/network work
      if (currentDirtyVersion === lastSyncedDirtyVersionRef.current) {
        return;
      }

      const currentAnswers = answersRef.current;
      const mode = (activeExam.config.examMode || "UJIAN").trim().toUpperCase();
      const currentIsPR = mode === "PR";
      const timeLimitMin = Number(activeExam.config.timeLimit) || 0;
      const totalDurationSec = !currentIsPR && timeLimitMin > 0 ? timeLimitMin * 60 : 0;
      const currentLeft = timeLeftRef.current;
      const isLastFivePercent =
        totalDurationSec > 0 &&
        typeof currentLeft === "number" &&
        currentLeft > 0 &&
        currentLeft !== Infinity &&
        currentLeft <= Math.ceil(totalDurationSec * 0.05);

      const cooldownMs = isLastFivePercent ? 20000 : baseCooldownMs;

      // Strict minimum cooldown wait (60s normal / 20s last 5%) before sending changes
      if (
        lastServerSyncAtRef.current > 0 &&
        Date.now() - lastServerSyncAtRef.current < cooldownMs
      ) {
        return;
      }

      // Exponential backoff after failed attempts so server is never hammered every 2s
      if (Date.now() < nextAutoSaveRetryAtRef.current) {
        return;
      }

      const scheduleAutoSaveBackoff = () => {
        autoSaveFailureCountRef.current = Math.min(autoSaveFailureCountRef.current + 1, 6);
        const backoffMs = Math.min(
          cooldownMs,
          5000 * Math.pow(2, autoSaveFailureCountRef.current - 1),
        );
        nextAutoSaveRetryAtRef.current = Date.now() + backoffMs;
      };

      isAutoSavingRef.current = true;
      const syncAttemptVersion = currentDirtyVersion;
      const payloadSnapshot = { ...currentAnswers };
      try {
        const res = await storageService.autoSaveStudentAnswers({
          resultId: studentResultIdRef.current,
          examCode: activeExam.code,
          studentId: student.studentId,
          studentName: student.fullName,
          className: student.class,
          schoolName: student.schoolName || "",
          answers: payloadSnapshot,
        });

        if (res.lockedStatus && !isSubmittingRef.current) {
          handleSubmit(true, res.lockedStatus);
          return;
        }

        if (res.ok) {
          autoSaveFailureCountRef.current = 0;
          nextAutoSaveRetryAtRef.current = 0;
          lastSyncedDirtyVersionRef.current = syncAttemptVersion;
          lastSyncedSignatureRef.current = getQuestionAnswersSignature(payloadSnapshot);
          lastServerSyncAtRef.current = Date.now();
          if (Date.now() - lastSaveAnnounceAtRef.current >= 15000) {
            lastSaveAnnounceAtRef.current = Date.now();
            announce("Jawaban tersimpan ke server.");
          }
          if (typeof res.resultId === "number" && res.resultId > 0) {
            studentResultIdRef.current = res.resultId;
            storageService.saveLocalProgress(STORAGE_KEY, {
              answers: answersRef.current,
              logs: logRef.current,
              resultId: res.resultId,
              studentName: student.fullName,
              lastUpdated: Date.now(),
            }).catch(() => {});
            try {
              const rawSession = safeLocalStorage.getItem("ujiancerdas_active_exam_session");
              if (rawSession) {
                const parsed = JSON.parse(rawSession);
                if (parsed?.student) {
                  parsed.student.resultId = res.resultId;
                  safeLocalStorage.setItem("ujiancerdas_active_exam_session", JSON.stringify(parsed));
                }
              }
            } catch {
              // ignore
            }
          }
        } else {
          scheduleAutoSaveBackoff();
        }
      } catch {
        scheduleAutoSaveBackoff();
      } finally {
        isAutoSavingRef.current = false;
      }
    };

    const timer = setInterval(runAutoSave, 2000);
    return () => clearInterval(timer);
  }, [
    STORAGE_KEY,
    activeExam.code,
    activeExam.config.autoSaveInterval,
    activeExam.config.examMode,
    activeExam.config.timeLimit,
    announce,
    handleSubmit,
    student.class,
    student.fullName,
    student.schoolName,
    student.studentId,
  ]);

  useEffect(() => {
    if (
      activeExam.config.trackLocation &&
      !isPR &&
      student.class !== "PREVIEW" &&
      "geolocation" in navigator
    ) {
      permissionGraceUntilRef.current = Date.now() + 12000;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          permissionGraceUntilRef.current = 0;
          setUserLocation(`${pos.coords.latitude}, ${pos.coords.longitude}`);
        },
        () => {
          permissionGraceUntilRef.current = 0;
        },
        { timeout: 10000, maximumAge: 60000 },
      );
    }
  }, [
    activeExam.config.trackLocation,
    isPR,
    student.class,
  ]);

  const broadcastProgress = useCallback(() => {
    // HARD BLOCK: If realtime is disabled, we don't even attempt to call the service.
    if (activeExam.config.disableRealtime !== false) return;

    const totalQ = activeExam.questions.filter(
      (q) => q.questionType !== "INFO",
    ).length;
    const answeredQ = activeExam.questions.filter(
      (q) => q.questionType !== "INFO" && isAnswered(q, answersRef.current),
    ).length;
    storageService
      .sendProgressUpdate(
        activeExam.code,
        student.studentId,
        answeredQ,
        totalQ,
        examRoomChannelRef.current,
      )
      .catch(() => {});
  }, [activeExam, student.studentId, isAnswered]);

  const questionSaveDelayMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of activeExam.questions) {
      const isTextTyping =
        q.questionType === "ESSAY" ||
        q.questionType === "FILL_IN_THE_BLANK" ||
        (q.questionType === "QUESTIONNAIRE" && q.questionnaireFormat === "text");
      map.set(q.id, isTextTyping ? 450 : 120);
    }
    return map;
  }, [activeExam.questions]);

  const handleAnswerChange = useCallback(
    (qId: string, val: string) => {
      const next = { ...answersRef.current, [qId]: val };
      answersRef.current = next;
      dirtyVersionRef.current += 1;
      setAnswers(next);

      if (student.class !== "PREVIEW") {
        const delayMs = questionSaveDelayMap.get(qId) ?? 200;
        scheduleLocalSave(qId, delayMs);
      }

      if (student.class !== "PREVIEW" && activeExam.config.disableRealtime === false) {
        const now = Date.now();
        if (now - lastBroadcastTimeRef.current > 2000) {
          broadcastProgress();
          lastBroadcastTimeRef.current = now;
        }
      }
    },
    [
      questionSaveDelayMap,
      scheduleLocalSave,
      activeExam.config.disableRealtime,
      broadcastProgress,
      student.class,
    ],
  );

  const scrollToQuestion = useCallback((id: string) => {
    setIsNavOpen(false);
    safeLocalStorage.setItem(`exam_last_q_${activeExam.code}_${student.studentId}`, id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      const focusTarget =
        (el.querySelector("[data-question-focus='true']") as HTMLElement | null) || el;
      setTimeout(() => {
        try {
          focusTarget.focus({ preventScroll: true });
        } catch {
          // ignore
        }
      }, 90);
    }
    let displayNum = 0;
    let targetIsInfo = false;
    for (const q of activeExam.questions) {
      if (q.questionType !== "INFO") {
        displayNum += 1;
      }
      if (q.id === id) {
        targetIsInfo = q.questionType === "INFO";
        break;
      }
    }
    announce(
      targetIsInfo
        ? "Berpindah ke bagian informasi soal."
        : `Berpindah ke soal nomor ${displayNum}.`,
    );
  }, [activeExam.code, activeExam.questions, student.studentId, announce]);

  const formatTime = useCallback((s: number) => {
    if (s === Infinity) return "Tanpa Batas Waktu";
    const h = Math.floor(s / 3600),
      m = Math.floor((s % 3600) / 60),
      sec = s % 60;
    return h > 0
      ? `${h}:${m.toString().padStart(2, "0")}:${sec.toString().padStart(2, "0")}`
      : `${m}:${sec.toString().padStart(2, "0")}`;
  }, []);

  const totalQuestions = useMemo(
    () => activeExam.questions.filter((q) => q.questionType !== "INFO").length,
    [activeExam.questions],
  );

  const answeredMap = useMemo(() => {
    const nextMap: Record<string, boolean> = {};
    for (const q of activeExam.questions) {
      if (q.questionType === "INFO") continue;
      const raw = answers[q.id] || "";
      nextMap[q.id] = isQuestionValueAnswered(q, raw);
    }
    return nextMap;
  }, [activeExam.questions, answers]);

  const answeredCount = useMemo(() => {
    let count = 0;
    for (const key in answeredMap) {
      if (answeredMap[key]) count += 1;
    }
    return count;
  }, [answeredMap]);

  const progress =
    totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;

  const optimizeHtmlCacheRef = useRef<Map<string, string>>(new Map());
  const optimizeHtml = useCallback((html: string) => {
    if (!html) return "";
    const cached = optimizeHtmlCacheRef.current.get(html);
    if (cached !== undefined) return cached;

    let cleaned = sanitizeHtml(html);
    cleaned = cleaned.replace(
      /(?:<p[^>]*>)?\s*\\?\[\s*(?:ai_svg|STIMULUS)(?::\s*[^\]]*)?\s*\\?\]\s*(?:<\/p>)?/gi,
      "",
    );
    // Remove leading and trailing empty paragraphs, whitespace, or linebreaks
    cleaned = cleaned.replace(
      /^(?:<p[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>\s*|<br\s*\/?>\s*)+/gi,
      "",
    );
    cleaned = cleaned.replace(
      /(?:<p[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>\s*|<br\s*\/?>\s*)+$/gi,
      "",
    );
    const imgClass =
      "rounded-lg shadow-sm bg-white border border-slate-200 dark:border-slate-600 max-w-full max-h-[50vh] object-contain h-auto";
    cleaned = cleaned.replace(/<img\b([^>]*)>/gi, (_full, attrs: string) => {
      let nextAttrs = attrs;
      if (!/\bloading\s*=/i.test(nextAttrs)) {
        nextAttrs = ` loading="lazy"${nextAttrs}`;
      }
      if (/\bclass\s*=\s*(["'])(.*?)\1/i.test(nextAttrs)) {
        nextAttrs = nextAttrs.replace(
          /\bclass\s*=\s*(["'])(.*?)\1/i,
          (_m, quote: string, existing: string) =>
            `class=${quote}${existing.trim() ? `${existing.trim()} ` : ""}${imgClass}${quote}`,
        );
      } else {
        nextAttrs = ` class="${imgClass}"${nextAttrs}`;
      }
      return `<img${nextAttrs}>`;
    });
    cleaned = cleaned.replace(
      /<video(?![^>]*\bpreload=)/gi,
      '<video preload="metadata"',
    );
    cleaned = cleaned.replace(
      /<video(?![^>]*\bplaysinline\b)/gi,
      '<video playsinline webkit-playsinline',
    );
    cleaned = enrichAccessibleMathHtml(cleaned);
    if (optimizeHtmlCacheRef.current.size >= 600) {
      const oldestKey = optimizeHtmlCacheRef.current.keys().next().value;
      if (oldestKey !== undefined) optimizeHtmlCacheRef.current.delete(oldestKey);
    }
    optimizeHtmlCacheRef.current.set(html, cleaned);
    return cleaned;
  }, []);

  const canUseOvertimeGrace = useMemo(() => {
    const mode = (activeExam.config.examMode || "UJIAN").trim().toUpperCase();
    return (
      mode !== "PR" &&
      student.class !== "PREVIEW" &&
      isOvertimeAllowedForExam(activeExam.config)
    );
  }, [activeExam.config, student.class]);

  // Activate Grace Period info banner ONLY when teacher enabled "Izinkan Kerja Lewat Waktu"
  // AND current time has passed either the daily session end time or global exam end time
  useEffect(() => {
    if (!canUseOvertimeGrace) {
      return;
    }

    const checkOvertimeGrace = () => {
      if (isSubmittingRef.current) return;
      const startTimeStr = answersRef.current["_startTime"];
      const parsedStart = startTimeStr ? parseInt(startTimeStr, 10) : NaN;
      const serverNowMs = getServerNowMs();
      const actualStartTimeMs =
        (!isNaN(parsedStart) && parsedStart > 0 ? parsedStart : null) ||
        initialData?.timestamp ||
        serverNowMs;

      const { isGraceActive, boundaryEndTimeLabel } = getOvertimeGraceStatus(
        activeExam.config,
        student.class,
        actualStartTimeMs,
        serverNowMs,
        student.schoolName,
      );

      if (
        isGraceActive &&
        timeLeftRef.current > 0 &&
        timeLeftRef.current !== Infinity
      ) {
        setIsSessionGracePeriodActive(true);
        setSessionEndTime(boundaryEndTimeLabel);
      } else {
        setIsSessionGracePeriodActive(false);
      }
    };

    checkOvertimeGrace();
    const interval = setInterval(checkOvertimeGrace, 3000);
    return () => clearInterval(interval);
  }, [canUseOvertimeGrace, activeExam.config, student.class, student.schoolName, initialData?.timestamp]);

  return {
    formatTime,
    totalQuestions,
    answeredCount,
    progress,
    optimizeHtml,
    answers,
    isSubmitting,
    userLocation,
    isNavOpen,
    setIsNavOpen,
    hasAttemptedSubmit,
    showConfigIntro,
    setShowConfigIntro,
    handleStartExam,
    activeExam,
    matchingOptionsMap,
    isMonitoring,
    monitoringLabel,
    isAnswered,
    answeredMap,
    handleSubmit,
    getTimeLeft,
    subscribeTimeLeft,
    flushLocalProgress,
    handleAnswerChange,
    scrollToQuestion,
    answersRef,
    isSessionGracePeriodActive: canUseOvertimeGrace && isSessionGracePeriodActive,
    sessionEndTime: canUseOvertimeGrace ? sessionEndTime : "",
    examDialog,
    closeExamDialog,
    confirmExamDialog,
    activateKioskSession,
    reenterKioskFullscreen,
    kioskViolationOverlay,
    kioskStatusNotice,
    dismissKioskStatusNotice,
    liveAnnouncement,
    announce,
  };
};
