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
import { verifyTeacherOrProctorBypass } from "../shared/tursoServerCore";
import { examService } from "../services/exam";
import { supabase } from "../lib/supabase";

describe("Monitor Solutions & Public Role Bypass Authorization", () => {
  const sampleExam = {
    code: "SEC001",
    author_id: "teacher-1",
    school: "SDN 1",
    status: "PUBLISHED",
    config: {
      version: 1,
      enablePublicStream: true,
      showCorrectAnswer: true,
      collaborators: [
        { token: "tok-public", role: "public", label: "Publik" },
        { token: "tok-viewer", role: "viewer", label: "Pengawas" },
        { token: "tok-editor", role: "editor", label: "Editor" },
      ],
    },
    questions: [
      {
        id: "q1",
        questionText: "1 + 1 = ?",
        correctAnswer: "2",
        explanation: "Satu tambah satu sama dengan dua",
      },
    ],
  };

  beforeEach(() => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    mockCreateClient.mockReset();
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreateClient.mockReturnValue({
      auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }) },
      from: (table: string) => {
        if (table === "exams") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: sampleExam, error: null }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        };
      },
    });
  });

  afterEach(() => {
    invalidateExamCache("SEC001");
    vi.restoreAllMocks();
  });

  it("denies unauthenticated studentId='monitor' solutions even when enablePublicStream is true", async () => {
    const res = await getAuthorizedExamSolutions("SEC001", "monitor");
    expect(res.success).toBe(false);
    expect(res.status).toBe(403);
    expect(res.error).toBe("ACCESS_DENIED_EXAM_NOT_COMPLETED");
  });

  it("denies public and viewer role tokens and allows only editor token for solutions", async () => {
    const publicRes = await getAuthorizedExamSolutions("SEC001", "monitor", "tok-public");
    expect(publicRes.success).toBe(false);
    expect(publicRes.status).toBe(403);

    const viewerRes = await getAuthorizedExamSolutions("SEC001", "monitor", "tok-viewer");
    expect(viewerRes.success).toBe(false);
    expect(viewerRes.status).toBe(403);

    const editorRes = await getAuthorizedExamSolutions("SEC001", "", "tok-editor");
    expect(editorRes.success).toBe(true);
    if (editorRes.success) {
      expect(editorRes.solutions.q1.correctAnswer).toBe("2");
    }
  });

  it("blocks role='public' from bypassing schedule gate and key access in verifyTeacherOrProctorBypass", async () => {
    expect(await verifyTeacherOrProctorBypass({ code: "SEC001", proctorToken: "tok-public" })).toBe(false);
    expect(await verifyTeacherOrProctorBypass({ code: "SEC001", proctorToken: "tok-viewer" })).toBe(true);
    expect(await verifyTeacherOrProctorBypass({ code: "SEC001", proctorToken: "tok-editor" })).toBe(true);
  });

  it("denies unauthenticated monitor, public, and viewer tokens while allowing editor token in examService.getExamSolutions fallback", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("edge unavailable"));
    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: sampleExam, error: null }),
        }),
      }),
    } as any);

    expect(await examService.getExamSolutions("SEC001", "monitor")).toBeNull();
    expect(await examService.getExamSolutions("SEC001", "monitor", "tok-public")).toBeNull();
    expect(await examService.getExamSolutions("SEC001", "monitor", "tok-viewer")).toBeNull();

    const editorSolutions = await examService.getExamSolutions("SEC001", "monitor", "tok-editor");
    expect(editorSolutions?.q1?.correctAnswer).toBe("2");
  });

  it("never exposes monitor answer bypass or public role bypass in api/exam-content.ts", () => {
    const apiPath = path.resolve(process.cwd(), "api/exam-content.ts");
    const content = fs.readFileSync(apiPath, "utf8");

    expect(content).not.toContain("studentId === 'monitor' && config.enablePublicStream");
    expect(content).not.toContain("c?.role === 'public'");
  });
});
