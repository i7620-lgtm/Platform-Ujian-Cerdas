import { useEffect, useRef, useMemo, useCallback, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type {
  Exam,
  ExamConfig,
  RegisteredStudentConfig,
  Result,
  TeacherProfile,
} from "../../../../types";
import { supabase } from "../../../../lib/supabase";
import { storageService } from "../../../../services/storage";
import {
  compareAbsentByDigits,
  compareClassNames,
  createAbsentDigitResolver,
  extractCleanClassLabel,
  isSameStudentIdentity,
  normalizeAbsentNumber,
  normalizeClassToken,
  normalizeTextToken,
  resolveAbsentInfo,
  stripClassCapacity,
  type ResolvedAbsentInfo,
  type StudentIdentityCandidate,
} from "../../../../utils/studentIdentity";
import { analyzeExamSubmissionDrainState } from "../../../../utils/syncQueueUtils";
import { formatTimeInIndonesianTimezone } from "../../../../utils/timezoneUtils";
import { hasValidExamQuestions } from "../../../../utils/questionValidation";

interface UseOngoingExamModalProps {
  exam: Exam | null;
  teacherProfile?: TeacherProfile;
  onClose: () => void;
  onExamFinished?: (finishedExam: Exam) => void;
  proctorToken?: string;
  isPremium?: boolean;
}

interface EditingStudentData {
  id: number;
  studentId: string;
  fullName: string;
  schoolName?: string;
  class: string;
  absentNumber: string;
}

const PAGE_SIZE = 50;

const isResultRowEqual = (a: Result, b: Result): boolean =>
  a.id === b.id &&
  a.status === b.status &&
  (a.score ?? 0) === (b.score ?? 0) &&
  (a.correctAnswers ?? 0) === (b.correctAnswers ?? 0) &&
  (a.totalQuestions ?? 0) === (b.totalQuestions ?? 0) &&
  (a.timestamp ?? 0) === (b.timestamp ?? 0) &&
  a.student.studentId === b.student.studentId &&
  a.student.fullName === b.student.fullName &&
  a.student.class === b.student.class &&
  (a.student.schoolName || "") === (b.student.schoolName || "") &&
  (a.student.absentNumber || "") === (b.student.absentNumber || "");

export const useOngoingExamModal = ({
  exam,
  onClose,
  onExamFinished,
  proctorToken,
  isPremium,
}: UseOngoingExamModalProps) => {
  const [displayExam, setDisplayExam] = useState<Exam | null>(exam);
  const [selectedClass, setSelectedClass] = useState("ALL");
  const [selectedSchool, setSelectedSchool] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "LOCKED" | "ONLINE" | "COMPLETED"
  >("ALL");
  const [sortMode, setSortMode] = useState<"CLASS_ABSENT" | "ABSENT_ONLY">(
    "CLASS_ABSENT",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [localResults, setLocalResults] = useState<Result[]>([]);
  const [fallbackRegisteredStudents, setFallbackRegisteredStudents] = useState<
    RegisteredStudentConfig[]
  >([]);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(
    Boolean(exam?.code),
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isAddTimeOpen, setIsAddTimeOpen] = useState(false);
  const [addTimeValue, setAddTimeValue] = useState<number | "">("");
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isJoinQrModalOpen, setIsJoinQrModalOpen] = useState(false);
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isKisiKisiModalOpen, setIsKisiKisiModalOpen] = useState(false);
  const [kisiKisiQuestions, setKisiKisiQuestions] = useState<Exam["questions"]>([]);
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    message: string;
    onConfirm: () => void;
  }>({ isOpen: false, message: "", onConfirm: () => {} });
  const [alertDialog, setAlertDialog] = useState<{
    isOpen: boolean;
    message: string;
  }>({ isOpen: false, message: "" });

  const [generatedTokenData, setGeneratedTokenData] = useState<{
    name: string;
    token: string;
  } | null>(null);
  const [editingStudent, setEditingStudent] =
    useState<EditingStudentData | null>(null);
  const [onlineStudents, setOnlineStudents] = useState<Record<string, boolean>>(
    {},
  );
  const [broadcastCounts, setBroadcastCounts] = useState<
    Record<string, { answered: number; total: number }>
  >({});

  const processingIdsRef = useRef<Set<string>>(new Set());
  const broadcastProgressRef = useRef<
    Record<string, { answered: number; total: number; timestamp: number }>
  >({});
  const resultChannelRef = useRef<RealtimeChannel | null>(null);
  const localResultsRef = useRef<Result[]>(localResults);
  useEffect(() => {
    localResultsRef.current = localResults;
  }, [localResults]);
  const lastPollCursorRef = useRef<string | null>(null);
  const hydratedCodeRef = useRef<string | null>(null);
  const fetchedRosterCodeRef = useRef<string | null>(null);
  const lastConfigJsonRef = useRef<string>(
    exam?.config ? JSON.stringify(exam.config) : "",
  );
  const hasCompletedInitialLoadRef = useRef<boolean>(false);

  const advanceCursorFromResults = useCallback((items: Result[]) => {
    let maxTs = 0;
    for (const item of items) {
      if (typeof item.timestamp === "number" && item.timestamp > maxTs) {
        maxTs = item.timestamp;
      }
    }
    const baseTs = maxTs > 0 ? maxTs : Date.now();
    lastPollCursorRef.current = new Date(
      Math.max(0, baseTs - 2000),
    ).toISOString();
  }, []);

  const [prevExamCode, setPrevExamCode] = useState(exam?.code);
  if (exam?.code !== prevExamCode) {
    setPrevExamCode(exam?.code);
    setDisplayExam(exam);
    setLoadError(null);
    setFallbackRegisteredStudents([]);
    setBroadcastCounts({});
    setKisiKisiQuestions([]);
    setIsInitialLoading(Boolean(exam?.code));
  }

  useEffect(() => {
    lastConfigJsonRef.current = exam?.config ? JSON.stringify(exam.config) : "";
    lastPollCursorRef.current = null;
    hasCompletedInitialLoadRef.current = false;

    if (!exam?.code) {
      hydratedCodeRef.current = null;
      fetchedRosterCodeRef.current = null;
      return;
    }

    if (!exam.questionsDeferred && hasValidExamQuestions(exam.questions)) {
      hydratedCodeRef.current = exam.code;
    } else if (hydratedCodeRef.current !== exam.code) {
      hydratedCodeRef.current = null;
    }

    const configRoster = exam.config?.registeredStudents;
    if (
      (!configRoster || configRoster.length === 0) &&
      fetchedRosterCodeRef.current !== exam.code
    ) {
      const targetCode = exam.code;
      fetchedRosterCodeRef.current = targetCode;
      let cancelled = false;

      (async () => {
        try {
          const allRoster: RegisteredStudentConfig[] = [];
          const ROSTER_PAGE = 1000;
          let from = 0;
          while (!cancelled) {
            const { data, error } = await supabase
              .from("registered_students")
              .select("id, school_name, class_name, student_name, absent_number")
              .eq("exam_code", targetCode)
              .range(from, from + ROSTER_PAGE - 1);

            if (error || !data || data.length === 0) break;
            allRoster.push(...(data as RegisteredStudentConfig[]));
            if (data.length < ROSTER_PAGE) break;
            from += ROSTER_PAGE;
          }
          if (!cancelled && allRoster.length > 0) {
            setFallbackRegisteredStudents(allRoster);
          }
        } catch (err) {
          console.warn("Gagal memuat daftar siswa terdaftar:", err);
        }
      })();

      return () => {
        cancelled = true;
      };
    } else if (configRoster && configRoster.length > 0) {
      fetchedRosterCodeRef.current = exam.code;
    }
  }, [exam]);

  // Lazy question hydration ONLY when teacher opens Soal PDF or Kisi-Kisi preview
  useEffect(() => {
    if (!displayExam?.code) return;
    if (!isPrintModalOpen && !isKisiKisiModalOpen) return;

    const needsFullQuestions =
      Boolean(displayExam.questionsDeferred) ||
      !hasValidExamQuestions(displayExam.questions);

    if (!needsFullQuestions) {
      return;
    }

    if (hydratedCodeRef.current === displayExam.code) {
      if (isKisiKisiModalOpen && kisiKisiQuestions.length === 0) {
        let cancelled = false;
        storageService
          .getExamKisiKisi(
            displayExam.code,
            displayExam.status === "DRAFT",
            displayExam,
          )
          .then((kisiItems) => {
            if (!cancelled && kisiItems.length > 0) {
              setKisiKisiQuestions(kisiItems);
            }
          })
          .catch(() => {});
        return () => {
          cancelled = true;
        };
      }
      return;
    }

    let cancelled = false;
    hydratedCodeRef.current = displayExam.code;
    storageService
      .ensureExamQuestions(displayExam)
      .then(async (hydrated) => {
        if (cancelled) return;
        if (hasValidExamQuestions(hydrated.questions)) {
          setDisplayExam((prev) =>
            prev && prev.code === hydrated.code
              ? { ...hydrated, config: prev.config || hydrated.config }
              : prev,
          );
          return;
        }
        if (isKisiKisiModalOpen && !isPrintModalOpen) {
          const kisiItems = await storageService.getExamKisiKisi(
            displayExam.code,
            displayExam.status === "DRAFT",
            hydrated,
          );
          if (!cancelled && kisiItems.length > 0) {
            setKisiKisiQuestions(kisiItems);
          }
        }
      })
      .catch(async () => {
        if (cancelled) return;
        if (isKisiKisiModalOpen && !isPrintModalOpen) {
          try {
            const kisiItems = await storageService.getExamKisiKisi(
              displayExam.code,
              displayExam.status === "DRAFT",
              displayExam,
            );
            if (!cancelled && kisiItems.length > 0) {
              setKisiKisiQuestions(kisiItems);
              return;
            }
          } catch {
            /* fall through */
          }
        }
        hydratedCodeRef.current = null;
      });

    return () => {
      cancelled = true;
    };
  }, [displayExam, isPrintModalOpen, isKisiKisiModalOpen, kisiKisiQuestions.length]);

  const currentExamCode = displayExam?.code;
  const disableRealtime = displayExam?.config?.disableRealtime !== false;

  const fetchLatest = useCallback(
    async (silent = false) => {
      if (!currentExamCode) return;
      if (!silent) setIsRefreshing(true);
      setLoadError(null);
      try {
        const includeAnswers = !disableRealtime;
        const data = await storageService.getOngoingExamResults(
          currentExamCode,
          {
            includeAnswers,
          },
        );
        setLocalResults((prev) => {
          if (
            prev.length === data.length &&
            prev.every((row, idx) => isResultRowEqual(row, data[idx]))
          ) {
            return prev;
          }
          return data;
        });
        advanceCursorFromResults(data);

        let nextConfig: ExamConfig | null = null;
        const { data: examData, error: examFetchErr } = await supabase
          .from("exams")
          .select("config")
          .eq("code", currentExamCode)
          .maybeSingle();

        if (!examFetchErr && examData?.config) {
          nextConfig = examData.config as ExamConfig;
        } else {
          const cleanProctorToken = String(proctorToken || "").trim();
          if (cleanProctorToken) {
            const { data: collabPayload, error: collabErr } = await supabase.rpc(
              "get_exam_by_collaborator_token",
              {
                p_exam_code: currentExamCode,
                p_token: cleanProctorToken,
              },
            );
            if (!collabErr && collabPayload && (collabPayload as { config?: ExamConfig }).config) {
              nextConfig = (collabPayload as { config: ExamConfig }).config;
            }
          }
          if (!nextConfig) {
            const { data: pubMeta, error: pubMetaErr } = await supabase.rpc(
              "get_exam_public_metadata",
              {
                p_exam_code: currentExamCode,
              },
            );
            if (!pubMetaErr && pubMeta && (pubMeta as { config?: ExamConfig }).config) {
              nextConfig = (pubMeta as { config: ExamConfig }).config;
            }
          }
        }

        if (nextConfig) {
          const nextJson = JSON.stringify(nextConfig);
          if (nextJson !== lastConfigJsonRef.current) {
            lastConfigJsonRef.current = nextJson;
            setDisplayExam((prev) => {
              if (!prev) return null;
              const prevCollabs = prev.config?.collaborators;
              const hasRawPrevTokens =
                Array.isArray(prevCollabs) &&
                prevCollabs.some((c) => Boolean(c?.token));
              const hasIncomingTokens =
                Array.isArray(nextConfig?.collaborators) &&
                nextConfig.collaborators.some((c) => Boolean(c?.token));
              return {
                ...prev,
                config:
                  hasRawPrevTokens && !hasIncomingTokens
                    ? { ...nextConfig!, collaborators: prevCollabs }
                    : nextConfig!,
              };
            });
          }
        }
      } catch (e) {
        console.error("Fetch failed", e);
        if (!hasCompletedInitialLoadRef.current || !silent) {
          setLoadError(
            "Gagal memuat data pemantauan. Periksa koneksi internet lalu tekan Muat Ulang.",
          );
        }
      } finally {
        hasCompletedInitialLoadRef.current = true;
        setIsInitialLoading(false);
        if (!silent) setIsRefreshing(false);
      }
    },
    [
      currentExamCode,
      disableRealtime,
      proctorToken,
      advanceCursorFromResults,
    ],
  );

  useEffect(() => {
    let isDisposed = false;
    void Promise.resolve().then(() => {
      if (!isDisposed) {
        fetchLatest();
      }
    });

    const runLightweightPoll = async () => {
      if (!displayExam?.code || isDisposed) return;
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const cursor = lastPollCursorRef.current;
        const isLargeScaleMode = displayExam.config?.disableRealtime !== false;

        if (!cursor) {
          const full = await storageService.getOngoingExamResults(
            displayExam.code,
            {
              includeAnswers: !isLargeScaleMode,
            },
          );
          if (!isDisposed) {
            setLocalResults((prev) => {
              if (
                prev.length === full.length &&
                prev.every((row, idx) => isResultRowEqual(row, full[idx]))
              ) {
                return prev;
              }
              return full;
            });
            advanceCursorFromResults(full);
          }
          return;
        }

        if (isLargeScaleMode) {
          // Normal Mode (disableRealtime): delta fetch lightweight columns only, zero answers & location
          const changedRows = await storageService.getOngoingExamResults(
            displayExam.code,
            {
              includeAnswers: false,
              updatedAfterIso: cursor,
            },
          );
          if (changedRows.length === 0 || isDisposed) return;

          advanceCursorFromResults(changedRows);
          setLocalResults((prev) => {
            const indexById = new Map<number, number>();
            prev.forEach((r, idx) => {
              if (typeof r.id === "number") indexById.set(r.id, idx);
            });

            let hasAnyChange = false;
            let next: Result[] | null = null;

            for (const changed of changedRows) {
              if (typeof changed.id === "number" && indexById.has(changed.id)) {
                const idx = indexById.get(changed.id)!;
                const currentItem = (next || prev)[idx];
                if (!isResultRowEqual(currentItem, changed)) {
                  if (!next) next = [...prev];
                  next[idx] = changed;
                  hasAnyChange = true;
                }
              } else {
                if (!next) next = [...prev];
                indexById.set(changed.id ?? -next.length - 1, next.length);
                next.push(changed);
                hasAnyChange = true;
              }
            }
            return hasAnyChange && next ? next : prev;
          });
          return;
        }

        // Realtime Mode Backup: delta query changed status/score since cursor
        const POLL_PAGE_SIZE = 1000;
        const changedServerRows: {
          id: number;
          status: string;
          score: number | null;
          correct_answers: number | null;
          updated_at: string;
        }[] = [];
        let from = 0;
        while (true) {
          const { data, error } = await supabase
            .from("results")
            .select("id, status, score, correct_answers, updated_at")
            .eq("exam_code", displayExam.code)
            .gt("updated_at", cursor)
            .range(from, from + POLL_PAGE_SIZE - 1);

          if (error || !data || data.length === 0) break;
          changedServerRows.push(...(data as any[]));
          if (data.length < POLL_PAGE_SIZE) break;
          from += POLL_PAGE_SIZE;
        }

        if (changedServerRows.length === 0 || isDisposed) return;

        let maxTs = 0;
        for (const r of changedServerRows) {
          if (r.updated_at) {
            const ts = new Date(r.updated_at).getTime();
            if (ts > maxTs) maxTs = ts;
          }
        }
        if (maxTs > 0) {
          lastPollCursorRef.current = new Date(
            Math.max(0, maxTs - 2000),
          ).toISOString();
        }

        const currentSnapshot = localResultsRef.current;
        const localMap = new Map<number, Result>();
        for (const r of currentSnapshot) {
          if (typeof r.id === "number") {
            localMap.set(r.id, r);
          }
        }
        const idsToFetch: number[] = [];
        const serverMap = new Map(
          changedServerRows.map((row) => [row.id, row]),
        );

        for (const serverRec of changedServerRows) {
          const localRec = localMap.get(serverRec.id);
          if (localRec) {
            if (
              localRec.status !== serverRec.status &&
              (serverRec.status === "completed" ||
                serverRec.status === "force_closed")
            ) {
              idsToFetch.push(serverRec.id);
            }
          } else {
            idsToFetch.push(serverRec.id);
          }
        }

        setLocalResults((prev) => {
          let hasAnyChange = false;
          const next = prev.map((localRec) => {
            if (typeof localRec.id !== "number") return localRec;
            const serverRec = serverMap.get(localRec.id);
            if (!serverRec) return localRec;
            const nextStatus = serverRec.status as
              | "in_progress"
              | "completed"
              | "force_closed";
            const nextScore = serverRec.score ?? 0;
            const nextCorrect = serverRec.correct_answers ?? 0;
            const nextTimestamp = serverRec.updated_at
              ? new Date(serverRec.updated_at).getTime()
              : localRec.timestamp;

            if (
              localRec.status === nextStatus &&
              (localRec.score ?? 0) === nextScore &&
              (localRec.correctAnswers ?? 0) === nextCorrect &&
              localRec.timestamp === nextTimestamp
            ) {
              return localRec;
            }
            hasAnyChange = true;
            return {
              ...localRec,
              status: nextStatus,
              score: nextScore,
              correctAnswers: nextCorrect,
              timestamp: nextTimestamp,
            };
          });
          return hasAnyChange ? next : prev;
        });

        if (idsToFetch.length > 0 && !isDisposed) {
          const DETAIL_BATCH = 200;
          const fetchedRows: Record<string, unknown>[] = [];
          for (let i = 0; i < idsToFetch.length; i += DETAIL_BATCH) {
            const { data: specificData } = await supabase
              .from("results")
              .select(
                "id, exam_code, student_id, student_name, class_name, status, score, correct_answers, total_questions, answers, updated_at",
              )
              .in("id", idsToFetch.slice(i, i + DETAIL_BATCH));
            if (specificData) {
              fetchedRows.push(
                ...(specificData as Record<string, unknown>[]),
              );
            }
          }

          if (fetchedRows.length > 0 && !isDisposed) {
            setLocalResults((current) => {
              const updated = [...current];
              fetchedRows.forEach((row) => {
                const mapped = storageService.mapRowToResult(row);
                const idx = updated.findIndex((r) => r.id === mapped.id);
                if (idx >= 0) updated[idx] = mapped;
                else updated.push(mapped);
              });
              return updated;
            });
          }
        }
      } catch (e) {
        console.error("Lightweight polling error", e);
      }
    };

    const pollInterval = setInterval(runLightweightPoll, 30000);
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        runLightweightPoll();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      isDisposed = true;
      clearInterval(pollInterval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [
    displayExam?.code,
    displayExam?.config?.disableRealtime,
    fetchLatest,
    advanceCursorFromResults,
  ]);

  useEffect(() => {
    if (!displayExam?.code) return;

    const examCode = displayExam.code;

    if (displayExam.config?.disableRealtime !== false) {
      console.log("Realtime disabled (Normal Mode). Relying on polling.");
      return;
    }

    const monitorChannel = supabase
      .channel(`exam-room-${examCode}`)
      .on("presence", { event: "sync" }, () => {
        const newState = monitorChannel.presenceState();
        const onlineMap: Record<string, boolean> = {};
        for (const key of Object.keys(newState)) {
          onlineMap[key] = true;
        }
        setOnlineStudents(onlineMap);
      })
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "results",
          filter: `exam_code=eq.${examCode}`,
        },
        (payload) => {
          const newData = payload.new as Record<string, unknown>;
          if (newData && newData.id) {
            setLocalResults((current) => {
              const mapped = storageService.mapRowToResult(newData);
              if (current.some((r) => r.id === mapped.id)) return current;
              return [...current, mapped];
            });
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "results",
          filter: `exam_code=eq.${examCode}`,
        },
        (payload) => {
          const oldData = payload.old as Record<string, unknown>;
          if (oldData && oldData.id) {
            setLocalResults((current) =>
              current.filter((r) => r.id !== oldData.id),
            );
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "results",
          filter: `exam_code=eq.${examCode}`,
        },
        (payload) => {
          const newData = payload.new as Record<string, unknown>;
          if (newData && newData.id) {
            setLocalResults((current) => {
              const updated = [...current];
              const i = updated.findIndex((r) => r.id === newData.id);
              if (i >= 0) {
                const old = updated[i];
                updated[i] = {
                  ...old,
                  status:
                    newData.status !== undefined
                      ? (newData.status as any)
                      : old.status,
                  score:
                    newData.score !== undefined
                      ? (newData.score as number)
                      : old.score,
                  correctAnswers:
                    newData.correct_answers !== undefined
                      ? (newData.correct_answers as number)
                      : old.correctAnswers,
                  totalQuestions:
                    newData.total_questions !== undefined
                      ? (newData.total_questions as number)
                      : old.totalQuestions,
                  answers:
                    newData.answers !== undefined
                      ? (newData.answers as Record<string, string>)
                      : old.answers,
                  activityLog:
                    newData.activity_log !== undefined
                      ? (newData.activity_log as string[])
                      : old.activityLog,
                  timestamp:
                    newData.updated_at !== undefined
                      ? new Date(newData.updated_at as string).getTime()
                      : old.timestamp,
                  location:
                    newData.location !== undefined
                      ? (newData.location as any)
                      : old.location,
                };
                return updated;
              }
              return current;
            });
            if (!localResultsRef.current.some((r) => r.id === newData.id)) {
              setTimeout(() => fetchLatest(true), 100);
            }
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "exams",
          filter: `code=eq.${examCode}`,
        },
        (payload) => {
          const newConfig = (
            payload.new as { config?: Record<string, unknown> }
          )?.config;
          if (newConfig && typeof newConfig === "object" && !Array.isArray(newConfig)) {
            const nextJson = JSON.stringify(newConfig);
            if (nextJson !== lastConfigJsonRef.current) {
              lastConfigJsonRef.current = nextJson;
              setDisplayExam((prev) =>
                prev
                  ? {
                      ...prev,
                      config: {
                        ...prev.config,
                        ...(newConfig as Partial<Exam["config"]>),
                      },
                    }
                  : null,
              );
            }
          }
        },
      )
      .on("broadcast", { event: "student_progress" }, (payload) => {
        const { studentId, answeredCount, totalQuestions, timestamp } =
          payload.payload;
        broadcastProgressRef.current[studentId] = {
          answered: answeredCount,
          total: totalQuestions,
          timestamp,
        };
        setBroadcastCounts((prev) => {
          const existing = prev[studentId];
          if (
            existing &&
            existing.answered === answeredCount &&
            existing.total === totalQuestions
          ) {
            return prev;
          }
          return {
            ...prev,
            [studentId]: { answered: answeredCount, total: totalQuestions },
          };
        });
        setOnlineStudents((prev) =>
          prev[studentId] ? prev : { ...prev, [studentId]: true },
        );
        setLocalResults((prev) => {
          const idx = prev.findIndex((r) => r.student.studentId === studentId);
          if (
            idx >= 0 &&
            prev[idx].status === "in_progress" &&
            prev[idx].timestamp !== timestamp
          ) {
            const updated = [...prev];
            updated[idx] = {
              ...updated[idx],
              timestamp,
            };
            return updated;
          }
          return prev;
        });
      })
      .on("broadcast", { event: "student_submitted" }, (payload) => {
        console.log("Realtime broadcast: student_submitted");
        const studentId = payload.payload?.studentId;
        if (studentId) {
          supabase
            .from("results")
            .select(
              "id, exam_code, student_id, student_name, class_name, status, score, correct_answers, total_questions, answers, updated_at",
            )
            .eq("exam_code", examCode)
            .eq("student_id", studentId)
            .order("updated_at", { ascending: false })
            .limit(1)
            .then(({ data: specificData }) => {
              if (specificData && specificData.length > 0) {
                setLocalResults((current) => {
                  const updated = [...current];
                  const mapped = storageService.mapRowToResult(specificData[0]);
                  const i = updated.findIndex((r) => r.id === mapped.id);
                  if (i >= 0) updated[i] = mapped;
                  else updated.push(mapped);
                  return updated;
                });
              }
            });
        }
      })
      .subscribe((status) => {
        console.log(`Realtime channel status for ${examCode}:`, status);
      });

    resultChannelRef.current = monitorChannel;

    return () => {
      console.log(`Cleaning up realtime channel for ${examCode}`);
      supabase.removeChannel(monitorChannel);
    };
  }, [
    displayExam?.code,
    displayExam?.config?.disableRealtime,
    fetchLatest,
    isPremium,
  ]);

  const effectiveRegisteredStudents = useMemo(() => {
    const fromConfig = displayExam?.config?.registeredStudents;
    if (fromConfig && fromConfig.length > 0) return fromConfig;
    return fallbackRegisteredStudents;
  }, [displayExam?.config?.registeredStudents, fallbackRegisteredStudents]);

  // O(N) merge of active/completed participants + unjoined registered students ONLY (zero synthetic 1..maxAbsent rows)
  const mergedResults = useMemo(() => {
    if (!effectiveRegisteredStudents || effectiveRegisteredStudents.length === 0) {
      return localResults;
    }

    const joinedFullBuckets = new Map<string, Result[]>();
    const joinedNoAbsBuckets = new Map<string, Result[]>();

    for (const r of localResults) {
      const nameTok = normalizeTextToken(r.student.fullName);
      const classTok = normalizeClassToken(r.student.class);
      const absTok = normalizeAbsentNumber(r.student.absentNumber);
      if (nameTok && classTok) {
        const noAbsKey = `${nameTok}::${classTok}`;
        const listNoAbs = joinedNoAbsBuckets.get(noAbsKey);
        if (listNoAbs) listNoAbs.push(r);
        else joinedNoAbsBuckets.set(noAbsKey, [r]);

        if (absTok) {
          const fullKey = `${noAbsKey}::${absTok}`;
          const listFull = joinedFullBuckets.get(fullKey);
          if (listFull) listFull.push(r);
          else joinedFullBuckets.set(fullKey, [r]);
        }
      }
    }

    const seenRegisteredKeys = new Set<string>();
    const unjoinedRegistered: Result[] = [];
    const examCode = displayExam?.code || "";
    const defaultAuthorSchool = displayExam?.authorSchool || "";

    effectiveRegisteredStudents.forEach((reg, idx) => {
      const rawName = (reg.student_name || reg.fullName || "").trim();
      if (!rawName) return;

      const rawClass = reg.class_name || reg.className || "";
      const parsedClass = stripClassCapacity(rawClass);
      const cleanClass = (parsedClass.className || rawClass || "").trim() || "Lainnya";
      const cleanSchool = (
        reg.school_name ||
        reg.schoolName ||
        parsedClass.schoolName ||
        defaultAuthorSchool ||
        ""
      ).trim();
      const rawAbsent = String(reg.absent_number ?? reg.absentNumber ?? "").trim();

      const nameTok = normalizeTextToken(rawName);
      const classTok = normalizeClassToken(cleanClass);
      const absTok = normalizeAbsentNumber(rawAbsent);
      const schoolTok = normalizeTextToken(cleanSchool);

      const dedupKey = `${schoolTok}::${nameTok}::${classTok}::${absTok}`;
      if (seenRegisteredKeys.has(dedupKey)) return;
      seenRegisteredKeys.add(dedupKey);

      const candidate: StudentIdentityCandidate = {
        fullName: rawName,
        class: cleanClass,
        absentNumber: rawAbsent,
        schoolName: cleanSchool,
      };

      const noAbsKey = `${nameTok}::${classTok}`;
      let alreadyJoined = false;

      if (absTok) {
        const bucket = joinedFullBuckets.get(`${noAbsKey}::${absTok}`);
        if (bucket && bucket.some((r) => isSameStudentIdentity(r.student, candidate))) {
          alreadyJoined = true;
        }
      } else {
        const bucket = joinedNoAbsBuckets.get(noAbsKey);
        if (
          bucket &&
          bucket.some((r) => {
            const rSchool = normalizeTextToken(r.student.schoolName);
            return !schoolTok || !rSchool || rSchool === schoolTok;
          })
        ) {
          alreadyJoined = true;
        }
      }

      if (alreadyJoined) return;

      unjoinedRegistered.push({
        id: undefined,
        isPlaceholder: true,
        student: {
          studentId: `registered-${examCode}-${idx}-${classTok}-${absTok || "na"}`,
          fullName: rawName,
          schoolName: cleanSchool,
          class: cleanClass,
          absentNumber: rawAbsent || "-",
        },
        examCode,
        answers: {},
        score: 0,
        totalQuestions: 0,
        correctAnswers: 0,
        status: undefined,
      });
    });

    if (unjoinedRegistered.length === 0) return localResults;
    return [...localResults, ...unjoinedRegistered];
  }, [
    localResults,
    effectiveRegisteredStudents,
    displayExam?.code,
    displayExam?.authorSchool,
  ]);

  const absentDigitResolver = useMemo(
    () =>
      createAbsentDigitResolver(
        mergedResults,
        displayExam?.config?.targetClasses,
      ),
    [mergedResults, displayExam?.config?.targetClasses],
  );

  const getAbsentDisplayInfo = useCallback(
    (r: Result): ResolvedAbsentInfo => {
      const digits = absentDigitResolver(
        r.student.class,
        r.student.schoolName,
      );
      return resolveAbsentInfo(r.student.absentNumber, digits);
    },
    [absentDigitResolver],
  );

  const schoolScopedResults = useMemo(() => {
    if (!selectedSchool || selectedSchool === "ALL") return mergedResults;
    const selectedSchoolTok = normalizeTextToken(selectedSchool);
    return mergedResults.filter((r) => {
      const rawSchool = r.student.schoolName || "Lainnya";
      return (
        rawSchool === selectedSchool ||
        normalizeTextToken(rawSchool) === selectedSchoolTok
      );
    });
  }, [mergedResults, selectedSchool]);

  const targetClasses = displayExam?.config?.targetClasses;

  const uniqueClassesInResults = useMemo(() => {
    const classByToken = new Map<string, string>();
    for (const r of schoolScopedResults) {
      const cleanCls =
        extractCleanClassLabel(r.student.class, r.student.schoolName) ||
        "Lainnya";
      const tok = normalizeClassToken(cleanCls) || cleanCls.toLowerCase();
      if (!classByToken.has(tok)) {
        classByToken.set(tok, cleanCls);
      }
    }
    if (targetClasses) {
      targetClasses.forEach((tc) => {
        const parsed = stripClassCapacity(String(tc));
        const cls = extractCleanClassLabel(
          parsed.className || String(tc),
          parsed.schoolName,
        );
        const sch = parsed.schoolName;
        if (
          !selectedSchool ||
          selectedSchool === "ALL" ||
          !sch ||
          normalizeTextToken(sch) === normalizeTextToken(selectedSchool)
        ) {
          if (cls) {
            const tok = normalizeClassToken(cls) || cls.toLowerCase();
            if (!classByToken.has(tok)) {
              classByToken.set(tok, cls);
            }
          }
        }
      });
    }
    return Array.from(classByToken.values()).sort((a, b) =>
      compareClassNames(a, b),
    );
  }, [schoolScopedResults, targetClasses, selectedSchool]);

  const uniqueSchoolsInResults = useMemo(() => {
    const schoolByToken = new Map<string, string>();
    for (const r of mergedResults) {
      const cleanSchool =
        (r.student.schoolName || "").trim().replace(/\s+/g, " ") || "Lainnya";
      const tok = normalizeTextToken(cleanSchool);
      if (!schoolByToken.has(tok)) {
        schoolByToken.set(tok, cleanSchool);
      }
    }
    return Array.from(schoolByToken.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
    );
  }, [mergedResults]);

  const classCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    const labelByToken = new Map<string, string>();
    for (const clsLabel of uniqueClassesInResults) {
      const tok = normalizeClassToken(clsLabel) || clsLabel.toLowerCase();
      labelByToken.set(tok, clsLabel);
    }
    schoolScopedResults.forEach((r) => {
      const cleanCls =
        extractCleanClassLabel(r.student.class, r.student.schoolName) ||
        "Lainnya";
      const tok = normalizeClassToken(cleanCls) || cleanCls.toLowerCase();
      const canonical = labelByToken.get(tok) || cleanCls;
      counts[canonical] = (counts[canonical] || 0) + 1;
    });
    return counts;
  }, [schoolScopedResults, uniqueClassesInResults]);

  const scopedResults = useMemo(() => {
    if (!selectedClass || selectedClass === "ALL") return schoolScopedResults;
    const selectedTok =
      normalizeClassToken(selectedClass) || selectedClass.toLowerCase();
    return schoolScopedResults.filter((r) => {
      const cleanCls =
        extractCleanClassLabel(r.student.class, r.student.schoolName) ||
        "Lainnya";
      const rowTok = normalizeClassToken(cleanCls) || cleanCls.toLowerCase();
      return cleanCls === selectedClass || rowTok === selectedTok;
    });
  }, [schoolScopedResults, selectedClass]);

  const totalScopedCount = scopedResults.length;

  const sortedResults = useMemo(() => {
    let filtered = scopedResults;
    if (statusFilter === "LOCKED") {
      filtered = scopedResults.filter((r) => r.status === "force_closed");
    } else if (statusFilter === "ONLINE") {
      filtered = scopedResults.filter((r) => r.status === "in_progress");
    } else if (statusFilter === "COMPLETED") {
      filtered = scopedResults.filter((r) => r.status === "completed");
    }

    return [...filtered].sort((a, b) => {
      const schoolA = normalizeTextToken(a.student.schoolName);
      const schoolB = normalizeTextToken(b.student.schoolName);
      const schoolCompare = schoolA.localeCompare(schoolB, undefined, {
        numeric: true,
        sensitivity: "base",
      });
      if (schoolCompare !== 0) return schoolCompare;

      if (sortMode === "CLASS_ABSENT") {
        const classCompare = compareClassNames(
          a.student.class,
          b.student.class,
          a.student.schoolName,
          b.student.schoolName,
        );
        if (classCompare !== 0) return classCompare;
      }

      const absCompare = compareAbsentByDigits(
        a.student.absentNumber,
        b.student.absentNumber,
        absentDigitResolver(a.student.class, a.student.schoolName),
        absentDigitResolver(b.student.class, b.student.schoolName),
      );
      if (absCompare !== 0) return absCompare;

      if (sortMode === "ABSENT_ONLY") {
        const classCompare = compareClassNames(
          a.student.class,
          b.student.class,
          a.student.schoolName,
          b.student.schoolName,
        );
        if (classCompare !== 0) return classCompare;
      }

      return (a.student.fullName || "").localeCompare(
        b.student.fullName || "",
        undefined,
        { sensitivity: "base" },
      );
    });
  }, [scopedResults, statusFilter, sortMode, absentDigitResolver]);

  const handleGenerateToken = async (
    studentId: string,
    studentName: string,
  ) => {
    if (processingIdsRef.current.has(studentId)) return;
    processingIdsRef.current.add(studentId);
    try {
      const token = await storageService.generateUnlockToken(
        displayExam?.code || "",
        studentId,
        proctorToken,
      );
      setGeneratedTokenData({ name: studentName, token });
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : "Gagal membuat token akses.";
      setAlertDialog({ isOpen: true, message: msg });
    } finally {
      setTimeout(() => processingIdsRef.current.delete(studentId), 1000);
    }
  };

  const handleUnlockWithoutCode = (
    studentId: string,
    studentName: string,
    options?: { isDeviceReset?: boolean },
  ) => {
    if (processingIdsRef.current.has(studentId)) return;
    const isDeviceReset = Boolean(options?.isDeviceReset);
    setConfirmDialog({
      isOpen: true,
      message: isDeviceReset
        ? `Reset kunci perangkat untuk "${studentName}" agar siswa dapat melanjutkan ujian tanpa kode?`
        : `Izinkan "${studentName}" melanjutkan ujian tanpa kode? Siswa dapat langsung melanjutkan pengerjaan setelah kunci dibuka.`,
      onConfirm: async () => {
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        if (processingIdsRef.current.has(studentId)) return;
        processingIdsRef.current.add(studentId);
        try {
          await storageService.unlockStudentExam(
            displayExam?.code || "",
            studentId,
            proctorToken,
          );
          await fetchLatest(true);
          setAlertDialog({
            isOpen: true,
            message: isDeviceReset
              ? `Kunci perangkat "${studentName}" berhasil direset. Siswa dapat melanjutkan tanpa kode.`
              : `Kunci sesi "${studentName}" berhasil dibuka. Siswa dapat langsung melanjutkan ujian tanpa kode.`,
          });
        } catch (err) {
          const msg =
            err instanceof Error && err.message
              ? err.message
              : "Gagal membuka kunci sesi siswa.";
          setAlertDialog({ isOpen: true, message: msg });
        } finally {
          setTimeout(() => processingIdsRef.current.delete(studentId), 1000);
        }
      },
    });
  };

  const handleUpdateStudentSubmit = async (updated: EditingStudentData) => {
    try {
      await storageService.updateStudentData(updated.id, updated.studentId, {
        fullName: updated.fullName,
        schoolName: updated.schoolName,
        class: updated.class,
        absentNumber: updated.absentNumber,
      });
      fetchLatest(true);
      setEditingStudent(null);
      setAlertDialog({ isOpen: true, message: "Data siswa berhasil diperbarui." });
    } catch (e) {
      console.error(e);
      setAlertDialog({ isOpen: true, message: "Gagal memperbarui data siswa." });
    }
  };

  const handleDeleteStudent = (
    studentId: string,
    studentName: string,
  ) => {
    setConfirmDialog({
      isOpen: true,
      message: `Apakah Anda yakin ingin menghapus data siswa "${studentName}"? Data yang dihapus tidak dapat dikembalikan.`,
      onConfirm: async () => {
        try {
          await storageService.deleteStudentResult(
            displayExam?.code || "",
            studentId,
          );
          setLocalResults((prev) =>
            prev.filter((r) => r.student.studentId !== studentId),
          );
          fetchLatest(true);
          setAlertDialog({ isOpen: true, message: "Data siswa berhasil dihapus." });
        } catch (e) {
          console.error(e);
          setAlertDialog({ isOpen: true, message: "Gagal menghapus data siswa." });
        }
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
      }
    });
  };

  const handleFinishStudentExam = async (
    studentId: string,
    studentName: string,
  ) => {
    setConfirmDialog({
      isOpen: true,
      message: `Apakah Anda yakin ingin menghentikan ujian untuk "${studentName}"? Siswa tidak akan bisa melanjutkan lagi.`,
      onConfirm: async () => {
        try {
          await storageService.finishStudentExam(
            displayExam?.code || "",
            studentId,
            proctorToken,
          );
          fetchLatest(true);
          setAlertDialog({ isOpen: true, message: "Ujian siswa berhasil dihentikan." });
        } catch (e) {
          console.error(e);
          setAlertDialog({ isOpen: true, message: "Gagal menghentikan ujian." });
        }
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
      }
    });
  };

  const handleFinishAllExams = () => {
    if (!displayExam?.code) return;

    const activeCount = localResults.filter(
      (r) => r.status === "in_progress" || r.status === "force_closed",
    ).length;

    let confirmMsg = `Apakah Anda yakin ingin menghentikan ujian secara keseluruhan? SEMUA (${activeCount}) siswa akan dipaksa selesai dan ujian ini akan dipindahkan ke tab 'Ujian Selesai'.`;
    
    if (activeCount === 0) {
      confirmMsg =
        "Semua siswa telah selesai. Apakah Anda yakin ingin menutup ujian ini dan memindahkannya ke tab 'Ujian Selesai'?";
    } else {
      confirmMsg = `PERHATIAN: Masih ada ${activeCount} siswa yang sedang mengerjakan atau sesi terkunci. Menghentikan ujian akan memaksa pengumpulan jawaban mereka secara otomatis. Lanjutkan?`;
    }

    setConfirmDialog({
      isOpen: true,
      message: confirmMsg,
      onConfirm: async () => {
        setIsRefreshing(true);
        const now = new Date();
        const isoNow = now.toISOString();
        const timeNow = formatTimeInIndonesianTimezone(
          now,
          displayExam.config?.timezone || "WIB",
        );

        const hasValidCurrentQuestions = hasValidExamQuestions(displayExam.questions);
        const finishedExam: Exam = {
          ...displayExam,
          questions: hasValidCurrentQuestions ? displayExam.questions : [],
          questionsDeferred: !hasValidCurrentQuestions,
          config: {
            ...displayExam.config,
            isFinished: true,
            endDate: isoNow,
            endTime: timeNow,
          },
        };

        // 1. Snapshot previous results and optimistically mark active results as completed
        const prevResults = localResults;
        setLocalResults((prev) =>
          prev.map((r) =>
            r.status === "in_progress" || r.status === "force_closed"
              ? { ...r, status: "completed" as const }
              : r,
          ),
        );

        // 2. Dismiss confirm dialog immediately
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));

        // 3. Stop exam overall in backend & local cache
        let resolvedFinishedExam: Exam = finishedExam;
        try {
          const stopped = await storageService.stopExamOverall(displayExam.code, finishedExam);
          if (stopped) {
            resolvedFinishedExam = stopped;
          }
        } catch (e) {
          console.error("Failed to stop exam overall:", e);
          setLocalResults(prevResults);
          const message =
            e instanceof Error && e.message
              ? e.message
              : "Gagal menghentikan ujian. Periksa koneksi Anda dan coba lagi.";
          setAlertDialog({ isOpen: true, message });
          return;
        } finally {
          setIsRefreshing(false);
        }

        // 4. Notify parent dashboard to update state, close modal, and switch to Selesai tab
        if (onExamFinished) {
          onExamFinished(resolvedFinishedExam);
        } else {
          onClose();
        }
      },
    });
  };

  const handleAddTimeSubmit = async () => {
    if (!displayExam?.code) return;
    if (
      typeof addTimeValue !== "number" ||
      !Number.isFinite(addTimeValue) ||
      addTimeValue <= 0
    ) {
      setAlertDialog({
        isOpen: true,
        message: "Masukkan jumlah menit tambahan yang valid (lebih dari 0).",
      });
      return;
    }
    try {
      await storageService.extendExamTime(displayExam.code, Math.floor(addTimeValue));
      fetchLatest(true);
      setIsAddTimeOpen(false);
      setAddTimeValue("");
    } catch (err) {
      setAlertDialog({
        isOpen: true,
        message: err instanceof Error && err.message ? err.message : "Gagal memperpanjang waktu ujian.",
      });
    }
  };

  const getRelativeTime = useCallback((timestamp?: number) => {
    if (!timestamp) return "-";
    const diff = Math.floor((Date.now() - timestamp) / 1000);
    if (diff < 60) return "Baru saja";
    if (diff < 3600) return `${Math.floor(diff / 60)}m lalu`;
    return `${Math.floor(diff / 3600)}j lalu`;
  }, []);

  const proctorCollab = useMemo(() => {
    const collabs = displayExam?.config?.collaborators || [];
    return collabs.find((c) => c.role === "viewer");
  }, [displayExam?.config?.collaborators]);

  const publicCollab = useMemo(() => {
    const collabs = displayExam?.config?.collaborators || [];
    return collabs.find((c) => c.role === "public");
  }, [displayExam?.config?.collaborators]);

  const proctorCollabToken = proctorCollab?.token;
  const publicCollabToken = publicCollab?.token;

  const proctorUrl = useMemo(() => {
    if (typeof window !== "undefined" && currentExamCode && proctorCollabToken) {
      return `${window.location.origin}/?collab_code=${currentExamCode}&collab_token=${proctorCollabToken}`;
    }
    return "";
  }, [currentExamCode, proctorCollabToken]);

  const liveUrl = useMemo(() => {
    if (typeof window !== "undefined" && currentExamCode && publicCollabToken) {
      return `${window.location.origin}/?collab_code=${currentExamCode}&collab_token=${publicCollabToken}`;
    }
    return "";
  }, [currentExamCode, publicCollabToken]);

  const joinUrl = useMemo(() => {
    if (typeof window !== "undefined" && currentExamCode) {
      return `${window.location.origin}/?join=${currentExamCode}`;
    }
    return "";
  }, [currentExamCode]);

  const isLargeScale = displayExam?.config?.disableRealtime !== false;

  const lockedCount = useMemo(
    () => scopedResults.filter((r) => r.status === "force_closed").length,
    [scopedResults],
  );
  const onlineCount = useMemo(
    () => scopedResults.filter((r) => r.status === "in_progress").length,
    [scopedResults],
  );
  const completedCount = useMemo(
    () => scopedResults.filter((r) => r.status === "completed").length,
    [scopedResults],
  );

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const drainState = useMemo(
    () => analyzeExamSubmissionDrainState(displayExam, scopedResults, nowMs),
    [displayExam, scopedResults, nowMs],
  );

  useEffect(() => {
    if (!drainState.hasEnded) return;
    if (!drainState.isWithinCoolingDownWindow && drainState.pendingCount === 0) {
      return;
    }
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 5000);
    return () => clearInterval(timer);
  }, [drainState.hasEnded, drainState.isWithinCoolingDownWindow, drainState.pendingCount]);

  const filterKey = `${selectedClass}_${selectedSchool}_${statusFilter}_${searchQuery}_${displayExam?.code}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey);
    setCurrentPage(1);
  }

  const filteredSortedResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedResults;
    return sortedResults.filter((r) => {
      const name = (r.student.fullName || "").toLowerCase();
      const sid = (r.student.studentId || "").toLowerCase();
      const abs = (r.student.absentNumber || "").toLowerCase();
      const absDisplay = getAbsentDisplayInfo(r).display.toLowerCase();
      const cls = (r.student.class || "").toLowerCase();
      const sch = (r.student.schoolName || "").toLowerCase();
      return (
        name.includes(q) ||
        sid.includes(q) ||
        abs.includes(q) ||
        absDisplay.includes(q) ||
        cls.includes(q) ||
        sch.includes(q)
      );
    });
  }, [sortedResults, searchQuery, getAbsentDisplayInfo]);

  const totalFilteredCount = filteredSortedResults.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredCount / PAGE_SIZE));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  if (currentPage > totalPages) {
    setCurrentPage(totalPages);
  }

  const paginatedResults = useMemo(() => {
    const start = (safeCurrentPage - 1) * PAGE_SIZE;
    return filteredSortedResults.slice(start, start + PAGE_SIZE);
  }, [filteredSortedResults, safeCurrentPage]);

  return {
    // State
    displayExam,
    selectedClass,
    selectedSchool,
    statusFilter,
    sortMode,
    searchQuery,
    currentPage: safeCurrentPage,
    pageSize: PAGE_SIZE,
    totalPages,
    totalFilteredCount,
    paginatedResults,
    localResults,
    schoolScopedResults,
    scopedResults,
    totalScopedCount,
    classCounts,
    isInitialLoading,
    loadError,
    isRefreshing,
    isAddTimeOpen,
    addTimeValue,
    isShareModalOpen,
    isJoinQrModalOpen,
    isGuideModalOpen,
    generatedTokenData,
    editingStudent,
    onlineStudents,
    broadcastCounts,

    // Setter / UI helper methods
    setSelectedClass,
    setSelectedSchool,
    setStatusFilter,
    setSortMode,
    setSearchQuery,
    setCurrentPage,
    setIsAddTimeOpen,
    setAddTimeValue,
    setIsShareModalOpen,
    setIsJoinQrModalOpen,
    setIsGuideModalOpen,
    setEditingStudent,
    setGeneratedTokenData,

    isPrintModalOpen,
    setIsPrintModalOpen,
    isKisiKisiModalOpen,
    setIsKisiKisiModalOpen,
    kisiKisiQuestions,
    confirmDialog,
    setConfirmDialog,
    alertDialog,
    setAlertDialog,
    // Async / Actions functions
    fetchLatest,
    handleGenerateToken,
    handleUnlockWithoutCode,
    handleUpdateStudentSubmit,
    handleDeleteStudent,
    handleFinishStudentExam,
    handleFinishAllExams,
    handleAddTimeSubmit,
    getRelativeTime,

    // Cached / Computed
    proctorUrl,
    liveUrl,
    joinUrl,
    isLargeScale,
    lockedCount,
    onlineCount,
    completedCount,
    drainState,
    sortedResults,
    uniqueClassesInResults,
    uniqueSchoolsInResults,
    getAbsentDisplayInfo,
  };
};
