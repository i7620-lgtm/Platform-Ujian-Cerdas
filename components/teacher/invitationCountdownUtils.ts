import type { ExamConfig } from "../../types";
import { calculateStudentAccess } from "../../utils/scheduleUtils";
import { formatForDateInput, toAbsoluteUtcTimestamp } from "../../utils/timezoneUtils";

export interface CountdownParts {
  d: number;
  h: number;
  m: number;
  s: number;
}

export interface InvitationCountdownState {
  isStarted: boolean;
  timeLeft: CountdownParts | null;
}

export const computeInvitationCountdown = (
  config?: ExamConfig | null,
  nowMs: number = Date.now(),
): InvitationCountdownState => {
  if (!config) {
    return { isStarted: false, timeLeft: null };
  }

  const mode = config.examMode || "UJIAN";
  if (mode === "PR") {
    return { isStarted: true, timeLeft: null };
  }

  let targetDate: number;

  if (config.enableDailyWindow) {
    const access = calculateStudentAccess(config, undefined, new Date(nowMs));
    if (access.canAccess) {
      return { isStarted: true, timeLeft: null };
    }
    if (access.nextSessionDate) {
      targetDate = access.nextSessionDate.getTime();
    } else {
      targetDate = nowMs + 3600000;
    }
  } else {
    const examTz = config.timezone || "WIB";
    const dateStr = formatForDateInput(config.startDate || config.date, examTz);
    const startTimeStr = config.startTime || "00:00";
    targetDate = toAbsoluteUtcTimestamp(
      dateStr,
      startTimeStr,
      examTz,
      false,
    );
  }

  const diff = targetDate - nowMs;
  if (diff <= 0) {
    return { isStarted: true, timeLeft: null };
  }

  return {
    isStarted: false,
    timeLeft: {
      d: Math.floor(diff / (1000 * 60 * 60 * 24)),
      h: Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
      m: Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60)),
      s: Math.floor((diff % (1000 * 60)) / 1000),
    },
  };
};
