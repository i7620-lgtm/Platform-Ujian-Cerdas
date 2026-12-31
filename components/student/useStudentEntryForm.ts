import { useState, useRef, useMemo, useEffect, useCallback } from "react";
import type { Student, ExamConfig, Result } from "../../types";
import { storageService } from "../../services/storage";
import { offlineService, type SubmissionSyncState } from "../../services/offline";
import { supabase } from "../../lib/supabase";
import { formatForDateInput } from "../../utils/timezoneUtils";
import {
  isClassMatch,
  canStudentResumeInOvertime,
  getGlobalExamEndTimestamp,
} from "../../utils/scheduleUtils";
import {
  buildAbsentSelectOptions,
  buildCanonicalStudentId,
  buildStudentInputSignature,
  dedupeRegisteredStudentRecords,
  findLocalCompletedStudent,
  normalizeAbsentNumber,
  normalizeClassToken,
  normalizeTextToken,
  saveLocalCompletedStudent,
  stripClassCapacity,
  type RegisteredStudentRecord,
} from "../../utils/studentIdentity";
import { isTouchCapableDevice } from "../../utils/platformUtils";
import { safeLocalStorage } from "../../utils/legacyPolyfills";
import {
  clearExamAttemptArtifacts,
  clearLocalStudentLockArtifacts,
  shouldTreatSessionAsForceClosed,
  requiresUnlockCode,
  canResumeAfterServerUnlockCheck,
} from "../../utils/studentLockState";
import {
  getExamCodeGateState,
  type ExamCodeDetectionStatus,
} from "./studentEntryCodeGate";
import {
  checkEmptyExpiredInProgressSession,
  resolveSessionStartTimeMs,
} from "../../utils/examSessionGuard";

// Helper to parse "SchoolName-ClassName(Limit)" format
export const parseClassConfig = (classString: string) => {
  const { schoolName, className, limit } = stripClassCapacity(classString);
  return { schoolName, name: className || classString, limit };
};

export type MatchedSessionKind =
  | "completed"
  | "queued_completed"
  | "failed_sync"
  | "force_closed"
  | "queued_force_closed";

export interface MatchedStudentSession {
  inputSignature: string;
  examCode: string;
  student: Student;
  config?: ExamConfig;
  kind: MatchedSessionKind;
  result?: Result;
  syncState?: SubmissionSyncState;
  isExamClosed: boolean;
  closureReason?: string;
  allowRetakes: boolean;
  isPR: boolean;
  canResumeOvertime: boolean;
}

export interface RetakeChoiceState {
  examCode: string;
  student: Student;
  config: ExamConfig;
  result?: Result;
  isExamClosed: boolean;
  closureReason?: string;
  isQueuedOnly?: boolean;
}

interface UseStudentEntryFormProps {
  initialCode?: string;
  onLoginSuccess: (examCode: string, student: Student) => void;
  onViewResult?: (
    examCode: string,
    student: Student,
    existingResult?: Result | null,
    fallbackConfig?: ExamConfig | null,
  ) => void | Promise<void>;
}

const buildClosedStatus = (
  config?: ExamConfig,
  existingStatus?: string,
  existingStartMs?: number | null,
): { isExamClosed: boolean; closureReason?: string; canResumeOvertime: boolean; isPR: boolean } => {
  if (!config) {
    return { isExamClosed: false, canResumeOvertime: false, isPR: false };
  }
  const mode = (config.examMode || "UJIAN").trim().toUpperCase();
  const isPR = mode === "PR";
  const canResumeOvertime =
    !config.isFinished &&
    canStudentResumeInOvertime(config, existingStatus, existingStartMs, Date.now());

  if (config.isFinished) {
    return {
      isExamClosed: true,
      closureReason:
        "Ujian ini telah ditutup oleh guru dan tidak lagi menerima pengerjaan baru maupun lanjutan.",
      canResumeOvertime: false,
      isPR,
    };
  }

  const absEnd = getGlobalExamEndTimestamp(config);
  if (Date.now() > absEnd && !canResumeOvertime) {
    const examTz = config.timezone || "WIB";
    const rawEndDate = config.endDate || config.date;
    const endDateStr = rawEndDate ? formatForDateInput(rawEndDate, examTz) : "";
    const endTimeStr = config.endTime || "23:59";
    return {
      isExamClosed: true,
      closureReason: `Masa pengerjaan ujian telah berakhir (${endDateStr || "-"} ${endTimeStr} ${examTz}).`,
      canResumeOvertime: false,
      isPR,
    };
  }

  return { isExamClosed: false, canResumeOvertime, isPR };
};

export const useStudentEntryForm = ({
  initialCode,
  onLoginSuccess,
  onViewResult,
}: UseStudentEntryFormProps) => {
  // Logic State
  const [isLoading, setIsLoading] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [lockReason, setLockReason] = useState<"force_closed" | "other_device" | "offline_lock" | null>(null);
  const [availableClasses, setAvailableClasses] = useState<string[]>([]);
  const [registeredData, setRegisteredData] = useState<any[]>([]);
  const [isQrScannerOpen, setIsQrScannerOpen] = useState(false);
  const [pendingStudentData, setPendingStudentData] = useState<{
    cleanExamCode: string;
    studentData: Student;
    config?: ExamConfig;
    canResumeOvertime?: boolean;
  } | null>(null);
  const [retakeChoiceData, setRetakeChoiceData] = useState<RetakeChoiceState | null>(null);
  const [matchedSessionState, setMatchedSessionState] = useState<MatchedStudentSession | null>(null);
  const [queueTick, setQueueTick] = useState(0);

  // UI State
  const initialCleanCode = (initialCode || "").toUpperCase().trim();
  const [examCode, setExamCode] = useState(initialCode || "");
  const [fullName, setFullName] = useState("");
  const [schoolName, setSchoolName] = useState("");
  const [studentClass, setStudentClass] = useState("");
  const [rawAbsentNumber, setAbsentNumber] = useState("");
  const [isCheckingCode, setIsCheckingCode] = useState(initialCleanCode.length === 6);
  const [codeDetectionStatus, setCodeDetectionStatus] = useState<ExamCodeDetectionStatus>(
    initialCleanCode.length === 6 ? "checking" : "idle",
  );
  const [detectedExamCode, setDetectedExamCode] = useState("");
  const [detectedExamSubject, setDetectedExamSubject] = useState("");
  const [error, setError] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [isFocused, setIsFocused] = useState<string | null>(null);

  const examCodeInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const prefetchedConfigRef = useRef<{ code: string; config: ExamConfig } | null>(null);

  const { isExamDetected, areIdentityFieldsLocked } = useMemo(
    () => getExamCodeGateState(examCode, codeDetectionStatus, detectedExamCode),
    [examCode, codeDetectionStatus, detectedExamCode],
  );

  const handleExamCodeChange = useCallback(
    (rawValue: string) => {
      const nextClean = rawValue.toUpperCase().trim();
      setExamCode(rawValue);
      setError("");

      if (nextClean.length !== 6) {
        prefetchedConfigRef.current = null;
        setCodeDetectionStatus("idle");
        setDetectedExamCode("");
        setDetectedExamSubject("");
        setAvailableClasses([]);
        setRegisteredData([]);
        setIsCheckingCode(false);
        return;
      }

      if (nextClean !== detectedExamCode) {
        setCodeDetectionStatus("checking");
        setDetectedExamCode("");
        setDetectedExamSubject("");
        setIsCheckingCode(true);
      }
    },
    [detectedExamCode],
  );

  const [prevInitialCode, setPrevInitialCode] = useState(initialCode);
  if (initialCode !== prevInitialCode) {
    setPrevInitialCode(initialCode);
    if (initialCode && !examCode) {
      setExamCode(initialCode);
      if (initialCleanCode.length === 6) {
        setCodeDetectionStatus((prev) => (prev === "found" ? prev : "checking"));
        setIsCheckingCode(true);
      }
    }
  }

  useEffect(() => {
    return storageService.subscribeQueueChange(() => {
      setQueueTick((t) => t + 1);
    });
  }, []);

  // Derived state for absent/NIS limit
  const { limit: absentLimit } = parseClassConfig(studentClass);

  const normalizeClassName = (raw: string) => normalizeClassToken(raw);
  const normalizeSchoolName = (raw: string) => normalizeTextToken(raw);

  const availableSchools = useMemo(() => {
    const schoolsByNorm = new Map<string, string>();
    const addSchool = (raw?: string | null) => {
      const cleaned = String(raw || "").trim();
      const norm = normalizeTextToken(cleaned);
      if (norm && !schoolsByNorm.has(norm)) {
        schoolsByNorm.set(norm, cleaned);
      }
    };
    if (registeredData.length > 0) {
      registeredData.forEach((r) => addSchool(r.school_name));
    }
    availableClasses.forEach((c) => {
      const parsed = parseClassConfig(c);
      addSchool(parsed.schoolName);
    });
    return Array.from(schoolsByNorm.values());
  }, [availableClasses, registeredData]);

  const filteredClasses = useMemo(() => {
    const classSet = new Set<string>();
    const currentSchoolNorm = normalizeSchoolName(schoolName);

    availableClasses.forEach((c) => {
      const parsed = parseClassConfig(c);
      if (
        !currentSchoolNorm ||
        !parsed.schoolName ||
        normalizeSchoolName(parsed.schoolName) === currentSchoolNorm
      ) {
        classSet.add(c);
      }
    });

    if (registeredData.length > 0) {
      registeredData.forEach((r) => {
        if (
          !currentSchoolNorm ||
          !r.school_name ||
          normalizeSchoolName(r.school_name) === currentSchoolNorm
        ) {
          if (r.class_name) {
            const exists = Array.from(classSet).some(
              (c) => normalizeClassName(c) === normalizeClassName(r.class_name),
            );
            if (!exists) {
              classSet.add(r.class_name);
            }
          }
        }
      });
    }

    return Array.from(classSet);
  }, [availableClasses, schoolName, registeredData]);

  const filteredStudents = useMemo(() => {
    if (registeredData.length === 0 || !studentClass) {
      return [];
    }
    const currentClassNorm = normalizeClassName(studentClass);
    const currentSchoolNorm = normalizeSchoolName(schoolName);

    return registeredData.filter((r) => {
      if (!r.student_name) return false;

      if (currentSchoolNorm && r.school_name) {
        if (normalizeSchoolName(r.school_name) !== currentSchoolNorm) {
          return false;
        }
      }

      const rClassNorm = normalizeClassName(r.class_name);
      return rClassNorm === currentClassNorm;
    });
  }, [registeredData, schoolName, studentClass]);

  const nameSuggestions = useMemo(() => {
    if (registeredData.length === 0) return [];
    const currentSchoolNorm = normalizeSchoolName(schoolName);
    const currentClassNorm = studentClass ? normalizeClassName(studentClass) : null;

    const filtered = registeredData.filter((r) => {
      if (!r.student_name) return false;

      if (currentSchoolNorm && r.school_name) {
        if (normalizeSchoolName(r.school_name) !== currentSchoolNorm) {
          return false;
        }
      }

      if (currentClassNorm) {
        if (normalizeClassName(r.class_name) !== currentClassNorm) {
          return false;
        }
      }

      return true;
    });

    return filtered.sort((a, b) => {
      const classCmp = (a.class_name || "").localeCompare(b.class_name || "");
      if (classCmp !== 0) return classCmp;
      const numA = parseInt(a.absent_number || "0", 10);
      const numB = parseInt(b.absent_number || "0", 10);
      if (!isNaN(numA) && !isNaN(numB) && numA !== 0 && numB !== 0) {
        return numA - numB;
      }
      return (a.student_name || "").localeCompare(b.student_name || "");
    });
  }, [registeredData, schoolName, studentClass]);

  const findStudentByAbsent = (absentNum: string, targetClass = studentClass) => {
    if (!absentNum || !targetClass || registeredData.length === 0) return null;
    const cleanAbsentNorm = normalizeAbsentNumber(absentNum);
    const targetClassNorm = normalizeClassName(targetClass);
    const targetSchoolNorm = normalizeSchoolName(schoolName);

    return registeredData.find((r) => {
      if (!r.student_name) return false;

      if (targetSchoolNorm && r.school_name) {
        if (normalizeSchoolName(r.school_name) !== targetSchoolNorm) {
          return false;
        }
      }

      if (normalizeClassName(r.class_name) !== targetClassNorm) {
        return false;
      }

      const rAbsentNorm = normalizeAbsentNumber(r.absent_number);
      if (!rAbsentNorm) return false;

      return rAbsentNorm === cleanAbsentNorm;
    });
  };

  const findStudentByName = (name: string, targetClass = studentClass) => {
    if (!name || registeredData.length === 0) return null;
    const cleanName = normalizeTextToken(name);
    const targetClassNorm = targetClass ? normalizeClassName(targetClass) : null;
    const targetSchoolNorm = normalizeSchoolName(schoolName);

    return registeredData.find((r) => {
      if (!r.student_name) return false;

      if (targetSchoolNorm && r.school_name) {
        if (normalizeSchoolName(r.school_name) !== targetSchoolNorm) {
          return false;
        }
      }

      if (targetClassNorm && normalizeClassName(r.class_name) !== targetClassNorm) {
        return false;
      }

      return normalizeTextToken(r.student_name) === cleanName;
    });
  };

  const handleSelectStudent = (student: {
    student_name: string;
    class_name: string;
    absent_number?: string | number | null;
    school_name?: string;
  }) => {
    setFullName(student.student_name);
    if (student.school_name && !schoolName) {
      setSchoolName(student.school_name);
    }
    if (student.class_name) {
      const matchTag = availableClasses.find(
        (c) => normalizeClassName(c) === normalizeClassName(student.class_name),
      );
      setStudentClass(matchTag || student.class_name);
    }
    if (student.absent_number != null && student.absent_number !== "") {
      setAbsentNumber(String(student.absent_number));
    }
  };

  const handleAbsentNumberChange = (newAbsent: string) => {
    setAbsentNumber(newAbsent);
    if (newAbsent) {
      const student = findStudentByAbsent(newAbsent);
      if (student && student.student_name) {
        setFullName(student.student_name);
      }
    }
  };

  const handleClassChange = (newClass: string) => {
    setStudentClass(newClass);
    const parsed = parseClassConfig(newClass);
    if (parsed.schoolName && !schoolName) {
      setSchoolName(parsed.schoolName);
    }
    if (absentNumber) {
      const student = findStudentByAbsent(absentNumber, newClass);
      if (student && student.student_name) {
        setFullName(student.student_name);
      } else if (registeredData.length > 0) {
        setFullName("");
      }
    }
  };

  const handleFullNameChange = (newName: string) => {
    setFullName(newName);
    if (newName) {
      const student = findStudentByName(newName);
      if (student) {
        if (student.absent_number != null && student.absent_number !== "") {
          setAbsentNumber(String(student.absent_number));
        }
        if (!studentClass && student.class_name) {
          const matchTag = availableClasses.find(
            (c) => normalizeClassName(c) === normalizeClassName(student.class_name),
          );
          setStudentClass(matchTag || student.class_name);
        }
        if (student.school_name && !schoolName) {
          setSchoolName(student.school_name);
        }
      }
    }
  };

  const absentOptions = useMemo(
    () => buildAbsentSelectOptions(filteredStudents, absentLimit),
    [filteredStudents, absentLimit],
  );

  // Keep restored absentNumber synced with select options even if zero-padded ("05" vs "5")
  const matchedAbsentOption =
    rawAbsentNumber &&
    absentOptions.length > 0 &&
    !absentOptions.some((o) => o.value === rawAbsentNumber)
      ? absentOptions.find(
          (o) => normalizeAbsentNumber(o.value) === normalizeAbsentNumber(rawAbsentNumber),
        )
      : undefined;
  const absentNumber = matchedAbsentOption ? matchedAbsentOption.value : rawAbsentNumber;

  // Auto-fetch config and verify exam code when code reaches 6 characters (debounced)
  useEffect(() => {
    let isMounted = true;
    const cleanCode = examCode.toUpperCase().trim();

    if (cleanCode.length !== 6) {
      return;
    }

    const debounceTimer = setTimeout(async () => {
      try {
        const fetchAllRegisteredStudents = async () => {
          const PAGE_SIZE = 1000;
          const allRows: RegisteredStudentRecord[] = [];
          let from = 0;
          while (true) {
            const { data, error } = await supabase
              .from("registered_students")
              .select("id, exam_code, school_name, class_name, student_name, absent_number, is_active")
              .eq("exam_code", cleanCode)
              .range(from, from + PAGE_SIZE - 1);
            if (error || !data || data.length === 0) break;
            allRows.push(...(data as RegisteredStudentRecord[]));
            if (data.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
          }
          return allRows;
        };

        const [{ config, isNetworkError }, regData] = await Promise.all([
          storageService.getExamConfigStatus(cleanCode),
          fetchAllRegisteredStudents(),
        ]);

        if (!isMounted) return;

        if (!config) {
          prefetchedConfigRef.current = null;
          setAvailableClasses([]);
          setRegisteredData([]);
          setDetectedExamCode("");
          setDetectedExamSubject("");
          setCodeDetectionStatus(isNetworkError ? "network_error" : "not_found");
          return;
        }

        prefetchedConfigRef.current = { code: cleanCode, config };
        setDetectedExamCode(cleanCode);
        setDetectedExamSubject(String(config.subject || "").trim());
        setCodeDetectionStatus("found");

        let restoredSchool = "";
        let restoredClass = "";
        try {
          const scopedData = safeLocalStorage.getItem(`student_pref_${cleanCode}`);
          if (scopedData) {
            const parsed = JSON.parse(scopedData);
            if (parsed.fullName) setFullName(parsed.fullName);
            if (parsed.schoolName) {
              restoredSchool = String(parsed.schoolName);
              setSchoolName(restoredSchool);
            }
            if (parsed.studentClass) {
              restoredClass = String(parsed.studentClass);
              setStudentClass(restoredClass);
            }
            if (parsed.absentNumber) setAbsentNumber(parsed.absentNumber);
          }
        } catch {
          /* ignore */
        }

        const rawCombined: any[] = regData ? [...regData] : [];
        if (config.registeredStudents && config.registeredStudents.length > 0) {
          config.registeredStudents.forEach((cs: any, idx: number) => {
            rawCombined.push({
              id: cs.id || `cfg-${idx}`,
              exam_code: cleanCode,
              school_name: cs.school_name || cs.schoolName || "",
              class_name: cs.class_name || cs.className || "",
              student_name: cs.student_name || cs.fullName || "",
              absent_number: cs.absent_number ?? cs.absentNumber ?? "",
              is_active: false,
            });
          });
        }

        const combinedRegData = dedupeRegisteredStudentRecords(rawCombined);

        if (combinedRegData.length > 0) {
          setRegisteredData(combinedRegData);
          const schoolsByNorm = new Map<string, string>();
          combinedRegData.forEach((r) => {
            const cleaned = String(r.school_name || "").trim();
            const norm = normalizeTextToken(cleaned);
            if (norm && !schoolsByNorm.has(norm)) {
              schoolsByNorm.set(norm, cleaned);
            }
          });
          const schools = Array.from(schoolsByNorm.values());
          if (schools.length === 1) {
            setSchoolName(schools[0]);
          } else if (schools.length > 1) {
            setSchoolName((prev) => {
              const candidate = restoredSchool || prev;
              const matched = schools.find((s) => normalizeTextToken(s) === normalizeTextToken(candidate));
              return matched || "";
            });
          }
        } else {
          setRegisteredData([]);
        }

        if (config.targetClasses && config.targetClasses.length > 0) {
          setAvailableClasses(config.targetClasses);
          setStudentClass((prev) => {
            const candidate = restoredClass || prev;
            if (!candidate) return candidate;
            if (config.targetClasses?.includes(candidate)) return candidate;
            const prevNorm = normalizeClassName(candidate);
            const tolerant = config.targetClasses?.find((tc) => normalizeClassName(tc) === prevNorm);
            return tolerant || "";
          });

          if (combinedRegData.length === 0) {
            const schools = new Set<string>();
            config.targetClasses.forEach((c) => {
              const parsed = parseClassConfig(c);
              if (parsed.schoolName) schools.add(parsed.schoolName);
            });
            const schoolArr = Array.from(schools);
            if (schoolArr.length === 1) {
              setSchoolName(schoolArr[0]);
            } else if (schoolArr.length > 1) {
              setSchoolName((prev) => {
                const candidate = restoredSchool || prev;
                const matched = schoolArr.find(
                  (s) => normalizeTextToken(s) === normalizeTextToken(candidate),
                );
                return matched || "";
              });
            }
          }
        } else {
          setAvailableClasses([]);
        }
      } catch (err) {
        console.error("Error fetching config", err);
        if (isMounted) {
          prefetchedConfigRef.current = null;
          setDetectedExamCode("");
          setDetectedExamSubject("");
          setCodeDetectionStatus("network_error");
        }
      } finally {
        if (isMounted) setIsCheckingCode(false);
      }
    }, 250);

    return () => {
      isMounted = false;
      clearTimeout(debounceTimer);
    };
  }, [examCode]);

  // Compute current live input signature so stale async matches vanish immediately when user edits fields
  const currentInputSignature = useMemo(() => {
    const cleanCode = examCode.toUpperCase().trim();
    const parsed = parseClassConfig(studentClass);
    const cleanClass = parsed.name || studentClass;
    const cleanSchool = schoolName.trim() || parsed.schoolName || "";
    if (
      cleanCode.length !== 6 ||
      !fullName.trim() ||
      !cleanClass.trim() ||
      !absentNumber.trim() ||
      !cleanSchool.trim()
    ) {
      return "";
    }
    return buildStudentInputSignature(cleanCode, cleanSchool, fullName, cleanClass, absentNumber);
  }, [examCode, schoolName, fullName, studentClass, absentNumber]);

  const activeMatchedSession = useMemo(() => {
    if (!currentInputSignature || !matchedSessionState) return null;
    return matchedSessionState.inputSignature === currentInputSignature ? matchedSessionState : null;
  }, [currentInputSignature, matchedSessionState]);

  // Reactive detection of existing completed / queued / force_closed student sessions
  useEffect(() => {
    if (!currentInputSignature) {
      return;
    }

    let isCancelled = false;
    const cleanCode = examCode.toUpperCase().trim();
    const parsedClass = parseClassConfig(studentClass);
    const cleanClass = parsedClass.name || studentClass;
    const cleanSchool = schoolName.trim() || parsedClass.schoolName || "";
    const candidateId = buildCanonicalStudentId(cleanCode, cleanSchool, cleanClass, absentNumber);
    const candidateStudent: Student = {
      studentId: candidateId,
      fullName: fullName.trim(),
      class: cleanClass,
      absentNumber: absentNumber.trim(),
      schoolName: cleanSchool,
    };

    const prefetchedCfg =
      prefetchedConfigRef.current?.code === cleanCode ? prefetchedConfigRef.current.config : undefined;

    // Step 1: Immediate local & queue check (works offline and online at 0ms)
    const queuedImmediate = storageService.findQueuedSubmission(cleanCode, candidateStudent, {
      onlyFinal: true,
    });
    const localCompleted = findLocalCompletedStudent(cleanCode, candidateStudent);

    const buildSessionFromLocal = (cfg?: ExamConfig): MatchedStudentSession | null => {
      if (queuedImmediate) {
        const syncSt = storageService.getSubmissionSyncState(
          cleanCode,
          queuedImmediate.student.studentId,
          queuedImmediate.student,
        );
        const startStr = queuedImmediate.answers?._startTime;
        const startMs = startStr ? parseInt(startStr, 10) : queuedImmediate.timestamp;
        const closed = buildClosedStatus(
          cfg,
          queuedImmediate.status,
          !isNaN(startMs) ? startMs : null,
        );
        if (queuedImmediate.status === "completed") {
          return {
            inputSignature: currentInputSignature,
            examCode: cleanCode,
            student: queuedImmediate.student,
            config: cfg,
            kind: syncSt.status === "failed" ? "failed_sync" : "queued_completed",
            result: { ...queuedImmediate, isSynced: false },
            syncState: syncSt,
            isExamClosed: closed.isExamClosed,
            closureReason: closed.closureReason,
            allowRetakes: Boolean(cfg?.allowRetakes),
            isPR: closed.isPR,
            canResumeOvertime: closed.canResumeOvertime,
          };
        }
        if (queuedImmediate.status === "force_closed" && !closed.isPR) {
          return {
            inputSignature: currentInputSignature,
            examCode: cleanCode,
            student: queuedImmediate.student,
            config: cfg,
            kind: "queued_force_closed",
            result: { ...queuedImmediate, isSynced: false },
            syncState: syncSt,
            isExamClosed: closed.isExamClosed,
            closureReason: closed.closureReason,
            allowRetakes: Boolean(cfg?.allowRetakes),
            isPR: closed.isPR,
            canResumeOvertime: closed.canResumeOvertime,
          };
        }
      }

      if (localCompleted) {
        const closed = buildClosedStatus(cfg, localCompleted.status, localCompleted.timestamp);
        if (localCompleted.status === "completed") {
          const syntheticResult: Result | undefined =
            typeof localCompleted.score === "number"
              ? {
                  id: localCompleted.resultId,
                  student: localCompleted.student,
                  examCode: cleanCode,
                  answers: localCompleted.answers || {},
                  score: localCompleted.score,
                  correctAnswers: localCompleted.correctAnswers ?? 0,
                  totalQuestions: localCompleted.totalQuestions ?? 0,
                  completionTime: localCompleted.completionTime ?? 0,
                  status: "completed",
                  timestamp: localCompleted.timestamp,
                  isSynced: localCompleted.isSynced !== false,
                }
              : undefined;
          return {
            inputSignature: currentInputSignature,
            examCode: cleanCode,
            student: localCompleted.student,
            config: cfg,
            kind: "completed",
            result: syntheticResult,
            isExamClosed: closed.isExamClosed,
            closureReason: closed.closureReason,
            allowRetakes: Boolean(cfg?.allowRetakes),
            isPR: closed.isPR,
            canResumeOvertime: closed.canResumeOvertime,
          };
        }
        if (localCompleted.status === "force_closed" && !closed.isPR) {
          return {
            inputSignature: currentInputSignature,
            examCode: cleanCode,
            student: localCompleted.student,
            config: cfg,
            kind: "force_closed",
            isExamClosed: closed.isExamClosed,
            closureReason: closed.closureReason,
            allowRetakes: Boolean(cfg?.allowRetakes),
            isPR: closed.isPR,
            canResumeOvertime: closed.canResumeOvertime,
          };
        }
      }
      return null;
    };

    const immediateMatch = buildSessionFromLocal(prefetchedCfg);
    if (immediateMatch) {
      setMatchedSessionState(immediateMatch);
    } else {
      setMatchedSessionState(null);
    }

    // Step 2: Debounced server verification (also solves different-browser / in-app browser recovery!)
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return;
    }

    const timer = setTimeout(async () => {
      try {
        let cfg =
          prefetchedConfigRef.current?.code === cleanCode
            ? prefetchedConfigRef.current.config
            : undefined;
        if (!cfg) {
          const cfgStatus = await storageService.getExamConfigStatus(cleanCode);
          if (cfgStatus.config) {
            cfg = cfgStatus.config;
            prefetchedConfigRef.current = { code: cleanCode, config: cfg };
          }
        }
        if (isCancelled) return;

        const { result: serverRes, isNetworkError } = await storageService.getStudentResultStatus(
          cleanCode,
          candidateId,
          candidateStudent,
        );
        if (isCancelled) return;

        const queuedNow = storageService.findQueuedSubmission(
          cleanCode,
          serverRes?.student || candidateStudent,
          { onlyFinal: true },
        );

        // If pending or failed submission still exists locally in queue, prioritize clear sync status
        if (queuedNow && queuedNow.status === "completed") {
          const syncSt = storageService.getSubmissionSyncState(
            cleanCode,
            queuedNow.student.studentId,
            queuedNow.student,
          );
          const closed = buildClosedStatus(cfg, queuedNow.status, queuedNow.timestamp);
          setMatchedSessionState({
            inputSignature: currentInputSignature,
            examCode: cleanCode,
            student: queuedNow.student,
            config: cfg,
            kind: syncSt.status === "failed" ? "failed_sync" : "queued_completed",
            result: { ...queuedNow, isSynced: false },
            syncState: syncSt,
            isExamClosed: closed.isExamClosed,
            closureReason: closed.closureReason,
            allowRetakes: Boolean(cfg?.allowRetakes),
            isPR: closed.isPR,
            canResumeOvertime: closed.canResumeOvertime,
          });
          return;
        }

        if (serverRes) {
          const startMs = resolveSessionStartTimeMs(
            serverRes.answers,
            serverRes.timestamp,
          );
          const closed = buildClosedStatus(cfg, serverRes.status, startMs);

          if (serverRes.status === "completed") {
            saveLocalCompletedStudent(cleanCode, serverRes.student, "completed", {
              resultId: serverRes.id,
              score: serverRes.score,
              correctAnswers: serverRes.correctAnswers,
              totalQuestions: serverRes.totalQuestions,
              completionTime: serverRes.completionTime,
              answers: serverRes.answers,
              isSynced: true,
              timestamp: serverRes.timestamp,
            });
            setMatchedSessionState({
              inputSignature: currentInputSignature,
              examCode: cleanCode,
              student: serverRes.student,
              config: cfg,
              kind: "completed",
              result: { ...serverRes, isSynced: true },
              isExamClosed: closed.isExamClosed,
              closureReason: closed.closureReason,
              allowRetakes: Boolean(cfg?.allowRetakes),
              isPR: closed.isPR,
              canResumeOvertime: closed.canResumeOvertime,
            });
            return;
          }

          if (serverRes.status === "force_closed" && !closed.isPR) {
            setMatchedSessionState({
              inputSignature: currentInputSignature,
              examCode: cleanCode,
              student: serverRes.student,
              config: cfg,
              kind: "force_closed",
              result: serverRes,
              isExamClosed: closed.isExamClosed,
              closureReason: closed.closureReason,
              allowRetakes: Boolean(cfg?.allowRetakes),
              isPR: closed.isPR,
              canResumeOvertime: closed.canResumeOvertime,
            });
            return;
          }

          // Active in_progress on server -> clear stale local lock artifacts & clear banner
          const modeCheck = (cfg?.examMode || "UJIAN").trim().toUpperCase() === "PR";
          const lockCheck = shouldTreatSessionAsForceClosed({
            isPR: modeCheck,
            serverResult: serverRes,
            queuedSubmission: queuedNow,
            localCompleted,
          });
          if (lockCheck.isForceClosed && queuedNow?.status === "force_closed") {
            const qClosed = buildClosedStatus(cfg, queuedNow.status, queuedNow.timestamp);
            setMatchedSessionState({
              inputSignature: currentInputSignature,
              examCode: cleanCode,
              student: queuedNow.student,
              config: cfg,
              kind: "queued_force_closed",
              result: { ...queuedNow, isSynced: false },
              isExamClosed: qClosed.isExamClosed,
              closureReason: qClosed.closureReason,
              allowRetakes: Boolean(cfg?.allowRetakes),
              isPR: qClosed.isPR,
              canResumeOvertime: qClosed.canResumeOvertime,
            });
            return;
          }
          if (lockCheck.shouldClearStaleLocal) {
            void clearLocalStudentLockArtifacts(cleanCode, serverRes.student || candidateStudent);
          }
          setMatchedSessionState(null);
          return;
        }

        // If server confirmed no record exists and not network error, refresh from queued if any, else clear
        if (!isNetworkError) {
          const fallbackQueued = buildSessionFromLocal(cfg);
          if (
            fallbackQueued &&
            (fallbackQueued.kind === "queued_completed" ||
              fallbackQueued.kind === "failed_sync" ||
              fallbackQueued.kind === "queued_force_closed")
          ) {
            setMatchedSessionState(fallbackQueued);
          } else {
            setMatchedSessionState(null);
          }
        } else {
          // Network error: update immediate match with config info if we just got config
          const refreshedLocal = buildSessionFromLocal(cfg);
          if (refreshedLocal) {
            setMatchedSessionState(refreshedLocal);
          }
        }
      } catch {
        // Keep immediate local match if any
      }
    }, 280);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [currentInputSignature, examCode, schoolName, fullName, studentClass, absentNumber, isCheckingCode, queueTick]);

  useEffect(() => {
    if (isTouchCapableDevice()) return;
    if (!initialCode) {
      const t = setTimeout(() => examCodeInputRef.current?.focus(), 100);
      return () => clearTimeout(t);
    }
  }, [initialCode]);

  const handleQrScan = (data: string) => {
    if (data && data.length >= 6) {
      let code = data;
      try {
        if (data.startsWith("http")) {
          const url = new URL(data);
          const params = new URLSearchParams(url.search);
          if (params.has("c")) {
            code = params.get("c") || data;
          } else if (params.has("join")) {
            code = params.get("join") || data;
          } else {
            const parts = url.pathname.split("/");
            code = parts[parts.length - 1];
          }
        }
      } catch {
        // ignore
      }
      handleExamCodeChange(code.substring(0, 6).toUpperCase());
    }
  };

  const persistScopedPref = useCallback(
    (cleanExamCode: string, overrides?: { fullName?: string; schoolName?: string; studentClass?: string; absentNumber?: string }) => {
      try {
        const scopedPref = {
          fullName: (overrides?.fullName ?? fullName).trim(),
          schoolName: (overrides?.schoolName ?? schoolName).trim(),
          studentClass: overrides?.studentClass ?? studentClass,
          absentNumber: overrides?.absentNumber ?? absentNumber,
        };
        safeLocalStorage.setItem(`student_pref_${cleanExamCode}`, JSON.stringify(scopedPref));
      } catch {
        /* ignore */
      }
    },
    [fullName, schoolName, studentClass, absentNumber],
  );

  const openMatchedResult = useCallback(
    async (session?: MatchedStudentSession | null) => {
      const target = session || activeMatchedSession;
      if (!target) return;

      setIsLoading(true);
      setError("");
      try {
        persistScopedPref(target.examCode, {
          fullName: target.student.fullName || fullName,
          schoolName: target.student.schoolName || schoolName,
          studentClass: studentClass || target.student.class,
          absentNumber: target.student.absentNumber || absentNumber,
        });

        if (onViewResult) {
          await onViewResult(
            target.examCode,
            target.student,
            target.result || null,
            target.config || null,
          );
        } else {
          onLoginSuccess(target.examCode, target.student);
        }
      } catch {
        setError("Gagal membuka halaman hasil. Periksa koneksi internet Anda lalu coba lagi.");
      } finally {
        setIsLoading(false);
      }
    },
    [activeMatchedSession, persistScopedPref, fullName, schoolName, studentClass, absentNumber, onViewResult, onLoginSuccess],
  );

  const openForceClosedUnlock = useCallback(
    (session?: MatchedStudentSession | null) => {
      const target = session || activeMatchedSession;
      if (!target) return;
      setPendingStudentData({
        cleanExamCode: target.examCode,
        studentData: target.student,
        config: target.config,
        canResumeOvertime: target.canResumeOvertime,
      });
      setLockReason("force_closed");
      const needCode = requiresUnlockCode(target.config);
      setError(
        target.isExamClosed
          ? needCode
            ? "Sesi Anda dihentikan paksa dan jadwal ujian telah berakhir/ditutup. Masukkan Token Pengawas jika telah diberikan izin pembukaan sesi."
            : "Sesi Anda dihentikan paksa dan jadwal ujian telah berakhir/ditutup. Hubungi pengawas/guru untuk pengecekan status sesi maupun izin pembukaan."
          : needCode
            ? "Sesi Anda dihentikan paksa (force closed). Masukkan Token Buka Kunci 4 angka dari pengawas untuk melanjutkan ujian."
            : "Sesi Anda dihentikan paksa (force closed). Tunggu pengawas/guru menekan Izinkan Lanjut tanpa kode, lalu tekan Cek Izin & Lanjutkan.",
      );
      setIsLocked(true);
    },
    [activeMatchedSession],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanExamCode = examCode.toUpperCase().trim();
    if (cleanExamCode.length !== 6) {
      setError("Masukkan 6 karakter Kode Ujian terlebih dahulu.");
      return;
    }
    if (!isExamDetected) {
      setError(
        codeDetectionStatus === "checking"
          ? "Sedang memeriksa Kode Ujian, harap tunggu sebentar..."
          : codeDetectionStatus === "network_error"
            ? "Gagal memeriksa Kode Ujian. Periksa koneksi internet Anda lalu coba lagi."
            : "Kode ujian belum terdeteksi oleh sistem. Pastikan kode ujian sudah benar dan aktif.",
      );
      return;
    }
    if (!fullName || !studentClass || !absentNumber || !schoolName) {
      setError("Mohon lengkapi semua data identitas Anda.");
      return;
    }

    setIsLoading(true);
    setError("");

    try {
      const isBrowserOffline = typeof navigator !== "undefined" && navigator.onLine === false;
      let config: ExamConfig | null = null;
      let isConfigNetErr = isBrowserOffline;

      if (!isBrowserOffline && prefetchedConfigRef.current?.code === cleanExamCode) {
        config = prefetchedConfigRef.current.config;
      } else {
        const cfgStatus = await storageService.getExamConfigStatus(cleanExamCode);
        config = cfgStatus.config;
        isConfigNetErr = cfgStatus.isNetworkError;
      }

      if (!config) {
        // Fallback: if student has a local completed or queued submission for this exam while offline, allow opening result/status
        const parsedClassFallback = parseClassConfig(studentClass);
        const fallbackStudent: Student = {
          studentId: buildCanonicalStudentId(
            cleanExamCode,
            schoolName.trim() || parsedClassFallback.schoolName || "",
            parsedClassFallback.name || studentClass,
            absentNumber.trim(),
          ),
          fullName: fullName.trim(),
          class: parsedClassFallback.name || studentClass,
          absentNumber: absentNumber.trim(),
          schoolName: schoolName.trim() || parsedClassFallback.schoolName || "",
        };
        const queuedOfflineOnly = storageService.findQueuedSubmission(cleanExamCode, fallbackStudent, {
          onlyFinal: true,
        });
        const localDoneOnly = findLocalCompletedStudent(cleanExamCode, fallbackStudent);

        if (queuedOfflineOnly?.status === "completed") {
          persistScopedPref(cleanExamCode);
          if (onViewResult) {
            await onViewResult(cleanExamCode, queuedOfflineOnly.student, { ...queuedOfflineOnly, isSynced: false }, null);
            setIsLoading(false);
            return;
          }
        }
        if (localDoneOnly?.status === "completed" && onViewResult) {
          persistScopedPref(cleanExamCode);
          await onViewResult(cleanExamCode, localDoneOnly.student, null, null);
          setIsLoading(false);
          return;
        }

        setError(
          isConfigNetErr
            ? "Perangkat sedang offline. Sambungkan ke internet untuk mengunduh soal dan mendaftarkan sesi ujian."
            : "Kode ujian tidak ditemukan atau tidak aktif",
        );
        setIsLoading(false);
        return;
      }

      const parsedClass = parseClassConfig(studentClass);
      const cleanClassName = parsedClass.name || studentClass;
      const cleanSchoolName = schoolName.trim() || parsedClass.schoolName || "";

      if (config.targetClasses && config.targetClasses.length > 0) {
        const matchesTarget = config.targetClasses.some((tc) => {
          return (
            tc === studentClass ||
            isClassMatch(tc, cleanClassName, cleanSchoolName)
          );
        });
        if (!matchesTarget) {
          setError(
            `Ujian ini tidak diperuntukkan bagi kelas ${cleanClassName}. Harap periksa kembali.`,
          );
          setIsLoading(false);
          return;
        }
      }

      const studentId = buildCanonicalStudentId(
        cleanExamCode,
        cleanSchoolName,
        cleanClassName,
        absentNumber,
      );
      const studentData: Student = {
        studentId,
        fullName: fullName.trim(),
        class: cleanClassName,
        absentNumber: absentNumber.trim(),
        schoolName: cleanSchoolName,
      };

      const { result, isNetworkError: isResultNetErr } =
        await storageService.getStudentResultStatus(cleanExamCode, studentId, studentData);
      const isOfflineFlow = isBrowserOffline || isConfigNetErr || isResultNetErr;

      // Always inspect offline/failed queues tolerantly regardless of navigator.onLine
      const queuedEarly = storageService.findQueuedSubmission(
        cleanExamCode,
        result?.student || studentData,
      );
      const localDoneEarly = findLocalCompletedStudent(cleanExamCode, result?.student || studentData);

      const resolvedStudent = result?.student || queuedEarly?.student || localDoneEarly?.student || studentData;
      const effectiveStudentId = resolvedStudent.studentId;

      const localProgressEarly =
        isOfflineFlow && !result
          ? ((await storageService.getLocalProgress(
              `exam_local_${cleanExamCode}_${effectiveStudentId}`,
            )) as {
              status?: string;
              answers?: Record<string, string>;
              lastUpdated?: number;
            } | null)
          : null;

      const existingStatus = result
        ? result.status
        : queuedEarly?.status ||
          localProgressEarly?.status ||
          localDoneEarly?.status ||
          (localProgressEarly ? "in_progress" : undefined);

      const existingAnswers = result
        ? result.answers
        : localProgressEarly?.answers || queuedEarly?.answers;
      const existingFallbackTs =
        result?.timestamp ||
        queuedEarly?.timestamp ||
        localProgressEarly?.lastUpdated ||
        localDoneEarly?.timestamp ||
        null;
      const existingStartMs = resolveSessionStartTimeMs(
        existingAnswers,
        existingFallbackTs,
      );

      const closedInfo = buildClosedStatus(config, existingStatus, existingStartMs);
      const mode = (config.examMode || "UJIAN").trim().toUpperCase();
      const isPR = mode === "PR";

      // 1. PRIORITY: Queued/Failed final submission ('completed')
      if (queuedEarly?.status === "completed") {
        persistScopedPref(cleanExamCode);
        const queuedResultObj: Result = { ...queuedEarly, isSynced: false };
        if (config.allowRetakes) {
          setRetakeChoiceData({
            examCode: cleanExamCode,
            student: resolvedStudent,
            config,
            result: queuedResultObj,
            isExamClosed: closedInfo.isExamClosed,
            closureReason: closedInfo.closureReason,
            isQueuedOnly: true,
          });
          setIsLoading(false);
          return;
        }
        if (onViewResult) {
          await onViewResult(cleanExamCode, resolvedStudent, queuedResultObj, config);
        } else {
          onLoginSuccess(cleanExamCode, resolvedStudent);
        }
        setIsLoading(false);
        return;
      }

      // 2. PRIORITY: Completed result on server (or verified local completed cache while offline)
      const isCompletedMatch =
        result?.status === "completed" ||
        (isOfflineFlow && !result && localDoneEarly?.status === "completed");

      if (isCompletedMatch) {
        persistScopedPref(cleanExamCode);
        if (result) {
          saveLocalCompletedStudent(cleanExamCode, result.student, "completed", {
            resultId: result.id,
            score: result.score,
            correctAnswers: result.correctAnswers,
            totalQuestions: result.totalQuestions,
            completionTime: result.completionTime,
            answers: result.answers,
            isSynced: true,
            timestamp: result.timestamp,
          });
        }

        if (config.allowRetakes) {
          setRetakeChoiceData({
            examCode: cleanExamCode,
            student: resolvedStudent,
            config,
            result: result || undefined,
            isExamClosed: closedInfo.isExamClosed,
            closureReason: closedInfo.closureReason,
          });
          setIsLoading(false);
          return;
        }

        // Redirect completed returning student straight to Result Page (even if exam closed)
        if (onViewResult) {
          await onViewResult(cleanExamCode, resolvedStudent, result || null, config);
        } else {
          onLoginSuccess(cleanExamCode, resolvedStudent);
        }
        setIsLoading(false);
        return;
      }

      // 3. PRIORITY: force_closed state (both during open exam and after closure!)
      const forceClosedCheck = shouldTreatSessionAsForceClosed({
        isPR,
        serverResult: result,
        queuedSubmission: queuedEarly,
        localProgress: localProgressEarly,
        localCompleted: localDoneEarly,
      });

      if (forceClosedCheck.shouldClearStaleLocal) {
        const activeDevId = safeLocalStorage.getItem("deviceId") || "";
        await clearLocalStudentLockArtifacts(cleanExamCode, resolvedStudent, {
          currentDeviceId: activeDevId || undefined,
        });
      }

      if (forceClosedCheck.isForceClosed) {
        persistScopedPref(cleanExamCode);
        if (config.detectBehavior && config.continueWithPermission) {
          if (closedInfo.isExamClosed) {
            setError(
              "Sesi Anda berstatus Dihentikan Paksa (Terkunci) dan jadwal ujian ini telah berakhir atau ditutup oleh guru. Anda tidak dapat melanjutkan pengerjaan otomatis. Hubungi pengawas/guru untuk pengecekan status sesi maupun pembukaan hasil.",
            );
            setIsLoading(false);
            return;
          }
          const needCode = requiresUnlockCode(config);
          setError(
            needCode
              ? isOfflineFlow
                ? "Sesi Anda dihentikan paksa (force closed) dan sedang menunggu Token Pengawas. Sambungkan ke internet dan masukkan 4 angka Token Pengawas untuk membuka kunci."
                : "Sesi Anda dihentikan paksa (force closed) dan menunggu Token Buka Kunci dari pengawas. Masukkan 4 angka Token Pengawas untuk melanjutkan ujian."
              : isOfflineFlow
                ? "Sesi Anda dihentikan paksa (force closed) dan menunggu izin pengawas tanpa kode. Sambungkan ke internet dan minta pengawas/guru menekan Izinkan Lanjut."
                : "Sesi Anda dihentikan paksa (force closed) dan menunggu izin pengawas tanpa kode. Minta pengawas/guru menekan Izinkan Lanjut, lalu tekan Cek Izin & Lanjutkan.",
          );
          setPendingStudentData({
            cleanExamCode,
            studentData: resolvedStudent,
            config,
            canResumeOvertime: closedInfo.canResumeOvertime,
          });
          setLockReason("force_closed");
          setIsLocked(true);
          setIsLoading(false);
          return;
        } else if (result && onViewResult) {
          // continueWithPermission = false -> open StudentResultPage (UnlockScreen / closed status)
          await onViewResult(cleanExamCode, resolvedStudent, result, config);
          setIsLoading(false);
          return;
        }
      }

      // --- DEADLINE & CLOSURE CHECK (for new/in_progress attempts) ---
      if (closedInfo.isExamClosed) {
        setError(
          closedInfo.closureReason ||
            "Ujian ini telah ditutup oleh guru dan tidak lagi menerima pengerjaan baru maupun lanjutan.",
        );
        setIsLoading(false);
        return;
      }

      const lockKey = `exam_lock_${cleanExamCode}_${effectiveStudentId}`;

      if (isOfflineFlow && !result) {
        const isNotPR = !isPR;
        const requiresLock = isNotPR && !!config.detectBehavior && !!config.continueWithPermission;
        const hasLocalLock = safeLocalStorage.getItem(lockKey) === "1";

        const localProgress = localProgressEarly;

        if (requiresLock && hasLocalLock) {
          setError(
            "Sesi ini terkunci pada perangkat ini. Sambungkan ke internet dan hubungi pengawas untuk membuka kunci.",
          );
          setPendingStudentData({
            cleanExamCode,
            studentData: resolvedStudent,
            config,
            canResumeOvertime: closedInfo.canResumeOvertime,
          });
          setLockReason("offline_lock");
          setIsLocked(true);
          setIsLoading(false);
          return;
        }

        const [cachedOfflineExam, cachedEdgeBundle] = await Promise.all([
          storageService.getLocalProgress(`offline_exam_${cleanExamCode}`),
          storageService.getLocalProgress(`edge_bundle_${cleanExamCode}`),
        ]);

        if ((!cachedOfflineExam && !cachedEdgeBundle) || !localProgress) {
          setError(
            "Perangkat sedang offline dan belum ada sesi ujian aktif di perangkat ini. Sambungkan ke internet untuk masuk dan mengunduh soal.",
          );
          setIsLoading(false);
          return;
        }
      } else if (result) {
        if (result.status === "in_progress") {
          const emptyExpiredCheck = checkEmptyExpiredInProgressSession({
            config,
            status: result.status,
            answers: result.answers,
            studentClass: cleanClassName,
            studentSchool: cleanSchoolName,
            fallbackTimestampMs: result.timestamp,
          });
          if (emptyExpiredCheck.shouldHold) {
            setError(
              emptyExpiredCheck.reason ||
                "Sesi ujian sebelumnya belum memiliki jawaban dan batas waktunya telah terlewati. Hubungi guru atau pengawas untuk memeriksa sesi Anda.",
            );
            setIsLoading(false);
            return;
          }
        }
        const isNotPR = !isPR;
        if (isNotPR && result.status === "in_progress" && config.detectBehavior) {
          let deviceId = safeLocalStorage.getItem("deviceId") || "";
          if (!deviceId) {
            deviceId = `${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 10)}`;
            safeLocalStorage.setItem("deviceId", deviceId);
          }
          const existingDeviceId = result.device_id || result.answers?._deviceId;
          if (existingDeviceId && existingDeviceId !== deviceId) {
            const needCode = requiresUnlockCode(config);
            setError(
              needCode
                ? "Sesi ini sedang aktif di perangkat lain. Masukkan Token Pengawas 4 angka untuk melanjutkan di perangkat ini."
                : "Sesi ini sedang aktif di perangkat lain. Minta pengawas/guru menekan Izinkan Pindah tanpa kode, lalu tekan Cek Izin & Lanjutkan.",
            );
            setPendingStudentData({
              cleanExamCode,
              studentData: resolvedStudent,
              config,
              canResumeOvertime: closedInfo.canResumeOvertime,
            });
            setLockReason("other_device");
            setIsLocked(true);
            setIsLoading(false);
            return;
          }
        }
      } else {
        // Validate duplicate absent number in same class using lightweight columns only
        try {
          const existingSameAbsent = await storageService.findDuplicateAbsentStudent(
            cleanExamCode,
            cleanClassName,
            cleanSchoolName,
            absentNumber,
            fullName,
          );
          if (existingSameAbsent) {
            setError(
              `Nomor urut ${absentNumber.trim()} di kelas ${cleanClassName} sudah terdaftar atas nama ${existingSameAbsent.fullName}. Hubungi pengawas.`,
            );
            setIsLoading(false);
            return;
          }
        } catch (checkErr) {
          console.warn("Could not check duplicate absent number:", checkErr);
        }
      }

      persistScopedPref(cleanExamCode);

      if (!isOfflineFlow) {
        safeLocalStorage.removeItem(lockKey);
      }

      setPendingStudentData({
        cleanExamCode,
        studentData: resolvedStudent,
        config,
        canResumeOvertime: closedInfo.canResumeOvertime,
      });
      setIsLoading(false);
    } catch (err) {
      console.error(err);
      setError("Terjadi kesalahan. Pastikan koneksi internet stabil.");
      setIsLoading(false);
    }
  };

  const handleUnlockAndResume = async (token: string) => {
    if (!pendingStudentData) return;
    setUnlockError("");
    setIsUnlocking(true);
    try {
      let deviceId = safeLocalStorage.getItem("deviceId") || "";
      if (!deviceId) {
        deviceId = `${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 10)}`;
        safeLocalStorage.setItem("deviceId", deviceId);
      }
      const isValid = await storageService.verifyUnlockToken(
        pendingStudentData.cleanExamCode,
        pendingStudentData.studentData.studentId,
        token,
        deviceId,
      );
      if (isValid) {
        const targetExamCode = pendingStudentData.cleanExamCode;
        const targetStudent = pendingStudentData.studentData;
        await clearLocalStudentLockArtifacts(targetExamCode, targetStudent, {
          currentDeviceId: deviceId,
        });
        setIsLocked(false);
        setLockReason(null);
        setUnlockError("");
        setPendingStudentData(null);

        onLoginSuccess(targetExamCode, targetStudent);
      } else {
        setUnlockError("Token tidak valid. Periksa kembali 4 angka token dari pengawas.");
      }
    } catch {
      setUnlockError("Gagal verifikasi token. Periksa koneksi internet Anda.");
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleCheckPermissionAndResume = async () => {
    if (!pendingStudentData) return;
    setUnlockError("");
    setIsUnlocking(true);
    try {
      let deviceId = safeLocalStorage.getItem("deviceId") || "";
      if (!deviceId) {
        deviceId = `${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 10)}`;
        safeLocalStorage.setItem("deviceId", deviceId);
      }
      const targetExamCode = pendingStudentData.cleanExamCode;
      const targetStudent = pendingStudentData.studentData;
      const queuedBeforeCheck = storageService.findQueuedSubmission(
        targetExamCode,
        targetStudent,
        { onlyFinal: true },
      );
      if (queuedBeforeCheck?.status === "force_closed") {
        await storageService
          .retryQueuedSubmission(
            targetExamCode,
            targetStudent.studentId,
            targetStudent,
          )
          .catch(() => {});
      }
      const { result: serverResult, isNetworkError } =
        await storageService.getStudentResultStatus(
          targetExamCode,
          targetStudent.studentId,
          targetStudent,
        );
      if (isNetworkError) {
        setUnlockError("Gagal memeriksa status server. Sambungkan ke internet lalu coba lagi.");
        return;
      }
      const queuedAfterCheck = storageService.findQueuedSubmission(
        targetExamCode,
        targetStudent,
        { onlyFinal: true },
      );
      const check = canResumeAfterServerUnlockCheck({
        serverResult,
        lockReason,
        currentDeviceId: deviceId,
        queuedSubmission: queuedAfterCheck,
      });
      if (check.canResume) {
        await clearLocalStudentLockArtifacts(targetExamCode, targetStudent, {
          currentDeviceId: deviceId,
        });
        setIsLocked(false);
        setLockReason(null);
        setUnlockError("");
        setPendingStudentData(null);
        onLoginSuccess(targetExamCode, targetStudent);
      } else if (check.reason === "pending_lock_sync") {
        setUnlockError(
          "Status kunci sedang disinkronkan ke server agar tampil di layar pengawas. Tunggu beberapa saat lalu coba lagi.",
        );
      } else if (check.reason === "completed") {
        setUnlockError("Ujian Anda telah diselesaikan oleh pengawas/guru.");
      } else if (check.reason === "other_device") {
        setUnlockError(
          "Sesi masih terikat pada perangkat lain. Minta pengawas/guru menekan Izinkan Pindah lalu coba lagi.",
        );
      } else if (check.reason === "not_found") {
        setUnlockError("Data sesi tidak ditemukan di server. Hubungi pengawas/guru.");
      } else {
        setUnlockError("Belum dibuka oleh pengawas/guru. Silakan tunggu lalu coba lagi.");
      }
    } catch {
      setUnlockError("Gagal memeriksa izin pengawas. Periksa koneksi internet Anda.");
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleRetakeChoiceViewResult = useCallback(async () => {
    if (!retakeChoiceData) return;
    const { examCode: code, student, result, config } = retakeChoiceData;
    setRetakeChoiceData(null);
    if (onViewResult) {
      await onViewResult(code, student, result || null, config);
    } else {
      onLoginSuccess(code, student);
    }
  }, [retakeChoiceData, onViewResult, onLoginSuccess]);

  const prepareRetakeSession = useCallback(
    async (
      code: string,
      student: Student,
      config?: ExamConfig,
    ) => {
      await clearExamAttemptArtifacts(code, student);
      setPendingStudentData({
        cleanExamCode: code,
        studentData: student,
        config,
        canResumeOvertime: false,
      });
    },
    [],
  );

  const handleRetakeChoiceStartOver = useCallback(async () => {
    if (!retakeChoiceData) return;
    const { examCode: code, student, config, isExamClosed } = retakeChoiceData;
    if (isExamClosed) return;
    setRetakeChoiceData(null);
    await prepareRetakeSession(code, student, config);
  }, [retakeChoiceData, prepareRetakeSession]);

  return {
    isLoading,
    isLocked,
    lockReason,
    availableClasses,
    registeredData,
    isQrScannerOpen,
    setIsQrScannerOpen,
    examCode,
    setExamCode: handleExamCodeChange,
    fullName,
    setFullName,
    schoolName,
    setSchoolName,
    studentClass,
    setStudentClass,
    absentNumber,
    setAbsentNumber,
    isCheckingCode,
    codeDetectionStatus,
    detectedExamSubject,
    isExamDetected,
    areIdentityFieldsLocked,
    error,
    unlockError,
    setUnlockError,
    isUnlocking,
    isFocused,
    setIsFocused,
    examCodeInputRef,
    nameInputRef,
    absentLimit,
    absentOptions,
    handleAbsentNumberChange,
    handleClassChange,
    handleFullNameChange,
    handleSelectStudent,
    nameSuggestions,
    availableSchools,
    filteredClasses,
    filteredStudents,
    handleQrScan,
    handleSubmit,
    handleUnlockAndResume,
    handleCheckPermissionAndResume,
    setIsLocked,
    setLockReason,
    pendingStudentData,
    setPendingStudentData,
    setIsLoading,
    activeMatchedSession,
    openMatchedResult,
    openForceClosedUnlock,
    retakeChoiceData,
    setRetakeChoiceData,
    handleRetakeChoiceViewResult,
    handleRetakeChoiceStartOver,
    prepareRetakeSession,
  };
};
