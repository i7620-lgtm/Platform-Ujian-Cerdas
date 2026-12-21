// @vitest-environment node
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  buildClonedExamConfig,
  removeTargetClassFromExamConfig,
  unmarkRemovedTargetClasses,
} from "../components/teacher/dailySessionClassUtils";
import {
  mergeSchoolRegistrationIntoConfig,
  mergeSupplementalSchoolDataIntoConfig,
  reconcileSchoolRegistrationRecordWithConfig,
  type SupplementalSchoolRecord,
} from "../components/teacher/schoolSessionUtils";
import { useExamEditorStore } from "../stores/examEditorStore";
import { supabase } from "../lib/supabase";
import { examService } from "../services/exam";
import type { Exam, ExamConfig } from "../types";

describe("Target Class Duplication, Removal & Sync Integrity", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useExamEditorStore.getState().reset();
    (examService as any).teacherExamsMemoryCache = {};
    (examService as any).teacherExamPendingSyncSet = new Set();
    (examService as any).teacherExamSyncedKnownSet = new Set();
    (examService as any).deletedExamTombstones = new Map();
    (examService as any).hasHydratedLocalExams = true;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("clears targetClasses, registeredStudents, dailySessions, and removedTargetClasses when cloning an exam", () => {
    const sourceConfig: ExamConfig = {
      examMode: "UJIAN",
      subject: "Bahasa Indonesia",
      classLevel: "Kelas 6",
      examType: "TKA",
      timeLimit: 90,
      date: "2026-12-01T00:00:00.000Z",
      startDate: "2026-12-01T00:00:00.000Z",
      endDate: "2026-12-02T00:00:00.000Z",
      startTime: "08:00",
      endTime: "10:00",
      allowRetakes: false,
      detectBehavior: true,
      autoSubmitInactive: true,
      autoSaveInterval: 60,
      shuffleQuestions: false,
      shuffleAnswers: false,
      continueWithPermission: false,
      showResultToStudent: true,
      showCorrectAnswer: false,
      enableCertificate: false,
      enablePublicStream: false,
      disableRealtime: true,
      trackLocation: false,
      description: "Ujian lama",
      isFinished: true,
      version: 5,
      collaborators: [{ token: "abc", label: "Guru", role: "editor", createdAt: 1 }],
      targetClasses: ["SDN 1 Denpasar - 6A (30)", "SDN 2 Denpasar-6B"],
      removedTargetClasses: ["SDN 3 - 6C"],
      registeredStudents: [
        {
          student_name: "Andi",
          fullName: "Andi",
          absent_number: "01",
          class_name: "6A",
          school_name: "SDN 1 Denpasar",
        },
      ],
      enableDailyWindow: true,
      dailySessions: [
        {
          id: "sess-1",
          name: "Sesi 1",
          dateMode: "SPECIFIC_DATE",
          date: "2026-12-01",
          startTime: "08:00",
          endTime: "10:00",
          targetClasses: ["SDN 1 Denpasar - 6A"],
          isGeneral: false,
        },
      ],
    };

    const cloned = buildClonedExamConfig(sourceConfig, "2026-12-13", "2026-12-14");

    expect(cloned.subject).toBe("Bahasa Indonesia");
    expect(cloned.description).toBe("Ujian lama");
    expect(cloned.targetClasses).toEqual([]);
    expect(cloned.removedTargetClasses).toEqual([]);
    expect(cloned.registeredStudents).toEqual([]);
    expect(cloned.dailySessions).toEqual([]);
    expect(cloned.enableDailyWindow).toBe(false);
    expect(cloned.isFinished).toBe(false);
    expect(cloned.collaborators).toEqual([]);
    expect(cloned.version).toBeUndefined();
    expect(cloned.startDate).toBe("2026-12-13");
    expect(cloned.endDate).toBe("2026-12-14");
  });

  it("cascades removeTargetClassFromExamConfig across targetClasses, registeredStudents, dailySessions, and removedTargetClasses", () => {
    const config: ExamConfig = {
      examMode: "UJIAN",
      subject: "Matematika",
      classLevel: "Kelas 6",
      examType: "TKA",
      timeLimit: 60,
      date: "2026-12-13",
      startTime: "08:00",
      endTime: "10:00",
      allowRetakes: false,
      detectBehavior: true,
      autoSubmitInactive: true,
      autoSaveInterval: 60,
      shuffleQuestions: false,
      shuffleAnswers: false,
      continueWithPermission: false,
      showResultToStudent: true,
      showCorrectAnswer: false,
      enablePublicStream: false,
      disableRealtime: true,
      trackLocation: false,
      description: "",
      targetClasses: ["SD Negeri 2-6A(2)", "SD Negeri 1 - 6B (1)"],
      registeredStudents: [
        {
          student_name: "Budi",
          fullName: "Budi",
          absent_number: "01",
          class_name: "6A",
          school_name: "SD Negeri 2",
        },
        {
          student_name: "Siti",
          fullName: "Siti",
          absent_number: "02",
          class_name: "6A",
          school_name: "SD Negeri 2",
        },
        {
          student_name: "Rani",
          fullName: "Rani",
          absent_number: "01",
          class_name: "6B",
          school_name: "SD Negeri 1",
        },
      ],
      dailySessions: [
        {
          id: "sess-sd2",
          name: "SD Negeri 2 - 08:00-10:00",
          startTime: "08:00",
          endTime: "10:00",
          targetClasses: ["SD Negeri 2 - 6A"],
          isGeneral: false,
        },
        {
          id: "sess-mix",
          name: "Sesi Campuran",
          startTime: "10:30",
          endTime: "12:00",
          targetClasses: ["SD Negeri 2 - 6A", "SD Negeri 1 - 6B"],
          isGeneral: false,
        },
        {
          id: "sess-gen",
          name: "Sesi Umum",
          startTime: "13:00",
          endTime: "14:00",
          targetClasses: [],
          isGeneral: true,
        },
      ],
    };

    const afterRemove = removeTargetClassFromExamConfig(config, "SD Negeri 2-6A(2)");

    expect(afterRemove.targetClasses).toEqual(["SD Negeri 1 - 6B (1)"]);
    expect(afterRemove.registeredStudents).toHaveLength(1);
    expect(afterRemove.registeredStudents?.[0].student_name).toBe("Rani");
    // sess-sd2 became empty & isGeneral=false -> dropped; sess-mix pruned to SD Negeri 1 - 6B; sess-gen kept
    expect(afterRemove.dailySessions?.map((s) => s.id)).toEqual(["sess-mix", "sess-gen"]);
    expect(afterRemove.dailySessions?.[0].targetClasses).toEqual(["SD Negeri 1 - 6B"]);
    expect(afterRemove.removedTargetClasses).toEqual(["SD Negeri 2-6A"]);

    // Store integration + re-adding tag unmarks removedTargetClasses
    const store = useExamEditorStore.getState();
    store.setConfig(config);
    store.removeClassTag("SD Negeri 2-6A(2)");
    expect(useExamEditorStore.getState().config.targetClasses).toEqual(["SD Negeri 1 - 6B (1)"]);
    expect(useExamEditorStore.getState().config.registeredStudents).toHaveLength(1);

    store.handleAddClassTag("SD Negeri 2 - 6A");
    expect(useExamEditorStore.getState().config.removedTargetClasses).toEqual([]);
    expect(
      unmarkRemovedTargetClasses(["SD Negeri 2-6A", "SD Negeri 3-6C"], ["SD Negeri 2 - 6A"]),
    ).toEqual(["SD Negeri 3-6C"]);
  });

  it("prevents stale Turso & registered_students rows from resurrecting removed target classes and allows genuine re-registration", () => {
    const editedConfig: Record<string, any> = {
      subject: "IPA",
      startDate: "2026-12-13",
      endDate: "2026-12-14",
      targetClasses: ["SD Negeri 1 - 6B"],
      removedTargetClasses: ["SD Negeri 2 - 6A"],
      registeredStudents: [
        { fullName: "Rani", className: "6B", schoolName: "SD Negeri 1" },
      ],
      dailySessions: [],
      version: 3,
    };

    const staleTursoRecords: SupplementalSchoolRecord[] = [
      {
        schoolName: "SD Negeri 2",
        classes: ["6A"],
        targetClasses: ["SD Negeri 2 - 6A"],
        students: [{ fullName: "Budi", className: "6A", schoolName: "SD Negeri 2" }],
        sessions: [
          {
            id: "sess-old",
            name: "SD Negeri 2 - 08:00-10:00",
            startTime: "08:00",
            endTime: "10:00",
            targetClasses: ["SD Negeri 2 - 6A"],
            isGeneral: false,
          },
        ],
      },
    ];

    const staleSqlRows = [
      {
        school_name: "SD Negeri 2",
        class_name: "6A",
        student_name: "Budi",
        absent_number: "01",
      },
    ];

    const merged = mergeSupplementalSchoolDataIntoConfig(
      editedConfig,
      staleTursoRecords,
      staleSqlRows,
    );

    expect(merged.targetClasses).toEqual(["SD Negeri 1 - 6B"]);
    expect(merged.registeredStudents).toHaveLength(1);
    expect(merged.registeredStudents[0].fullName).toBe("Rani");
    expect(merged.dailySessions).toEqual([]);

    // Turso reconciliation returns null when all classes of SD Negeri 2 were removed
    const reconciledRemovedSchool = reconcileSchoolRegistrationRecordWithConfig(
      staleTursoRecords[0],
      editedConfig,
    );
    expect(reconciledRemovedSchool).toBeNull();

    // If SD Negeri 2 later re-registers via invitation link, tombstone is cleared
    const reregistered = mergeSchoolRegistrationIntoConfig(editedConfig, {
      schoolName: "SD Negeri 2",
      classes: ["6A"],
      students: [
        {
          fullName: "Budi",
          student_name: "Budi",
          absentNumber: "01",
          absent_number: "01",
          className: "6A",
          class_name: "6A",
          schoolName: "SD Negeri 2",
          school_name: "SD Negeri 2",
        },
      ],
      assignments: {
        "6A": {
          mode: "new",
          newSessionDate: "2026-12-13",
          newSessionStartTime: "08:00",
          newSessionEndTime: "10:00",
        },
      },
    });
    expect(reregistered.updatedConfig.removedTargetClasses).toEqual([]);
    expect(reregistered.updatedConfig.targetClasses).toContain("SD Negeri 2 - 6A");
  });

  it("deletes all rows in registered_students when saving an exam with cleared registeredStudents", async () => {
    const deleteEq = vi.fn().mockResolvedValue({ error: null });
    const selectEq = vi.fn().mockReturnValue({
      range: vi.fn().mockResolvedValue({
        data: [{ student_name: "Budi", class_name: "6A" }],
        error: null,
      }),
    });
    const insertSpy = vi.fn().mockResolvedValue({ error: null });

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "registered_students") {
        return {
          select: () => ({ eq: selectEq }),
          delete: () => ({ eq: deleteEq }),
          insert: insertSpy,
        } as any;
      }
      return {} as any;
    });

    const exam: Exam = {
      code: "TEST01",
      authorId: "teacher-1",
      authorSchool: "SD Negeri 1",
      questions: [],
      status: "PUBLISHED",
      config: {
        examMode: "UJIAN",
        subject: "IPA",
        classLevel: "Kelas 6",
        examType: "TKA",
        timeLimit: 60,
        date: "2026-12-13",
        startTime: "08:00",
        allowRetakes: false,
        detectBehavior: true,
        autoSubmitInactive: true,
        autoSaveInterval: 60,
        shuffleQuestions: false,
        shuffleAnswers: false,
        continueWithPermission: false,
        showResultToStudent: true,
        showCorrectAnswer: false,
        enablePublicStream: false,
        disableRealtime: true,
        trackLocation: false,
        description: "",
        targetClasses: [],
        registeredStudents: [],
      },
    };

    await (examService as any).syncRegisteredStudents(exam);
    expect(deleteEq).toHaveBeenCalledWith("exam_code", "TEST01");
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("does not resurrect removed targetClasses or deleted students in ensureExamQuestions(refreshConfig: true)", async () => {
    const dbRow = {
      code: "EDIT01",
      author_id: "teacher-1",
      school: "SD Negeri 1",
      status: "PUBLISHED",
      created_at: "2026-12-01T00:00:00.000Z",
      questions: [{ id: "q1", questionText: "1+1?", questionType: "ESSAY" }],
      config: {
        subject: "Matematika",
        version: 4,
        targetClasses: ["SD Negeri 1 - 6B"],
        removedTargetClasses: ["SD Negeri 2 - 6A"],
        registeredStudents: [
          { fullName: "Rani", className: "6B", schoolName: "SD Negeri 1" },
        ],
        dailySessions: [],
      },
    };

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "exams") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: dbRow, error: null }),
            }),
          }),
        } as any;
      }
      return {} as any;
    });

    vi.spyOn(examService, "getLocalTeacherExamsAsync").mockResolvedValue({});
    vi.spyOn(examService, "saveLocalTeacherExam").mockImplementation(() => {});

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      headers: { get: () => "application/json" },
      json: async () => ({
        success: true,
        config: {
          subject: "Matematika",
          version: 4,
          targetClasses: ["SD Negeri 1 - 6B", "SD Negeri 2 - 6A"],
          registeredStudents: [
            { fullName: "Rani", className: "6B", schoolName: "SD Negeri 1" },
            { fullName: "Budi", className: "6A", schoolName: "SD Negeri 2" },
            { fullName: "Extra Lama", className: "6B", schoolName: "SD Negeri 1" },
          ],
          dailySessions: [
            {
              id: "stale-sess",
              name: "SD Negeri 2 - 08:00-10:00",
              startTime: "08:00",
              endTime: "10:00",
              targetClasses: ["SD Negeri 2 - 6A"],
              isGeneral: false,
            },
          ],
        },
      }),
    } as any);

    const hydrated = await examService.ensureExamQuestions(
      {
        code: "EDIT01",
        questions: [],
        questionsDeferred: true,
        config: dbRow.config as unknown as ExamConfig,
      },
      { refreshConfig: true },
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(hydrated.config.targetClasses).toEqual(["SD Negeri 1 - 6B"]);
    expect(hydrated.config.registeredStudents).toHaveLength(1);
    expect(hydrated.config.registeredStudents?.[0].fullName).toBe("Rani");
    expect(hydrated.config.dailySessions).toEqual([]);
  });

  it("keeps optionWeights aligned when adding and deleting options in examEditorStore", () => {
    const store = useExamEditorStore.getState();
    store.setQuestions([
      {
        id: "q-opt-w",
        questionType: "MULTIPLE_CHOICE",
        questionText: "Soal bobot",
        options: ["A", "B", "C"],
        correctAnswer: "C",
        useCustomWeights: true,
        optionWeights: [1, 2, 5],
      },
    ]);

    store.handleAddOption("q-opt-w");
    let q = useExamEditorStore.getState().questions[0];
    expect(q.options).toEqual(["A", "B", "C", "Opsi D"]);
    expect(q.optionWeights).toEqual([1, 2, 5, 0]);

    store.handleDeleteOption("q-opt-w", 1);
    q = useExamEditorStore.getState().questions[0];
    expect(q.options).toEqual(["A", "C", "Opsi D"]);
    expect(q.optionWeights).toEqual([1, 5, 0]);
  });

  it("uses schema-valid ExamConfig fields when addCollaborator creates a fallback config", async () => {
    let updatedPayload: Record<string, any> | null = null;

    vi.spyOn(examService, "getLocalTeacherExamsAsync").mockResolvedValue({});
    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "exams") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
          update: (payload: Record<string, any>) => {
            updatedPayload = payload;
            return {
              eq: async () => ({ error: null }),
            };
          },
        } as any;
      }
      return {} as any;
    });

    const token = await examService.addCollaborator("COL01", "Proktor 1", "viewer");
    expect(token).toBeTruthy();
    const savedConfig = updatedPayload?.config;
    expect(savedConfig).toBeDefined();
    expect(savedConfig.examType).toBe("Ujian Baru");
    expect(savedConfig.timeLimit).toBe(60);
    expect(savedConfig.showResultToStudent).toBe(true);
    expect(savedConfig.examMode).toBe("UJIAN");
    expect(savedConfig.examName).toBeUndefined();
    expect(savedConfig.durationMinutes).toBeUndefined();
    expect(savedConfig.showScore).toBeUndefined();
    expect(savedConfig.collaborators).toHaveLength(1);
    expect(savedConfig.collaborators[0].label).toBe("Proktor 1");
  });
});

