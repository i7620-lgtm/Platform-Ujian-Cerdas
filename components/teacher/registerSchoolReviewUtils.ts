import type { DailyExamSession } from "../../types";
import type { ClassSessionAssignment, Student } from "./useInvitationModal";

export interface SessionReviewClassItem {
  className: string;
  studentCount: number;
}

export interface SessionReviewGroup {
  sessionKey: string;
  sessionName: string;
  mode: "existing" | "new";
  dateStr: string;
  formattedDate: string;
  startTime: string;
  endTime: string;
  classes: SessionReviewClassItem[];
  totalStudents: number;
}

export function formatIndonesianDateDisplay(dateStr?: string): string {
  if (!dateStr) return "-";
  const trimmed = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const [y, m, d] = trimmed.split("-").map((v) => parseInt(v, 10));
  const fakeDate = new Date(y, (m || 1) - 1, d || 1);
  return fakeDate.toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function buildRegistrationReviewSummary(params: {
  schoolName: string;
  classes: string[];
  students: Student[];
  assignments: Record<string, ClassSessionAssignment>;
  availableSessions: DailyExamSession[];
  defaultStartDate?: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
}): SessionReviewGroup[] {
  const {
    schoolName,
    classes,
    students,
    assignments,
    availableSessions,
    defaultStartDate = "",
    defaultStartTime = "08:00",
    defaultEndTime = "10:00",
  } = params;

  const groupMap = new Map<string, SessionReviewGroup>();

  for (const c of classes) {
    const studentCount = students.filter((s) => s.className === c).length;
    const assignment = assignments[c] || {
      mode: availableSessions.length > 0 ? "existing" : "new",
      existingSessionId: availableSessions[0]?.id,
      newSessionDate: defaultStartDate,
      newSessionStartTime: defaultStartTime,
      newSessionEndTime: defaultEndTime,
    };

    let sessionKey: string;
    let sessionName: string;
    let mode: "existing" | "new";
    let dateStr: string;
    let formattedDate: string;
    let startTime: string;
    let endTime: string;

    if (assignment.mode === "existing") {
      const matchSess = availableSessions.find(
        (s) => s.id === assignment.existingSessionId,
      );
      sessionKey = matchSess?.id || "existing_default";
      sessionName = matchSess?.name || "Sesi Pelaksanaan Bersama";
      dateStr = matchSess?.date || (matchSess?.dateMode === "ALL_DAYS" ? "" : defaultStartDate) || "";
      formattedDate = dateStr
        ? formatIndonesianDateDisplay(dateStr)
        : matchSess?.dateMode === "ALL_DAYS"
          ? "Semua Hari Pelaksanaan"
          : "-";
      startTime = matchSess?.startTime || defaultStartTime;
      endTime = matchSess?.endTime || defaultEndTime;
      mode = "existing";
    } else {
      dateStr = assignment.newSessionDate || defaultStartDate || "";
      formattedDate = formatIndonesianDateDisplay(dateStr);
      startTime = assignment.newSessionStartTime || defaultStartTime;
      endTime = assignment.newSessionEndTime || defaultEndTime;
      sessionName = `${schoolName} - ${startTime}-${endTime}`;
      sessionKey = `new_${dateStr}_${startTime}_${endTime}`;
      mode = "new";
    }

    if (!groupMap.has(sessionKey)) {
      groupMap.set(sessionKey, {
        sessionKey,
        sessionName,
        mode,
        dateStr,
        formattedDate,
        startTime,
        endTime,
        classes: [],
        totalStudents: 0,
      });
    }

    const currentGroup = groupMap.get(sessionKey)!;
    currentGroup.classes.push({
      className: c,
      studentCount,
    });
    currentGroup.totalStudents += studentCount;
  }

  return Array.from(groupMap.values());
}
