import React, { useMemo, useState, useEffect, useCallback, useRef } from "react";
import type { Result, Exam, Question } from "../types";
import {
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  SunIcon,
  MoonIcon,
  ArrowPathIcon,
  SparklesIcon,
  ExclamationTriangleIcon,
} from "./Icons";
import { Download, ShieldCheck, Clock } from "lucide-react";
import { storageService } from "../services/storage";
import type { SubmissionSyncState } from "../services/offline";
import { formatCountdownIndonesia } from "../utils/syncQueueUtils";
import {
  analyzeStudentPerformance,
  analyzeQuestionTypePerformance,
  calculateExamScore,
} from "./teacher/examUtils";
import { QRCodeCanvas } from "qrcode.react";
import { UnlockScreen } from "./student/result/UnlockScreen";
import { CompletedClosedScreen } from "./student/result/CompletedClosedScreen";
import { AnalysisCards } from "./student/result/AnalysisCards";
import { ReviewSection } from "./student/result/ReviewSection";
import { StudentFeedbackModal } from "./student/result/StudentFeedbackModal";
import { StudentDialogModal } from "./student/StudentDialogModal";
import { checkAnswerStatus } from "./teacher/archive/archiveUtils";
import { QuestionResultDetailPopover } from "./QuestionResultDetailPopover";
import { examService } from "../services/exam";
import { getGlobalExamEndTimestamp } from "../utils/scheduleUtils";
import { saveBlobCrossPlatform } from "../utils/platformUtils";
import {
  clearLocalStudentLockArtifacts,
  requiresUnlockCode,
  canResumeAfterServerUnlockCheck,
} from "../utils/studentLockState";
import { safeLocalStorage } from "../utils/legacyPolyfills";

interface StudentResultPageProps {
  result: Result;
  exam: Exam;
  onFinish: () => void;
  onResume?: () => void;
  onResultUpdated?: (updated: Result) => void;
  isDarkMode?: boolean;
  toggleTheme?: () => void;
}

export const StudentResultPage: React.FC<StudentResultPageProps> = ({
  result,
  exam,
  onFinish,
  onResume,
  onResultUpdated,
  isDarkMode,
  toggleTheme,
}) => {
  const [examOverride, setExamOverride] = useState<{ base: Exam; next: Exam } | null>(null);
  const [resultOverride, setResultOverride] = useState<{ base: Result; next: Result } | null>(null);
  const currentExam = examOverride && examOverride.base === exam ? examOverride.next : exam;
  const currentResult = resultOverride && resultOverride.base === result ? resultOverride.next : result;
  const config = currentExam.config;
  const [expandedReview, setExpandedReview] = useState(false);
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [certErrorMsg, setCertErrorMsg] = useState<string | null>(null);
  const [solutionsPatch, setSolutionsPatch] = useState<{
    key: string;
    map: Record<string, Partial<Question>>;
  } | null>(null);

  const [hasQueuedPending, setHasQueuedPending] = useState<boolean>(() =>
    result.isSynced === false || storageService.hasPendingSubmission(exam.code, result.student.studentId),
  );
  const [syncState, setSyncState] = useState<SubmissionSyncState>(() =>
    storageService.getSubmissionSyncState(exam.code, result.student.studentId),
  );
  const [isCheckingSync, setIsCheckingSync] = useState(false);
  const [syncCheckNotice, setSyncCheckNotice] = useState<{
    type: "info" | "success" | "warning";
    text: string;
  } | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const wasQueuedPendingRef = useRef<boolean>(hasQueuedPending);
  const autoFetchLockRef = useRef<boolean>(false);

  const fetchVerifiedServerResult = useCallback(async () => {
    if (autoFetchLockRef.current) return;
    autoFetchLockRef.current = true;
    try {
      const { result: latest } = await storageService.getStudentResultStatus(
        currentExam.code,
        currentResult.student.studentId,
      );
      const stillPending = storageService.hasPendingSubmission(
        currentExam.code,
        currentResult.student.studentId,
      );
      if (latest && (latest.status === "completed" || latest.status === "force_closed") && !stillPending) {
        try {
          const refreshedExam = await examService.getExamForStudent(
            currentExam.code,
            currentResult.student.studentId,
            false,
            latest.answers?._qOrder,
          );
          if (refreshedExam) setExamOverride({ base: exam, next: refreshedExam });
        } catch {
          /* ignore */
        }
        const verifiedResult: Result = { ...latest, isSynced: true };
        setResultOverride({ base: result, next: verifiedResult });
        setHasQueuedPending(false);
        onResultUpdated?.(verifiedResult);
        setSyncCheckNotice({
          type: "success",
          text: "Nilai Anda telah selesai dihitung dan terverifikasi oleh server.",
        });
      }
    } catch {
      /* ignore transient background status check */
    } finally {
      autoFetchLockRef.current = false;
    }
  }, [currentExam.code, currentResult.student.studentId, exam, result, onResultUpdated]);

  useEffect(() => {
    const syncFromQueue = () => {
      const nextState = storageService.getSubmissionSyncState(
        currentExam.code,
        currentResult.student.studentId,
      );
      setSyncState(nextState);
      const queueHasPending = storageService.hasPendingSubmission(
        currentExam.code,
        currentResult.student.studentId,
      );
      const prevWasQueued = wasQueuedPendingRef.current;
      wasQueuedPendingRef.current = queueHasPending;

      if (prevWasQueued && !queueHasPending && nextState.status === "synced") {
        // Antrean background baru saja berhasil terkirim -> ambil nilai resmi dari server otomatis!
        fetchVerifiedServerResult();
      }
      setHasQueuedPending(
        (currentResult.isSynced === false && nextState.status !== "synced") || queueHasPending,
      );
    };

    syncFromQueue();
    return storageService.subscribeQueueChange(syncFromQueue);
  }, [currentExam.code, currentResult.student.studentId, currentResult.isSynced, fetchVerifiedServerResult]);

  const solutionsKey = `${currentExam.code}::${currentResult.student.studentId}`;

  const shouldFetchSolutions = Boolean(
    config.showCorrectAnswer || config.showSolutionSteps,
  );
  const proofDeviceId = currentResult.device_id || currentResult.answers?._deviceId || "";
  const proofResultId = currentResult.id ?? currentResult.student.resultId;

  // Fetch authorized solution package if teacher permitted review & server grading completed
  useEffect(() => {
    if (
      !shouldFetchSolutions ||
      hasQueuedPending ||
      currentResult.status !== "completed"
    ) {
      return;
    }

    let cancelled = false;
    const localDeviceId = safeLocalStorage.getItem("deviceId") || "";
    const proof = {
      deviceId: proofDeviceId || localDeviceId || undefined,
      resultId: proofResultId,
    };
    examService
      .getExamSolutions(currentExam.code, currentResult.student.studentId, undefined, proof)
      .then((solutionsMap) => {
        if (!cancelled && solutionsMap) {
          setSolutionsPatch({ key: solutionsKey, map: solutionsMap });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    currentExam.code,
    currentResult.student.studentId,
    currentResult.status,
    proofDeviceId,
    proofResultId,
    hasQueuedPending,
    shouldFetchSolutions,
    solutionsKey,
  ]);

  const enrichedQuestions = useMemo(() => {
    const solutionsMap =
      solutionsPatch && solutionsPatch.key === solutionsKey ? solutionsPatch.map : null;
    if (!solutionsMap) return currentExam.questions;
    return currentExam.questions.map((q) => {
      const sol = solutionsMap[q.id];
      if (!sol) return q;

      const origTfRows = Array.isArray(q.trueFalseRows) ? q.trueFalseRows : [];
      const mergedTrueFalseRows: Question["trueFalseRows"] = Array.isArray(sol.trueFalseRows)
        ? sol.trueFalseRows.map((solRow: Record<string, any>, idx: number) => {
            const origRow = origTfRows[idx];
            return {
              ...(origRow || {}),
              ...solRow,
              text: String(solRow?.text ?? origRow?.text ?? ""),
              answer: Boolean(solRow?.answer ?? origRow?.answer ?? false),
            };
          })
        : q.trueFalseRows;

      const origPairs = Array.isArray(q.matchingPairs) ? q.matchingPairs : [];
      const mergedMatchingPairs: Question["matchingPairs"] = Array.isArray(sol.matchingPairs)
        ? sol.matchingPairs.map((solPair: Record<string, any>, idx: number) => {
            const origByIdx = origPairs[idx] as Record<string, any> | undefined;
            const origRightMatch = origPairs.find(
              (p) =>
                p?.right !== undefined &&
                solPair?.right !== undefined &&
                String(p.right).trim() === String(solPair.right).trim(),
            ) as Record<string, any> | undefined;
            const resolvedRightChart =
              solPair?.rightChart ?? origRightMatch?.rightChart ?? undefined;
            return {
              ...(origByIdx || {}),
              ...solPair,
              left: String(solPair?.left ?? origByIdx?.left ?? ""),
              right: String(solPair?.right ?? origByIdx?.right ?? ""),
              leftChart: solPair?.leftChart ?? origByIdx?.leftChart,
              rightChart: resolvedRightChart,
              weight: solPair?.weight ?? origByIdx?.weight,
            };
          })
        : q.matchingPairs;

      return {
        ...q,
        correctAnswer: sol.correctAnswer ?? q.correctAnswer,
        explanation: sol.explanation ?? q.explanation,
        solutionSteps: sol.solutionSteps ?? q.solutionSteps,
        matchingPairs: mergedMatchingPairs,
        trueFalseRows: mergedTrueFalseRows,
      };
    });
  }, [currentExam.questions, solutionsKey, solutionsPatch]);

  const enrichedExam = useMemo(
    () => ({ ...currentExam, questions: enrichedQuestions }),
    [currentExam, enrichedQuestions],
  );

  // Scroll to top once on mount
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // Trigger feedback modal once exam is synced/completed
  useEffect(() => {
    if (!hasQueuedPending && (currentResult.status === "completed" || currentResult.status === "force_closed")) {
      const alreadySubmitted = safeLocalStorage.getItem(
        `feedback_submitted_${currentExam.code}_${currentResult.student.studentId}`,
      );
      if (!alreadySubmitted) {
        const timer = setTimeout(() => {
          setShowFeedbackModal(true);
        }, 700);
        return () => clearTimeout(timer);
      }
    }
  }, [currentExam.code, currentResult.student.studentId, currentResult.status, hasQueuedPending]);

  const handleCheckSyncAndReload = useCallback(async () => {
    if (isCheckingSync) return;
    setIsCheckingSync(true);
    setSyncCheckNotice(null);

    try {
      const flushed = await storageService.retryQueuedSubmission(
        currentExam.code,
        currentResult.student.studentId,
      );
      const { result: latest, isNetworkError } = await storageService.getStudentResultStatus(
        currentExam.code,
        currentResult.student.studentId,
      );
      const stillPending = storageService.hasPendingSubmission(
        currentExam.code,
        currentResult.student.studentId,
      );
      const latestSyncState = storageService.getSubmissionSyncState(
        currentExam.code,
        currentResult.student.studentId,
      );
      setSyncState(latestSyncState);

      if (latest && (latest.status === "completed" || latest.status === "force_closed") && !stillPending) {
        try {
          const refreshedExam = await examService.getExamForStudent(
            currentExam.code,
            currentResult.student.studentId,
            false,
            latest.answers?._qOrder,
          );
          if (refreshedExam) setExamOverride({ base: exam, next: refreshedExam });
        } catch {
          /* ignore */
        }
        const verifiedResult: Result = { ...latest, isSynced: true };
        setResultOverride({ base: result, next: verifiedResult });
        setHasQueuedPending(false);
        onResultUpdated?.(verifiedResult);
        setSyncCheckNotice({
          type: "success",
          text: "Submit berhasil terverifikasi dan dinilai oleh server.",
        });
      } else if (latestSyncState.status === "failed") {
        setHasQueuedPending(true);
        setSyncCheckNotice({
          type: "warning",
          text: "Pengiriman ke server gagal dan masuk ke daftar gagal sinkronisasi. Unduh Bukti JSON sekarang lalu serahkan ke pengawas atau coba kirim ulang.",
        });
      } else if (isNetworkError || (typeof navigator !== "undefined" && navigator.onLine === false)) {
        setHasQueuedPending(true);
        setSyncCheckNotice({
          type: "warning",
          text: "Koneksi ke server belum stabil. Jawaban mentah Anda tetap aman di antrean otomatis—coba muat ulang saat internet kembali lancar.",
        });
      } else if (!flushed || stillPending) {
        setHasQueuedPending(true);
        setSyncCheckNotice({
          type: "info",
          text: "Layanan penilaian server belum merespons. Jawaban mentah Anda tetap aman di antrean dan akan dicoba kirim ulang bertahap secara otomatis.",
        });
      } else if (latest) {
        setHasQueuedPending(true);
        setSyncCheckNotice({
          type: "info",
          text: "Jawaban mentah tercatat di server dan masih menunggu penyelesaian status penilaian. Tekan tombol ini lagi beberapa saat lagi.",
        });
      } else {
        setHasQueuedPending(true);
        setSyncCheckNotice({
          type: "warning",
          text: "Status submit belum terbaca di server. Sistem akan terus mencoba sinkronisasi ulang otomatis.",
        });
      }
    } catch {
      setSyncCheckNotice({
        type: "warning",
        text: "Gagal memeriksa status server. Periksa koneksi internet Anda lalu coba lagi.",
      });
    } finally {
      setIsCheckingSync(false);
    }
  }, [isCheckingSync, currentExam.code, currentResult.student.studentId, exam, result, onResultUpdated]);

  const handleDownloadEmergencyProof = useCallback(async () => {
    const queueItem =
      storageService.getFailedSubmission(currentExam.code, currentResult.student.studentId) ??
      syncState.item;

    const rawAnswersSource = queueItem?.answers || currentResult.answers || {};
    const sanitizedAnswers: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawAnswersSource)) {
      if (!k.startsWith("_grade_")) {
        sanitizedAnswers[k] = v;
      }
    }

    const emergencyProof = {
      schemaVersion: 1,
      backupType: "OFFLINE_SUBMISSION_PROOF",
      exportedAt: new Date().toISOString(),
      examCode: currentExam.code,
      subject: currentExam.config.subject,
      examType: currentExam.config.examType,
      student: queueItem?.student || currentResult.student,
      status: queueItem?.status || currentResult.status,
      answers: sanitizedAnswers,
      activityLog: queueItem?.activityLog || currentResult.activityLog || [],
      location: queueItem?.location || currentResult.location || null,
      completionTime: queueItem?.completionTime ?? currentResult.completionTime ?? null,
      submittedAt: new Date(queueItem?.timestamp || currentResult.timestamp || Date.now()).toISOString(),
      syncDiagnostics: {
        syncStatus: syncState.status,
        retryCount: syncState.retryCount,
        networkFailCount: syncState.networkFailCount,
        lastError: syncState.lastError || null,
        failedAt: syncState.failedAt ? new Date(syncState.failedAt).toISOString() : null,
      },
    };

    const safeCode = (currentExam.code || "UJIAN").replace(/[^a-zA-Z0-9_-]/g, "_");
    const safeStudentId = (currentResult.student.studentId || "SISWA").replace(/[^a-zA-Z0-9_-]/g, "_");
    const fileName = `Bukti_Jawaban_${safeCode}_${safeStudentId}.json`;

    const blob = new Blob([JSON.stringify(emergencyProof, null, 2)], {
      type: "application/json;charset=utf-8",
    });

    const saveOutcome = await saveBlobCrossPlatform({
      blob,
      fileName,
      title: fileName,
      preferShareOnIOS: true,
    });

    if (saveOutcome !== "cancelled") {
      setSyncCheckNotice({
        type: "success",
        text:
          saveOutcome === "shared"
            ? `Bukti jawaban "${fileName}" siap disimpan/dibagikan. Pastikan file tersimpan sebagai bukti resmi untuk diserahkan ke pengawas.`
            : `File "${fileName}" berhasil diunduh. Simpan file ini sebagai bukti jawaban resmi untuk diserahkan ke pengawas.`,
      });
    }
  }, [currentExam.code, currentExam.config.examType, currentExam.config.subject, currentResult, syncState]);

  // Auto-check server status as soon as browser returns online while pending sync
  useEffect(() => {
    if (!hasQueuedPending || typeof window === "undefined") return;
    const onOnline = () => {
      handleCheckSyncAndReload();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [hasQueuedPending, handleCheckSyncAndReload]);

  // Unlock State for Force Closed View
  const [unlockToken, setUnlockToken] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(false);
  const checkingPermissionRef = useRef(false);

  const handleCheckPermissionUnlock = useCallback(
    async (isSilentPoll = false) => {
      if (checkingPermissionRef.current) return;
      checkingPermissionRef.current = true;
      if (!isSilentPoll) {
        setIsUnlocking(true);
        setUnlockError("");
      }
      try {
        let deviceId = safeLocalStorage.getItem("deviceId") || "";
        if (!deviceId) {
          deviceId = `${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 10)}`;
          safeLocalStorage.setItem("deviceId", deviceId);
        }
        const queuedBeforeCheck = storageService.findQueuedSubmission(
          currentExam.code,
          currentResult.student,
          { onlyFinal: true },
        );
        if (queuedBeforeCheck?.status === "force_closed") {
          await storageService
            .retryQueuedSubmission(
              currentExam.code,
              currentResult.student.studentId,
              currentResult.student,
            )
            .catch(() => {});
        }
        const { result: latest, isNetworkError } = await storageService.getStudentResultStatus(
          currentExam.code,
          currentResult.student.studentId,
          currentResult.student,
        );
        if (isNetworkError) {
          if (!isSilentPoll) {
            setUnlockError("Gagal memeriksa status server. Periksa koneksi internet Anda lalu coba lagi.");
          }
          return;
        }
        const queuedAfterCheck = storageService.findQueuedSubmission(
          currentExam.code,
          currentResult.student,
          { onlyFinal: true },
        );
        const check = canResumeAfterServerUnlockCheck({
          serverResult: latest,
          lockReason: "force_closed",
          currentDeviceId: deviceId || undefined,
          queuedSubmission: queuedAfterCheck,
        });
        if (check.canResume) {
          await clearLocalStudentLockArtifacts(currentExam.code, currentResult.student, {
            currentDeviceId: deviceId || undefined,
          });
          if (onResume) {
            onResume();
          } else {
            window.location.reload();
          }
          return;
        }
        if (!isSilentPoll) {
          if (check.reason === "pending_lock_sync") {
            setUnlockError(
              "Status kunci sedang disinkronkan ke server agar tampil di layar pengawas. Tunggu beberapa saat lalu coba lagi.",
            );
          } else if (check.reason === "completed") {
            setUnlockError("Ujian Anda telah diselesaikan oleh pengawas/guru.");
          } else if (check.reason === "not_found") {
            setUnlockError("Data sesi tidak ditemukan di server. Hubungi pengawas/guru.");
          } else {
            setUnlockError("Belum dibuka oleh pengawas/guru. Silakan tunggu lalu coba lagi.");
          }
        }
      } catch {
        if (!isSilentPoll) {
          setUnlockError("Gagal memeriksa izin pengawas. Cek koneksi internet Anda.");
        }
      } finally {
        checkingPermissionRef.current = false;
        if (!isSilentPoll) {
          setIsUnlocking(false);
        }
      }
    },
    [currentExam.code, currentResult.student, onResume],
  );

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanToken = unlockToken.trim();

    // Validasi 4 Digit
    if (!cleanToken || cleanToken.length !== 4) {
      setUnlockError("Token harus 4 angka.");
      return;
    }

    setIsUnlocking(true);
    setUnlockError("");

    try {
      let deviceId = safeLocalStorage.getItem("deviceId") || "";
      if (!deviceId) {
        deviceId = `${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 10)}`;
        safeLocalStorage.setItem("deviceId", deviceId);
      }

      const success = await storageService.verifyUnlockToken(
        currentExam.code,
        currentResult.student.studentId,
        cleanToken,
        deviceId || undefined,
      );
      if (success) {
        await clearLocalStudentLockArtifacts(currentExam.code, currentResult.student, {
          currentDeviceId: deviceId || undefined,
        });
        if (onResume) {
          onResume();
        } else {
          window.location.reload();
        }
      } else {
        setUnlockError("Token tidak valid. Periksa kembali 4 angka token dari pengawas.");
        setIsUnlocking(false);
      }
    } catch {
      setUnlockError("Gagal verifikasi. Cek koneksi.");
      setIsUnlocking(false);
    }
  };

  // Diagnostics & metadata helper (scoring authority always comes from currentResult.score)
  const calculatedStats = useMemo(() => {
    const grading = calculateExamScore(enrichedExam, currentResult.answers || {});
    const isOlympiad = !!enrichedExam.config?.isOlympiadMode;
    const roundedScore = Math.round(Number(currentResult.score ?? grading.score ?? 0)) || 0;
    const roundedCorrect = Math.round(Number(currentResult.correctAnswers ?? grading.correctAnswers ?? 0)) || 0;
    const roundedUnanswered = Math.round(Number(currentResult.unansweredQuestions ?? grading.unansweredQuestions ?? 0)) || 0;
    const roundedWrong = Math.max(
      0,
      Math.round(
        Number(
          currentResult.wrongAnswers ??
            grading.wrongAnswers ??
            (grading.totalQuestions - roundedCorrect - roundedUnanswered),
        ),
      ) || 0,
    );
    return {
      score: roundedScore,
      correctAnswers: roundedCorrect,
      wrongAnswers: roundedWrong,
      unansweredQuestions: roundedUnanswered,
      totalQuestions: currentResult.totalQuestions || grading.totalQuestions,
      maxScore: Math.round(Number(currentResult.maxScore ?? grading.maxScore ?? 100)) || 0,
      minScore: Math.round(Number(currentResult.minScore ?? grading.minScore ?? 0)) || 0,
      isOlympiadMode: isOlympiad,
      correctScore: Math.round(Number(grading.correctScore ?? 0)) || 0,
      wrongPenalty: Math.round(Number(grading.wrongPenalty ?? 0)) || 0,
      emptyScore: Math.round(Number(grading.emptyScore ?? 0)) || 0,
      olympiadScoring: grading.olympiadScoring,
      olympiadTier: grading.olympiadTier,
    };
  }, [
    enrichedExam,
    currentResult.answers,
    currentResult.score,
    currentResult.correctAnswers,
    currentResult.wrongAnswers,
    currentResult.unansweredQuestions,
    currentResult.totalQuestions,
    currentResult.maxScore,
    currentResult.minScore,
  ]);

  const analysisData = useMemo(
    () => analyzeStudentPerformance(enrichedExam, currentResult),
    [enrichedExam, currentResult],
  );
  const questionTypeStats = useMemo(
    () => analyzeQuestionTypePerformance(enrichedExam, currentResult),
    [enrichedExam, currentResult],
  );

  // Zero-Trust: waiting if queued/unsynced OR DB status is not completed/force_closed
  const isWaitingForServer = useMemo(() => {
    if (hasQueuedPending || currentResult.isSynced === false) return true;
    if (currentResult.status === "in_progress" || currentResult.status === "pending_grading") return true;
    return false;
  }, [hasQueuedPending, currentResult.isSynced, currentResult.status]);

  const isSyncFailed = isWaitingForServer && syncState.status === "failed";

  // Ticker 1 detik untuk hitung mundur halus dan auto-poll ringan saat menunggu nilai server
  useEffect(() => {
    if (!isWaitingForServer || isSyncFailed || typeof window === "undefined") return;
    const tickTimer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    const pollTimer = window.setInterval(() => {
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        fetchVerifiedServerResult();
      }
    }, 12000);

    return () => {
      window.clearInterval(tickTimer);
      window.clearInterval(pollTimer);
    };
  }, [isWaitingForServer, isSyncFailed, fetchVerifiedServerResult]);

  const handleDownloadCertificate = async () => {
    if (isWaitingForServer) return;
    setIsUnlocking(true);
    try {
      const certConfig = currentExam.config.certificateSettings || {};
      const examDateStr =
        currentExam.config.startDate ||
        currentExam.config.date ||
        currentExam.createdAt ||
        new Date().toISOString();

      const { downloadCertificateAsPdf } = await import("../utils/certificateExport");

      const certScore =
        (currentResult.status === "completed" || currentResult.status === "force_closed") &&
        typeof currentResult.score === "number" &&
        !isNaN(currentResult.score) &&
        !isWaitingForServer
          ? Math.round(currentResult.score) || 0
          : 0;

      const qrLink = `${window.location.origin}/result/${encodeURIComponent(currentExam.code)}/${encodeURIComponent(currentResult.student.studentId)}`;
      const verifyCode = currentResult.id
        ? currentResult.id.toString(16).toUpperCase().padStart(5, "0")
        : "0X98A";

      await downloadCertificateAsPdf(
        [
          {
            studentName: currentResult.student.fullName,
            score: certScore,
            qrLink,
            verifyCode,
          },
        ],
        currentExam.config.examType || "Ujian",
        currentExam.config.subject || "Mata Pelajaran",
        currentExam.config.classLevel || currentResult.student.class || "-",
        examDateStr,
        certConfig,
        `Sertifikat_${currentExam.code}_${currentResult.student.fullName}.pdf`,
        currentExam.authorSchool,
      );
    } catch (error) {
      console.error("Gagal mencetak PDF", error);
      setCertErrorMsg("Terjadi kesalahan saat mengunduh sertifikat PDF. Silakan coba beberapa saat lagi.");
    } finally {
      setIsUnlocking(false);
    }
  };

  const isPR = (config.examMode || "").trim().toUpperCase() === "PR";
  const unlockRequiresCode = requiresUnlockCode(config);
  const isExamScheduleClosed = Boolean(
    config.isFinished ||
      currentExam.status === "closed" ||
      nowMs > getGlobalExamEndTimestamp(config),
  );

  // Auto-poll server status every 5s when locked in WITHOUT_CODE mode
  useEffect(() => {
    if (
      currentResult.status !== "force_closed" ||
      isPR ||
      unlockRequiresCode ||
      isExamScheduleClosed ||
      typeof window === "undefined"
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        void handleCheckPermissionUnlock(true);
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [
    currentResult.status,
    isPR,
    unlockRequiresCode,
    isExamScheduleClosed,
    handleCheckPermissionUnlock,
  ]);

  if (currentResult.status === "force_closed" && !isPR) {
    return (
      <UnlockScreen
        unlockToken={unlockToken}
        setUnlockToken={setUnlockToken}
        unlockError={unlockError}
        isUnlocking={isUnlocking}
        handleUnlockSubmit={handleUnlockSubmit}
        onFinish={onFinish}
        isExamClosed={isExamScheduleClosed}
        requiresCode={unlockRequiresCode}
        onCheckPermission={() => void handleCheckPermissionUnlock(false)}
      />
    );
  }

  if (!currentExam || !currentResult) {
    return <CompletedClosedScreen onFinish={onFinish} />;
  }

  const showResult = config.showResultToStudent;
  const isOlympiad = !!config.isOlympiadMode;

  const securedTimestampMs = syncState.item?.timestamp || currentResult.timestamp || nowMs;
  const securedTimeStr = new Date(securedTimestampMs).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const nextRetryCountdown = formatCountdownIndonesia(syncState.nextRetryAt, nowMs);

  // Strict Zero-Trust: display ONLY authoritative score from server (never client-calculated fallback)
  const displayScore =
    !isWaitingForServer &&
    (currentResult.status === "completed" || currentResult.status === "force_closed") &&
    typeof currentResult.score === "number" &&
    !isNaN(currentResult.score)
      ? Math.round(currentResult.score) || 0
      : 0;

  return (
    <div className="min-h-[100dvh] safe-pt safe-pb flex items-center justify-center bg-[#F8FAFC] dark:bg-slate-950 p-6 font-sans relative overflow-hidden transition-colors duration-300">
      {/* Theme Toggle Top Right */}
      {toggleTheme && (
        <div className="absolute top-[calc(1.5rem+env(safe-area-inset-top,0px))] right-[calc(1.5rem+env(safe-area-inset-right,0px))] z-50">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDarkMode ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
            aria-pressed={Boolean(isDarkMode)}
            className="p-2.5 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/50 dark:bg-slate-800/50 backdrop-blur-md text-slate-500 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 transition-all shadow-sm border border-white/20 dark:border-slate-700 cursor-pointer"
          >
            {isDarkMode ? (
              <SunIcon aria-hidden="true" className="w-5 h-5" />
            ) : (
              <MoonIcon aria-hidden="true" className="w-5 h-5" />
            )}
          </button>
        </div>
      )}

      <main
        aria-label="Halaman hasil dan pembahasan ujian"
        className={`w-full ${expandedReview ? "max-w-full" : "max-w-5xl"} text-center animate-gentle-slide transition-all duration-500 relative z-10`}
      >
        <div className="bg-white dark:bg-slate-900 p-5 md:p-8 rounded-[2.5rem] shadow-[0_20px_60px_-15px_rgba(0,0,0,0.05)] dark:shadow-black/30 border border-white dark:border-slate-800 relative overflow-hidden">
          {/* Background decoration */}
          <div
            aria-hidden="true"
            className={`absolute top-0 left-0 w-full h-2 ${
              isSyncFailed
                ? "bg-gradient-to-r from-rose-500 to-red-600"
                : isWaitingForServer
                  ? "bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-500"
                  : isOlympiad
                    ? "bg-gradient-to-r from-amber-400 to-orange-500"
                    : "bg-gradient-to-r from-emerald-400 to-teal-500"
            }`}
          ></div>

          <div className="mb-6">
            <div
              aria-hidden="true"
              className={`inline-flex items-center justify-center w-16 h-16 rounded-full mb-4 shadow-sm ${
                isSyncFailed
                  ? "bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 ring-4 ring-rose-50/70 dark:ring-rose-900/20"
                  : isWaitingForServer
                    ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 ring-4 ring-emerald-50/70 dark:ring-emerald-900/20"
                    : isOlympiad
                      ? "bg-amber-50 dark:bg-amber-900/20 text-amber-500 dark:text-amber-400 ring-4 ring-amber-50/50 dark:ring-amber-900/10"
                      : "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-500 dark:text-emerald-400 ring-4 ring-emerald-50/50 dark:ring-emerald-900/10"
              }`}
            >
              {isSyncFailed ? (
                <ExclamationTriangleIcon className="w-8 h-8" />
              ) : isWaitingForServer ? (
                <ShieldCheck className="w-8 h-8" />
              ) : (
                <CheckCircleIcon className="w-8 h-8" />
              )}
            </div>
            <h1 className="text-xl font-black text-slate-900 dark:text-white mb-1 tracking-tight text-balance">
              {isSyncFailed
                ? "Sinkronisasi Gagal — Perlu Tindakan Darurat"
                : isWaitingForServer
                  ? "Jawaban Berhasil Diamankan!"
                  : isOlympiad
                    ? "Ujian Olimpiade Selesai"
                    : "Ujian Selesai"}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium max-w-xl mx-auto tabular-nums">
              {isSyncFailed
                ? "Jawaban mentah Anda tetap aman tersimpan di perangkat ini. Unduh bukti JSON atau coba kirim ulang."
                : isWaitingForServer
                  ? `Jawaban Anda berhasil diterima dan diamankan pada pukul ${securedTimeStr}. Server sedang mengalkulasi nilai Anda, tunggu sebentar ya...`
                  : "Jawaban Anda telah berhasil disimpan dan dinilai oleh server."}
            </p>
          </div>

          {/* BANNER STATUS PENDAFTARAN & PENILAIAN TERTUNDA / GAGAL PERMANEN */}
          {isWaitingForServer &&
            (isSyncFailed ? (
              <div
                role="alert"
                className="mb-6 rounded-3xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/90 dark:bg-rose-950/35 p-5 text-left"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-rose-800 dark:text-rose-200">
                      <ExclamationTriangleIcon className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                      <p className="text-xs font-black uppercase tracking-wider">
                        Peringatan Sinkronisasi Gagal — Perlu Tindakan
                      </p>
                    </div>
                    <p className="text-xs text-rose-900/90 dark:text-rose-100/85 leading-relaxed">
                      Sistem telah mencoba mengirim jawaban berulang kali ke server namun terus ditolak atau gagal terhubung. Jawaban mentah Anda masih tersimpan aman secara lokal dan tidak terhapus. Segera{" "}
                      <span className="font-bold">Unduh Bukti JSON</span> untuk diserahkan ke pengawas/guru, atau tekan{" "}
                      <span className="font-bold">Kirim Ulang Sekarang</span> setelah koneksi stabil.
                    </p>
                    <p className="text-[11px] font-medium text-rose-800/90 dark:text-rose-200/85 tabular-nums">
                      Riwayat gagal: {syncState.retryCount}x percobaan server
                      {syncState.networkFailCount > 0 ? ` · ${syncState.networkFailCount}x gangguan jaringan` : ""}
                      {syncState.failedAt
                        ? ` · Berhenti pukul ${new Date(syncState.failedAt).toLocaleTimeString("id-ID", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}`
                        : ""}
                      {syncState.lastError ? ` — ${syncState.lastError}` : ""}
                    </p>
                    {syncCheckNotice && (
                      <p
                        className={`text-xs font-bold pt-0.5 ${
                          syncCheckNotice.type === "success"
                            ? "text-emerald-700 dark:text-emerald-300"
                            : syncCheckNotice.type === "warning"
                              ? "text-rose-700 dark:text-rose-300"
                              : "text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {syncCheckNotice.text}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleDownloadEmergencyProof}
                      className="min-h-[44px] whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 hover:bg-rose-100/70 dark:hover:bg-rose-900/40 text-xs font-black uppercase tracking-wider transition-all active:scale-[0.98] cursor-pointer"
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      <span>Unduh Bukti JSON</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCheckSyncAndReload}
                      disabled={isCheckingSync}
                      className="min-h-[44px] whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase tracking-wider shadow-md shadow-rose-200/60 dark:shadow-none transition-all active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                    >
                      <ArrowPathIcon className={`w-4 h-4 shrink-0 ${isCheckingSync ? "animate-spin" : ""}`} />
                      <span>{isCheckingSync ? "Mengirim Ulang..." : "Kirim Ulang Sekarang"}</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                role="status"
                aria-live="polite"
                className="mb-6 rounded-3xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-5 sm:p-6 text-left"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                  <div className="space-y-4 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-200">
                        <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <p className="text-xs font-bold tracking-wide text-emerald-900 dark:text-emerald-100">
                          Status Penilaian Otomatis Server
                        </p>
                      </div>
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 tabular-nums">
                        Tercatat pukul {securedTimeStr}
                      </span>
                    </div>

                    {/* 3-Step Live Queue Progress */}
                    <ol className="space-y-2.5 text-xs">
                      <li className="flex items-center justify-between gap-3 text-emerald-900 dark:text-emerald-100">
                        <span className="flex items-center gap-2.5 font-semibold">
                          <CheckCircleIcon className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                          <span>Jawaban dikunci aman di perangkat</span>
                        </span>
                        <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0">
                          Selesai
                        </span>
                      </li>

                      <li className="flex items-center justify-between gap-3 text-slate-800 dark:text-slate-100">
                        <span className="flex items-center gap-2.5 font-semibold">
                          <ArrowPathIcon
                            className={`w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400 ${isCheckingSync ? "animate-spin" : ""}`}
                            aria-hidden="true"
                          />
                          <span className="flex items-center gap-2">
                            <span>Menghubungkan ke server penilaian</span>
                            <span className="sync-dot-wave" aria-hidden="true">
                              <span className="bg-indigo-600 dark:bg-indigo-400" />
                              <span className="bg-indigo-600 dark:bg-indigo-400" />
                              <span className="bg-indigo-600 dark:bg-indigo-400" />
                            </span>
                          </span>
                        </span>
                        <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums whitespace-nowrap shrink-0">
                          {isCheckingSync
                            ? "Sedang memeriksa..."
                            : nextRetryCountdown
                              ? `Coba lagi dalam ${nextRetryCountdown}`
                              : "Dalam antrean"}
                        </span>
                      </li>

                      <li className="flex items-center justify-between gap-3 text-slate-500 dark:text-slate-400">
                        <span className="flex items-center gap-2.5 font-medium">
                          <Clock className="w-4 h-4 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                          <span>Menampilkan nilai akhir Anda</span>
                        </span>
                        <span className="text-[11px] font-medium whitespace-nowrap shrink-0">
                          Menunggu giliran
                        </span>
                      </li>
                    </ol>

                    <div className="pt-2 border-t border-emerald-200/70 dark:border-emerald-800/50 space-y-1">
                      <p className="text-xs text-emerald-900/85 dark:text-emerald-200/85 leading-relaxed">
                        Jangan tutup halaman ini ya — nilai Anda akan tampil secara otomatis begitu giliran antrean selesai diproses.
                        {syncState.retryCount > 0 || syncState.networkFailCount > 0
                          ? ` (${syncState.retryCount + syncState.networkFailCount}x penyesuaian antrean)`
                          : ""}
                      </p>
                      {syncCheckNotice && (
                        <p
                          className={`text-xs font-bold pt-0.5 ${
                            syncCheckNotice.type === "success"
                              ? "text-emerald-700 dark:text-emerald-300"
                              : syncCheckNotice.type === "warning"
                                ? "text-rose-700 dark:text-rose-300"
                                : "text-indigo-700 dark:text-indigo-300"
                          }`}
                        >
                          {syncCheckNotice.text}
                        </p>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleCheckSyncAndReload}
                    disabled={isCheckingSync}
                    className="shrink-0 whitespace-nowrap min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold tracking-wide shadow-sm transition-all active:scale-[0.98] disabled:opacity-60 cursor-pointer"
                  >
                    <ArrowPathIcon className={`w-4 h-4 shrink-0 ${isCheckingSync ? "animate-spin" : ""}`} aria-hidden="true" />
                    <span>{isCheckingSync ? "Memeriksa..." : "Cek Nilai Sekarang"}</span>
                  </button>
                </div>
              </div>
            ))}

          {!isWaitingForServer && syncCheckNotice?.type === "success" && (
            <div className="mb-6 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs font-bold text-emerald-700 dark:text-emerald-300">
              {syncCheckNotice.text}
            </div>
          )}

          {isWaitingForServer ? (
            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-3xl p-5 border border-slate-100 dark:border-slate-800 text-left">
              <h3 className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-700 pb-2 mb-3">
                Informasi Peserta
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 text-[11px]">
                <div>
                  <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                    Nama Sekolah
                  </p>
                  <p className="font-bold text-slate-700 dark:text-slate-200 uppercase truncate leading-tight">
                    {currentResult.student.schoolName || currentExam.authorSchool || "-"}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                    Nama Siswa
                  </p>
                  <p className="font-bold text-slate-700 dark:text-slate-200 uppercase truncate leading-tight">
                    {currentResult.student.fullName}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                    Kelas / No
                  </p>
                  <p className="font-bold text-slate-700 dark:text-slate-200 uppercase leading-tight">
                    {currentResult.student.class} / {currentResult.student.absentNumber}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                    Mata Pelajaran
                  </p>
                  <p className="font-bold text-slate-700 dark:text-slate-200 uppercase truncate leading-tight">
                    {currentExam.config.subject}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                    Jenis Evaluasi
                  </p>
                  <p className="font-bold text-slate-700 dark:text-slate-200 uppercase truncate leading-tight">
                    {currentExam.config.examType}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                    Waktu Pengerjaan
                  </p>
                  <p className="font-bold text-slate-700 dark:text-slate-200 uppercase truncate leading-tight">
                    {currentResult.completionTime !== undefined && currentResult.completionTime !== null
                      ? `${Math.floor(currentResult.completionTime / 60)} menit ${currentResult.completionTime % 60} detik`
                      : "-"}
                  </p>
                </div>
              </div>
            </div>
          ) : showResult ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                {/* SCORE CARD */}
                <div
                  className={`lg:col-span-3 py-6 relative rounded-3xl border flex flex-col items-center justify-center ${
                    isOlympiad
                      ? "bg-amber-50/30 dark:bg-amber-900/10 border-amber-200/50 dark:border-amber-800/30"
                      : "bg-emerald-50/30 dark:bg-emerald-900/10 border-emerald-100/50 dark:border-emerald-800/30"
                  }`}
                >
                  <div className="flex items-baseline justify-center gap-1">
                    <span
                      className={`font-black tracking-tighter ${
                        isOlympiad ? "text-4xl sm:text-5xl" : "text-5xl"
                      } text-slate-800 dark:text-slate-100`}
                    >
                      {displayScore}
                    </span>
                    {isOlympiad && calculatedStats.maxScore !== undefined && (
                      <span className="text-sm sm:text-base font-bold text-slate-400 dark:text-slate-500">
                        / {calculatedStats.maxScore} pt
                      </span>
                    )}
                  </div>
                  <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mt-1 block">
                    {isOlympiad ? "Skor Olimpiade" : "Nilai Akhir"}
                  </span>

                  {/* OLYMPIAD MEDAL BADGE IN SCORE CARD */}
                  {isOlympiad && calculatedStats.olympiadTier && (
                    <div className="mt-2.5">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black border shadow-sm ${calculatedStats.olympiadTier.badgeClass}`}
                      >
                        <span>{calculatedStats.olympiadTier.medal}</span>
                        <span>{calculatedStats.olympiadTier.label}</span>
                      </span>
                    </div>
                  )}

                  {isOlympiad ? (
                    <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-mono font-bold">
                      <span
                        className="text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800"
                        title="Benar"
                      >
                        B: {calculatedStats.correctAnswers} (+{calculatedStats.correctScore} pt)
                      </span>
                      <span
                        className="text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-800"
                        title="Salah (Penalti)"
                      >
                        S: {calculatedStats.wrongAnswers} ({calculatedStats.wrongPenalty} pt)
                      </span>
                      <span
                        className="text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700"
                        title="Kosong"
                      >
                        K: {calculatedStats.unansweredQuestions} (0 pt)
                      </span>
                    </div>
                  ) : null}
                </div>

                {/* STUDENT & EXAM DETAILS CARD */}
                <div className="lg:col-span-6 bg-slate-50 dark:bg-slate-800/50 rounded-3xl p-5 border border-slate-100 dark:border-slate-800 text-left flex flex-col justify-center">
                  <h3 className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest border-b border-slate-200 dark:border-slate-700 pb-2 mb-3">
                    Informasi Peserta
                  </h3>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-[11px]">
                    <div className="col-span-2 md:col-span-1">
                      <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                        Nama Sekolah
                      </p>
                      <p className="font-bold text-slate-700 dark:text-slate-200 uppercase truncate leading-tight">
                        {currentResult.student.schoolName || currentExam.authorSchool || "-"}
                      </p>
                    </div>
                    <div className="col-span-2 md:col-span-1">
                      <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                        Nama Siswa
                      </p>
                      <p className="font-bold text-slate-700 dark:text-slate-200 uppercase truncate leading-tight">
                        {currentResult.student.fullName}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                        Kelas / No
                      </p>
                      <p className="font-bold text-slate-700 dark:text-slate-200 uppercase leading-tight">
                        {currentResult.student.class} / {currentResult.student.absentNumber}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                        Mata Pelajaran
                      </p>
                      <p className="font-bold text-slate-700 dark:text-slate-200 uppercase truncate leading-tight">
                        {currentExam.config.subject}
                      </p>
                    </div>
                    <div className="col-span-2 md:col-span-1">
                      <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                        Jenis Evaluasi
                      </p>
                      <p className="font-bold text-slate-700 dark:text-slate-200 uppercase truncate leading-tight">
                        {currentExam.config.examType}
                      </p>
                    </div>
                    <div className="col-span-2 md:col-span-1">
                      <p className="text-slate-400 dark:text-slate-500 text-[8px] uppercase tracking-tighter">
                        Waktu Pengerjaan
                      </p>
                      <p className="font-bold text-slate-700 dark:text-slate-200 uppercase truncate leading-tight">
                        {currentResult.completionTime !== undefined && currentResult.completionTime !== null
                          ? `${Math.floor(currentResult.completionTime / 60)} menit ${currentResult.completionTime % 60} detik`
                          : "-"}
                      </p>
                    </div>
                  </div>
                </div>

                {/* QR CODE SECTION */}
                <div className="lg:col-span-3 flex flex-col items-center justify-center p-5 bg-slate-50 dark:bg-slate-800/30 rounded-3xl border border-slate-100 dark:border-slate-800">
                  <div
                    role="img"
                    aria-label="Kode QR verifikasi hasil ujian resmi"
                    className="p-2.5 bg-white rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 mb-3"
                  >
                    <QRCodeCanvas
                      value={`${window.location.origin}/result/${currentExam.code}/${encodeURIComponent(currentResult.student.studentId)}`}
                      size={160}
                      level="H"
                      includeMargin={false}
                    />
                  </div>
                  <p className="text-[9px] text-slate-400 font-bold text-center leading-tight uppercase tracking-tighter">
                    Pindai Hasil
                  </p>
                </div>
              </div>

              {enrichedQuestions.length > 0 ? (
                <>
                  <AnalysisCards
                    analysisData={analysisData}
                    questionTypeStats={questionTypeStats}
                    isOlympiadMode={isOlympiad}
                    olympiadTier={calculatedStats.olympiadTier}
                    score={displayScore}
                    maxScore={calculatedStats.maxScore}
                  />

                  {/* PALET NOMOR SOAL & REKAPAN / DETAIL JAWABAN SISWA */}
                  <div className="bg-slate-50/80 dark:bg-slate-800/40 rounded-3xl p-5 border border-slate-100 dark:border-slate-800 text-left">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3 pb-3 border-b border-slate-200/60 dark:border-slate-700/60">
                      <div>
                        <h3 className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider flex items-center gap-2">
                          <SparklesIcon aria-hidden="true" className="w-4 h-4 text-indigo-500" />
                          <span>
                            {config.showCorrectAnswer
                              ? "Rincian Hasil Pengerjaan Soal"
                              : "Rekapan Jawaban Siswa"}
                          </span>
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {config.showCorrectAnswer
                            ? "Klik atau ketuk nomor soal untuk melihat pertanyaan, jawaban Anda, kunci yang benar, serta pembahasannya."
                            : "Ketuk nomor soal untuk melihat kembali pertanyaan dan jawaban yang sudah Anda pilih atau tulis."}
                        </p>
                      </div>
                      {/* Legend */}
                      {config.showCorrectAnswer ? (
                        <div className="flex items-center gap-3 text-[10px] font-bold text-slate-600 dark:text-slate-400 shrink-0">
                          <span className="flex items-center gap-1">
                            <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-emerald-400"></span> Benar
                          </span>
                          <span className="flex items-center gap-1">
                            <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-rose-400"></span> Salah
                          </span>
                          <span className="flex items-center gap-1">
                            <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-600"></span> Kosong
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3 text-[10px] font-bold text-slate-600 dark:text-slate-400 shrink-0">
                          <span className="flex items-center gap-1">
                            <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-indigo-500"></span> Sudah Dijawab
                          </span>
                          <span className="flex items-center gap-1">
                            <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-slate-300 dark:bg-slate-600"></span> Kosong
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      {enrichedQuestions
                        .filter((q) => q.questionType !== "INFO")
                        .map((q, idx) => {
                          const status = config.showCorrectAnswer
                            ? checkAnswerStatus(q, currentResult.answers || {})
                            : "EMPTY";
                          const isManual =
                            q.questionType === "ESSAY" || q.questionType === "FILL_IN_THE_BLANK";
                          const isGraded = currentResult.answers?.[`_grade_${q.id}`];
                          return (
                            <QuestionResultDetailPopover
                              key={q.id}
                              question={q}
                              questionIndex={idx}
                              answers={currentResult.answers || {}}
                              status={status}
                              isManual={isManual}
                              isGraded={isGraded}
                              showCorrectAnswer={Boolean(config.showCorrectAnswer)}
                              showHints={Boolean(config.showHints)}
                              showSolutionSteps={Boolean(config.showSolutionSteps)}
                              size="md"
                            />
                          );
                        })}
                    </div>
                  </div>

                  <div className="flex flex-col md:flex-row items-center justify-end gap-4 border-t border-slate-50 dark:border-slate-800 pt-6">
                    {config.enableCertificate && (
                      <button
                        type="button"
                        onClick={handleDownloadCertificate}
                        className="min-h-[44px] text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400 hover:text-white hover:bg-emerald-600 dark:hover:bg-emerald-500 px-6 py-3 rounded-2xl transition-all inline-flex items-center gap-2 border-2 border-emerald-100 dark:border-emerald-900/30 cursor-pointer"
                      >
                        <SparklesIcon aria-hidden="true" className="w-3.5 h-3.5" /> Unduh Sertifikat
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedReview(!expandedReview)}
                      aria-expanded={expandedReview}
                      aria-controls="student-review-section"
                      className="min-h-[44px] text-[10px] font-black uppercase tracking-widest text-indigo-600 dark:text-indigo-400 hover:text-white hover:bg-indigo-600 dark:hover:bg-indigo-500 px-6 py-3 rounded-2xl transition-all inline-flex items-center gap-2 border-2 border-indigo-100 dark:border-indigo-900/30 cursor-pointer"
                    >
                      {config.showCorrectAnswer || config.showHints || config.showSolutionSteps
                        ? expandedReview
                          ? "Tutup Pembahasan"
                          : "Lihat Pembahasan"
                        : expandedReview
                          ? "Tutup Rekapan Jawaban"
                          : "Lihat Rekapan Jawaban"}
                      {expandedReview ? (
                        <ChevronUpIcon aria-hidden="true" className="w-3 h-3" />
                      ) : (
                        <ChevronDownIcon aria-hidden="true" className="w-3 h-3" />
                      )}
                    </button>
                  </div>

                  {expandedReview && <ReviewSection exam={enrichedExam} result={currentResult} />}
                </>
              ) : (
                <div className="space-y-4">
                  <div className="bg-slate-50/80 dark:bg-slate-800/40 rounded-2xl p-4 border border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 text-left">
                    Rincian butir soal belum tersedia pada perangkat/mode saat ini, namun nilai akhir dan kode verifikasi QR di atas merupakan data resmi dari server.
                  </div>
                  {config.enableCertificate && (
                    <div className="flex justify-end border-t border-slate-50 dark:border-slate-800 pt-4">
                      <button
                        type="button"
                        onClick={handleDownloadCertificate}
                        className="min-h-[44px] text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400 hover:text-white hover:bg-emerald-600 dark:hover:bg-emerald-500 px-6 py-3 rounded-2xl transition-all inline-flex items-center gap-2 border-2 border-emerald-100 dark:border-emerald-900/30 cursor-pointer"
                      >
                        <SparklesIcon aria-hidden="true" className="w-3.5 h-3.5" /> Unduh Sertifikat
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-slate-50 dark:bg-slate-800 p-8 rounded-3xl border border-slate-100 dark:border-slate-700">
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                Menunggu pengumuman nilai dari pengajar.
              </p>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center gap-3 mt-8">
            <button
              onClick={() => setShowFeedbackModal(true)}
              type="button"
              className="w-full sm:w-auto min-h-[44px] px-5 py-3.5 rounded-2xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 text-xs font-bold transition-all inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <span aria-hidden="true">⭐</span>
              <span>Beri Penilaian & Saran</span>
            </button>

            <button
              type="button"
              onClick={onFinish}
              className="w-full flex-1 min-h-[44px] bg-slate-900 dark:bg-indigo-600 text-white font-bold py-3.5 px-6 rounded-2xl hover:bg-black dark:hover:bg-indigo-700 transition-all shadow-lg shadow-slate-200 dark:shadow-indigo-900/30 active:scale-[0.98] text-xs uppercase tracking-widest cursor-pointer"
            >
              Tutup Halaman
            </button>
          </div>
        </div>
      </main>

      {/* FEEDBACK MODAL POPUP */}
      {showFeedbackModal && (
        <StudentFeedbackModal
          examCode={currentExam.code}
          studentName={currentResult.student.fullName}
          studentId={currentResult.student.studentId}
          schoolName={currentResult.student.schoolName || currentExam.authorSchool}
          onClose={() => setShowFeedbackModal(false)}
        />
      )}

      <StudentDialogModal
        isOpen={!!certErrorMsg}
        variant="error"
        title="Gagal Mengunduh Sertifikat"
        message={certErrorMsg || ""}
        confirmLabel="Mengerti"
        onClose={() => setCertErrorMsg(null)}
      />
    </div>
  );
};
