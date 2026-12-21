import type { ResultStatus, Student } from "../types";

export const normalizeTextToken = (raw?: string | number | null): string => {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
};

export const normalizeAbsentNumber = (raw?: string | number | null): string => {
  if (raw === null || raw === undefined) return "";
  const cleaned = String(raw).trim().replace(/\s+/g, "");
  if (!cleaned) return "";
  if (/^\d+$/.test(cleaned)) {
    const stripped = cleaned.replace(/^0+/, "");
    return stripped === "" ? "0" : stripped;
  }
  return cleaned.toLowerCase();
};

const GRADE_PREFIX_PATTERN =
  /^(?:(?:[1-9]|1[0-2])[a-z]?|xii|xi|x|ix|viii|vii|vi|iv|v|iii|ii|i|kelas\s*(?:[1-9]|1[0-2]|xii|xi|x|ix|viii|vii|vi|iv|v|iii|ii|i|\S+))$/i;

export const stripClassCapacity = (
  rawClass?: string | null,
): { schoolName: string; className: string; limit: number | null } => {
  const input = String(rawClass || "").trim();
  if (!input) return { schoolName: "", className: "", limit: null };

  let working = input;
  let schoolName = "";

  if (working.includes("::")) {
    const parts = working.split("::");
    schoolName = parts[0].trim();
    working = parts.slice(1).join("::").trim();
  }

  const limitMatch = working.match(/^(.+?)(?:\((\d+)\)|:(\d+))?$/);
  const fullString = (limitMatch ? limitMatch[1] : working).trim();
  const rawLimit = limitMatch ? limitMatch[2] || limitMatch[3] : undefined;
  const limit = rawLimit ? parseInt(rawLimit, 10) : null;

  let className = fullString;
  const spacedDashIdx = fullString.indexOf(" - ");
  if (!schoolName && spacedDashIdx !== -1) {
    const beforeFirst = fullString.substring(0, spacedDashIdx).trim();
    const afterFirst = fullString.substring(spacedDashIdx + 3).trim();
    if (beforeFirst && afterFirst && !GRADE_PREFIX_PATTERN.test(beforeFirst)) {
      const lastSpacedDashIdx = fullString.lastIndexOf(" - ");
      if (lastSpacedDashIdx !== spacedDashIdx) {
        const beforeLast = fullString.substring(0, lastSpacedDashIdx).trim();
        const afterLast = fullString.substring(lastSpacedDashIdx + 3).trim();
        const endsWithGrade =
          /(?:^|\s)(?:kelas|kls|[1-9]|1[0-2]|xii|xi|x|ix|viii|vii|vi|iv|v|iii|ii|i)$/i.test(
            beforeLast,
          );
        if (!endsWithGrade && afterLast) {
          schoolName = beforeLast;
          className = afterLast;
        } else {
          schoolName = beforeFirst;
          className = afterFirst;
        }
      } else {
        schoolName = beforeFirst;
        className = afterFirst;
      }
    }
  } else {
    const dashIndex = fullString.lastIndexOf("-");
    if (!schoolName && dashIndex !== -1 && !fullString.startsWith("-")) {
      const before = fullString.substring(0, dashIndex).trim();
      const after = fullString.substring(dashIndex + 1).trim();
      const looksLikeSchool =
        !GRADE_PREFIX_PATTERN.test(before) &&
        (before.includes(" ") ||
          before.length > 5 ||
          /^(sd|sdn|sdi|sdit|sdk|smp|smpn|smpit|sma|sman|smait|smk|smkn|mi|min|mts|mtsn|ma|man)\d*\b/i.test(
            before,
          ));
      if (before && after && looksLikeSchool) {
        schoolName = before;
        className = after;
      }
    }
  }

  return { schoolName, className, limit };
};

export const normalizeClassToken = (rawClass?: string | null): string => {
  if (!rawClass) return "";
  const { className } = stripClassCapacity(rawClass);
  return normalizeTextToken(className || rawClass)
    .replace(/^kelas\s+/i, "")
    .replace(/[^a-z0-9]/g, "");
};

export const buildCanonicalStudentId = (
  examCode: string,
  schoolName: string,
  className: string,
  absentNumber: string,
): string => {
  const cleanCode = String(examCode || "").trim().toUpperCase();
  const parsed = stripClassCapacity(className);
  const cleanClass = (parsed.className || className || "").trim();
  const cleanSchool = (schoolName || parsed.schoolName || "").trim();
  const cleanAbsent = String(absentNumber || "").trim();

  return `${cleanCode}_${cleanSchool}_${cleanClass}_${cleanAbsent}`.replace(/\s+/g, "_");
};

export interface StudentIdentityCandidate {
  studentId?: string;
  fullName?: string;
  class?: string;
  absentNumber?: string | number;
  schoolName?: string;
}

export const isSameStudentIdentity = (
  a?: StudentIdentityCandidate | null,
  b?: StudentIdentityCandidate | null,
): boolean => {
  if (!a || !b) return false;

  const aName = normalizeTextToken(a.fullName);
  const bName = normalizeTextToken(b.fullName);
  const aClass = normalizeClassToken(a.class);
  const bClass = normalizeClassToken(b.class);
  const aAbsent = normalizeAbsentNumber(a.absentNumber);
  const bAbsent = normalizeAbsentNumber(b.absentNumber);
  const aSchool = normalizeTextToken(a.schoolName);
  const bSchool = normalizeTextToken(b.schoolName);

  // Exact canonical studentId match (verify no conflicting fullName if both present)
  if (a.studentId && b.studentId && a.studentId === b.studentId) {
    if (!aName || !bName || aName === bName) {
      return true;
    }
  }

  // Tolerant 4-field identity check
  if (!aName || !bName || aName !== bName) return false;
  if (!aClass || !bClass || aClass !== bClass) return false;
  if (!aAbsent || !bAbsent || aAbsent !== bAbsent) return false;

  if (aSchool && bSchool && aSchool !== bSchool) return false;

  return true;
};

export const buildStudentInputSignature = (
  examCode: string,
  schoolName: string,
  fullName: string,
  studentClass: string,
  absentNumber: string,
): string => {
  return [
    String(examCode || "").trim().toUpperCase(),
    normalizeTextToken(schoolName),
    normalizeTextToken(fullName),
    normalizeClassToken(studentClass),
    normalizeAbsentNumber(absentNumber),
  ].join("|");
};

export interface LocalCompletedEntry {
  student: Student;
  status: ResultStatus;
  resultId?: number;
  score?: number;
  correctAnswers?: number;
  totalQuestions?: number;
  completionTime?: number;
  answers?: Record<string, string>;
  isSynced?: boolean;
  timestamp: number;
  updatedAt: number;
}

const COMPLETED_STUDENTS_PREFIX = "completed_students_";
const MAX_LOCAL_COMPLETED_PER_EXAM = 50;

export const getLocalCompletedStudents = (examCode: string): LocalCompletedEntry[] => {
  const cleanCode = String(examCode || "").trim().toUpperCase();
  if (!cleanCode || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(`${COMPLETED_STUDENTS_PREFIX}${cleanCode}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalCompletedEntry[]) : [];
  } catch {
    return [];
  }
};

export const saveLocalCompletedStudent = (
  examCode: string,
  student: Student,
  status: ResultStatus,
  extras?: {
    resultId?: number;
    score?: number;
    correctAnswers?: number;
    totalQuestions?: number;
    completionTime?: number;
    answers?: Record<string, string>;
    isSynced?: boolean;
    timestamp?: number;
  },
): void => {
  const cleanCode = String(examCode || "").trim().toUpperCase();
  if (!cleanCode || !student?.studentId || typeof window === "undefined") return;
  if (student.class === "PREVIEW") return;

  try {
    const existing = getLocalCompletedStudents(cleanCode);
    const filtered = existing.filter(
      (entry) =>
        entry?.student?.studentId !== student.studentId &&
        !isSameStudentIdentity(entry?.student, student),
    );

    const newEntry: LocalCompletedEntry = {
      student: {
        ...student,
        resultId: extras?.resultId ?? student.resultId,
      },
      status,
      resultId: extras?.resultId ?? student.resultId,
      score: extras?.score,
      correctAnswers: extras?.correctAnswers,
      totalQuestions: extras?.totalQuestions,
      completionTime: extras?.completionTime,
      answers: extras?.answers,
      isSynced: extras?.isSynced,
      timestamp: extras?.timestamp ?? Date.now(),
      updatedAt: Date.now(),
    };

    const next = [newEntry, ...filtered].slice(0, MAX_LOCAL_COMPLETED_PER_EXAM);
    window.localStorage.setItem(
      `${COMPLETED_STUDENTS_PREFIX}${cleanCode}`,
      JSON.stringify(next),
    );
  } catch {
    // Ignore storage quota or private-browsing exceptions
  }
};

export const findLocalCompletedStudent = (
  examCode: string,
  candidate: StudentIdentityCandidate,
): LocalCompletedEntry | null => {
  const entries = getLocalCompletedStudents(examCode);
  if (entries.length === 0) return null;
  return entries.find((entry) => isSameStudentIdentity(entry.student, candidate)) || null;
};

export const filterOutLocalCompletedEntries = (
  entries: ReadonlyArray<LocalCompletedEntry>,
  candidate: string | StudentIdentityCandidate,
  onlyStatuses?: ReadonlyArray<ResultStatus>,
): { next: LocalCompletedEntry[]; removed: boolean } => {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { next: [], removed: false };
  }
  const candObj: StudentIdentityCandidate =
    typeof candidate === "string" ? { studentId: candidate } : candidate;
  const statusSet = onlyStatuses && onlyStatuses.length > 0 ? new Set(onlyStatuses) : null;

  let removed = false;
  const next = entries.filter((entry) => {
    const matches =
      (candObj.studentId && entry?.student?.studentId === candObj.studentId) ||
      isSameStudentIdentity(entry?.student, candObj);
    if (!matches) return true;
    if (statusSet && !statusSet.has(entry.status)) return true;
    removed = true;
    return false;
  });

  return { next, removed };
};

export const removeLocalCompletedStudent = (
  examCode: string,
  candidate: string | StudentIdentityCandidate,
  options?: { onlyStatuses?: ResultStatus[] },
): boolean => {
  const cleanCode = String(examCode || "").trim().toUpperCase();
  if (!cleanCode || typeof window === "undefined") return false;
  try {
    const existing = getLocalCompletedStudents(cleanCode);
    if (existing.length === 0) return false;
    const { next, removed } = filterOutLocalCompletedEntries(
      existing,
      candidate,
      options?.onlyStatuses,
    );
    if (!removed) return false;
    if (next.length === 0) {
      window.localStorage.removeItem(`${COMPLETED_STUDENTS_PREFIX}${cleanCode}`);
    } else {
      window.localStorage.setItem(
        `${COMPLETED_STUDENTS_PREFIX}${cleanCode}`,
        JSON.stringify(next),
      );
    }
    return true;
  } catch {
    return false;
  }
};

const ROMAN_GRADE_MAP: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
  xi: 11,
  xii: 12,
};

export const extractCleanClassLabel = (
  rawClass?: string | null,
  knownSchoolName?: string | null,
): string => {
  const input = String(rawClass || "").trim();
  if (!input) return "";

  let working = input;
  if (working.includes("::")) {
    const parts = working.split("::");
    working = parts.slice(1).join("::").trim();
  }

  working = working.replace(/\(\s*\d+\s*\)\s*$/, "").trim();

  const dashIdx = working.indexOf("-");
  if (dashIdx !== -1) {
    const before = working.slice(0, dashIdx).trim();
    const after = working.slice(dashIdx + 1).trim();
    const normKnown = normalizeTextToken(knownSchoolName);
    const normBefore = normalizeTextToken(before);
    const matchesKnownSchool = Boolean(normKnown && normBefore && normBefore === normKnown);
    const looksLikeSchoolPrefix =
      !GRADE_PREFIX_PATTERN.test(before) &&
      (before.includes(" ") ||
        before.length > 5 ||
        /^(sd|smp|sma|smk|mi|mts|ma|sdn|smpn|sman|smkn|min|mtsn|man)\d*\b/i.test(before));

    if (after && (matchesKnownSchool || looksLikeSchoolPrefix)) {
      working = after;
    }
  }

  return working.replace(/\s+/g, " ").trim();
};

type ClassSortToken = { kind: "num"; value: number } | { kind: "str"; value: string };

const tokenizeClassSortKey = (cleanLabel: string): ClassSortToken[] => {
  const normalized = cleanLabel
    .toLowerCase()
    .replace(/^(?:kelas|kls)\s+/i, "")
    .trim();
  if (!normalized) return [];

  const rawParts = normalized.split(/[\s._/-]+/).filter(Boolean);
  const tokens: ClassSortToken[] = [];

  rawParts.forEach((part, idx) => {
    // Split letter/digit boundaries e.g. "9a" -> ["9", "a"], "ipa1" -> ["ipa", "1"]
    const subParts = part.match(/\d+|[a-z]+/g) || [part];
    subParts.forEach((sub, subIdx) => {
      if (/^\d+$/.test(sub)) {
        tokens.push({ kind: "num", value: parseInt(sub, 10) });
        return;
      }
      // Handle leading Roman grade numeral (standalone first token like "IX A", or multi-char Roman+letter like "IXA", "VIIB")
      if (idx === 0 && subIdx === 0) {
        if (sub in ROMAN_GRADE_MAP) {
          tokens.push({ kind: "num", value: ROMAN_GRADE_MAP[sub] });
          return;
        }
        const attachedRoman = sub.match(/^(xii|xi|viii|vii|ix|iv|iii|ii)([a-z]+)$/);
        if (attachedRoman && attachedRoman[1] in ROMAN_GRADE_MAP) {
          tokens.push({ kind: "num", value: ROMAN_GRADE_MAP[attachedRoman[1]] });
          tokens.push({ kind: "str", value: attachedRoman[2] });
          return;
        }
      }
      tokens.push({ kind: "str", value: sub });
    });
  });

  return tokens;
};

export const compareClassNames = (
  aRaw?: string | null,
  bRaw?: string | null,
  aSchool?: string | null,
  bSchool?: string | null,
): number => {
  const aClean = extractCleanClassLabel(aRaw, aSchool);
  const bClean = extractCleanClassLabel(bRaw, bSchool);
  const aEmpty = !aClean || aClean === "-" || aClean.toLowerCase() === "lainnya";
  const bEmpty = !bClean || bClean === "-" || bClean.toLowerCase() === "lainnya";
  if (aEmpty && bEmpty) return 0;
  if (aEmpty) return 1;
  if (bEmpty) return -1;

  const aTokens = tokenizeClassSortKey(aClean);
  const bTokens = tokenizeClassSortKey(bClean);
  const len = Math.min(aTokens.length, bTokens.length);

  for (let i = 0; i < len; i++) {
    const ta = aTokens[i];
    const tb = bTokens[i];
    if (ta.kind === "num" && tb.kind === "num") {
      if (ta.value !== tb.value) return ta.value - tb.value;
    } else if (ta.kind === "num") {
      return -1;
    } else if (tb.kind === "num") {
      return 1;
    } else {
      const cmp = ta.value.localeCompare(tb.value, undefined, { sensitivity: "base" });
      if (cmp !== 0) return cmp;
    }
  }

  if (aTokens.length !== bTokens.length) {
    return aTokens.length - bTokens.length;
  }

  return 0;
};

export interface ResolvedAbsentInfo {
  display: string;
  sortOrder: number;
  rawText: string;
  isTruncated: boolean;
}

export const resolveAbsentInfo = (
  rawAbsent?: string | number | null,
  digitCount = 2,
): ResolvedAbsentInfo => {
  const safeDigits = Math.max(2, Math.min(6, Math.floor(digitCount || 2)));
  const raw = String(rawAbsent ?? "").trim();

  if (!raw || raw === "-") {
    return {
      display: "-",
      sortOrder: Number.MAX_SAFE_INTEGER,
      rawText: "",
      isTruncated: false,
    };
  }

  const digitMatch = raw.match(/\d+/);
  if (!digitMatch) {
    return {
      display: raw.length > 4 ? raw.slice(0, 4) : raw,
      sortOrder: Number.MAX_SAFE_INTEGER - 2,
      rawText: raw.toLowerCase(),
      isTruncated: raw.length > 4,
    };
  }

  const digits = digitMatch[0];
  if (/^0+$/.test(digits)) {
    return {
      display: "0".repeat(safeDigits),
      sortOrder: Number.MAX_SAFE_INTEGER - 1,
      rawText: raw,
      isTruncated: digits.length > safeDigits || digits !== raw,
    };
  }

  const significantDigits = digits.replace(/^0+/, "");
  const numVal = parseInt(significantDigits, 10);
  const display = significantDigits.padStart(safeDigits, "0");

  return {
    display,
    sortOrder: Number.isFinite(numVal) ? numVal : Number.MAX_SAFE_INTEGER - 1,
    rawText: raw,
    isTruncated: digits !== raw,
  };
};

export const compareAbsentByDigits = (
  aRaw?: string | number | null,
  bRaw?: string | number | null,
  aDigits = 2,
  bDigits = 2,
): number => {
  const aInfo = resolveAbsentInfo(aRaw, aDigits);
  const bInfo = resolveAbsentInfo(bRaw, bDigits);

  if (aInfo.sortOrder !== bInfo.sortOrder) {
    return aInfo.sortOrder - bInfo.sortOrder;
  }

  return aInfo.rawText.localeCompare(bInfo.rawText, undefined, {
    numeric: true,
    sensitivity: "base",
  });
};

export const createAbsentDigitResolver = (
  items: ReadonlyArray<{
    student: { class?: string; schoolName?: string; absentNumber?: string | number };
  }>,
  targetClasses?: ReadonlyArray<unknown>,
): ((studentClass?: string, studentSchool?: string) => number) => {
  const classCountMap = new Map<string, number>();
  const classUsesThreeDigitSeat = new Set<string>();
  const classConfiguredLimitMap = new Map<string, number>();
  let configuredTotalCapacity = 0;

  if (Array.isArray(targetClasses)) {
    for (const tc of targetClasses) {
      const parsed = stripClassCapacity(String(tc || ""));
      if (parsed.limit && parsed.limit > 0) {
        configuredTotalCapacity += parsed.limit;
        const tok = normalizeClassToken(parsed.className);
        if (tok) {
          classConfiguredLimitMap.set(
            tok,
            Math.max(classConfiguredLimitMap.get(tok) || 0, parsed.limit),
          );
        }
      }
    }
  }

  for (const item of items) {
    const cleanCls = extractCleanClassLabel(item.student.class, item.student.schoolName);
    const tok = normalizeClassToken(cleanCls) || "__all__";
    classCountMap.set(tok, (classCountMap.get(tok) || 0) + 1);
  }

  const maxTotal = Math.max(items.length, configuredTotalCapacity, 1);
  const totalDigits = Math.max(2, String(maxTotal).length);

  if (totalDigits <= 2) {
    return () => 2;
  }

  for (const item of items) {
    const raw = String(item.student.absentNumber ?? "").trim();
    if (/^\d{3,}$/.test(raw)) {
      const val = parseInt(raw, 10);
      if (val >= 100 && val <= maxTotal) {
        const cleanCls = extractCleanClassLabel(item.student.class, item.student.schoolName);
        const tok = normalizeClassToken(cleanCls) || "__all__";
        classUsesThreeDigitSeat.add(tok);
      }
    }
  }

  return (studentClass?: string, studentSchool?: string) => {
    const cleanCls = extractCleanClassLabel(studentClass, studentSchool);
    const tok = normalizeClassToken(cleanCls) || "__all__";
    if (classUsesThreeDigitSeat.has(tok)) return totalDigits;
    const classMax = Math.max(
      classCountMap.get(tok) || 0,
      classConfiguredLimitMap.get(tok) || 0,
    );
    if (classMax > 0) {
      return Math.max(2, String(classMax).length);
    }
    return totalDigits;
  };
};

export interface RegisteredStudentRecord {
  id?: string | number;
  exam_code?: string;
  school_name?: string;
  schoolName?: string;
  class_name?: string;
  className?: string;
  student_name?: string;
  fullName?: string;
  absent_number?: string | number | null;
  absentNumber?: string | number | null;
  is_active?: boolean;
}

export interface AbsentSelectOption {
  value: string;
  label: string;
  studentName: string;
}

export const dedupeRegisteredStudentRecords = <T extends RegisteredStudentRecord>(
  records: ReadonlyArray<T>,
): T[] => {
  const seen = new Set<string>();
  const result: T[] = [];

  for (const row of records || []) {
    if (!row || typeof row !== "object") continue;
    const sName = String(row.student_name || row.fullName || "").trim();
    const cName = String(row.class_name || row.className || "").trim();
    const sSchool = String(row.school_name || row.schoolName || "").trim();
    const rawAbsent = row.absent_number ?? row.absentNumber ?? "";
    const aStr = rawAbsent != null ? String(rawAbsent).trim() : "";

    const key = [
      normalizeTextToken(sSchool),
      normalizeClassToken(cName),
      normalizeTextToken(sName),
      normalizeAbsentNumber(aStr),
    ].join("|");

    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      ...row,
      school_name: sSchool,
      class_name: cName,
      student_name: sName,
      absent_number: aStr,
    });
  }

  return result;
};

export const buildAbsentSelectOptions = (
  filteredStudents: ReadonlyArray<RegisteredStudentRecord>,
  absentLimit?: number | null,
): AbsentSelectOption[] => {
  if (filteredStudents && filteredStudents.length > 0) {
    const sorted = [...filteredStudents].sort((a, b) => {
      const aVal = String(a.absent_number ?? a.absentNumber ?? "").trim();
      const bVal = String(b.absent_number ?? b.absentNumber ?? "").trim();
      const aIsDigits = /^\d+$/.test(aVal);
      const bIsDigits = /^\d+$/.test(bVal);
      if (aIsDigits && bIsDigits) {
        const numA = parseInt(aVal, 10);
        const numB = parseInt(bVal, 10);
        if (numA !== numB) return numA - numB;
      } else if (aIsDigits !== bIsDigits) {
        return aIsDigits ? -1 : 1;
      }
      return aVal.localeCompare(bVal, undefined, { numeric: true, sensitivity: "base" });
    });

    const seenValues = new Set<string>();
    const options: AbsentSelectOption[] = [];

    for (const s of sorted) {
      const raw = s.absent_number ?? s.absentNumber;
      if (raw == null) continue;
      const val = String(raw).trim();
      const dedupeKey = normalizeAbsentNumber(val) || val.toLowerCase();
      if (!val || seenValues.has(dedupeKey)) continue;
      seenValues.add(dedupeKey);
      options.push({
        value: val,
        label: val,
        studentName: String(s.student_name || s.fullName || "").trim(),
      });
    }

    return options;
  }

  if (absentLimit && absentLimit > 0) {
    return Array.from({ length: absentLimit }, (_, i) => ({
      value: String(i + 1),
      label: String(i + 1),
      studentName: "",
    }));
  }

  return [];
};


