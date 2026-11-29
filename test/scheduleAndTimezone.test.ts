import { describe, expect, it } from "vitest";
import {
  calculateStudentAccess,
  canStudentResumeInOvertime,
  computeStudentExamDeadline,
  findSessionConflicts,
  isClassMatch,
} from "../utils/scheduleUtils";
import {
  convertTimeBetweenTimezones,
  toAbsoluteUtcTimestamp,
} from "../utils/timezoneUtils";
import type { DailyExamSession, ExamConfig } from "../types";

describe("Schedule Access Control & Indonesian Timezones", () => {
  it("converts times and UTC timestamps accurately across WIB, WITA, and WIT", () => {
    expect(convertTimeBetweenTimezones("08:00", "WIB", "WITA")).toBe("09:00");
    expect(convertTimeBetweenTimezones("08:00", "WIB", "WIT")).toBe("10:00");
    expect(convertTimeBetweenTimezones("23:30", "WIB", "WIT")).toBe("01:30");

    const wibMs = toAbsoluteUtcTimestamp("2026-11-26", "08:00", "WIB", false);
    const witaMs = toAbsoluteUtcTimestamp("2026-11-26", "09:00", "WITA", false);
    expect(wibMs).toBe(witaMs);
  });

  it("matches class names flexibly", () => {
    expect(isClassMatch("8A", "Kelas 8-A")).toBe(true);
    expect(isClassMatch("Kelas 9B", "9b")).toBe(true);
    expect(isClassMatch("8A", "8B")).toBe(false);
  });

  it("evaluates NOT_STARTED_GLOBAL, OPEN, FINISHED_GLOBAL, and daily class sessions", () => {
    const config: ExamConfig = {
      subject: "IPA",
      date: "2026-11-26",
      startDate: "2026-11-26",
      endDate: "2026-11-26",
      startTime: "07:00",
      endTime: "15:00",
      timezone: "WIB",
      timeLimit: 60,
      enableDailyWindow: true,
      dailySessions: [
        {
          id: "s1",
          name: "Sesi Pagi 8A",
          startTime: "08:00",
          endTime: "10:00",
          dateMode: "ALL_DAYS",
          isGeneral: false,
          targetClasses: ["8A"],
        },
      ],
    };

    const beforeGlobal = new Date(toAbsoluteUtcTimestamp("2026-11-26", "06:30", "WIB", false));
    expect(calculateStudentAccess(config, "8A", beforeGlobal).status).toBe("NOT_STARTED_GLOBAL");

    const insideSession = new Date(toAbsoluteUtcTimestamp("2026-11-26", "08:30", "WIB", false));
    const openRes = calculateStudentAccess(config, "Kelas 8-A", insideSession);
    expect(openRes.status).toBe("OPEN");
    expect(openRes.canAccess).toBe(true);

    const wrongClass = calculateStudentAccess(config, "8B", insideSession);
    expect(wrongClass.status).toBe("OUTSIDE_DAILY_SESSION");
    expect(wrongClass.canAccess).toBe(false);

    const afterGlobal = new Date(toAbsoluteUtcTimestamp("2026-11-26", "15:30", "WIB", false));
    expect(calculateStudentAccess(config, "8A", afterGlobal).status).toBe("FINISHED_GLOBAL");
  });

  it("detects same-date session conflicts without false positives across different dates", () => {
    const diffDates: DailyExamSession[] = [
      { id: "1", name: "Hari 1", startTime: "08:00", endTime: "10:00", dateMode: "SPECIFIC_DATE", date: "2026-11-26", isGeneral: true, targetClasses: [] },
      { id: "2", name: "Hari 2", startTime: "08:00", endTime: "10:00", dateMode: "SPECIFIC_DATE", date: "2026-11-27", isGeneral: true, targetClasses: [] },
    ];
    expect(findSessionConflicts(diffDates).hasConflict).toBe(false);

    const sameDateOverlap: DailyExamSession[] = [
      { id: "1", name: "Sesi A", startTime: "08:00", endTime: "10:00", dateMode: "ALL_DAYS", isGeneral: false, targetClasses: ["8A"] },
      { id: "2", name: "Sesi B", startTime: "09:30", endTime: "11:00", dateMode: "ALL_DAYS", isGeneral: false, targetClasses: ["Kelas 8A"] },
    ];
    expect(findSessionConflicts(sameDateOverlap).hasConflict).toBe(true);
  });

  it("computes exam deadlines and overtime resume eligibility accurately", () => {
    const startMs = toAbsoluteUtcTimestamp("2026-11-26", "11:40", "WIB", false);
    const strictConfig: ExamConfig = {
      subject: "IPS",
      date: "2026-11-26",
      endDate: "2026-11-26",
      endTime: "12:00",
      timezone: "WIB",
      timeLimit: 60,
      allowOvertime: false,
    };

    const strictDeadline = computeStudentExamDeadline(strictConfig, "8A", startMs);
    const globalEnd = toAbsoluteUtcTimestamp("2026-11-26", "12:00", "WIB", true);
    expect(strictDeadline).toBe(globalEnd);

    const overtimeConfig: ExamConfig = { ...strictConfig, allowOvertime: true };
    const overtimeDeadline = computeStudentExamDeadline(overtimeConfig, "8A", startMs);
    expect(overtimeDeadline).toBe(startMs + 60 * 60 * 1000);

    const checkAt = toAbsoluteUtcTimestamp("2026-11-26", "12:15", "WIB", false);
    expect(canStudentResumeInOvertime(overtimeConfig, "in_progress", startMs, checkAt)).toBe(true);
    expect(canStudentResumeInOvertime(overtimeConfig, "completed", startMs, checkAt)).toBe(false);
    expect(canStudentResumeInOvertime(strictConfig, "in_progress", startMs, checkAt)).toBe(false);
  });
});
