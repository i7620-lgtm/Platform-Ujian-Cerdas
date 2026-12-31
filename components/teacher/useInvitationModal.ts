import { useEffect, useCallback, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { storageService } from "../../services/storage";
import { offlineService } from "../../services/offline";
import type { Exam, ExamConfig, Question } from "../../types";
import { parseTimeMinutes } from "../../utils/scheduleUtils";
import {
  detectUserIndonesianTimezone,
  getStudentTimezoneNotice,
} from "../../utils/timezoneUtils";
import {
  extractLocalExamDate,
  getExamDateBounds,
} from "./sessionDateUtils";
import {
  computeInvitationCountdown,
  type CountdownParts,
} from "./invitationCountdownUtils";
import {
  downloadStudentDataTemplate,
  parseStudentDataExcel,
  type StudentExcelRecord as Student,
} from "./studentDataUtils";
import {
  mergeSchoolRegistrationIntoConfig,
  mergeSupplementalSchoolDataIntoConfig,
} from "./schoolSessionUtils";
import { showAlertModal, showToast } from "../../stores/feedbackStore";

export type TimeLeft = CountdownParts;

export interface ClassSessionAssignment {
  mode: "existing" | "new";
  existingSessionId?: string;
  newSessionDate?: string;
  newSessionStartTime?: string;
  newSessionEndTime?: string;
}

export type { Student };

interface UseInvitationModalProps {
  isOpen: boolean;
  exam?: Exam | null;
  onClose: () => void;
}

export const useInvitationModal = ({
  isOpen,
  exam,
  onClose,
}: UseInvitationModalProps) => {
  const [isStarted, setIsStarted] = useState(() =>
    exam ? computeInvitationCountdown(exam.config, Date.now()).isStarted : false,
  );
  const [showKisiKisi, setShowKisiKisi] = useState(false);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showSchoolsModal, setShowSchoolsModal] = useState(false);
  const [examOverride, setExamOverride] = useState<{
    source: Exam;
    value: Exam;
  } | null>(null);
  const [loadedKisiKisi, setLoadedKisiKisi] = useState<{
    code: string;
    items: Question[];
  } | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [parsedSchoolName, setParsedSchoolName] = useState("");
  const [parsedClasses, setParsedClasses] = useState<string[]>([]);
  const [selectedClass, setSelectedClass] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [classSessionAssignments, setClassSessionAssignments] = useState<
    Record<string, ClassSessionAssignment>
  >({});
  const hydratingCodeRef = useRef<string | null>(null);
  const hasLocalRegistrationOverrideRef = useRef(false);

  const liveExam = useMemo(() => {
    if (!exam) return null;
    if (examOverride && examOverride.source === exam) {
      return examOverride.value;
    }
    return exam;
  }, [exam, examOverride]);

  const effectiveExamCode = (liveExam?.code || exam?.code || "").trim().toUpperCase();
  const effectiveExamStatus = liveExam?.status || exam?.status || "PUBLISHED";
  const hasEmbeddedQuestions = Boolean(
    !liveExam?.questionsDeferred &&
      Array.isArray(liveExam?.questions) &&
      liveExam.questions.length > 0,
  );

  const kisiKisiQuestions = useMemo<Question[]>(() => {
    if (hasEmbeddedQuestions && liveExam?.questions) {
      return liveExam.questions;
    }
    if (loadedKisiKisi && loadedKisiKisi.code === effectiveExamCode) {
      return loadedKisiKisi.items;
    }
    return [];
  }, [hasEmbeddedQuestions, liveExam?.questions, loadedKisiKisi, effectiveExamCode]);

  const isLoadingQuestions = Boolean(
    isOpen &&
      showKisiKisi &&
      effectiveExamCode &&
      !hasEmbeddedQuestions &&
      loadedKisiKisi?.code !== effectiveExamCode,
  );

  // Live hydrate fresh registered schools, classes, students, and dailySessions whenever modal opens
  useEffect(() => {
    if (!isOpen || !exam?.code) return;
    let cancelled = false;
    hasLocalRegistrationOverrideRef.current = false;
    const targetCode = exam.code.trim().toUpperCase();

    const hydrateFreshParticipants = async () => {
      try {
        const isDraft = exam.status === "DRAFT";
        const [metaRes, studentsRes] = await Promise.all([
          fetch(
            `/api/exam-content/${encodeURIComponent(targetCode)}/meta?fresh=1&preview=${isDraft ? "true" : "false"}`,
            { cache: "no-store" },
          )
            .then(async (r) => {
              const ct = r.headers.get("content-type") || "";
              if (!r.ok || !ct.includes("application/json")) return null;
              return r.json();
            })
            .catch(() => null),
          (async () => {
            try {
              const PAGE_SIZE = 1000;
              const allRows: Array<{
                school_name?: string | null;
                class_name?: string | null;
                student_name?: string | null;
                absent_number?: string | null;
              }> = [];
              let from = 0;
              while (true) {
                const { data, error } = await supabase
                  .from("registered_students")
                  .select("school_name, class_name, student_name, absent_number")
                  .eq("exam_code", targetCode)
                  .range(from, from + PAGE_SIZE - 1);
                if (error || !Array.isArray(data) || data.length === 0) break;
                allRows.push(...data);
                if (data.length < PAGE_SIZE) break;
                from += data.length;
              }
              return allRows;
            } catch {
              return [];
            }
          })(),
        ]);

        let serverConfig: Record<string, any> | null =
          metaRes && metaRes.success && metaRes.config ? metaRes.config : null;

        if (!serverConfig) {
          const { data: pubMetaData, error: pubMetaError } = await supabase.rpc(
            "get_exam_public_metadata",
            { p_exam_code: targetCode },
          );
          if (!pubMetaError && pubMetaData && (pubMetaData as { config?: Record<string, any> }).config) {
            serverConfig = (pubMetaData as { config: Record<string, any> }).config;
          } else if (pubMetaError) {
            const { data: fallbackRow } = await supabase
              .from("exams")
              .select("config")
              .eq("code", targetCode)
              .maybeSingle();
            if (fallbackRow?.config) {
              serverConfig = fallbackRow.config as Record<string, any>;
            }
          }
        }

        if (cancelled || hasLocalRegistrationOverrideRef.current) return;
        if (!serverConfig && studentsRes.length === 0) return;

        setExamOverride((prev) => {
          if (hasLocalRegistrationOverrideRef.current) return prev;
          const base = prev && prev.source === exam ? prev.value : exam;
          const baseVer =
            typeof base.config?.version === "number" ? base.config.version : 0;
          const srvVer =
            typeof serverConfig?.version === "number" ? serverConfig.version : 0;

          const baseConfig =
            serverConfig && srvVer >= baseVer
              ? { ...(base.config || {}), ...serverConfig }
              : { ...(serverConfig || {}), ...(base.config || {}) };

          const mergedConfig = mergeSupplementalSchoolDataIntoConfig(
            baseConfig,
            [],
            studentsRes,
          ) as ExamConfig;

          // Seamlessly sync newly discovered schools/classes into Supabase exams table if caller is authenticated author
          const hasMoreClasses =
            (mergedConfig.targetClasses?.length || 0) >
            ((exam.config?.targetClasses as any[])?.length || 0);
          const hasMoreStudents =
            (mergedConfig.registeredStudents?.length || 0) >
            ((exam.config?.registeredStudents as any[])?.length || 0);

          if ((hasMoreClasses || hasMoreStudents) && exam.authorId) {
            void supabase.auth.getSession().then(({ data: authData }) => {
              if (authData?.session?.user?.id === exam.authorId) {
                void supabase
                  .from("exams")
                  .update({ config: mergedConfig })
                  .eq("code", targetCode);
              }
            });
          }

          return {
            source: exam,
            value: {
              ...base,
              config: mergedConfig,
              version:
                typeof mergedConfig.version === "number"
                  ? mergedConfig.version
                  : base.version,
            },
          };
        });
      } catch {
        // Non-fatal; keep existing exam config
      }
    };

    void hydrateFreshParticipants();
    return () => {
      cancelled = true;
    };
  }, [isOpen, exam]);

  // Load public Kisi-Kisi metadata safely whenever user opens Baca Kisi-Kisi (works for students, guests, & owners)
  useEffect(() => {
    if (!isOpen || !showKisiKisi || !effectiveExamCode || hasEmbeddedQuestions) return;
    if (
      loadedKisiKisi?.code === effectiveExamCode ||
      hydratingCodeRef.current === effectiveExamCode
    ) {
      return;
    }

    let cancelled = false;
    hydratingCodeRef.current = effectiveExamCode;
    const isDraft = effectiveExamStatus === "DRAFT";

    storageService
      .getExamKisiKisi(effectiveExamCode, isDraft, liveExam || exam)
      .then((items) => {
        if (cancelled) return;
        if (hydratingCodeRef.current === effectiveExamCode) {
          hydratingCodeRef.current = null;
        }
        setLoadedKisiKisi({ code: effectiveExamCode, items });
      })
      .catch(() => {
        if (!cancelled) {
          if (hydratingCodeRef.current === effectiveExamCode) {
            hydratingCodeRef.current = null;
          }
          setLoadedKisiKisi({ code: effectiveExamCode, items: [] });
        }
      });

    return () => {
      cancelled = true;
      if (hydratingCodeRef.current === effectiveExamCode) {
        hydratingCodeRef.current = null;
      }
    };
  }, [
    isOpen,
    showKisiKisi,
    effectiveExamCode,
    effectiveExamStatus,
    hasEmbeddedQuestions,
    loadedKisiKisi?.code,
    liveExam,
    exam,
  ]);

  const updateClassSessionAssignment = useCallback(
    (className: string, update: Partial<ClassSessionAssignment>) => {
      setClassSessionAssignments((prev) => ({
        ...prev,
        [className]: {
          ...(prev[className] || { mode: "existing" }),
          ...update,
        },
      }));
    },
    [],
  );

  const resetStore = useCallback(() => {
    setIsStarted(false);
    setShowKisiKisi(false);
    setShowRegisterModal(false);
    setShowSchoolsModal(false);
    setExamOverride(null);
    setLoadedKisiKisi(null);
    hydratingCodeRef.current = null;
    hasLocalRegistrationOverrideRef.current = false;
    setStudents([]);
    setParsedSchoolName("");
    setParsedClasses([]);
    setSelectedClass("");
    setIsSubmitting(false);
    setClassSessionAssignments({});
  }, []);

  // Track only transitions to isStarted via interval (per-second ticks stay isolated inside InvitationCountdown)
  useEffect(() => {
    const activeExam = liveExam || exam;
    if (!isOpen || !activeExam || isStarted) return;

    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      const next = computeInvitationCountdown(activeExam.config, Date.now());
      if (next.isStarted) {
        setIsStarted(true);
        clearInterval(timer);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen, exam, liveExam, isStarted]);

  // Format Start Date Text
  const getFormattedStartDate = useCallback(() => {
    const activeExam = liveExam || exam;
    if (!activeExam) return "";

    const mode = activeExam.config.examMode || "UJIAN";
    if (mode === "PR") {
      return "Dapat dikerjakan kapan saja";
    }

    try {
      const examTz = activeExam.config.timezone || "WIB";
      const studentTz = detectUserIndonesianTimezone();
      const rawDate = extractLocalExamDate(
        activeExam.config.startDate || activeExam.config.date,
        examTz,
      );
      const startTime = activeExam.config.startTime || "00:00";
      const endTime = activeExam.config.endTime ? ` - ${activeExam.config.endTime}` : "";

      const [y, m, d] = rawDate.split("-").map((v) => parseInt(v, 10));
      const fakeLocalDate = new Date(y, (m || 1) - 1, d || 1);

      const datePart = fakeLocalDate.toLocaleDateString("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });

      const primaryText = `${datePart} pukul ${startTime}${endTime} ${examTz}`;
      const tzNotice = getStudentTimezoneNotice(
        startTime,
        activeExam.config.endTime || startTime,
        examTz,
        studentTz,
      );

      if (tzNotice) {
        return `${primaryText} (${tzNotice})`;
      }
      return primaryText;
    } catch {
      const dateStr = activeExam.config.startDate || activeExam.config.date;
      return `${dateStr} ${activeExam.config.startTime || "00:00"}`;
    }
  }, [exam, liveExam]);

  // Download format excel
  const handleDownloadFormat = useCallback(() => {
    downloadStudentDataTemplate("Format_Data_Siswa.xlsx");
  }, []);

  // Upload spreadsheet data
  const handleUploadData = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      try {
        const parsed = await parseStudentDataExcel(file);
        setStudents(parsed.students);
        setParsedSchoolName(parsed.schoolName);
        setParsedClasses(parsed.classes);

        const classes =
          parsed.classes.length > 0
            ? parsed.classes
            : Array.from(
                new Set(
                  parsed.students.map((s) => s.className).filter(Boolean),
                ),
              );

        if (classes.length > 0) {
          setSelectedClass(classes[0]);
        }

        // Initialize session assignment for each detected class
        const targetExam = liveExam || exam;
        const initialAssignments: Record<string, ClassSessionAssignment> = {};
        const availableSessions = targetExam?.config?.dailySessions || [];
        const hasExistingSessions = availableSessions.length > 0;
        const { startDate: defaultDate } = getExamDateBounds(targetExam?.config);
        const defaultStart = targetExam?.config?.startTime || "08:00";
        const defaultEnd = targetExam?.config?.endTime || "10:00";

        classes.forEach((c) => {
          if (hasExistingSessions) {
            initialAssignments[c] = {
              mode: "existing",
              existingSessionId: availableSessions[0].id,
            };
          } else {
            initialAssignments[c] = {
              mode: "new",
              newSessionDate: defaultDate,
              newSessionStartTime: defaultStart,
              newSessionEndTime: defaultEnd,
            };
          }
        });
        setClassSessionAssignments(initialAssignments);
      } catch (err) {
        console.error("Gagal memproses file Excel:", err);
      }
    },
    [exam, liveExam, setSelectedClass, setParsedClasses, setParsedSchoolName, setStudents],
  );

  // Handle register via atomic server endpoint (with verified RPC/author fallback)
  const handleRegister = useCallback(async (): Promise<boolean> => {
    const targetExam = liveExam || exam;
    if (!exam || !targetExam || !parsedSchoolName) return false;

    const classesToProcess =
      parsedClasses.length > 0
        ? parsedClasses
        : Array.from(
            new Set(students.map((s) => s.className).filter(Boolean)),
          );

    const { startDate: examStartDate, endDate: examEndDate } =
      getExamDateBounds(targetExam.config);

    const normalizedAssignments: Record<string, ClassSessionAssignment> = {};

    // Validate class session assignments if classes are detected
    if (classesToProcess.length > 0) {
      for (const className of classesToProcess) {
        const assignment = classSessionAssignments[className] || {
          mode:
            targetExam.config.dailySessions &&
            targetExam.config.dailySessions.length > 0
              ? "existing"
              : "new",
          existingSessionId: targetExam.config.dailySessions?.[0]?.id,
          newSessionDate: examStartDate,
          newSessionStartTime: targetExam.config.startTime || "08:00",
          newSessionEndTime: targetExam.config.endTime || "10:00",
        };

        if (assignment.mode === "existing") {
          if (!assignment.existingSessionId) {
            await showAlertModal({
              title: "Sesi Belum Dipilih",
              message: `Silakan pilih sesi untuk kelas ${className}.`,
              tone: "warning",
            });
            return false;
          }
          normalizedAssignments[className] = {
            mode: "existing",
            existingSessionId: assignment.existingSessionId,
          };
        } else {
          const sessionDate = assignment.newSessionDate || examStartDate;
          const startTime =
            assignment.newSessionStartTime ||
            targetExam.config.startTime ||
            "08:00";
          const endTime =
            assignment.newSessionEndTime ||
            targetExam.config.endTime ||
            "10:00";

          if (examStartDate && examEndDate && sessionDate) {
            if (sessionDate < examStartDate || sessionDate > examEndDate) {
              await showAlertModal({
                title: "Tanggal Sesi Di Luar Jadwal",
                message: `Tanggal sesi untuk kelas ${className} (${sessionDate}) harus berada dalam rentang ujian (${examStartDate} s.d. ${examEndDate}).`,
                tone: "warning",
              });
              return false;
            }
          }

          if (parseTimeMinutes(endTime) <= parseTimeMinutes(startTime)) {
            await showAlertModal({
              title: "Jam Sesi Tidak Valid",
              message: `Jam selesai (${endTime}) harus setelah jam mulai (${startTime}) untuk kelas ${className}.`,
              tone: "warning",
            });
            return false;
          }

          normalizedAssignments[className] = {
            mode: "new",
            newSessionDate: sessionDate,
            newSessionStartTime: startTime,
            newSessionEndTime: endTime,
          };
        }
      }
    }

    setIsSubmitting(true);

    try {
      const cleanCode = targetExam.code.trim().toUpperCase();
      let finalConfig: ExamConfig | null = null;
      let shouldFallbackToDirectSupabase = false;

      const { data: sessionData } = await supabase.auth.getSession().catch(() => ({
        data: { session: null },
      }));
      const bearerToken = sessionData?.session?.access_token;

      // 1. Primary path: server-side atomic registration API (works for unauthenticated guests, collaborators, & authors)
      try {
        const res = await fetch(
          `/api/exam-content/${encodeURIComponent(cleanCode)}/register-school`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
            },
            body: JSON.stringify({
              schoolName: parsedSchoolName,
              classes: classesToProcess,
              students,
              assignments: normalizedAssignments,
            }),
          },
        );

        const contentType = res.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
          shouldFallbackToDirectSupabase = true;
        } else {
          const json = await res.json();
          if (res.ok && json?.success && json?.config) {
            finalConfig = json.config as ExamConfig;
          } else if (
            res.status === 404 &&
            String(json?.error || "").startsWith("Invalid action")
          ) {
            shouldFallbackToDirectSupabase = true;
          } else {
            throw new Error(
              json?.error || "Gagal menyimpan pendaftaran sekolah ke server.",
            );
          }
        }
      } catch (apiErr: any) {
        const msg = String(apiErr?.message || "");
        const isNetworkError =
          apiErr?.name === "TypeError" ||
          msg.toLowerCase().includes("failed to fetch") ||
          msg.toLowerCase().includes("networkerror");
        if (isNetworkError) {
          shouldFallbackToDirectSupabase = true;
        } else {
          throw apiErr;
        }
      }

      // 2. Fallback path if /api route isn't reachable (e.g., static hosting without serverless function)
      if (!finalConfig && shouldFallbackToDirectSupabase) {
        const { data: rpcData, error: rpcError } = await supabase.rpc(
          "register_school_for_exam",
          {
            p_exam_code: cleanCode,
            p_school_name: parsedSchoolName,
            p_classes: classesToProcess,
            p_students: students,
            p_assignments: normalizedAssignments,
          },
        );

        if (!rpcError && rpcData && (rpcData as any).success && (rpcData as any).config) {
          finalConfig = (rpcData as any).config as ExamConfig;
        } else if (bearerToken) {
          // Signed-in author direct update fallback with mandatory .select() row-count check
          const { data: freshExam } = await supabase
            .from("exams")
            .select("config")
            .eq("code", cleanCode)
            .maybeSingle();

          const baseConfig =
            (freshExam?.config as Record<string, any>) || targetExam.config || {};
          const merged = mergeSchoolRegistrationIntoConfig(baseConfig, {
            schoolName: parsedSchoolName,
            classes: classesToProcess,
            students: students.map((s) => ({
              fullName: s.fullName,
              student_name: s.fullName,
              absentNumber: s.absentNumber,
              absent_number: s.absentNumber || null,
              className: s.className,
              class_name: s.className,
              schoolName: s.schoolName || parsedSchoolName,
              school_name: s.schoolName || parsedSchoolName,
            })),
            assignments: normalizedAssignments,
          });

          const { data: updatedRows, error: updateError } = await supabase
            .from("exams")
            .update({ config: merged.updatedConfig })
            .eq("code", cleanCode)
            .select("code, config");

          if (updateError || !Array.isArray(updatedRows) || updatedRows.length === 0) {
            throw new Error(
              "Pendaftaran sekolah tidak dapat disimpan ke database (akses pembaruan jadwal terbatas pada pemilik soal atau memerlukan RPC server).",
            );
          }

          finalConfig =
            (updatedRows[0]?.config as ExamConfig) ||
            (merged.updatedConfig as ExamConfig);
        } else {
          throw new Error(
            "Server pendaftaran tidak terjangkau dan fungsi database (register_school_for_exam) belum aktif.",
          );
        }
      }

      if (!finalConfig) {
        throw new Error("Konfigurasi terbaru gagal dimuat setelah pendaftaran.");
      }

      // Clear stale local edge bundle cache so subsequent views/students fetch fresh schedule immediately
      await offlineService
        .clearLocalProgress(`edge_bundle_${cleanCode}`)
        .catch(() => {});

      hasLocalRegistrationOverrideRef.current = true;
      setExamOverride((prev) => {
        const base = prev && prev.source === exam ? prev.value : exam;
        return {
          source: exam,
          value: {
            ...base,
            config: finalConfig as ExamConfig,
            version:
              typeof finalConfig?.version === "number"
                ? finalConfig.version
                : base.version,
          },
        };
      });

      setStudents([]);
      setParsedSchoolName("");
      setParsedClasses([]);
      setSelectedClass("");
      setClassSessionAssignments({});

      showToast("Pendaftaran sekolah dan pengaturan sesi berhasil disimpan!", "success");
      setShowRegisterModal(false);
      return true;
    } catch (error: any) {
      console.error("Error registering school:", error);
      await showAlertModal({
        title: "Gagal Mendaftar",
        message: `Gagal mendaftar: ${error.message || "Terjadi kesalahan"}`,
        tone: "danger",
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, [
    exam,
    liveExam,
    parsedSchoolName,
    students,
    parsedClasses,
    classSessionAssignments,
    setIsSubmitting,
    setShowRegisterModal,
  ]);

  return {
    isStarted,
    showKisiKisi,
    showRegisterModal,
    showSchoolsModal,
    liveExam,
    kisiKisiQuestions,
    isLoadingQuestions,
    students,
    parsedSchoolName,
    parsedClasses,
    selectedClass,
    isSubmitting,
    classSessionAssignments,
    updateClassSessionAssignment,
    setIsStarted,
    setShowKisiKisi,
    setShowRegisterModal,
    setShowSchoolsModal,
    setStudents,
    setParsedSchoolName,
    setParsedClasses,
    setSelectedClass,
    setIsSubmitting,
    resetStore,
    getFormattedStartDate,
    handleDownloadFormat,
    handleUploadData,
    handleRegister,
  };
};
