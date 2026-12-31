// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
import { supabase } from "../lib/supabase";

describe("Solutions endpoint leak protection", () => {
  const baseQuestions = [
    {
      id: "q1",
      questionText: "1 + 1 = ?",
      correctAnswer: "2",
      explanation: "Penjumlahan dasar",
      solutionSteps: "1 ditambah 1 menghasilkan 2.",
      trueFalseRows: [{ text: "2 adalah genap", answer: "BENAR" }],
      matchingPairs: [{ left: "1+1", right: "2" }],
    },
  ];

  let currentConfig: Record<string, any>;
  let currentResult: Record<string, any> | null;

  const buildChain = (row: any) => {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: () => Promise.resolve({ data: row, error: null }),
    };
    return chain;
  };

  beforeEach(() => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    invalidateExamCache("LEAK01");
    mockCreateClient.mockReset();
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    currentConfig = {
      version: 1,
      showResultToStudent: true,
      showCorrectAnswer: false,
      showHints: false,
      showSolutionSteps: false,
      collaborators: [{ token: "tok-editor", role: "editor", label: "Editor" }],
    };

    currentResult = {
      id: 77,
      status: "completed",
      device_id: "dev-student-1",
      answers: { _deviceId: "dev-student-1" },
    };

    mockCreateClient.mockReturnValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
      from: (table: string) => {
        if (table === "exams") {
          return buildChain({
            code: "LEAK01",
            status: "PUBLISHED",
            config: currentConfig,
            questions: baseQuestions,
          });
        }
        if (table === "results") {
          return buildChain(currentResult);
        }
        return buildChain(null);
      },
    });
  });

  it("denies completed student when only showResultToStudent is enabled", async () => {
    const res = await getAuthorizedExamSolutions("LEAK01", "stu-1", undefined, {
      deviceId: "dev-student-1",
      resultId: "77",
    });

    expect(res.success).toBe(false);
    expect(res.status).toBe(403);
    expect(res.error).toBe("SOLUTIONS_DISABLED_BY_TEACHER");
  });

  it("denies completed student when only showHints is enabled", async () => {
    currentConfig.showHints = true;
    const res = await getAuthorizedExamSolutions("LEAK01", "stu-1", undefined, {
      deviceId: "dev-student-1",
      resultId: "77",
    });

    expect(res.success).toBe(false);
    expect(res.status).toBe(403);
    expect(res.error).toBe("SOLUTIONS_DISABLED_BY_TEACHER");
  });

  it("denies force_closed student even when showCorrectAnswer and showSolutionSteps are enabled", async () => {
    currentConfig.showCorrectAnswer = true;
    currentConfig.showSolutionSteps = true;
    currentResult = {
      id: 77,
      status: "force_closed",
      device_id: "dev-student-1",
      answers: { _deviceId: "dev-student-1" },
    };

    const res = await getAuthorizedExamSolutions("LEAK01", "stu-1", undefined, {
      deviceId: "dev-student-1",
      resultId: "77",
    });

    expect(res.success).toBe(false);
    expect(res.status).toBe(403);
    expect(res.error).toBe("ACCESS_DENIED_EXAM_NOT_COMPLETED");
  });

  it("returns only explanation and solutionSteps when showSolutionSteps is enabled without showCorrectAnswer", async () => {
    currentConfig.showSolutionSteps = true;
    currentConfig.showCorrectAnswer = false;

    const studentRes = await getAuthorizedExamSolutions("LEAK01", "stu-1", undefined, {
      deviceId: "dev-student-1",
      resultId: "77",
    });

    expect(studentRes.success).toBe(true);
    expect(studentRes.solutions?.q1).toEqual({
      explanation: "Penjumlahan dasar",
      solutionSteps: "1 ditambah 1 menghasilkan 2.",
    });
    expect(studentRes.solutions?.q1.correctAnswer).toBeUndefined();
    expect(studentRes.solutions?.q1.trueFalseRows).toBeUndefined();
    expect(studentRes.solutions?.q1.matchingPairs).toBeUndefined();

    // Ensure cached entry was NOT poisoned when editor requests solutions afterward
    const editorRes = await getAuthorizedExamSolutions("LEAK01", "", "tok-editor");
    expect(editorRes.success).toBe(true);
    expect(editorRes.solutions?.q1.correctAnswer).toBe("2");
    expect(editorRes.solutions?.q1.trueFalseRows).toEqual([{ text: "2 adalah genap", answer: "BENAR" }]);
    expect(editorRes.solutions?.q1.matchingPairs).toEqual([{ left: "1+1", right: "2" }]);
  });

  it("returns only answer keys when showCorrectAnswer is enabled without showSolutionSteps", async () => {
    currentConfig.showCorrectAnswer = true;
    currentConfig.showSolutionSteps = false;

    const studentRes = await getAuthorizedExamSolutions("LEAK01", "stu-1", undefined, {
      deviceId: "dev-student-1",
      resultId: "77",
    });

    expect(studentRes.success).toBe(true);
    expect(studentRes.solutions?.q1).toEqual({
      correctAnswer: "2",
      trueFalseRows: [{ text: "2 adalah genap", answer: "BENAR" }],
      matchingPairs: [{ left: "1+1", right: "2" }],
    });
    expect(studentRes.solutions?.q1.explanation).toBeUndefined();
    expect(studentRes.solutions?.q1.solutionSteps).toBeUndefined();
  });

  it("applies the same restrictions in examService.getExamSolutions Supabase fallback", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "exams") {
        return buildChain({
          config: currentConfig,
          questions: baseQuestions,
        });
      }
      if (table === "results") {
        return buildChain(currentResult);
      }
      return buildChain(null);
    });

    // Only showResultToStudent: denied
    expect(
      await examService.getExamSolutions("LEAK01", "stu-1", undefined, {
        deviceId: "dev-student-1",
        resultId: "77",
      }),
    ).toBeNull();

    // force_closed even with showCorrectAnswer: denied
    currentConfig.showCorrectAnswer = true;
    currentConfig.showSolutionSteps = true;
    currentResult = { ...currentResult!, status: "force_closed" };
    expect(
      await examService.getExamSolutions("LEAK01", "stu-1", undefined, {
        deviceId: "dev-student-1",
        resultId: "77",
      }),
    ).toBeNull();

    // Completed with only showSolutionSteps: strips answer keys
    currentConfig.showCorrectAnswer = false;
    currentConfig.showSolutionSteps = true;
    currentResult = { ...currentResult!, status: "completed" };
    const filtered = await examService.getExamSolutions("LEAK01", "stu-1", undefined, {
      deviceId: "dev-student-1",
      resultId: "77",
    });
    expect(filtered?.q1).toEqual({
      explanation: "Penjumlahan dasar",
      solutionSteps: "1 ditambah 1 menghasilkan 2.",
    });
    expect(filtered?.q1.correctAnswer).toBeUndefined();

    // Editor token still receives complete package
    const editor = await examService.getExamSolutions("LEAK01", "monitor", "tok-editor");
    expect(editor?.q1.correctAnswer).toBe("2");
    expect(editor?.q1.solutionSteps).toBe("1 ditambah 1 menghasilkan 2.");
  });

  it("keeps Vercel api/exam-content.ts and StudentResultPage.tsx synced with the tightened rules", () => {
    const apiSrc = fs.readFileSync(path.resolve(process.cwd(), "api/exam-content.ts"), "utf8");
    const solStart = apiSrc.indexOf("async function getAuthorizedExamSolutions(");
    const solEnd = apiSrc.indexOf("function deriveTursoExamKeyBytes(", solStart);
    expect(solStart).toBeGreaterThan(-1);
    expect(solEnd).toBeGreaterThan(solStart);
    const solBody = apiSrc.slice(solStart, solEnd);

    expect(solBody).not.toContain("config.showResultToStudent");
    expect(solBody).not.toContain("config.showHints");
    expect(solBody).not.toContain("result.status === 'force_closed'");
    expect(solBody).toContain("result && result.status === 'completed'");
    expect(solBody).toContain("filterForCaller");

    const resultPageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/StudentResultPage.tsx"),
      "utf8",
    );
    const fetchStart = resultPageSrc.indexOf("const shouldFetchSolutions");
    const fetchEnd = resultPageSrc.indexOf(".getExamSolutions(", fetchStart);
    expect(fetchStart).toBeGreaterThan(-1);
    expect(fetchEnd).toBeGreaterThan(fetchStart);
    const fetchBlock = resultPageSrc.slice(fetchStart, fetchEnd);

    expect(fetchBlock).not.toContain("showResultToStudent");
    expect(fetchBlock).not.toContain("showHints");
    expect(fetchBlock).not.toContain("force_closed");
    expect(fetchBlock).toContain('currentResult.status !== "completed"');
  });
});
