import { describe, expect, it } from "vitest";
import {
  calculateStudentAccess,
  canStudentResumeInOvertime,
  computeStudentExamDeadline,
  findSessionConflicts,
  getGlobalExamTimeRange,
  getOvertimeGraceStatus,
  isClassMatch,
  parseClassTargetTag,
} from "../utils/scheduleUtils";
import { computeInvitationCountdown } from "../components/teacher/invitationCountdownUtils";
import {
  buildAbsentSelectOptions,
  dedupeRegisteredStudentRecords,
  extractCleanClassLabel,
  stripClassCapacity,
} from "../utils/studentIdentity";
import {
  convertTimeBetweenTimezones,
  formatDateInIndonesianTimezone,
  formatIndonesianDisplayDate,
  formatIndonesianDisplayDateTime,
  formatTimeInIndonesianTimezone,
  getDateBadgeInIndonesianTimezone,
  toAbsoluteUtcTimestamp,
} from "../utils/timezoneUtils";
import {
  getClonedExamDefaultDates,
  prepareExamConfigForEditor,
} from "../components/teacher/useTeacherDashboard";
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

  it("matches class names flexibly including school prefixes and capacity tags", () => {
    expect(isClassMatch("8A", "Kelas 8-A")).toBe(true);
    expect(isClassMatch("Kelas 9B", "9b")).toBe(true);
    expect(isClassMatch("8A", "8B")).toBe(false);

    // School-prefixed and capacity-suffixed target tags
    expect(
      isClassMatch(
        "SD Negeri 2 Padangsambian - 6A",
        "6A",
        "SD Negeri 2 Padangsambian",
      ),
    ).toBe(true);
    expect(
      isClassMatch(
        "SD Negeri 2 Padangsambian - Kelas 6A (32)",
        "6A",
        "SD Negeri 2 Padangsambian",
      ),
    ).toBe(true);
    expect(isClassMatch("SDN2::6A (30)", "6A", "SDN2")).toBe(true);
    expect(isClassMatch("6A (35)", "6A", "SD Negeri 2 Padangsambian")).toBe(true);

    // Multi-school isolation: another school's 6A must NOT match
    expect(
      isClassMatch(
        "SD Negeri 1 Denpasar - 6A",
        "6A",
        "SD Negeri 2 Padangsambian",
      ),
    ).toBe(false);

    // Hyphenated class names must NOT be misread as school prefixes
    expect(parseClassTargetTag("Kelas 8-A")).toEqual({
      schoolName: "",
      className: "Kelas 8-A",
    });
    expect(stripClassCapacity("Kelas 8-A (30)")).toEqual({
      schoolName: "",
      className: "Kelas 8-A",
      limit: 30,
    });
    expect(stripClassCapacity("SD Negeri 2 Padangsambian - 6A (30)")).toEqual({
      schoolName: "SD Negeri 2 Padangsambian",
      className: "6A",
      limit: 30,
    });
  });

  it("evaluates NOT_STARTED_GLOBAL, OPEN, FINISHED_GLOBAL, and daily class sessions", () => {
    const config: ExamConfig = {
      examMode: "UJIAN",
      subject: "IPA",
      classLevel: "8",
      examType: "UH",
      description: "Evaluasi",
      date: "2026-11-26",
      startDate: "2026-11-26",
      endDate: "2026-11-26",
      startTime: "07:00",
      endTime: "15:00",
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

  it("matches school-prefixed daily sessions on invitation card and isolates different schools", () => {
    const config = {
      subject: "Matematika",
      date: "2026-12-06",
      startDate: "2026-12-06",
      endDate: "2026-12-08",
      startTime: "07:00",
      endTime: "16:00",
      timezone: "WITA",
      timeLimit: 60,
      enableDailyWindow: true,
      targetClasses: [
        "SD Negeri 1 Denpasar - 6A",
        "SD Negeri 2 Padangsambian - 6A",
      ],
      dailySessions: [
        {
          id: "sess_sdn1",
          name: "SD Negeri 1 Denpasar - 08:00-10:00",
          dateMode: "SPECIFIC_DATE",
          date: "2026-12-06",
          startTime: "08:00",
          endTime: "10:00",
          isGeneral: false,
          targetClasses: ["SD Negeri 1 Denpasar - 6A"],
        },
        {
          id: "sess_sdn2",
          name: "SD Negeri 2 Padangsambian - 10:30-12:30",
          dateMode: "SPECIFIC_DATE",
          date: "2026-12-06",
          startTime: "10:30",
          endTime: "12:30",
          isGeneral: false,
          targetClasses: ["SD Negeri 2 Padangsambian - 6A"],
        },
      ],
    } as ExamConfig;

    // Before SDN 2 session starts (09:00 WITA): must find SDN 2 session and count down to 10:30, NOT fail with missing class!
    const at0900Wita = new Date(toAbsoluteUtcTimestamp("2026-12-06", "09:00", "WITA", false));
    const sdn2Waiting = calculateStudentAccess(
      config,
      "6A",
      at0900Wita,
      "SD Negeri 2 Padangsambian",
    );
    expect(sdn2Waiting.status).toBe("OUTSIDE_DAILY_SESSION");
    expect(sdn2Waiting.applicableSessions.map((s) => s.id)).toEqual(["sess_sdn2"]);
    expect(sdn2Waiting.nextSession?.id).toBe("sess_sdn2");
    expect(sdn2Waiting.countdownSeconds).toBe(90 * 60);
    expect(sdn2Waiting.message).not.toContain("Tidak ditemukan sesi jam ujian");

    // During SDN 2 session (11:00 WITA): SDN 2 can enter, SDN 1 is outside its session
    const at1100Wita = new Date(toAbsoluteUtcTimestamp("2026-12-06", "11:00", "WITA", false));
    const sdn2Open = calculateStudentAccess(
      config,
      "6A",
      at1100Wita,
      "SD Negeri 2 Padangsambian",
    );
    expect(sdn2Open.status).toBe("OPEN");
    expect(sdn2Open.canAccess).toBe(true);
    expect(sdn2Open.activeSession?.id).toBe("sess_sdn2");

    const sdn1At1100 = calculateStudentAccess(
      config,
      "6A",
      at1100Wita,
      "SD Negeri 1 Denpasar",
    );
    expect(sdn1At1100.canAccess).toBe(false);
    expect(sdn1At1100.applicableSessions.map((s) => s.id)).toEqual(["sess_sdn1"]);

    // Deadline & overtime grace respect the student's matched school session
    const deadlineMs = computeStudentExamDeadline(
      { ...config, allowOvertime: false },
      "6A",
      at1100Wita.getTime(),
      "SD Negeri 2 Padangsambian",
    );
    expect(deadlineMs).toBe(at1100Wita.getTime() + 60 * 60 * 1000);

    const after1230Wita = new Date(toAbsoluteUtcTimestamp("2026-12-06", "12:35", "WITA", false));
    const grace = getOvertimeGraceStatus(
      { ...config, timeLimit: 120, allowOvertime: true },
      "6A",
      at1100Wita.getTime(),
      after1230Wita.getTime(),
      "SD Negeri 2 Padangsambian",
    );
    expect(grace.isGraceActive).toBe(true);
    expect(grace.boundaryEndTimeLabel).toBe("12:30 WITA");
  });

  it("detects same-date session conflicts without false positives across different dates or different schools", () => {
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

    const differentSchoolsSameClassSameTime: DailyExamSession[] = [
      { id: "s1", name: "SDN 1 - Pagi", startTime: "08:00", endTime: "10:00", dateMode: "SPECIFIC_DATE", date: "2026-12-06", isGeneral: false, targetClasses: ["SD Negeri 1 - 6A"] },
      { id: "s2", name: "SDN 2 - Pagi", startTime: "08:00", endTime: "10:00", dateMode: "SPECIFIC_DATE", date: "2026-12-06", isGeneral: false, targetClasses: ["SD Negeri 2 Padangsambian - 6A"] },
    ];
    expect(findSessionConflicts(differentSchoolsSameClassSameTime).hasConflict).toBe(false);
  });

  it("computes exam deadlines and overtime resume eligibility accurately", () => {
    const startMs = toAbsoluteUtcTimestamp("2026-11-26", "11:40", "WIB", false);
    const strictConfig: ExamConfig = {
      examMode: "UJIAN",
      subject: "IPS",
      classLevel: "8",
      examType: "UH",
      description: "Evaluasi",
      date: "2026-11-26",
      endDate: "2026-11-26",
      startTime: "08:00",
      endTime: "12:00",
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

  it("deduplicates registered student rows and produces unique absent select option keys", () => {
    const duplicatedRows = [
      { id: 1, school_name: "SDN 2", class_name: "6A", student_name: "Siswa A", absent_number: "01" },
      { id: "cfg-0", schoolName: "sdn 2", className: "Kelas 6A", fullName: "Siswa A", absentNumber: "1" },
      { id: 2, school_name: "SDN 1", class_name: "6A", student_name: "Siswa B", absent_number: "01" },
      { id: 3, school_name: "SDN 2", class_name: "6A", student_name: "Siswa C", absent_number: "02" },
      { id: 4, school_name: "SDN 1", class_name: "6A", student_name: "Siswa D", absent_number: "02" },
      { id: 5, school_name: "SDN 2", class_name: "6A", student_name: "Siswa E", absent_number: "10" },
    ];

    const deduped = dedupeRegisteredStudentRecords(duplicatedRows);
    expect(deduped).toHaveLength(5);

    const options = buildAbsentSelectOptions(deduped);
    expect(options.map((o) => o.value)).toEqual(["01", "02", "10"]);
    expect(new Set(options.map((o) => o.value)).size).toBe(options.length);

    const fallbackOptions = buildAbsentSelectOptions([], 10);
    expect(fallbackOptions).toHaveLength(10);
    expect(new Set(fallbackOptions.map((o) => o.value)).size).toBe(10);
  });

  it("formats dates, times, and card badges accurately in WIB/WITA/WIT independent of browser timezone", () => {
    const utcEveningMs = Date.parse("2026-11-26T17:30:00.000Z");

    expect(formatDateInIndonesianTimezone(utcEveningMs, "WIB")).toBe("2026-11-27");
    expect(formatTimeInIndonesianTimezone(utcEveningMs, "WIB")).toBe("00:30");
    expect(formatTimeInIndonesianTimezone(utcEveningMs, "WITA")).toBe("01:30");
    expect(formatTimeInIndonesianTimezone(utcEveningMs, "WIT")).toBe("02:30");

    expect(getDateBadgeInIndonesianTimezone(utcEveningMs, "WIB")).toEqual({
      day: 27,
      monthShort: "Nov",
    });

    const stillPrevDayWibMs = Date.parse("2026-11-26T16:30:00.000Z");
    expect(formatDateInIndonesianTimezone(stillPrevDayWibMs, "WIB")).toBe("2026-11-26");
    expect(formatDateInIndonesianTimezone(stillPrevDayWibMs, "WITA")).toBe("2026-11-27");
  });

  it("strips both parenthesized and colon capacity tags consistently with extractCleanClassLabel", () => {
    expect(stripClassCapacity("6A:30")).toEqual({
      schoolName: "",
      className: "6A",
      limit: 30,
    });
    expect(extractCleanClassLabel("SDN 1::6A (32)", "SDN 1")).toBe("6A");
    expect(extractCleanClassLabel("6A", "SDN 1")).toBe("6A");
  });

  it("does not shift early-morning ISO UTC exam schedules backward by 24 hours across WIB/WITA/WIT", () => {
    const wibStartIso = new Date(toAbsoluteUtcTimestamp("2026-12-28", "00:30", "WIB", false)).toISOString();
    const wibEndIso = new Date(toAbsoluteUtcTimestamp("2026-12-28", "06:00", "WIB", true)).toISOString();
    expect(wibStartIso).toBe("2026-12-27T17:30:00.000Z");

    expect(toAbsoluteUtcTimestamp(wibStartIso, "08:00", "WIB", false)).toBe(
      toAbsoluteUtcTimestamp("2026-12-28", "08:00", "WIB", false),
    );

    const witaStartIso = new Date(toAbsoluteUtcTimestamp("2026-12-28", "00:30", "WITA", false)).toISOString();
    expect(toAbsoluteUtcTimestamp(witaStartIso, "08:00", "WITA", false)).toBe(
      toAbsoluteUtcTimestamp("2026-12-28", "08:00", "WITA", false),
    );

    const witStartIso = new Date(toAbsoluteUtcTimestamp("2026-12-28", "00:30", "WIT", false)).toISOString();
    expect(toAbsoluteUtcTimestamp(witStartIso, "08:00", "WIT", false)).toBe(
      toAbsoluteUtcTimestamp("2026-12-28", "08:00", "WIT", false),
    );

    const earlyExamConfig: ExamConfig = {
      examMode: "UJIAN",
      subject: "Matematika",
      classLevel: "6",
      examType: "UH",
      description: "Ujian Dini Hari",
      date: wibStartIso,
      startDate: wibStartIso,
      endDate: wibEndIso,
      startTime: "00:30",
      endTime: "06:00",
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
    };

    const range = getGlobalExamTimeRange(earlyExamConfig);
    expect(range.start.toISOString()).toBe(wibStartIso);
    expect(range.end.toISOString()).toBe(wibEndIso);

    const duringExam = new Date(toAbsoluteUtcTimestamp("2026-12-28", "01:00", "WIB", false));
    const access = calculateStudentAccess(earlyExamConfig, "6A", duringExam);
    expect(access.status).toBe("OPEN");
    expect(access.canAccess).toBe(true);

    const oneHourBefore = toAbsoluteUtcTimestamp("2026-12-27", "23:30", "WIB", false);
    const countdown = computeInvitationCountdown(earlyExamConfig, oneHourBefore);
    expect(countdown.isStarted).toBe(false);
    expect(countdown.timeLeft?.d).toBe(0);
    expect(countdown.timeLeft?.h).toBe(1);
    expect(countdown.timeLeft?.m).toBe(0);
  });

  it("hydrates ISO exam configs and clone default dates using examConfig.timezone rather than browser local timezone", () => {
    const wibStartIso = "2026-06-30T17:30:00.000Z"; // 2026-07-01 00:30 WIB
    const wibEndIso = "2026-06-30T23:45:00.000Z";   // 2026-07-01 06:45 WIB

    const baseConfig = {
      examMode: "UJIAN",
      subject: "IPA",
      classLevel: "6",
      examType: "UH",
      description: "",
      date: wibStartIso,
      startDate: wibStartIso,
      endDate: wibEndIso,
      startTime: "00:00",
      endTime: "00:00",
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
    } as ExamConfig;

    const hydratedWib = prepareExamConfigForEditor(baseConfig);
    expect(hydratedWib.date).toBe("2026-07-01");
    expect(hydratedWib.startDate).toBe("2026-07-01");
    expect(hydratedWib.startTime).toBe("00:30");
    expect(hydratedWib.endDate).toBe("2026-07-01");
    expect(hydratedWib.endTime).toBe("06:45");

    const hydratedWita = prepareExamConfigForEditor({ ...baseConfig, timezone: "WITA" });
    expect(hydratedWita.startDate).toBe("2026-07-01");
    expect(hydratedWita.startTime).toBe("01:30");
    expect(hydratedWita.endDate).toBe("2026-07-01");
    expect(hydratedWita.endTime).toBe("07:45");

    const prHydrated = prepareExamConfigForEditor({
      ...baseConfig,
      examMode: "PR",
      endTime: "23:59",
    });
    expect(prHydrated.startDate).toBe("2026-07-01");
    expect(prHydrated.startTime).toBe("00:30");
    expect(prHydrated.endTime).toBe("23:59");

    const cloneNow = new Date("2026-06-30T18:00:00.000Z"); // 2026-07-01 01:00 WIB
    expect(getClonedExamDefaultDates("WIB", cloneNow)).toEqual({
      localDate: "2026-07-01",
      localTomorrow: "2026-07-02",
    });
    expect(getClonedExamDefaultDates("WITA", new Date("2026-06-30T16:30:00.000Z"))).toEqual({
      localDate: "2026-07-01",
      localTomorrow: "2026-07-02",
    });
  });

  it("formats display dates and datetimes in the exam's Indonesian timezone independent of browser timezone", () => {
    const wibEarlyIso = "2026-06-30T17:30:00.000Z"; // 2026-07-01 00:30 WIB
    const witaEarlyIso = "2026-06-30T16:30:00.000Z"; // 2026-07-01 00:30 WITA

    expect(
      formatIndonesianDisplayDate(wibEarlyIso, "WIB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    ).toBe("1 Jul 2026");

    expect(
      formatIndonesianDisplayDate(witaEarlyIso, "WITA", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    ).toBe("1 Jul 2026");

    expect(
      formatIndonesianDisplayDate("2026-07-01", "WIB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
    ).toBe("1 Juli 2026");

    expect(formatIndonesianDisplayDate("invalid-date", "WIB")).toBe("");
    const wibDateTime = formatIndonesianDisplayDateTime(wibEarlyIso, "WIB");
    expect(wibDateTime).toContain("1/7/2026");
    expect(wibDateTime).toMatch(/00[.:]30/);
  });
});
