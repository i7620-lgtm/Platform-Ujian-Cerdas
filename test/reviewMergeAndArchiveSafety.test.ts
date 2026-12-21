// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { archiveService } from "../services/archive";
import { supabase } from "../lib/supabase";
import type { Exam, Result } from "../types";

describe("StudentResultPage Review Merge & Safe Archive Summary Replacement", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("merges solution items onto existing trueFalseRows and matchingPairs in StudentResultPage", () => {
    const content = fs.readFileSync(
      path.resolve(process.cwd(), "components/StudentResultPage.tsx"),
      "utf8",
    );

    expect(content).toContain("mergedTrueFalseRows");
    expect(content).toContain("mergedMatchingPairs");
    expect(content).toContain("origRightMatch?.rightChart");
    expect(content).not.toContain("matchingPairs: sol.matchingPairs ?? q.matchingPairs");
    expect(content).not.toContain("trueFalseRows: sol.trueFalseRows ?? q.trueFalseRows");
  });

  it("never deletes existing exam_summaries when new insert fails", async () => {
    const deleteSpy = vi.fn().mockReturnValue({
      in: vi.fn().mockResolvedValue({ error: null }),
      eq: vi.fn().mockResolvedValue({ error: null }),
    });
    const insertSpy = vi.fn().mockResolvedValue({
      error: { message: "insert failed", code: "500" },
    });

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "exam_summaries") {
        return {
          select: () => ({
            eq: vi.fn().mockResolvedValue({
              data: [
                {
                  id: 101,
                  school_name: "SDN A",
                  region: "Denpasar",
                  exam_type: "UTS",
                },
              ],
              error: null,
            }),
          }),
          insert: insertSpy,
          delete: deleteSpy,
        } as any;
      }
      return {} as any;
    });

    const exam = {
      code: "ARC001",
      authorSchool: "SDN A",
      status: "closed",
      config: { subject: "IPA", classLevel: "6", examType: "UAS", kkm: 75 },
      questions: [{ id: "q1", questionType: "MULTIPLE_CHOICE", correctAnswer: "A" }],
    } as unknown as Exam;
    const results = [
      {
        student: { studentId: "s1", fullName: "Ani", schoolName: "SDN A", className: "6A" },
        score: 100,
        answers: { q1: "A" },
      },
    ] as unknown as Result[];

    await expect(archiveService.registerLegacyArchive(exam, results)).rejects.toThrow(
      /Gagal menyimpan statistik ke database/,
    );
    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it("inserts new summaries first, deletes only old IDs after success, and does not copy another school's metadata", async () => {
    const callOrder: string[] = [];
    let insertedRows: Record<string, unknown>[] = [];
    const deletedIds: unknown[] = [];

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "exam_summaries") {
        return {
          select: () => ({
            eq: vi.fn().mockResolvedValue({
              data: [
                {
                  id: 201,
                  school_name: "SDN Lain",
                  region: "Gianyar",
                  exam_type: "TRYOUT_LAMA",
                },
              ],
              error: null,
            }),
          }),
          insert: vi.fn().mockImplementation(async (rows: Record<string, unknown>[]) => {
            callOrder.push("insert");
            insertedRows = rows;
            return { error: null };
          }),
          delete: () => ({
            in: vi.fn().mockImplementation(async (_col: string, ids: unknown[]) => {
              callOrder.push("delete_old");
              deletedIds.push(...ids);
              return { error: null };
            }),
          }),
        } as any;
      }
      return {} as any;
    });

    const exam = {
      code: "ARC002",
      authorSchool: "SDN Baru",
      status: "closed",
      config: { subject: "Matematika", classLevel: "6", examType: "UAS", kkm: 75 },
      questions: [{ id: "q1", questionType: "MULTIPLE_CHOICE", correctAnswer: "A" }],
    } as unknown as Exam;
    const results = [
      {
        student: { studentId: "s1", fullName: "Budi", schoolName: "SDN Baru", className: "6A" },
        score: 100,
        answers: { q1: "A" },
      },
    ] as unknown as Result[];

    await archiveService.registerLegacyArchive(exam, results);

    expect(callOrder).toEqual(["insert", "delete_old"]);
    expect(deletedIds).toEqual([201]);
    expect(insertedRows.length).toBe(1);
    expect(insertedRows[0].region).not.toBe("Gianyar");
    expect(insertedRows[0].exam_type).toBe("UAS");
  });
});
