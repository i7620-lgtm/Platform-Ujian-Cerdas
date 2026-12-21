// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const { mockCreateClient } = vi.hoisted(() => ({
  mockCreateClient: vi.fn(),
}));

vi.mock("@supabase/supabase-js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@supabase/supabase-js")>();
  return {
    ...actual,
    createClient: (...args: Parameters<typeof actual.createClient>) => {
      const impl = mockCreateClient.getMockImplementation();
      return impl ? impl(...args) : actual.createClient(...args);
    },
  };
});

import { getAuthorizedExamSolutions, invalidateExamCache } from "../shared/examContentCore";
import { examService } from "../services/exam";
import type { Question } from "../types";

describe("Solutions Cache Invalidation & Question Save Integrity", () => {
  beforeEach(() => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    mockCreateClient.mockReset();
    invalidateExamCache("SOL001");
  });

  afterEach(() => {
    invalidateExamCache("SOL001");
    vi.restoreAllMocks();
  });

  it("evicts memorySolutionsCache when invalidateExamCache is called", async () => {
    let currentAnswer = "A";
    mockCreateClient.mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockImplementation(async () => ({
              data: {
                code: "SOL001",
                status: "PUBLISHED",
                config: {
                  version: 1,
                  collaborators: [{ token: "tok-editor", role: "editor" }],
                },
                questions: [{ id: "q1", correctAnswer: currentAnswer }],
              },
              error: null,
            })),
          }),
        }),
      }),
    });

    const first = await getAuthorizedExamSolutions("SOL001", "", "tok-editor");
    expect(first.success).toBe(true);
    if (first.success) expect(first.solutions.q1.correctAnswer).toBe("A");

    currentAnswer = "B";
    // Still cached before invalidation
    const stillCached = await getAuthorizedExamSolutions("SOL001", "", "tok-editor");
    if (stillCached.success) expect(stillCached.solutions.q1.correctAnswer).toBe("A");

    // Evicted after invalidation
    invalidateExamCache("SOL001");
    const refreshed = await getAuthorizedExamSolutions("SOL001", "", "tok-editor");
    expect(refreshed.success).toBe(true);
    if (refreshed.success) expect(refreshed.solutions.q1.correctAnswer).toBe("B");
  });

  it("mirrors memorySolutionsCache eviction inside api/exam-content.ts", () => {
    const content = fs.readFileSync(path.resolve(process.cwd(), "api/exam-content.ts"), "utf8");
    expect(content).toContain("for (const k of Array.from(memorySolutionsCache.keys()))");
    expect(content).toContain("memorySolutionsCache.delete(k)");
  });

  it("parses flexible boolean values for trueFalseRows and preserves matchingPairs metadata in prepareQuestionsForSave", async () => {
    const questions = [
      {
        id: "tf1",
        questionType: "TRUE_FALSE",
        questionText: "Uji Benar/Salah",
        trueFalseRows: [
          { text: "Pernyataan 1", answer: "false", trueWeight: 2, falseWeight: 1 },
          { text: "Pernyataan 2", answer: "salah" },
          { text: "Pernyataan 3", answer: "0" },
          { text: "Pernyataan 4", answer: "benar" },
          { text: "Pernyataan 5", answer: "1" },
          { text: "Pernyataan 6", answer: false },
        ],
      },
      {
        id: "m1",
        questionType: "MATCHING",
        questionText: "Uji Menjodohkan",
        matchingPairs: [
          {
            left: "Kiri",
            right: "Kanan",
            leftChart: { type: "bar", data: [1, 2] },
            rightChart: { type: "line", data: [3, 4] },
            weight: 2.5,
          },
        ],
      },
    ] as unknown as Question[];

    const prepared = await (examService as any).prepareQuestionsForSave(questions, "SOL001");

    expect(prepared[0].trueFalseRows.map((r: any) => r.answer)).toEqual([
      false,
      false,
      false,
      true,
      true,
      false,
    ]);
    expect(prepared[0].trueFalseRows[0].trueWeight).toBe(2);
    expect(prepared[0].trueFalseRows[0].falseWeight).toBe(1);

    expect(prepared[1].matchingPairs[0].left).toBe("Kiri");
    expect(prepared[1].matchingPairs[0].right).toBe("Kanan");
    expect(prepared[1].matchingPairs[0].leftChart).toEqual({ type: "bar", data: [1, 2] });
    expect(prepared[1].matchingPairs[0].rightChart).toEqual({ type: "line", data: [3, 4] });
    expect(prepared[1].matchingPairs[0].weight).toBe(2.5);
  });
});
