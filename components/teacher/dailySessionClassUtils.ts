import { parseClassTargetTag } from "../../utils/scheduleUtils";

export interface SessionClassOption {
  label: string;
  isSelected: boolean;
  isFromGlobalConfig: boolean;
}

const stripCapacityAndSpaces = (raw: string): string =>
  String(raw || "")
    .replace(/(?:\s*\(\s*\d+\s*\)|:\s*\d+)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();

const normalizeSchoolPart = (school?: string | null): string =>
  String(school || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const normalizeClassPart = (className?: string | null): string =>
  String(className || "")
    .toLowerCase()
    .replace(/^(?:kelas|kls)\s+/i, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();

const extractItemText = (item: unknown): string => {
  if (typeof item === "string") return stripCapacityAndSpaces(item);
  if (typeof item === "number") return String(item);
  if (item && typeof item === "object") {
    const obj = item as Record<string, unknown>;
    const candidate =
      obj.className ??
      obj.class_name ??
      obj.name ??
      obj.label ??
      obj.value ??
      obj.tag;
    if (typeof candidate === "string" || typeof candidate === "number") {
      const schoolCandidate = obj.schoolName ?? obj.school_name;
      const cleanCls = stripCapacityAndSpaces(String(candidate));
      if (
        typeof schoolCandidate === "string" &&
        schoolCandidate.trim() &&
        cleanCls &&
        !cleanCls.includes("-") &&
        !cleanCls.includes("::")
      ) {
        return `${schoolCandidate.trim()} - ${cleanCls}`;
      }
      return cleanCls;
    }
  }
  return "";
};

/**
 * Normalizes `targetClasses` from ExamConfig or DailyExamSession defensively
 * (handles arrays, stringified JSON arrays, comma/semicolon lists, and objects).
 */
export const normalizeSessionTargetClassList = (raw: unknown): string[] => {
  if (!raw) return [];

  let items: unknown[] = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        items = Array.isArray(parsed) ? parsed : [trimmed];
      } catch {
        items = [trimmed];
      }
    } else if (trimmed.includes(",") || trimmed.includes(";")) {
      items = trimmed.split(/[,;]+/);
    } else {
      items = [trimmed];
    }
  } else {
    return [];
  }

  const result: string[] = [];
  for (const item of items) {
    const text = extractItemText(item);
    if (text) {
      result.push(text);
    }
  }
  return result;
};

/**
 * Returns a canonical deduplication key for a target class tag.
 */
export const getCanonicalClassTargetKey = (rawTag: string): string => {
  const clean = stripCapacityAndSpaces(rawTag);
  if (!clean) return "";
  const parsed = parseClassTargetTag(clean);
  const schoolNorm = normalizeSchoolPart(parsed.schoolName);
  const classNorm = normalizeClassPart(parsed.className || clean);
  if (!classNorm) return clean.toLowerCase();
  return `${schoolNorm}::${classNorm}`;
};

/**
 * Checks if two class target tags represent the same class (and school when present).
 * Safely bridges `"School - Class"`, `"School-Class"`, `"School::Class"`,
 * capacity suffixes `(30)`/`:30`, whitespace, casing, and `"Kelas "` prefixes,
 * while preventing cross-school collisions (e.g. `SDN 1 - 6A` vs `SDN 2 - 6A`).
 */
export const isSessionTargetTagEquivalent = (
  tagA: string,
  tagB: string,
  hostSchool?: string,
): boolean => {
  const cleanA = stripCapacityAndSpaces(tagA);
  const cleanB = stripCapacityAndSpaces(tagB);
  if (!cleanA || !cleanB) return false;

  if (cleanA.toLowerCase() === cleanB.toLowerCase()) {
    return true;
  }

  const parsedA = parseClassTargetTag(cleanA);
  const parsedB = parseClassTargetTag(cleanB);

  const classA = normalizeClassPart(parsedA.className || cleanA);
  const classB = normalizeClassPart(parsedB.className || cleanB);
  if (!classA || !classB || classA !== classB) {
    return false;
  }

  const schoolA = normalizeSchoolPart(parsedA.schoolName);
  const schoolB = normalizeSchoolPart(parsedB.schoolName);

  if (schoolA && schoolB) {
    return schoolA === schoolB;
  }

  if (!schoolA && !schoolB) {
    return true;
  }

  const hostNorm = normalizeSchoolPart(hostSchool);
  if (hostNorm) {
    return (schoolA || schoolB) === hostNorm;
  }

  return false;
};

/**
 * Builds deduplicated global target class chip labels from `config.targetClasses`.
 */
export const buildAvailableTargetClassLabels = (
  rawConfigTargetClasses: unknown,
  hostSchool?: string,
): string[] => {
  const normalized = normalizeSessionTargetClassList(rawConfigTargetClasses);
  const unique: string[] = [];

  for (const label of normalized) {
    const alreadyExists = unique.some((existing) =>
      isSessionTargetTagEquivalent(existing, label, hostSchool),
    );
    if (!alreadyExists) {
      unique.push(label);
    }
  }

  return unique;
};

/**
 * Merges global `availableTargetClasses` with any class present in `session.targetClasses`
 * so configured classes on a session are always visible & selected even when formats differ
 * or when `config.targetClasses` no longer lists an entry saved on the session.
 */
export const buildSessionClassOptions = (
  availableTargetClasses: ReadonlyArray<string>,
  rawSessionTargetClasses: unknown,
  hostSchool?: string,
): SessionClassOption[] => {
  const sessionTargets = normalizeSessionTargetClassList(rawSessionTargetClasses);
  const options: SessionClassOption[] = availableTargetClasses.map((label) => ({
    label,
    isSelected: sessionTargets.some((sessTag) =>
      isSessionTargetTagEquivalent(label, sessTag, hostSchool),
    ),
    isFromGlobalConfig: true,
  }));

  for (const sessTag of sessionTargets) {
    const matchedInGlobal = options.some((opt) =>
      isSessionTargetTagEquivalent(opt.label, sessTag, hostSchool),
    );
    const alreadyAddedExtra = options.some(
      (opt) =>
        !opt.isFromGlobalConfig &&
        isSessionTargetTagEquivalent(opt.label, sessTag, hostSchool),
    );
    if (!matchedInGlobal && !alreadyAddedExtra) {
      options.push({
        label: sessTag,
        isSelected: true,
        isFromGlobalConfig: false,
      });
    }
  }

  return options;
};

/**
 * Toggles a class chip on a session, removing all equivalent tag variants when unchecking
 * and appending cleanly when checking.
 */
export const toggleSessionTargetClass = (
  rawSessionTargetClasses: unknown,
  clickedClassLabel: string,
  hostSchool?: string,
): { targetClasses: string[]; isGeneral: boolean } => {
  const current = normalizeSessionTargetClassList(rawSessionTargetClasses);
  const isCurrentlySelected = current.some((entry) =>
    isSessionTargetTagEquivalent(entry, clickedClassLabel, hostSchool),
  );

  const next = isCurrentlySelected
    ? current.filter(
        (entry) =>
          !isSessionTargetTagEquivalent(entry, clickedClassLabel, hostSchool),
      )
    : [...current, stripCapacityAndSpaces(clickedClassLabel)];

  return {
    targetClasses: next,
    isGeneral: next.length === 0,
  };
};

export interface TargetClassStudentLike {
  schoolName?: string;
  school_name?: string;
  className?: string;
  class_name?: string;
}

export const formatStudentTargetTag = (
  student: TargetClassStudentLike | null | undefined,
): string => {
  if (!student) return "";
  const schoolName = String(student.schoolName ?? student.school_name ?? "").trim();
  const className = stripCapacityAndSpaces(
    String(student.className ?? student.class_name ?? ""),
  );
  if (!className) return "";
  return schoolName ? `${schoolName} - ${className}` : className;
};

export const doesStudentBelongToTargetTag = (
  student: TargetClassStudentLike | null | undefined,
  targetTag: string,
  hostSchool?: string,
  remainingTargetClasses?: ReadonlyArray<string>,
): boolean => {
  if (!student) return false;
  const studentTag = formatStudentTargetTag(student);
  if (!studentTag) return false;

  if (isSessionTargetTagEquivalent(studentTag, targetTag, hostSchool)) {
    return true;
  }

  const parsedTarget = parseClassTargetTag(stripCapacityAndSpaces(targetTag));
  if (!parsedTarget.schoolName) {
    const studentClassNorm = normalizeClassPart(
      String(student.className ?? student.class_name ?? ""),
    );
    const targetClassNorm = normalizeClassPart(parsedTarget.className || targetTag);
    if (studentClassNorm && targetClassNorm && studentClassNorm === targetClassNorm) {
      if (Array.isArray(remainingTargetClasses) && remainingTargetClasses.length > 0) {
        const coveredByRemaining = remainingTargetClasses.some((rem) =>
          isSessionTargetTagEquivalent(studentTag, rem, hostSchool),
        );
        if (coveredByRemaining) {
          return false;
        }
      }
      return true;
    }
  }

  return false;
};

export const unmarkRemovedTargetClasses = (
  rawRemovedTargetClasses: unknown,
  tagsToRestore: ReadonlyArray<string>,
  hostSchool?: string,
): string[] => {
  const current = normalizeSessionTargetClassList(rawRemovedTargetClasses);
  if (current.length === 0 || tagsToRestore.length === 0) return current;
  return current.filter(
    (removed) =>
      !tagsToRestore.some((tag) =>
        isSessionTargetTagEquivalent(removed, tag, hostSchool),
      ),
  );
};

export const removeTargetClassFromExamConfig = <
  TConfig extends {
    targetClasses?: string[];
    removedTargetClasses?: string[];
    registeredStudents?: TargetClassStudentLike[];
    dailySessions?: Array<{
      id?: string;
      targetClasses?: string[];
      isGeneral?: boolean;
      [key: string]: any;
    }>;
    schoolName?: string;
    authorSchool?: string;
    enableDailyWindow?: boolean;
    [key: string]: any;
  },
>(
  config: TConfig,
  tagToRemove: string,
  hostSchool?: string,
): TConfig => {
  const effectiveHostSchool =
    hostSchool || config.authorSchool || config.schoolName;
  const cleanRemovedTag = stripCapacityAndSpaces(tagToRemove);
  const currentTargets = Array.isArray(config.targetClasses)
    ? config.targetClasses
    : [];
  const nextTargets = currentTargets.filter(
    (t) =>
      t !== tagToRemove &&
      !isSessionTargetTagEquivalent(t, tagToRemove, effectiveHostSchool),
  );

  const currentStudents = Array.isArray(config.registeredStudents)
    ? config.registeredStudents
    : [];
  const nextStudents = currentStudents.filter(
    (student) =>
      !doesStudentBelongToTargetTag(
        student,
        tagToRemove,
        effectiveHostSchool,
        nextTargets,
      ),
  );

  const currentSessions = Array.isArray(config.dailySessions)
    ? config.dailySessions
    : [];
  const nextSessions = currentSessions
    .map((session) => {
      const hadSpecificTargets =
        Array.isArray(session.targetClasses) && session.targetClasses.length > 0;
      const filteredSessionTargets = (session.targetClasses || []).filter(
        (t) =>
          t !== tagToRemove &&
          !isSessionTargetTagEquivalent(t, tagToRemove, effectiveHostSchool),
      );

      if (
        hadSpecificTargets &&
        filteredSessionTargets.length === 0 &&
        session.isGeneral === false
      ) {
        return null;
      }

      return {
        ...session,
        targetClasses: filteredSessionTargets,
      };
    })
    .filter((s): s is NonNullable<typeof s> => s !== null);

  const existingRemoved = normalizeSessionTargetClassList(
    config.removedTargetClasses,
  );
  const nextRemoved = [...existingRemoved];
  if (
    cleanRemovedTag &&
    !nextRemoved.some((item) =>
      isSessionTargetTagEquivalent(item, cleanRemovedTag, effectiveHostSchool),
    )
  ) {
    nextRemoved.push(cleanRemovedTag);
  }

  return {
    ...config,
    targetClasses: nextTargets,
    registeredStudents: nextStudents,
    dailySessions: nextSessions,
    removedTargetClasses: nextRemoved,
  };
};

export const buildClonedExamConfig = <TConfig extends Record<string, any>>(
  sourceConfig: TConfig | null | undefined,
  localDate: string,
  localTomorrow: string,
): Record<string, any> => {
  const rawConfig = JSON.parse(JSON.stringify(sourceConfig || {}));
  delete rawConfig.code;
  delete rawConfig.examCode;
  delete rawConfig.version;

  return {
    ...rawConfig,
    date: localDate,
    startDate: localDate,
    endDate: localTomorrow,
    isFinished: false,
    collaborators: [],
    targetClasses: [],
    removedTargetClasses: [],
    registeredStudents: [],
    dailySessions: [],
    enableDailyWindow: false,
  };
};


