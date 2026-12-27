import type { Exam, DailyExamSession } from "../../types";

export interface SchoolSessionInfo {
  schoolName: string;
  isHost: boolean;
  totalStudents: number;
  classes: string[];
  sessions: DailyExamSession[];
}

export const stripClassCapacity = (rawClass: string): string =>
  String(rawClass || "").replace(/\s*\(\d+\)\s*$/, "").trim();

export const resolveSchoolAndClassFromTag = (
  tag: string,
  hostSchool: string
): { schoolName: string; className: string } => {
  const clean = stripClassCapacity(tag);
  if (!clean) return { schoolName: hostSchool, className: "" };

  if (clean.includes(" - ")) {
    const idx = clean.lastIndexOf(" - ");
    const potentialSchool = clean.slice(0, idx).trim();
    const potentialClass = clean.slice(idx + 3).trim();
    if (potentialSchool && potentialClass) {
      return { schoolName: potentialSchool, className: potentialClass };
    }
  }

  // Handle format: "NamaSekolah-NamaKelas" without spaces
  if (clean.includes("-") && !clean.startsWith("-")) {
    const idx = clean.lastIndexOf("-");
    const potentialSchool = clean.slice(0, idx).trim();
    const potentialClass = clean.slice(idx + 1).trim();
    if (potentialSchool && potentialClass && !/^kelas\s*\d+$/i.test(potentialSchool)) {
      return { schoolName: potentialSchool, className: potentialClass };
    }
  }

  return { schoolName: hostSchool, className: clean };
};

const normTargetClassComparisonKey = (raw: string): string => {
  const clean = String(raw || "")
    .replace(/(?:\s*\(\s*\d+\s*\)|:\s*\d+)\s*$/, "")
    .trim();
  if (!clean) return "";
  const resolved = resolveSchoolAndClassFromTag(clean, "");
  const normSchool = resolved.schoolName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const normClass = (resolved.className || clean)
    .toLowerCase()
    .replace(/^(?:kelas|kls)\s+/i, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
  if (!normClass) return clean.toLowerCase();
  return `${normSchool}::${normClass}`;
};

const pushUniqueTargetClassTag = (list: string[], candidate: string): void => {
  const cleanCandidate = String(candidate || "").trim();
  if (!cleanCandidate) return;
  const candidateKey = normTargetClassComparisonKey(cleanCandidate);
  const exists = list.some(
    (item) => normTargetClassComparisonKey(item) === candidateKey,
  );
  if (!exists) {
    list.push(cleanCandidate);
  }
};

const isSchoolClassTagEquivalent = (
  tagA: string,
  tagB: string,
  hostSchool?: string,
): boolean => {
  const cleanA = stripClassCapacity(tagA);
  const cleanB = stripClassCapacity(tagB);
  if (!cleanA || !cleanB) return false;
  if (cleanA.toLowerCase() === cleanB.toLowerCase()) return true;

  const resA = resolveSchoolAndClassFromTag(cleanA, "");
  const resB = resolveSchoolAndClassFromTag(cleanB, "");
  const normCls = (s: string) =>
    s
      .toLowerCase()
      .replace(/^(?:kelas|kls)\s+/i, "")
      .replace(/[^a-z0-9]/g, "")
      .trim();
  const normSch = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const clsA = normCls(resA.className || cleanA);
  const clsB = normCls(resB.className || cleanB);
  if (!clsA || !clsB || clsA !== clsB) return false;

  const schA = normSch(resA.schoolName);
  const schB = normSch(resB.schoolName);
  if (schA && schB) return schA === schB;
  if (!schA && !schB) return true;

  const hostNorm = normSch(hostSchool || "");
  if (hostNorm) {
    return (schA || schB) === hostNorm;
  }
  return false;
};

/**
 * Extracts and aggregates participating schools, their sessions, registered students,
 * and target classes from an Exam object.
 */
export const getParticipatingSchoolsWithSessions = (
  exam?: Exam | null,
  fallbackSchoolName?: string
): SchoolSessionInfo[] => {
  if (!exam) return [];

  const legacyConfigSchool = (
    exam.config as (typeof exam.config & { schoolName?: string }) | undefined
  )?.schoolName;

  const hostSchool = (
    exam.authorSchool ||
    legacyConfigSchool ||
    fallbackSchoolName ||
    exam.authorName ||
    "Penyelenggara Ujian"
  ).trim();

  const schoolsMap = new Map<string, SchoolSessionInfo>();

  const getOrCreateSchool = (rawName: string, isHostOverride?: boolean): SchoolSessionInfo => {
    const sName = String(rawName || hostSchool).trim() || hostSchool;
    // Find case-insensitive match if exists
    for (const [existingKey, entry] of schoolsMap.entries()) {
      if (existingKey.toLowerCase() === sName.toLowerCase()) {
        return entry;
      }
    }
    const isHost =
      typeof isHostOverride === "boolean"
        ? isHostOverride
        : sName.toLowerCase() === hostSchool.toLowerCase();

    const created: SchoolSessionInfo = {
      schoolName: sName,
      isHost,
      totalStudents: 0,
      classes: [],
      sessions: [],
    };
    schoolsMap.set(sName, created);
    return created;
  };

  // 1. Ensure host school is initialized
  getOrCreateSchool(hostSchool, true);

  // 2. Parse registered students
  const registeredStudents = exam.config?.registeredStudents || [];
  registeredStudents.forEach((student) => {
    const sName = (student.schoolName || student.school_name || hostSchool).trim();
    const schoolObj = getOrCreateSchool(sName);
    schoolObj.totalStudents += 1;

    const rawClass = (student.className || student.class_name || "").trim();
    const className = stripClassCapacity(rawClass);
    if (className && !schoolObj.classes.includes(className)) {
      schoolObj.classes.push(className);
    }
  });

  // 3. Parse target classes in config
  const targetClasses = exam.config?.targetClasses || [];
  targetClasses.forEach((cls) => {
    const resolved = resolveSchoolAndClassFromTag(cls, hostSchool);
    if (resolved.schoolName) {
      const schoolObj = getOrCreateSchool(resolved.schoolName);
      if (resolved.className && !schoolObj.classes.includes(resolved.className)) {
        schoolObj.classes.push(resolved.className);
      }
    }
  });

  // 4. Parse daily sessions
  const dailySessions = exam.config?.dailySessions || [];
  dailySessions.forEach((session) => {
    const targetSchools = new Set<string>();

    // First check targetClasses in session
    if (session.targetClasses && session.targetClasses.length > 0) {
      session.targetClasses.forEach((cls) => {
        const resolved = resolveSchoolAndClassFromTag(cls, hostSchool);
        if (resolved.schoolName) {
          targetSchools.add(resolved.schoolName);
        }
      });
    }

    // Next check session name prefix
    if (targetSchools.size === 0 && session.name && session.name.includes(" - ")) {
      const idx = session.name.indexOf(" - ");
      const possibleSchool = session.name.slice(0, idx).trim();
      if (possibleSchool) {
        targetSchools.add(possibleSchool);
      }
    }

    if (targetSchools.size === 0) {
      targetSchools.add(hostSchool);
    }

    targetSchools.forEach((schoolName) => {
      const schoolObj = getOrCreateSchool(schoolName);
      if (!schoolObj.sessions.some((s) => s.id === session.id)) {
        schoolObj.sessions.push(session);
      }
    });
  });

  // Deduplicate and chronologically sort sessions for each school
  schoolsMap.forEach((schoolObj) => {
    const uniqueSessions: DailyExamSession[] = [];
    const seenSessionSigs = new Set<string>();

    for (const sess of schoolObj.sessions) {
      const sig = `${sess.id || ""}|${sess.date || ""}|${sess.startTime || ""}|${sess.endTime || ""}`;
      if (!seenSessionSigs.has(sig)) {
        seenSessionSigs.add(sig);
        uniqueSessions.push(sess);
      }
    }

    uniqueSessions.sort((a, b) => {
      const dateA = a.date || "";
      const dateB = b.date || "";
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      const startA = a.startTime || "";
      const startB = b.startTime || "";
      return startA.localeCompare(startB);
    });

    schoolObj.sessions = uniqueSessions;
  });

  const result = Array.from(schoolsMap.values());
  // Sort: Host school first, then alphabetical
  result.sort((a, b) => {
    if (a.isHost) return -1;
    if (b.isHost) return 1;
    return a.schoolName.localeCompare(b.schoolName);
  });

  return result;
};

export interface SchoolRegistrationStudentInput {
  fullName?: string;
  student_name?: string;
  absentNumber?: string;
  absent_number?: string | null;
  className?: string;
  class_name?: string;
  schoolName?: string;
  school_name?: string;
}

export interface SchoolRegistrationAssignmentInput {
  mode: "existing" | "new";
  existingSessionId?: string;
  newSessionDate?: string;
  newSessionStartTime?: string;
  newSessionEndTime?: string;
}

export interface SchoolRegistrationRequestInput {
  schoolName: string;
  classes?: string[];
  students?: SchoolRegistrationStudentInput[];
  assignments?: Record<string, SchoolRegistrationAssignmentInput>;
}

export interface NormalizedRegistrationStudent {
  fullName: string;
  student_name: string;
  absentNumber: string;
  absent_number: string | null;
  className: string;
  class_name: string;
  schoolName: string;
  school_name: string;
}

export interface SanitizedSchoolRegistration {
  schoolName: string;
  classes: string[];
  students: NormalizedRegistrationStudent[];
  assignments: Record<string, SchoolRegistrationAssignmentInput>;
}

export interface SupplementalSchoolRecord {
  schoolName: string;
  classes?: string[];
  students?: Array<{
    fullName?: string;
    student_name?: string;
    absentNumber?: string;
    absent_number?: string | null;
    className?: string;
    class_name?: string;
    schoolName?: string;
    school_name?: string;
  }>;
  sessions?: Array<Record<string, any>>;
  targetClasses?: string[];
  existingSessionLinks?: Array<{
    sessionId: string;
    targetClasses: string[];
  }>;
}

const cleanStr = (val: unknown, maxLen = 180): string =>
  String(val ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, maxLen);

const pad2 = (n: number): string => String(n).padStart(2, "0");

const getTzOffsetHours = (tz?: string): number => {
  if (tz === "WITA") return 8;
  if (tz === "WIT") return 9;
  return 7;
};

export const extractExamDateInTz = (rawDate?: unknown, tz?: string): string => {
  const trimmed = String(rawDate ?? "").trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (trimmed.includes("T")) {
    const ms = Date.parse(trimmed);
    if (!Number.isNaN(ms)) {
      const shifted = new Date(ms + getTzOffsetHours(tz) * 3600_000);
      return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
    }
  }
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return isoMatch ? isoMatch[1] : "";
};

export const getCoreExamDateBounds = (
  config?: Record<string, any> | null,
): { startDate: string; endDate: string } => {
  const tz = typeof config?.timezone === "string" ? config.timezone : "WIB";
  const startDate = extractExamDateInTz(config?.startDate || config?.date, tz);
  const endRaw = extractExamDateInTz(config?.endDate || config?.date, tz);
  const endDate = endRaw && (!startDate || endRaw >= startDate) ? endRaw : startDate;
  return { startDate, endDate };
};

export const parseMinutesStrict = (hhmm?: unknown): number | null => {
  const s = String(hhmm ?? "").trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
};

const studentDedupeKey = (
  schoolName: unknown,
  className: unknown,
  fullName: unknown,
  absentNumber: unknown,
): string =>
  [
    cleanStr(schoolName, 160).toLowerCase(),
    cleanStr(className, 80).toLowerCase(),
    cleanStr(fullName, 160).toLowerCase(),
    cleanStr(absentNumber, 30).replace(/^0+/, "").toLowerCase(),
  ].join("|");

export function validateAndNormalizeSchoolRegistration(
  raw: SchoolRegistrationRequestInput,
  examConfig?: Record<string, any> | null,
):
  | { ok: true; data: SanitizedSchoolRegistration }
  | { ok: false; error: string } {
  const schoolName = cleanStr(raw?.schoolName, 160);
  if (!schoolName) {
    return { ok: false, error: "Nama sekolah tidak boleh kosong." };
  }

  const rawStudents = Array.isArray(raw?.students) ? raw.students : [];
  if (rawStudents.length > 2500) {
    return { ok: false, error: "Jumlah siswa melebihi batas maksimal 2500 per pendaftaran." };
  }

  const students: NormalizedRegistrationStudent[] = [];
  const seenStudentKeys = new Set<string>();
  const classMap = new Map<string, string>();

  const registerClassName = (rawName: string): string => {
    const cleaned = cleanStr(rawName, 80);
    if (!cleaned) return "";
    const key = cleaned.toLowerCase();
    const existing = classMap.get(key);
    if (existing) return existing;
    classMap.set(key, cleaned);
    return cleaned;
  };

  if (Array.isArray(raw?.classes)) {
    for (const c of raw.classes) {
      registerClassName(c);
    }
  }

  for (const s of rawStudents) {
    if (!s || typeof s !== "object") continue;
    const fullName = cleanStr(s.fullName || s.student_name, 160);
    const rawClassName = cleanStr(s.className || s.class_name, 80);
    const className = rawClassName ? registerClassName(rawClassName) : "";
    const absentNumber = cleanStr(s.absentNumber ?? s.absent_number ?? "", 30);
    const studentSchool = cleanStr(s.schoolName || s.school_name || schoolName, 160) || schoolName;
    if (!fullName && !className) continue;
    if (!fullName) continue;

    const key = studentDedupeKey(studentSchool, className, fullName, absentNumber);
    if (seenStudentKeys.has(key)) continue;
    seenStudentKeys.add(key);

    students.push({
      fullName,
      student_name: fullName,
      absentNumber,
      absent_number: absentNumber || null,
      className,
      class_name: className,
      schoolName: studentSchool,
      school_name: studentSchool,
    });
  }

  const classes = Array.from(classMap.values());
  const { startDate, endDate } = getCoreExamDateBounds(examConfig);
  const defaultStart = cleanStr(examConfig?.startTime || "08:00", 10) || "08:00";
  const defaultEnd = cleanStr(examConfig?.endTime || "10:00", 10) || "10:00";
  const existingSessions = Array.isArray(examConfig?.dailySessions)
    ? examConfig!.dailySessions
    : [];

  const rawAssignments =
    raw?.assignments && typeof raw.assignments === "object" ? raw.assignments : {};
  const assignments: Record<string, SchoolRegistrationAssignmentInput> = {};

  for (const cls of classes) {
    const src = rawAssignments[cls];
    const mode: "existing" | "new" =
      src?.mode === "existing"
        ? "existing"
        : src?.mode === "new"
          ? "new"
          : existingSessions.length > 0
            ? "existing"
            : "new";

    if (mode === "existing") {
      const sessionId = cleanStr(
        src?.existingSessionId || existingSessions[0]?.id || "",
        120,
      );
      if (!sessionId) {
        return { ok: false, error: `Silakan pilih sesi untuk kelas ${cls}.` };
      }
      if (existingSessions.length > 0 && !existingSessions.some((s: any) => s?.id === sessionId)) {
        return { ok: false, error: `Sesi yang dipilih untuk kelas ${cls} tidak ditemukan.` };
      }
      assignments[cls] = {
        mode: "existing",
        existingSessionId: sessionId,
      };
    } else {
      const sessionDate = cleanStr(src?.newSessionDate || startDate, 20) || startDate;
      const startTime = cleanStr(src?.newSessionStartTime || defaultStart, 10) || defaultStart;
      const endTime = cleanStr(src?.newSessionEndTime || defaultEnd, 10) || defaultEnd;

      if (sessionDate && !/^\d{4}-\d{2}-\d{2}$/.test(sessionDate)) {
        return { ok: false, error: `Format tanggal sesi untuk kelas ${cls} tidak valid.` };
      }
      if (startDate && endDate && sessionDate) {
        if (sessionDate < startDate || sessionDate > endDate) {
          return {
            ok: false,
            error: `Tanggal sesi untuk kelas ${cls} (${sessionDate}) harus berada dalam rentang ujian (${startDate} s.d. ${endDate}).`,
          };
        }
      }

      const startMins = parseMinutesStrict(startTime);
      const endMins = parseMinutesStrict(endTime);
      if (startMins === null || endMins === null || endMins <= startMins) {
        return {
          ok: false,
          error: `Jam selesai (${endTime}) harus setelah jam mulai (${startTime}) untuk kelas ${cls}.`,
        };
      }

      assignments[cls] = {
        mode: "new",
        newSessionDate: sessionDate,
        newSessionStartTime: startTime,
        newSessionEndTime: endTime,
      };
    }
  }

  return {
    ok: true,
    data: {
      schoolName,
      classes,
      students,
      assignments,
    },
  };
}

export function mergeSchoolRegistrationIntoConfig(
  currentConfigRaw: Record<string, any> | null | undefined,
  registration: SanitizedSchoolRegistration,
): {
  updatedConfig: Record<string, any>;
  newClassesWithSchool: string[];
  createdSessions: Array<Record<string, any>>;
  existingSessionLinks: Array<{
    sessionId: string;
    targetClasses: string[];
  }>;
  nextVersion: number;
} {
  const currentConfig =
    currentConfigRaw && typeof currentConfigRaw === "object"
      ? { ...currentConfigRaw }
      : {};

  const existingTargetClasses: string[] = Array.isArray(currentConfig.targetClasses)
    ? [...currentConfig.targetClasses]
    : [];

  const newClassesWithSchool: string[] = [];
  const updatedTargetClasses = [...existingTargetClasses];
  for (const c of registration.classes) {
    const formatted = `${registration.schoolName} - ${c}`;
    newClassesWithSchool.push(formatted);
    pushUniqueTargetClassTag(updatedTargetClasses, formatted);
  }

  const existingStudents: any[] = Array.isArray(currentConfig.registeredStudents)
    ? [...currentConfig.registeredStudents]
    : [];

  const seenStudents = new Set<string>();
  for (const st of existingStudents) {
    if (!st || typeof st !== "object") continue;
    seenStudents.add(
      studentDedupeKey(
        st.schoolName || st.school_name || "",
        st.className || st.class_name || "",
        st.fullName || st.student_name || "",
        st.absentNumber ?? st.absent_number ?? "",
      ),
    );
  }

  const updatedStudents = [...existingStudents];
  for (const st of registration.students) {
    const key = studentDedupeKey(
      st.schoolName,
      st.className,
      st.fullName,
      st.absentNumber,
    );
    if (!seenStudents.has(key)) {
      seenStudents.add(key);
      updatedStudents.push({ ...st });
    }
  }

  let updatedSessions: Array<Record<string, any>> = Array.isArray(
    currentConfig.dailySessions,
  )
    ? currentConfig.dailySessions.map((s: any) => ({
        ...s,
        targetClasses: Array.isArray(s?.targetClasses) ? [...s.targetClasses] : [],
      }))
    : [];

  const createdSessions: Array<Record<string, any>> = [];
  const existingLinkMap = new Map<string, Set<string>>();

  const { startDate: examStartDate } = getCoreExamDateBounds(currentConfig);
  const fallbackStart = String(currentConfig.startTime || "08:00");
  const fallbackEnd = String(currentConfig.endTime || "10:00");

  for (const className of registration.classes) {
    const fullClassName = `${registration.schoolName} - ${className}`;
    const assignment = registration.assignments[className] || {
      mode: updatedSessions.length > 0 ? "existing" : "new",
      existingSessionId: updatedSessions[0]?.id,
      newSessionDate: examStartDate,
      newSessionStartTime: fallbackStart,
      newSessionEndTime: fallbackEnd,
    };

    if (assignment.mode === "existing" && assignment.existingSessionId) {
      updatedSessions = updatedSessions.map((session) => {
        if (session.id === assignment.existingSessionId) {
          const list = Array.isArray(session.targetClasses)
            ? [...session.targetClasses]
            : [];
          pushUniqueTargetClassTag(list, fullClassName);
          if (!existingLinkMap.has(session.id)) {
            existingLinkMap.set(session.id, new Set());
          }
          existingLinkMap.get(session.id)!.add(fullClassName);
          return {
            ...session,
            targetClasses: list,
          };
        }
        return session;
      });
    } else if (assignment.mode === "new") {
      const sDate = assignment.newSessionDate || examStartDate;
      const sStart = assignment.newSessionStartTime || fallbackStart;
      const sEnd = assignment.newSessionEndTime || fallbackEnd;
      const sessionName = `${registration.schoolName} - ${sStart}-${sEnd}`;

      const matchingIdx = updatedSessions.findIndex(
        (s) =>
          String(s.name || "").trim().toLowerCase() === sessionName.toLowerCase() &&
          String(s.date || "") === String(sDate || "") &&
          String(s.startTime || "") === sStart &&
          String(s.endTime || "") === sEnd &&
          s.isGeneral === false,
      );

      if (matchingIdx !== -1) {
        const existingTarget = updatedSessions[matchingIdx];
        const clsList = Array.isArray(existingTarget.targetClasses)
          ? [...existingTarget.targetClasses]
          : [];
        pushUniqueTargetClassTag(clsList, fullClassName);
        updatedSessions[matchingIdx] = {
          ...existingTarget,
          targetClasses: clsList,
        };
      } else {
        const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const newSession = {
          id: `session_${suffix}`,
          name: sessionName,
          dateMode: sDate ? "SPECIFIC_DATE" : "ALL_DAYS",
          date: sDate,
          startTime: sStart,
          endTime: sEnd,
          targetClasses: [fullClassName],
          isGeneral: false,
        };
        updatedSessions.push(newSession);
        createdSessions.push(newSession);
      }
    }
  }

  const currentVersion =
    typeof currentConfig.version === "number" && Number.isFinite(currentConfig.version)
      ? currentConfig.version
      : 1;
  const nextVersion = currentVersion + 1;

  const existingSessionLinks = Array.from(existingLinkMap.entries()).map(
    ([sessionId, clsSet]) => ({
      sessionId,
      targetClasses: Array.from(clsSet),
    }),
  );

  const existingRemoved: string[] = Array.isArray(currentConfig.removedTargetClasses)
    ? currentConfig.removedTargetClasses
    : [];
  const nextRemoved = existingRemoved.filter(
    (rt) =>
      !newClassesWithSchool.some((added) =>
        isSchoolClassTagEquivalent(rt, added, currentConfig.schoolName),
      ),
  );

  const updatedConfig: Record<string, any> = {
    ...currentConfig,
    targetClasses: updatedTargetClasses,
    removedTargetClasses: nextRemoved,
    registeredStudents: updatedStudents,
    dailySessions: updatedSessions,
    enableDailyWindow:
      updatedSessions.length > 0 ? true : currentConfig.enableDailyWindow,
    version: nextVersion,
  };

  return {
    updatedConfig,
    newClassesWithSchool,
    createdSessions,
    existingSessionLinks,
    nextVersion,
  };
}

export function mergeSupplementalSchoolDataIntoConfig(
  baseConfigRaw: Record<string, any> | null | undefined,
  supplementalRecords: SupplementalSchoolRecord[],
  registeredStudentRows?: Array<{
    school_name?: string | null;
    class_name?: string | null;
    student_name?: string | null;
    absent_number?: string | null;
  }>,
): Record<string, any> {
  const baseConfig =
    baseConfigRaw && typeof baseConfigRaw === "object"
      ? { ...baseConfigRaw }
      : {};

  const targetClasses: string[] = Array.isArray(baseConfig.targetClasses)
    ? [...baseConfig.targetClasses]
    : [];

  const mergedStudents: any[] = Array.isArray(baseConfig.registeredStudents)
    ? [...baseConfig.registeredStudents]
    : [];
  const seenStudents = new Set<string>();
  for (const st of mergedStudents) {
    if (!st || typeof st !== "object") continue;
    seenStudents.add(
      studentDedupeKey(
        st.schoolName || st.school_name || "",
        st.className || st.class_name || "",
        st.fullName || st.student_name || "",
        st.absentNumber ?? st.absent_number ?? "",
      ),
    );
  }

  let mergedSessions: Array<Record<string, any>> = Array.isArray(
    baseConfig.dailySessions,
  )
    ? baseConfig.dailySessions.map((s: any) => ({
        ...s,
        targetClasses: Array.isArray(s?.targetClasses) ? [...s.targetClasses] : [],
      }))
    : [];

  const hostSchool = cleanStr(baseConfig.authorSchool || baseConfig.schoolName || "", 160);
  const removedTargets: string[] = Array.isArray(baseConfig.removedTargetClasses)
    ? baseConfig.removedTargetClasses.filter((x: unknown) => typeof x === "string" && x.trim())
    : [];
  const isClassRemovedByAuthor = (candidateTag: string): boolean => {
    if (removedTargets.length === 0 || !candidateTag) return false;
    return removedTargets.some((rt) =>
      isSchoolClassTagEquivalent(rt, candidateTag, hostSchool),
    );
  };

  for (const rec of supplementalRecords || []) {
    if (!rec || !rec.schoolName) continue;
    const recSchool = cleanStr(rec.schoolName, 160);
    const recSchoolLower = recSchool.toLowerCase();

    // Check if baseConfig already has authoritative knowledge of this school
    const baseKnowsSchool =
      (Array.isArray(baseConfig.targetClasses) ? baseConfig.targetClasses : []).some((tc: string) => {
        const res = resolveSchoolAndClassFromTag(tc, "");
        return res.schoolName.toLowerCase() === recSchoolLower;
      }) ||
      (Array.isArray(baseConfig.registeredStudents) ? baseConfig.registeredStudents : []).some((st: any) => {
        const sName = cleanStr(st.schoolName || st.school_name || "", 160).toLowerCase();
        return sName === recSchoolLower;
      }) ||
      (Array.isArray(baseConfig.dailySessions) ? baseConfig.dailySessions : []).some((sess: any) => {
        if (Array.isArray(sess.targetClasses)) {
          if (
            sess.targetClasses.some(
              (tc: string) =>
                resolveSchoolAndClassFromTag(tc, "").schoolName.toLowerCase() ===
                recSchoolLower,
            )
          ) {
            return true;
          }
        }
        const sessNameLower = cleanStr(sess.name || "", 180).toLowerCase();
        if (
          sessNameLower &&
          (sessNameLower === recSchoolLower ||
            sessNameLower.startsWith(`${recSchoolLower} - `))
        ) {
          return true;
        }
        return false;
      });

    if (Array.isArray(rec.targetClasses)) {
      rec.targetClasses.forEach((tc) => {
        if (tc && !isClassRemovedByAuthor(tc)) {
          pushUniqueTargetClassTag(targetClasses, tc);
        }
      });
    } else if (Array.isArray(rec.classes)) {
      rec.classes.forEach((c) => {
        const formatted = `${rec.schoolName} - ${c}`;
        if (c && !isClassRemovedByAuthor(formatted)) {
          pushUniqueTargetClassTag(targetClasses, formatted);
        }
      });
    }

    if (Array.isArray(rec.students)) {
      for (const st of rec.students) {
        const sSchool = st.schoolName || st.school_name || rec.schoolName;
        const sClass = st.className || st.class_name || "";
        const sName = st.fullName || st.student_name || "";
        const sAbsent = st.absentNumber ?? st.absent_number ?? "";
        if (!sName) continue;
        const studentClassTag = sSchool && sClass ? `${sSchool} - ${sClass}` : sClass;
        if (studentClassTag && isClassRemovedByAuthor(studentClassTag)) continue;
        const key = studentDedupeKey(sSchool, sClass, sName, sAbsent);
        if (!seenStudents.has(key)) {
          seenStudents.add(key);
          mergedStudents.push({
            fullName: sName,
            student_name: sName,
            absentNumber: String(sAbsent || ""),
            absent_number: sAbsent || null,
            className: sClass,
            class_name: sClass,
            schoolName: sSchool,
            school_name: sSchool,
          });
        }
      }
    }

    // Only merge supplemental sessions / links if baseConfig does NOT already have authoritative configuration for this school
    // If baseConfig already knows this school, the author's sessions in baseConfig are the authoritative schedule
    // and old/deleted sessions in supplemental records must not be resurrected.
    if (!baseKnowsSchool) {
      if (Array.isArray(rec.existingSessionLinks)) {
        for (const link of rec.existingSessionLinks) {
          const validLinkClasses = (Array.isArray(link.targetClasses) ? link.targetClasses : [])
            .filter((tc) => !isClassRemovedByAuthor(tc));
          if (validLinkClasses.length === 0) continue;
          mergedSessions = mergedSessions.map((sess) => {
            if (sess.id !== link.sessionId) return sess;
            const set = new Set<string>([
              ...(Array.isArray(sess.targetClasses) ? sess.targetClasses : []),
              ...validLinkClasses,
            ]);
            return { ...sess, targetClasses: Array.from(set) };
          });
        }
      }

      if (Array.isArray(rec.sessions)) {
        for (const sess of rec.sessions) {
          if (!sess || !sess.id) continue;
          const existingIdx = mergedSessions.findIndex((s) => s.id === sess.id);
          if (existingIdx === -1) {
            const semIdx = mergedSessions.findIndex(
              (s) =>
                String(s.name || "").trim().toLowerCase() ===
                  String(sess.name || "").trim().toLowerCase() &&
                String(s.date || "") === String(sess.date || "") &&
                String(s.startTime || "") === String(sess.startTime || "") &&
                String(s.endTime || "") === String(sess.endTime || ""),
            );
            if (semIdx === -1) {
              const assignedClasses = new Set<string>();
              mergedSessions.forEach((s) => {
                (s.targetClasses || []).forEach((tc: string) => assignedClasses.add(tc));
              });

              const candidateClasses = Array.isArray(sess.targetClasses)
                ? sess.targetClasses.filter(
                    (tc: string) => !assignedClasses.has(tc) && !isClassRemovedByAuthor(tc),
                  )
                : [];

              if (candidateClasses.length > 0 || sess.isGeneral) {
                mergedSessions.push({
                  ...sess,
                  targetClasses: candidateClasses,
                });
              }
            } else {
              const candidateClasses = Array.isArray(sess.targetClasses)
                ? sess.targetClasses.filter((tc: string) => !isClassRemovedByAuthor(tc))
                : [];
              if (candidateClasses.length > 0) {
                const set = new Set<string>([
                  ...(mergedSessions[semIdx].targetClasses || []),
                  ...candidateClasses,
                ]);
                mergedSessions[semIdx] = {
                  ...mergedSessions[semIdx],
                  targetClasses: Array.from(set),
                };
              }
            }
          }
        }
      }
    }
  }

  for (const row of registeredStudentRows || []) {
    if (!row) continue;
    const sSchool = cleanStr(row.school_name, 160);
    const sClass = cleanStr(row.class_name, 80);
    const sName = cleanStr(row.student_name, 160);
    const sAbsent = cleanStr(row.absent_number ?? "", 30);

    const studentClassTag =
      sSchool && sClass ? `${sSchool} - ${sClass}` : sClass;
    if (studentClassTag && isClassRemovedByAuthor(studentClassTag)) {
      continue;
    }

    if (sSchool && sClass) {
      const formatted = `${sSchool} - ${sClass}`;
      pushUniqueTargetClassTag(targetClasses, formatted);
    }
    if (sName) {
      const key = studentDedupeKey(sSchool, sClass, sName, sAbsent);
      if (!seenStudents.has(key)) {
        seenStudents.add(key);
        mergedStudents.push({
          fullName: sName,
          student_name: sName,
          absentNumber: sAbsent,
          absent_number: sAbsent || null,
          className: sClass,
          class_name: sClass,
          schoolName: sSchool,
          school_name: sSchool,
        });
      }
    }
  }

  return {
    ...baseConfig,
    targetClasses,
    registeredStudents: mergedStudents,
    dailySessions: mergedSessions,
    enableDailyWindow:
      mergedSessions.length > 0 ? true : baseConfig.enableDailyWindow,
  };
}

export function reconcileSchoolRegistrationRecordWithConfig(
  rec: SupplementalSchoolRecord,
  activeConfig: Record<string, any>,
): SupplementalSchoolRecord | null {
  if (!rec || !rec.schoolName) return null;

  const schoolNameClean = cleanStr(rec.schoolName, 160);
  const schoolKey = schoolNameClean.toLowerCase();
  const hostSchool = cleanStr(
    activeConfig.authorSchool || activeConfig.schoolName || "",
    160,
  );

  const activeDailySessions: any[] = Array.isArray(activeConfig.dailySessions)
    ? activeConfig.dailySessions
    : [];
  const activeSessionsById = new Map<string, any>();
  for (const sess of activeDailySessions) {
    if (sess && sess.id) {
      activeSessionsById.set(String(sess.id), sess);
    }
  }

  const matchingActiveSessions = activeDailySessions.filter((sess) => {
    if (Array.isArray(sess.targetClasses)) {
      if (
        sess.targetClasses.some(
          (tc: string) =>
            resolveSchoolAndClassFromTag(tc, "").schoolName.toLowerCase() ===
            schoolKey,
        )
      ) {
        return true;
      }
    }
    const sessNameLower = cleanStr(sess.name || "", 180).toLowerCase();
    if (
      sessNameLower &&
      (sessNameLower === schoolKey ||
        sessNameLower.startsWith(`${schoolKey} - `))
    ) {
      return true;
    }
    return false;
  });

  const reconciledLinks = (
    Array.isArray(rec.existingSessionLinks) ? rec.existingSessionLinks : []
  )
    .map((link) => {
      const activeSess = activeSessionsById.get(String(link?.sessionId || ""));
      if (!activeSess) return null;
      const activeTargets = Array.isArray(activeSess.targetClasses)
        ? activeSess.targetClasses
        : [];
      const filteredClasses = (
        Array.isArray(link.targetClasses) ? link.targetClasses : []
      ).filter((tc) =>
        activeTargets.some((at: string) =>
          isSchoolClassTagEquivalent(tc, at, hostSchool),
        ),
      );
      if (filteredClasses.length === 0) return null;
      return {
        sessionId: link.sessionId,
        targetClasses: filteredClasses,
      };
    })
    .filter(
      (x): x is { sessionId: string; targetClasses: string[] } => x !== null,
    );

  const hasAuthoritativeTargets = Array.isArray(activeConfig.targetClasses);
  const hasAuthoritativeStudents = Array.isArray(
    activeConfig.registeredStudents,
  );

  let reconciledClasses = Array.isArray(rec.classes) ? [...rec.classes] : [];
  let reconciledTargetClasses = Array.isArray(rec.targetClasses)
    ? [...rec.targetClasses]
    : [];
  let reconciledStudents = Array.isArray(rec.students) ? [...rec.students] : [];

  if (hasAuthoritativeTargets) {
    const activeTargetClasses = activeConfig.targetClasses as string[];
    const activeStudents = hasAuthoritativeStudents
      ? (activeConfig.registeredStudents as any[])
      : [];

    const isClassActiveForSchool = (rawClassOrTag: string): boolean => {
      const candidateTag = rawClassOrTag.includes("-") || rawClassOrTag.includes("::")
        ? rawClassOrTag
        : `${schoolNameClean} - ${rawClassOrTag}`;
      const inTargets = activeTargetClasses.some((at) =>
        isSchoolClassTagEquivalent(candidateTag, at, hostSchool),
      );
      if (inTargets) return true;

      if (hasAuthoritativeStudents) {
        return activeStudents.some((st) => {
          const stSchool = cleanStr(st?.schoolName || st?.school_name || "", 160);
          const stClass = cleanStr(st?.className || st?.class_name || "", 80);
          if (!stClass) return false;
          const stTag = stSchool ? `${stSchool} - ${stClass}` : stClass;
          return isSchoolClassTagEquivalent(candidateTag, stTag, hostSchool);
        });
      }
      return false;
    };

    reconciledClasses = reconciledClasses.filter((c) => isClassActiveForSchool(c));
    reconciledTargetClasses = reconciledTargetClasses.filter((tc) =>
      isClassActiveForSchool(tc),
    );

    if (hasAuthoritativeStudents) {
      const activeStudentKeySet = new Set<string>(
        activeStudents.map((st) =>
          studentDedupeKey(
            st?.schoolName || st?.school_name || hostSchool || "",
            st?.className || st?.class_name || "",
            st?.fullName || st?.student_name || "",
            st?.absentNumber ?? st?.absent_number ?? "",
          ),
        ),
      );
      reconciledStudents = reconciledStudents.filter((st) => {
        const sSchool = st?.schoolName || st?.school_name || schoolNameClean;
        const sClass = st?.className || st?.class_name || "";
        const sName = st?.fullName || st?.student_name || "";
        const sAbsent = st?.absentNumber ?? st?.absent_number ?? "";
        const fullKey = studentDedupeKey(sSchool, sClass, sName, sAbsent);
        if (activeStudentKeySet.has(fullKey)) return true;
        if (!sSchool || sSchool.toLowerCase() === hostSchool.toLowerCase()) {
          const hostKey = studentDedupeKey(hostSchool || "", sClass, sName, sAbsent);
          const blankKey = studentDedupeKey("", sClass, sName, sAbsent);
          if (activeStudentKeySet.has(hostKey) || activeStudentKeySet.has(blankKey)) {
            return true;
          }
        }
        return false;
      });
    } else {
      reconciledStudents = reconciledStudents.filter((st) => {
        const sSchool = st?.schoolName || st?.school_name || schoolNameClean;
        const sClass = st?.className || st?.class_name || "";
        if (!sClass) return false;
        return isClassActiveForSchool(`${sSchool} - ${sClass}`);
      });
    }

    if (
      reconciledClasses.length === 0 &&
      reconciledTargetClasses.length === 0 &&
      reconciledStudents.length === 0 &&
      matchingActiveSessions.length === 0 &&
      reconciledLinks.length === 0
    ) {
      return null;
    }
  }

  return {
    ...rec,
    classes: reconciledClasses,
    targetClasses: reconciledTargetClasses,
    students: reconciledStudents,
    sessions: matchingActiveSessions,
    existingSessionLinks: reconciledLinks,
  };
}

