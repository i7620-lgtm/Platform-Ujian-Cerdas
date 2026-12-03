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

/**
 * Extracts and aggregates participating schools, their sessions, registered students,
 * and target classes from an Exam object.
 */
export const getParticipatingSchoolsWithSessions = (
  exam?: Exam | null,
  fallbackSchoolName?: string
): SchoolSessionInfo[] => {
  if (!exam) return [];

  const hostSchool = (
    exam.authorSchool ||
    exam.config?.schoolName ||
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

  const result = Array.from(schoolsMap.values());
  // Sort: Host school first, then alphabetical
  result.sort((a, b) => {
    if (a.isHost) return -1;
    if (b.isHost) return 1;
    return a.schoolName.localeCompare(b.schoolName);
  });

  return result;
};
