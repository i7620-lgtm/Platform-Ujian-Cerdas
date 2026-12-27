import { describe, expect, it } from "vitest";
import {
  getParticipatingSchoolsWithSessions,
  mergeSchoolRegistrationIntoConfig,
  mergeSupplementalSchoolDataIntoConfig,
  validateAndNormalizeSchoolRegistration,
  type SupplementalSchoolRecord,
} from "../components/teacher/schoolSessionUtils";
import {
  buildRegistrationReviewSummary,
  formatIndonesianDateDisplay,
} from "../components/teacher/registerSchoolReviewUtils";
import type { Exam, ExamConfig } from "../types";

describe("School Self-Registration & Invitation Session Flow", () => {
  it("formats Indonesian dates cleanly for review modal", () => {
    expect(formatIndonesianDateDisplay("2026-12-08")).toBe("Selasa, 8 Desember 2026");
    expect(formatIndonesianDateDisplay("2026-12-07")).toBe("Senin, 7 Desember 2026");
    expect(formatIndonesianDateDisplay("")).toBe("-");
  });

  it("validates and normalizes registration request and rejects invalid date or time", () => {
    const config: ExamConfig = {
      examMode: "UJIAN",
      subject: "Matematika",
      classLevel: "12",
      examType: "UH",
      description: "Evaluasi",
      date: "2026-12-01",
      startDate: "2026-12-01",
      endDate: "2026-12-10",
      startTime: "08:00",
      endTime: "10:00",
      timeLimit: 60,
      timezone: "WITA",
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

    const emptySchool = validateAndNormalizeSchoolRegistration(
      { schoolName: "" },
      config,
    );
    expect(emptySchool.ok).toBe(false);

    // Invalid time: end time before start time
    const invalidTime = validateAndNormalizeSchoolRegistration(
      {
        schoolName: "SMA Nusantara",
        classes: ["XII IPA 1"],
        assignments: {
          "XII IPA 1": {
            mode: "new",
            newSessionDate: "2026-12-08",
            newSessionStartTime: "10:00",
            newSessionEndTime: "08:00",
          },
        },
      },
      config,
    );
    expect(invalidTime.ok).toBe(false);

    // Date outside exam bounds
    const outsideDate = validateAndNormalizeSchoolRegistration(
      {
        schoolName: "SMA Nusantara",
        classes: ["XII IPA 1"],
        assignments: {
          "XII IPA 1": {
            mode: "new",
            newSessionDate: "2026-12-15",
            newSessionStartTime: "08:00",
            newSessionEndTime: "10:00",
          },
        },
      },
      config,
    );
    expect(outsideDate.ok).toBe(false);

    // Valid registration
    const valid = validateAndNormalizeSchoolRegistration(
      {
        schoolName: "SMA Nusantara",
        classes: ["XII IPA 1", "XII IPA 2"],
        students: [
          { fullName: "Budi Santoso", className: "XII IPA 1", absentNumber: "1" },
          { fullName: "Siti Rahma", className: "XII IPA 2", absentNumber: "2" },
        ],
        assignments: {
          "XII IPA 1": {
            mode: "new",
            newSessionDate: "2026-12-08",
            newSessionStartTime: "08:00",
            newSessionEndTime: "10:00",
          },
          "XII IPA 2": {
            mode: "new",
            newSessionDate: "2026-12-08",
            newSessionStartTime: "08:00",
            newSessionEndTime: "10:00",
          },
        },
      },
      config,
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.data.schoolName).toBe("SMA Nusantara");
      expect(valid.data.students.length).toBe(2);
      expect(valid.data.classes).toEqual(["XII IPA 1", "XII IPA 2"]);
    }
  });

  it("builds clean review summary grouping classes by session with student counts", () => {
    const summary = buildRegistrationReviewSummary({
      schoolName: "SMAN 1 Denpasar",
      classes: ["XII MIPA 1", "XII MIPA 2", "XII IPS 1"],
      students: [
        { schoolName: "SMAN 1 Denpasar", fullName: "Siswa 1", className: "XII MIPA 1", absentNumber: "1" },
        { schoolName: "SMAN 1 Denpasar", fullName: "Siswa 2", className: "XII MIPA 1", absentNumber: "2" },
        { schoolName: "SMAN 1 Denpasar", fullName: "Siswa 3", className: "XII MIPA 2", absentNumber: "1" },
        { schoolName: "SMAN 1 Denpasar", fullName: "Siswa 4", className: "XII IPS 1", absentNumber: "1" },
      ],
      assignments: {
        "XII MIPA 1": {
          mode: "new",
          newSessionDate: "2026-12-08",
          newSessionStartTime: "08:00",
          newSessionEndTime: "10:00",
        },
        "XII MIPA 2": {
          mode: "new",
          newSessionDate: "2026-12-08",
          newSessionStartTime: "08:00",
          newSessionEndTime: "10:00",
        },
        "XII IPS 1": {
          mode: "new",
          newSessionDate: "2026-12-08",
          newSessionStartTime: "10:30",
          newSessionEndTime: "12:30",
        },
      },
      availableSessions: [],
      defaultStartDate: "2026-12-08",
    });

    expect(summary.length).toBe(2);
    const sessionPagi = summary.find((s) => s.startTime === "08:00");
    expect(sessionPagi).toBeDefined();
    expect(sessionPagi?.classes.length).toBe(2);
    expect(sessionPagi?.totalStudents).toBe(3);
    expect(sessionPagi?.formattedDate).toBe("Selasa, 8 Desember 2026");

    const sessionSiang = summary.find((s) => s.startTime === "10:30");
    expect(sessionSiang).toBeDefined();
    expect(sessionSiang?.classes.length).toBe(1);
    expect(sessionSiang?.totalStudents).toBe(1);
  });

  it("BUG FIX #1: prevents duplicate ghost session when owner edits self-registered date from Dec 7 to Dec 8", () => {
    // 1. Initial state after author edited the session to Dec 8 in Supabase
    const authorBaseConfig: Record<string, any> = {
      subject: "Fisika",
      startDate: "2026-12-01",
      endDate: "2026-12-10",
      startTime: "08:00",
      endTime: "10:00",
      timezone: "WITA",
      targetClasses: ["SMAN 1 Denpasar - XII MIPA 1"],
      registeredStudents: [
        {
          fullName: "Ahmad",
          className: "XII MIPA 1",
          schoolName: "SMAN 1 Denpasar",
        },
      ],
      dailySessions: [
        {
          id: "session_edited_by_owner",
          name: "SMAN 1 Denpasar - 08:00-10:00",
          date: "2026-12-08",
          startTime: "08:00",
          endTime: "10:00",
          targetClasses: ["SMAN 1 Denpasar - XII MIPA 1"],
          isGeneral: false,
        },
      ],
      version: 2,
    };

    // 2. Stale supplemental store in Turso that still holds the initial self-registration with Dec 7
    const staleTursoRecords: SupplementalSchoolRecord[] = [
      {
        schoolName: "SMAN 1 Denpasar",
        classes: ["XII MIPA 1"],
        targetClasses: ["SMAN 1 Denpasar - XII MIPA 1"],
        sessions: [
          {
            id: "session_initial_mistake",
            name: "SMAN 1 Denpasar - 08:00-10:00",
            date: "2026-12-07", // Old date filled by registrant
            startTime: "08:00",
            endTime: "10:00",
            targetClasses: ["SMAN 1 Denpasar - XII MIPA 1"],
            isGeneral: false,
          },
        ],
      },
    ];

    // 3. Merge supplemental data
    const merged = mergeSupplementalSchoolDataIntoConfig(
      authorBaseConfig,
      staleTursoRecords,
      [],
    );

    // CRITICAL: The old Dec 7 session must NOT be resurrected! Only Dec 8 exists!
    expect(merged.dailySessions.length).toBe(1);
    expect(merged.dailySessions[0].date).toBe("2026-12-08");
    expect(merged.dailySessions[0].id).toBe("session_edited_by_owner");

    // 4. Invitation view parsing must show exactly ONE session for SMAN 1 Denpasar
    const examSnapshot: Exam = {
      code: "PHYS101",
      authorId: "teacher_1",
      authorSchool: "Pusat Ujian",
      config: merged as ExamConfig,
      questions: [],
    };

    const schoolsWithSessions = getParticipatingSchoolsWithSessions(
      examSnapshot,
      "Pusat Ujian",
    );
    const denpasar = schoolsWithSessions.find((s) => s.schoolName === "SMAN 1 Denpasar");
    expect(denpasar).toBeDefined();
    expect(denpasar?.sessions.length).toBe(1);
    expect(denpasar?.sessions[0].date).toBe("2026-12-08");
    expect(denpasar?.sessions[0].startTime).toBe("08:00");
  });

  it("BUG FIX #1: prevents resurrecting a session deleted by the exam owner", () => {
    // Author explicitly removed the daily session for SMAN 2 so it follows general exam hours
    const authorBaseConfig: Record<string, any> = {
      subject: "Biologi",
      startDate: "2026-12-01",
      endDate: "2026-12-10",
      startTime: "08:00",
      endTime: "10:00",
      targetClasses: ["SMAN 2 Mataram - XII MIPA 2"],
      registeredStudents: [
        {
          fullName: "Dewi",
          className: "XII MIPA 2",
          schoolName: "SMAN 2 Mataram",
        },
      ],
      dailySessions: [], // Author deleted all daily sessions for this school
      version: 3,
    };

    const staleTursoRecords: SupplementalSchoolRecord[] = [
      {
        schoolName: "SMAN 2 Mataram",
        classes: ["XII MIPA 2"],
        targetClasses: ["SMAN 2 Mataram - XII MIPA 2"],
        sessions: [
          {
            id: "session_old_deleted",
            name: "SMAN 2 Mataram - 08:00-10:00",
            date: "2026-12-07",
            startTime: "08:00",
            endTime: "10:00",
            targetClasses: ["SMAN 2 Mataram - XII MIPA 2"],
            isGeneral: false,
          },
        ],
      },
    ];

    const merged = mergeSupplementalSchoolDataIntoConfig(
      authorBaseConfig,
      staleTursoRecords,
      [],
    );

    // The deleted session must not reappear
    expect(merged.dailySessions.length).toBe(0);

    const examSnapshot: Exam = {
      code: "BIO202",
      authorId: "teacher_1",
      config: merged as ExamConfig,
      questions: [],
    };

    const schools = getParticipatingSchoolsWithSessions(examSnapshot, "Pusat Ujian");
    const mataram = schools.find((s) => s.schoolName === "SMAN 2 Mataram");
    expect(mataram).toBeDefined();
    expect(mataram?.sessions.length).toBe(0); // Will show "Mengikuti Jam Utama Ujian"
  });

  it("still adds genuine supplemental registrations for newly discovered schools", () => {
    // Author base config has NO knowledge of SMAN 3 yet (un-synced RPC edge case)
    const authorBaseConfig: Record<string, any> = {
      subject: "Kimia",
      startDate: "2026-12-01",
      endDate: "2026-12-10",
      startTime: "08:00",
      endTime: "10:00",
      targetClasses: ["Host - Kelas A"],
      registeredStudents: [],
      dailySessions: [],
    };

    const freshTursoRecords: SupplementalSchoolRecord[] = [
      {
        schoolName: "SMAN 3 Kupang",
        classes: ["XII IPA 3"],
        targetClasses: ["SMAN 3 Kupang - XII IPA 3"],
        students: [
          {
            fullName: "Petrus",
            className: "XII IPA 3",
            schoolName: "SMAN 3 Kupang",
          },
        ],
        sessions: [
          {
            id: "session_kupang",
            name: "SMAN 3 Kupang - 08:00-10:00",
            date: "2026-12-09",
            startTime: "08:00",
            endTime: "10:00",
            targetClasses: ["SMAN 3 Kupang - XII IPA 3"],
            isGeneral: false,
          },
        ],
      },
    ];

    const merged = mergeSupplementalSchoolDataIntoConfig(
      authorBaseConfig,
      freshTursoRecords,
      [],
    );

    // Genuinely new school should be supplemented seamlessly
    expect(merged.targetClasses).toContain("SMAN 3 Kupang - XII IPA 3");
    expect(merged.dailySessions.length).toBe(1);
    expect(merged.dailySessions[0].date).toBe("2026-12-09");
    expect(merged.dailySessions[0].id).toBe("session_kupang");
  });

  it("does not suffer school prefix collision between SMAN 1 and SMAN 10", () => {
    const baseConfigWithSman10: Record<string, any> = {
      subject: "Ekonomi",
      startDate: "2026-12-01",
      endDate: "2026-12-10",
      startTime: "08:00",
      endTime: "10:00",
      targetClasses: ["SMAN 10 Jakarta - XII IPS 1"],
      registeredStudents: [],
      dailySessions: [
        {
          id: "sess_sman10",
          name: "SMAN 10 Jakarta - 08:00-10:00",
          date: "2026-12-07",
          startTime: "08:00",
          endTime: "10:00",
          targetClasses: ["SMAN 10 Jakarta - XII IPS 1"],
          isGeneral: false,
        },
      ],
    };

    const sman1Supplemental: SupplementalSchoolRecord[] = [
      {
        schoolName: "SMAN 1",
        classes: ["XII IPS 2"],
        targetClasses: ["SMAN 1 - XII IPS 2"],
        sessions: [
          {
            id: "sess_sman1",
            name: "SMAN 1 - 10:30-12:30",
            date: "2026-12-08",
            startTime: "10:30",
            endTime: "12:30",
            targetClasses: ["SMAN 1 - XII IPS 2"],
            isGeneral: false,
          },
        ],
      },
    ];

    const merged = mergeSupplementalSchoolDataIntoConfig(
      baseConfigWithSman10,
      sman1Supplemental,
      [],
    );

    expect(merged.dailySessions.length).toBe(2);
    expect(merged.dailySessions.some((s: any) => s.id === "sess_sman10")).toBe(true);
    expect(merged.dailySessions.some((s: any) => s.id === "sess_sman1")).toBe(true);
  });

  it("handles ALL_DAYS existing sessions clearly in review modal summary", () => {
    const summary = buildRegistrationReviewSummary({
      schoolName: "SMAN 4 Bandung",
      classes: ["XI MIPA 1"],
      students: [{ schoolName: "SMAN 4 Bandung", fullName: "Andi", className: "XI MIPA 1", absentNumber: "1" }],
      assignments: {
        "XI MIPA 1": {
          mode: "existing",
          existingSessionId: "sess_all_days",
        },
      },
      availableSessions: [
        {
          id: "sess_all_days",
          name: "Gelombang Pagi",
          dateMode: "ALL_DAYS",
          startTime: "07:30",
          endTime: "09:30",
          isGeneral: true,
          targetClasses: [],
        },
      ],
      defaultStartDate: "2026-12-01",
    });

    expect(summary.length).toBe(1);
    expect(summary[0].mode).toBe("existing");
    expect(summary[0].sessionName).toBe("Gelombang Pagi");
    expect(summary[0].formattedDate).toBe("Semua Hari Pelaksanaan");
    expect(summary[0].startTime).toBe("07:30");
    expect(summary[0].endTime).toBe("09:30");
  });

  it("sorts multiple sessions for a school chronologically without duplicates", () => {
    const exam: Exam = {
      code: "MAT101",
      authorId: "t1",
      authorSchool: "Host",
      config: {
        subject: "Matematika",
        date: "2026-12-01",
        startTime: "08:00",
        endTime: "10:00",
        targetClasses: ["SMAN 5 - X 1", "SMAN 5 - X 2"],
        dailySessions: [
          {
            id: "s_afternoon",
            name: "SMAN 5 - 13:00-15:00",
            dateMode: "SPECIFIC_DATE",
            date: "2026-12-08",
            startTime: "13:00",
            endTime: "15:00",
            targetClasses: ["SMAN 5 - X 2"],
            isGeneral: false,
          },
          {
            id: "s_morning",
            name: "SMAN 5 - 08:00-10:00",
            dateMode: "SPECIFIC_DATE",
            date: "2026-12-08",
            startTime: "08:00",
            endTime: "10:00",
            targetClasses: ["SMAN 5 - X 1"],
            isGeneral: false,
          },
        ],
      } as ExamConfig,
      questions: [],
    };

    const schools = getParticipatingSchoolsWithSessions(exam, "Host");
    const sman5 = schools.find((s) => s.schoolName === "SMAN 5");
    expect(sman5).toBeDefined();
    expect(sman5?.sessions.map((s) => s.id)).toEqual(["s_morning", "s_afternoon"]);
  });

  it("deduplicates class names case-insensitively and aligns student class labels", () => {
    const res = validateAndNormalizeSchoolRegistration(
      {
        schoolName: "SDN 2 Denpasar",
        classes: ["6A", "6a", " 6A "],
        students: [
          { fullName: "Ani", absentNumber: "1", className: "6a" },
          { fullName: "Budi", absentNumber: "2", className: "6A" },
        ],
      },
      {
        examMode: "UJIAN",
        startDate: "2026-12-26",
        endDate: "2026-12-26",
        startTime: "07:00",
        endTime: "12:00",
        timezone: "WIB",
      },
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.classes).toEqual(["6A"]);
      expect(Object.keys(res.data.assignments)).toEqual(["6A"]);
      expect(res.data.students.map((s) => s.className)).toEqual(["6A", "6A"]);
    }
  });
});
