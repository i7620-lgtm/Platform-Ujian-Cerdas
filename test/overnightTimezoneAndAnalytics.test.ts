import { describe, expect, it } from "vitest";
import {
  calculateStudentAccess,
  findSessionConflicts,
  getActiveSessionEndTimestamp,
  validateSessionAgainstGlobal,
} from "../utils/scheduleUtils";
import {
  formatForDateInput,
  toAbsoluteUtcTimestamp,
} from "../utils/timezoneUtils";
import { validateAndNormalizeSchoolRegistration } from "../components/teacher/schoolSessionUtils";
import { analyticsService } from "../services/analyticsService";
import type { DailyExamSession, Exam, ExamConfig, Result, TeacherProfile } from "../types";

const makeConfig = (overrides: Partial<ExamConfig> = {}): ExamConfig => ({
  examMode: "UJIAN",
  subject: "IPA",
  classLevel: "9",
  examType: "UH",
  description: "Evaluasi",
  date: "2026-12-18",
  startDate: "2026-12-18",
  endDate: "2026-12-20",
  startTime: "00:00",
  endTime: "23:59",
  timezone: "WIB",
  timeLimit: 60,
  allowRetakes: false,
  detectBehavior: false,
  autoSubmitInactive: false,
  autoSaveInterval: 10,
  shuffleQuestions: false,
  shuffleAnswers: false,
  continueWithPermission: false,
  showResultToStudent: true,
  showCorrectAnswer: false,
  enablePublicStream: false,
  disableRealtime: false,
  trackLocation: false,
  ...overrides,
});

describe("Perbaikan #23 (Overnight Sessions), #24 (Timezone Utils), dan #25 (AnalyticsService)", () => {
  it("#23: allows access and resolves session end timestamp after midnight for SPECIFIC_DATE overnight sessions", () => {
    const overnightSession: DailyExamSession = {
      id: "ov-1",
      name: "Sesi Malam",
      dateMode: "SPECIFIC_DATE",
      date: "2026-12-18",
      startTime: "22:00",
      endTime: "02:00",
      isGeneral: true,
      targetClasses: [],
    };
    const cfg = makeConfig({ enableDailyWindow: true, dailySessions: [overnightSession] });

    const at2300 = new Date(toAbsoluteUtcTimestamp("2026-12-18", "23:00", "WIB", false));
    const at0100Next = new Date(toAbsoluteUtcTimestamp("2026-12-19", "01:00", "WIB", false));
    const at0230Next = new Date(toAbsoluteUtcTimestamp("2026-12-19", "02:30", "WIB", false));

    expect(calculateStudentAccess(cfg, "9A", at2300).status).toBe("OPEN");
    expect(calculateStudentAccess(cfg, "9A", at0100Next).status).toBe("OPEN");
    expect(calculateStudentAccess(cfg, "9A", at0230Next).status).toBe("OUTSIDE_DAILY_SESSION");

    const endTs = getActiveSessionEndTimestamp(cfg, "9A", at0100Next.getTime());
    expect(endTs.sessionEndTs).toBe(toAbsoluteUtcTimestamp("2026-12-19", "02:00", "WIB", true));
  });

  it("#23: detects conflicts for overnight sessions across midnight and validates overnight bounds cleanly", () => {
    const conflictingSpecific: DailyExamSession[] = [
      { id: "a", name: "Malam 18", dateMode: "SPECIFIC_DATE", date: "2026-12-18", startTime: "22:00", endTime: "02:00", isGeneral: true, targetClasses: [] },
      { id: "b", name: "Dini 19", dateMode: "SPECIFIC_DATE", date: "2026-12-19", startTime: "01:00", endTime: "03:00", isGeneral: true, targetClasses: [] },
    ];
    expect(findSessionConflicts(conflictingSpecific).hasConflict).toBe(true);

    const nonConflictingDaily: DailyExamSession[] = [
      { id: "a", name: "Malam", dateMode: "ALL_DAYS", startTime: "22:00", endTime: "02:00", isGeneral: true, targetClasses: [] },
      { id: "b", name: "Pagi", dateMode: "ALL_DAYS", startTime: "08:00", endTime: "10:00", isGeneral: true, targetClasses: [] },
    ];
    expect(findSessionConflicts(nonConflictingDaily).hasConflict).toBe(false);

    const cfg = makeConfig({ startDate: "2026-12-18", endDate: "2026-12-20" });
    expect(
      validateSessionAgainstGlobal(
        { id: "ok", name: "Malam", dateMode: "SPECIFIC_DATE", date: "2026-12-18", startTime: "22:00", endTime: "02:00", isGeneral: true, targetClasses: [] },
        cfg,
      ),
    ).toEqual([]);

    const lastDayOvernight = validateSessionAgainstGlobal(
      { id: "bad", name: "Malam Terakhir", dateMode: "SPECIFIC_DATE", date: "2026-12-20", startTime: "22:00", endTime: "02:00", isGeneral: true, targetClasses: [] },
      cfg,
    );
    expect(lastDayOvernight.length).toBeGreaterThan(0);

    // schoolSessionUtils intentionally requires same-day start < end for school self-registration
    const invertedReg = validateAndNormalizeSchoolRegistration(
      {
        schoolName: "SDN 1",
        classes: ["6A"],
        students: [{ className: "6A", fullName: "Ani", absentNumber: "1" }],
        assignments: {
          "6A": { mode: "new", newSessionDate: "2026-12-18", newSessionStartTime: "10:00", newSessionEndTime: "08:00" },
        },
      },
      cfg,
    );
    expect(invertedReg.ok).toBe(false);
  });

  it("#24: formatForDateInput respects Indonesian timezone and toAbsoluteUtcTimestamp handles 24:00 without falling back to Date.now()", () => {
    const utcEvening = "2026-11-26T17:30:00.000Z";
    expect(formatForDateInput(utcEvening, "WIB")).toBe("2026-11-27");
    expect(formatForDateInput("2026-11-26T16:30:00.000Z", "WIB")).toBe("2026-11-26");
    expect(formatForDateInput("2026-11-26T16:30:00.000Z", "WITA")).toBe("2026-11-27");

    const end24 = toAbsoluteUtcTimestamp("2026-11-26", "24:00", "WIB", true);
    const end2359 = toAbsoluteUtcTimestamp("2026-11-26", "23:59", "WIB", true);
    expect(end24).toBe(end2359);

    const start24 = toAbsoluteUtcTimestamp("2026-11-26", "24:00", "WIB", false);
    const startNextDay = toAbsoluteUtcTimestamp("2026-11-27", "00:00", "WIB", false);
    expect(start24).toBe(startNextDay);
  });

  it("#25: fixes empty-sheet count, derives region per exam instead of super_admin profile.regency, and escapes CSV quotes/formulas", () => {
    const exams: Record<string, Exam> = {
      EX1: {
        code: "EX1",
        authorId: "t1",
        authorSchool: "SDN 1 Badung",
        config: makeConfig({ description: "Ujian Kabupaten Badung", subject: 'IPA "Kelas 6"' }),
        questions: [],
      },
      EX2: {
        code: "EX2",
        authorId: "t2",
        authorSchool: "SDN 2 Gianyar",
        config: makeConfig({ description: "Ujian Kabupaten Gianyar" }),
        questions: [],
      },
    };

    const results: Result[] = [
      {
        id: 1,
        examCode: "EX1",
        student: { studentId: "s1", fullName: "=SUM(A1:A2)", class: '6"A', absentNumber: "1", schoolName: "SDN 1 Badung" },
        answers: {}, // Empty sheet!
        score: 0,
        totalQuestions: 20,
        correctAnswers: 0,
        timestamp: new Date(2026, 11, 1, 0, 30, 0).getTime(),
      },
      {
        id: 2,
        examCode: "EX2",
        student: { studentId: "s2", fullName: "Budi", class: "6B", absentNumber: "2", schoolName: "SDN 2 Gianyar" },
        answers: { q1: "A", q2: "" },
        score: 50,
        totalQuestions: 20,
        correctAnswers: 1,
        timestamp: new Date(2026, 11, 1, 23, 59, 59, 999).getTime(),
      },
    ];

    const superAdmin: TeacherProfile = {
      id: "sa",
      fullName: "Super Admin",
      accountType: "super_admin",
      school: "-",
      regency: "Kota Denpasar",
    };

    const stats = analyticsService.computeStatistics(results, exams, superAdmin, {
      dateRange: "custom",
      startDate: "2026-12-01",
      endDate: "2026-12-01",
      classLevel: "ALL",
      school: "ALL",
    });

    // Both boundaries (00:30 local and 23:59:59.999 local) are included
    expect(stats.totalStudents).toBe(2);
    // Empty sheet contributes 0, second result has only 1 non-empty answer ("q1": "A")
    expect(stats.totalQuestionsAnswered).toBe(1);
    // Regions come from exam descriptions, not super_admin's "Kota Denpasar"
    expect(stats.regionalDistribution.map((r) => r.regency).sort()).toEqual([
      "Kabupaten Badung",
      "Kabupaten Gianyar",
    ]);

    const csv = analyticsService.exportToCsv(results, exams);
    expect(csv).toContain(`"'=SUM(A1:A2)"`);
    expect(csv).toContain(`"IPA ""Kelas 6"""`);
    expect(csv).toContain(`"6""A"`);
  });
});
