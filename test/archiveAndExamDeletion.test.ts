// @vitest-environment node
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { supabase } from "../lib/supabase";
import { examService } from "../services/exam";
import { offlineService } from "../services/offline";
import { extractExamCodeFromArchiveFilename } from "../services/archive";
import { handleExamDeleteRequest } from "../shared/tursoServerCore";
import * as tursoExamClient from "../services/tursoExamClient";
import type { Exam } from "../types";

function makeExam(code: string, status: "DRAFT" | "PUBLISHED" = "PUBLISHED"): Exam {
  return {
    code,
    authorId: "teacher-1",
    authorSchool: "SD Negeri 2 Padangsambian",
    status,
    createdAt: "2026-12-07T00:00:00.000Z",
    questions: [],
    config: {
      subject: "Matematika",
      classLevel: "Kelas 6",
      examType: "TKA",
      date: "2026-12-07T01:00:00.000Z",
      startDate: "2026-12-07T01:00:00.000Z",
      endDate: "2026-12-07T03:00:00.000Z",
      timeLimit: 90,
      isFinished: true,
    } as Exam["config"],
  };
}

describe("Archive & Exam Deletion Integrity", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    (examService as any).teacherExamsMemoryCache = {};
    (examService as any).teacherExamPendingSyncSet = new Set();
    (examService as any).teacherExamSyncedKnownSet = new Set();
    (examService as any).deletedExamTombstones = new Map();
    (examService as any).hasHydratedLocalExams = true;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("extracts normalized exam codes from both metadata and legacy archive filenames", () => {
    expect(extractExamCodeFromArchiveFilename("1KGPAR_meta_eyJzIjoiU0QifQ.173355.json")).toBe("1KGPAR");
    expect(extractExamCodeFromArchiveFilename("4nb66j_1788312182598.json")).toBe("4NB66J");
    expect(extractExamCodeFromArchiveFilename("gb6yqz.json")).toBe("GB6YQZ");
    expect(extractExamCodeFromArchiveFilename("")).toBe("");
  });

  it("requires authenticated teacher bearer token in handleExamDeleteRequest", async () => {
    const resMissing = await handleExamDeleteRequest({ code: "1KGPAR", bearerToken: "" });
    expect(resMissing.status).toBe(401);
    expect(resMissing.body?.error).toBe("UNAUTHORIZED_TEACHER_TOKEN_REQUIRED");
  });

  it("throws explicit error and refuses fake success when exam still exists in SQL after delete (e.g. RLS denial)", async () => {
    vi.spyOn(tursoExamClient, "deleteExamOnServerFromClient").mockResolvedValue({
      attempted: true,
      ok: true,
      sqlDeleted: false,
      status: 200,
    });
    vi.spyOn(tursoExamClient, "deleteExamFromTursoFromClient").mockResolvedValue();
    vi.spyOn(supabase, "rpc").mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function public.teacher_delete_exam" },
    } as any);

    const deleteChain = {
      eq: vi.fn().mockResolvedValue({ error: null }),
    };
    const verifyChain = {
      eq: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue({ data: { code: "1KGPAR" }, error: null }),
      }),
    };

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "registered_students" || table === "results") {
        return { delete: () => deleteChain } as any;
      }
      if (table === "exams") {
        return {
          delete: () => deleteChain,
          select: () => verifyChain,
        } as any;
      }
      return {} as any;
    });

    await expect(examService.deleteExam("1kgpar")).rejects.toThrow(/masih tersisa di database server/i);
  });

  it("throws explicit error when child table delete returns Supabase error", async () => {
    vi.spyOn(tursoExamClient, "deleteExamOnServerFromClient").mockResolvedValue({
      attempted: false,
      ok: false,
      sqlDeleted: false,
    });
    vi.spyOn(tursoExamClient, "deleteExamFromTursoFromClient").mockResolvedValue();
    vi.spyOn(supabase, "rpc").mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function public.teacher_delete_exam" },
    } as any);

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "registered_students") {
        return {
          delete: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
        } as any;
      }
      if (table === "results") {
        return {
          delete: () => ({
            eq: vi.fn().mockResolvedValue({ error: { message: "permission denied for table results" } }),
          }),
        } as any;
      }
      return {} as any;
    });

    await expect(examService.deleteExam("4NB66J")).rejects.toThrow(/permission denied for table results/i);
  });

  it("cleans up via teacher_delete_exam RPC, verifies DB removal, and clears local IndexedDB cache", async () => {
    (examService as any).teacherExamsMemoryCache["1KGPAR"] = makeExam("1KGPAR", "PUBLISHED");
    vi.spyOn(tursoExamClient, "deleteExamOnServerFromClient").mockResolvedValue({
      attempted: true,
      ok: true,
      sqlDeleted: false,
      status: 200,
    });
    vi.spyOn(tursoExamClient, "deleteExamFromTursoFromClient").mockResolvedValue();

    const rpcSpy = vi.spyOn(supabase, "rpc").mockResolvedValue({
      data: { success: true, deleted_code: "1KGPAR" },
      error: null,
    } as any);
    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "exams") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        } as any;
      }
      return {} as any;
    });
    vi.spyOn(examService, "cleanupExamAssets").mockResolvedValue();
    const clearSpy = vi.spyOn(offlineService, "clearLocalProgress").mockResolvedValue();
    vi.spyOn(offlineService, "clearLocalProgressByPrefix").mockResolvedValue(0);

    await examService.deleteExam("1kgpar");

    expect(rpcSpy).toHaveBeenCalledWith("teacher_delete_exam", { p_exam_code: "1KGPAR" });
    expect((examService as any).teacherExamsMemoryCache["1KGPAR"]).toBeUndefined();
    expect(clearSpy).toHaveBeenCalledWith("teacher_exam_1KGPAR");
  });

  it("never resurrects deleted/archived PUBLISHED exams from local cache when server fetch succeeds", async () => {
    const stalePublished = makeExam("1KGPAR", "PUBLISHED");
    const unsyncedDraft = makeExam("DRF001", "DRAFT");
    (examService as any).teacherExamsMemoryCache = {
      "1KGPAR": stalePublished,
      DRF001: unsyncedDraft,
    };
    (examService as any).teacherExamPendingSyncSet = new Set(["DRF001"]);

    const clearSpy = vi.spyOn(offlineService, "clearLocalProgress").mockResolvedValue();
    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          order: () => ({
            order: () => ({
              range: vi.fn().mockResolvedValue({
                data: [
                  {
                    code: "ACTIVE1",
                    author_id: "teacher-1",
                    school: "SD Negeri 2 Padangsambian",
                    config: makeExam("ACTIVE1", "PUBLISHED").config,
                    status: "PUBLISHED",
                    created_at: "2026-12-10T00:00:00.000Z",
                  },
                ],
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as any);

    const examsMap = await examService.getExams(
      {
        id: "teacher-1",
        fullName: "Guru",
        school: "SD Negeri 2 Padangsambian",
        accountType: "guru",
      },
      { includeQuestions: false },
    );

    expect(examsMap["ACTIVE1"]).toBeDefined();
    expect(examsMap["1KGPAR"]).toBeUndefined();
    expect(examsMap["DRF001"]).toBeDefined();
    expect((examService as any).teacherExamsMemoryCache["1KGPAR"]).toBeUndefined();
    expect(clearSpy).toHaveBeenCalledWith("teacher_exam_1KGPAR");
  });

  it("SQL migration defines teacher_delete_exam with SECURITY DEFINER and authenticated grants", () => {
    const sqlPath = path.resolve(process.cwd(), "calculate_and_submit_exam.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.teacher_delete_exam(");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.teacher_delete_exam(TEXT) FROM PUBLIC, anon;");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.teacher_delete_exam(TEXT) TO authenticated, service_role;");
  });
});
