// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { supabase } from "../lib/supabase";
import { examService } from "../services/exam";
import { resultService } from "../services/result";
import type { Exam, ExamConfig } from "../types";

function makeBaseConfig(overrides: Partial<ExamConfig> = {}): ExamConfig {
  return {
    examMode: "UJIAN",
    timezone: "WIB",
    startDate: "2026-01-01",
    endDate: "2026-01-02",
    useBankSoal: false,
    bankSoalCount: 10,
    bankSoalProportions: { mudah: 30, sedang: 50, sulit: 20 },
    timeLimit: 60,
    date: "2026-01-01",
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
    showHints: false,
    showSolutionSteps: false,
    enableCertificate: false,
    enablePublicStream: false,
    disableRealtime: true,
    trackLocation: false,
    subject: "IPA",
    classLevel: "6",
    targetClasses: ["SDN A"],
    removedTargetClasses: [],
    registeredStudents: [],
    enableDailyWindow: false,
    dailySessions: [],
    dailyStartTime: "08:00",
    dailyEndTime: "16:00",
    examType: "UTS",
    description: "",
    isOlympiadMode: false,
    olympiadScoring: {
      correctMultiplier: 4,
      wrongMultiplier: -1,
      emptyMultiplier: 0,
    },
    collaborators: [{ token: "tok-1", label: "Pengawas 1", role: "viewer", createdAt: 1 }],
    ...overrides,
  };
}

describe("Collaborator, Finish Exam Error Propagation (#13) & Safe registered_students Sync (#14)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("addCollaborator throws and does not mutate local cache when DB update fails", async () => {
    const config = makeBaseConfig();
    const localExam: Exam = {
      code: "COL001",
      authorId: "teacher-1",
      authorSchool: "SDN A",
      config,
      questions: [],
      status: "PUBLISHED",
    };

    vi.spyOn(examService, "getLocalTeacherExamsAsync").mockResolvedValue({ COL001: localExam });
    const saveLocalSpy = vi.spyOn(examService, "saveLocalTeacherExam").mockImplementation(() => {});

    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: { config }, error: null }),
        }),
      }),
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: { message: "permission denied", code: "42501" } }),
      }),
    } as any);

    await expect(
      examService.addCollaborator("COL001", "Pengawas 2", "viewer"),
    ).rejects.toThrow(/Gagal menambahkan kolaborator/i);
    expect(saveLocalSpy).not.toHaveBeenCalled();
  });

  it("removeCollaborator throws and does not mutate local cache when DB update fails", async () => {
    const config = makeBaseConfig();
    const localExam: Exam = {
      code: "COL002",
      authorId: "teacher-1",
      authorSchool: "SDN A",
      config,
      questions: [],
      status: "PUBLISHED",
    };

    vi.spyOn(examService, "getLocalTeacherExamsAsync").mockResolvedValue({ COL002: localExam });
    const saveLocalSpy = vi.spyOn(examService, "saveLocalTeacherExam").mockImplementation(() => {});

    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: { config }, error: null }),
        }),
      }),
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: { message: "network timeout", code: "500" } }),
      }),
    } as any);

    await expect(
      examService.removeCollaborator("COL002", "tok-1"),
    ).rejects.toThrow(/Gagal menghapus kolaborator/i);
    expect(saveLocalSpy).not.toHaveBeenCalled();
  });

  it("finishAllExams throws on non-missing RPC error without running fallback update", async () => {
    const fromSpy = vi.spyOn(supabase, "from");
    vi.spyOn(supabase, "rpc").mockResolvedValue({
      data: null,
      error: { code: "42501", message: "not authorized" },
    } as any);

    await expect(resultService.finishAllExams("FIN001")).rejects.toThrow(
      /Gagal menyelesaikan seluruh ujian siswa/i,
    );
    expect(fromSpy).not.toHaveBeenCalled();
  });

  it("finishAllExams throws when RPC is missing and fallback update fails", async () => {
    vi.spyOn(supabase, "rpc").mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function" },
    } as any);
    vi.spyOn(supabase, "from").mockReturnValue({
      update: () => ({
        eq: () => ({
          in: vi.fn().mockResolvedValue({ error: { message: "db write error", code: "500" } }),
        }),
      }),
    } as any);

    await expect(resultService.finishAllExams("FIN002")).rejects.toThrow(
      /Gagal memperbarui status selesai siswa/i,
    );
  });

  it("stopExamOverall throws and skips local cache & Turso sync when DB update fails", async () => {
    const config = makeBaseConfig();
    const exam: Exam = {
      code: "STP001",
      authorId: "teacher-1",
      authorSchool: "SDN A",
      config,
      questions: [{ id: "q1", questionText: "1+1?", questionType: "MULTIPLE_CHOICE", options: ["1", "2"] } as any],
      status: "PUBLISHED",
    };

    vi.spyOn(resultService, "finishAllExams").mockResolvedValue(undefined);
    vi.spyOn(examService, "getLocalTeacherExamsAsync").mockResolvedValue({ STP001: exam });
    const saveLocalSpy = vi.spyOn(examService, "saveLocalTeacherExam").mockImplementation(() => {});
    const syncTursoSpy = vi.spyOn(examService, "syncExamToTurso").mockResolvedValue(undefined as any);

    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: { code: "STP001", author_id: "teacher-1", school: "SDN A", config, status: "active" },
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: { message: "update rejected", code: "42501" } }),
      }),
    } as any);

    await expect(resultService.stopExamOverall("STP001", exam)).rejects.toThrow(
      /Gagal menghentikan ujian di database/i,
    );
    expect(saveLocalSpy).not.toHaveBeenCalled();
    expect(syncTursoSpy).not.toHaveBeenCalled();
  });

  it("handleFinishAllExams rolls back optimistic results and alerts on stopExamOverall error", () => {
    const content = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/modals/berlangsung/useOngoingExamModal.ts"),
      "utf8",
    );

    expect(content).toContain("const prevResults = localResults;");
    expect(content).toContain("setLocalResults(prevResults);");
    expect(content).toContain("setAlertDialog({ isOpen: true, message });");
    expect(content).toContain("return;");
    expect(content).not.toContain("Non-fatal storage error stopping exam");
  });

  it("syncRegisteredStudents aborts without deleting when backup fetch fails", async () => {
    const deleteSpy = vi.fn();
    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          range: vi.fn().mockResolvedValue({
            data: null,
            error: { message: "backup query timeout", code: "57014" },
          }),
        }),
      }),
      delete: deleteSpy,
    } as any);

    const exam: Exam = {
      code: "SYN001",
      authorId: "teacher-1",
      authorSchool: "SDN A",
      config: makeBaseConfig({
        registeredStudents: [
          { school_name: "SDN A", class_name: "6A", student_name: "Ani", absent_number: "1" },
        ],
      }),
      questions: [],
      status: "PUBLISHED",
    };

    await (examService as any).syncRegisteredStudents(exam);
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it("syncRegisteredStudents preserves non-removed other-school rows and excludes removed schools", async () => {
    const insertedBatches: any[][] = [];
    const deleteEqSpy = vi.fn().mockResolvedValue({ error: null });

    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          range: vi.fn().mockResolvedValue({
            data: [
              {
                exam_code: "SYN002",
                school_name: "SDN A",
                class_name: "6A",
                student_name: "Old A Student",
                absent_number: "99",
                is_active: false,
              },
              {
                exam_code: "SYN002",
                school_name: "SDN B",
                class_name: "6B",
                student_name: "Budi",
                absent_number: "2",
                is_active: true,
              },
              {
                exam_code: "SYN002",
                school_name: "SDN C",
                class_name: "6C",
                student_name: "Removed Student",
                absent_number: "3",
                is_active: false,
              },
            ],
            error: null,
          }),
        }),
      }),
      delete: () => ({ eq: deleteEqSpy }),
      insert: vi.fn().mockImplementation(async (batch: any[]) => {
        insertedBatches.push(batch);
        return { error: null };
      }),
    } as any);

    const exam: Exam = {
      code: "SYN002",
      authorId: "teacher-1",
      authorSchool: "SDN A",
      config: makeBaseConfig({
        removedTargetClasses: ["sdn c"],
        registeredStudents: [
          { school_name: "SDN A", class_name: "6A", student_name: "Ani", absent_number: "1" },
        ],
      }),
      questions: [],
      status: "PUBLISHED",
    };

    await (examService as any).syncRegisteredStudents(exam);
    expect(deleteEqSpy).toHaveBeenCalledWith("exam_code", "SYN002");
    expect(insertedBatches).toHaveLength(1);
    expect(insertedBatches[0]).toEqual([
      {
        exam_code: "SYN002",
        school_name: "SDN A",
        class_name: "6A",
        student_name: "Ani",
        absent_number: "1",
        is_active: false,
      },
      {
        exam_code: "SYN002",
        school_name: "SDN B",
        class_name: "6B",
        student_name: "Budi",
        absent_number: "2",
        is_active: true,
      },
    ]);
  });

  it("syncRegisteredStudents throws explicit error when batch insert and backup restore both fail", async () => {
    let deleteCallCount = 0;
    let insertCallCount = 0;

    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          range: vi.fn().mockResolvedValue({
            data: [
              {
                exam_code: "SYN003",
                school_name: "SDN A",
                class_name: "6A",
                student_name: "Budi",
                absent_number: "1",
                is_active: false,
              },
            ],
            error: null,
          }),
        }),
      }),
      delete: () => ({
        eq: vi.fn().mockImplementation(async () => {
          deleteCallCount += 1;
          return { error: null };
        }),
      }),
      insert: vi.fn().mockImplementation(async () => {
        insertCallCount += 1;
        return { error: { message: `insert fail #${insertCallCount}`, code: "500" } };
      }),
    } as any);

    const exam: Exam = {
      code: "SYN003",
      authorId: "teacher-1",
      authorSchool: "SDN A",
      config: makeBaseConfig({
        registeredStudents: [
          { school_name: "SDN A", class_name: "6A", student_name: "Ani", absent_number: "1" },
        ],
      }),
      questions: [],
      status: "PUBLISHED",
    };

    await expect((examService as any).syncRegisteredStudents(exam)).rejects.toThrow(
      /Gagal memulihkan daftar siswa terdaftar/i,
    );
    expect(deleteCallCount).toBe(2);
    expect(insertCallCount).toBe(2);
  });
});
