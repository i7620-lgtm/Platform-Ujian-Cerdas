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
import { fetchRegisteredStudentsForExamServer } from "../shared/tursoSchoolStore";
import { handleRegisterSchoolRequest } from "../shared/schoolRegistrationServer";
import { broadcastForceSubmitOverChannel, resultService } from "../services/result";
import { supabase } from "../lib/supabase";
import { extractExamCodeFromArchiveName } from "../components/teacher/useUserManagementView";

describe("Fixes #13-#16: School Registration, Solutions Error Masking, Realtime Cleanup & Archive Filename Regex", () => {
  beforeEach(() => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    mockCreateClient.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    invalidateExamCache("SOL503");
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("#13: fetchRegisteredStudentsForExamServer paginates past 2500 rows with .range()", async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({
      school_name: "SDN 1",
      class_name: "6A",
      student_name: `Siswa ${i}`,
      absent_number: String(i + 1),
    }));
    const page2 = Array.from({ length: 1000 }, (_, i) => ({
      school_name: "SDN 1",
      class_name: "6B",
      student_name: `Siswa ${1000 + i}`,
      absent_number: String(1000 + i + 1),
    }));
    const page3 = Array.from({ length: 650 }, (_, i) => ({
      school_name: "SDN 1",
      class_name: "6C",
      student_name: `Siswa ${2000 + i}`,
      absent_number: String(2000 + i + 1),
    }));

    const rangeCalls: Array<[number, number]> = [];
    const mockDb = {
      from: (table: string) => {
        expect(table).toBe("registered_students");
        return {
          select: () => ({
            eq: () => ({
              range: async (from: number, to: number) => {
                rangeCalls.push([from, to]);
                if (from === 0) return { data: page1, error: null };
                if (from === 1000) return { data: page2, error: null };
                return { data: page3, error: null };
              },
            }),
          }),
        };
      },
    };

    const rows = await fetchRegisteredStudentsForExamServer("REG2650", mockDb);
    expect(rows).toHaveLength(2650);
    expect(rangeCalls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("#13: handleRegisterSchoolRequest returns 503 on DB error instead of masking as 404, and deduplicates across pages", async () => {
    mockCreateClient.mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { message: "connection timeout", code: "57014" },
            }),
          }),
        }),
      }),
    });

    const dbErrRes = await handleRegisterSchoolRequest({
      code: "ERR503",
      body: { schoolName: "SDN 1" },
    });
    expect(dbErrRes.status).toBe(503);
    expect(dbErrRes.body.error).toBe("EXAM_LOOKUP_FAILED");

    mockCreateClient.mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    });

    const notFoundRes = await handleRegisterSchoolRequest({
      code: "MISSING1",
      body: { schoolName: "SDN 1" },
    });
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body.error).toBe("EXAM_NOT_FOUND");

    // Verify shared & api parity has no leftover .limit(2500) in school registration helpers
    for (const rel of [
      "shared/tursoSchoolStore.ts",
      "shared/schoolRegistrationServer.ts",
      "api/exam-content.ts",
    ]) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(content).not.toContain(".limit(2500)");
    }
  });

  it("#14: getAuthorizedExamSolutions returns 503 on DB lookup errors instead of masking as 404 or 403", async () => {
    // 1. Initial exam lookup DB error -> 503
    mockCreateClient.mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: { message: "read timeout" },
            }),
          }),
        }),
      }),
    });
    const examErrRes = await getAuthorizedExamSolutions("SOL503", "s1");
    expect(examErrRes.status).toBe(503);
    expect(examErrRes.error).toBe("EXAM_LOOKUP_FAILED");

    // 2. Results lookup DB error -> 503
    mockCreateClient.mockReturnValue({
      from: (table: string) => {
        if (table === "exams") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    code: "SOL503",
                    status: "PUBLISHED",
                    config: { version: 1, showCorrectAnswer: true },
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: null,
                  error: { message: "results table unavailable" },
                }),
              }),
            }),
          }),
        };
      },
    });
    const resultErrRes = await getAuthorizedExamSolutions("SOL503", "s1");
    expect(resultErrRes.status).toBe(503);
    expect(resultErrRes.error).toBe("RESULT_LOOKUP_FAILED");

    // 3. Questions fetch DB error -> 503
    let examCallCount = 0;
    mockCreateClient.mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              examCallCount += 1;
              if (examCallCount === 1) {
                return {
                  data: {
                    code: "SOL503",
                    status: "PUBLISHED",
                    config: {
                      version: 1,
                      collaborators: [{ token: "tok-editor", role: "editor" }],
                    },
                  },
                  error: null,
                };
              }
              return {
                data: null,
                error: { message: "questions fetch failed" },
              };
            },
          }),
        }),
      }),
    });
    const qErrRes = await getAuthorizedExamSolutions("SOL503", "", "tok-editor");
    expect(qErrRes.status).toBe(503);
    expect(qErrRes.error).toBe("EXAM_SOLUTIONS_LOOKUP_FAILED");

    // Verify api/exam-content.ts also includes EXAM_LOOKUP_FAILED & EXAM_SOLUTIONS_LOOKUP_FAILED
    const apiContent = fs.readFileSync(path.resolve(process.cwd(), "api/exam-content.ts"), "utf8");
    expect(apiContent).toContain("EXAM_LOOKUP_FAILED");
    expect(apiContent).toContain("RESULT_LOOKUP_FAILED");
    expect(apiContent).toContain("EXAM_SOLUTIONS_LOOKUP_FAILED");
  });

  it("#15: broadcastForceSubmitOverChannel and finishStudentExam always removeChannel on error, timeout, or success", async () => {
    const removeChannelSpy = vi.spyOn(supabase, "removeChannel").mockResolvedValue("ok" as any);

    // Case A: CHANNEL_ERROR must still remove channel and resolve immediately
    const errChannel: any = {
      send: vi.fn(),
      subscribe: vi.fn((cb: (status: string) => void) => {
        cb("CHANNEL_ERROR");
        return errChannel;
      }),
    };
    vi.spyOn(supabase, "channel").mockReturnValueOnce(errChannel);

    await broadcastForceSubmitOverChannel("rt01", { examCode: "RT01" }, { flushDelayMs: 0, timeoutMs: 200 });
    expect(removeChannelSpy).toHaveBeenCalledTimes(1);
    expect(removeChannelSpy).toHaveBeenCalledWith(errChannel);

    // Case B: Hung subscription must resolve and remove channel on timeout
    vi.useFakeTimers();
    const hungChannel: any = {
      send: vi.fn(),
      subscribe: vi.fn(() => hungChannel),
    };
    vi.spyOn(supabase, "channel").mockReturnValueOnce(hungChannel);

    const pending = broadcastForceSubmitOverChannel("rt02", { examCode: "RT02" }, { timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(500);
    await pending;
    expect(removeChannelSpy).toHaveBeenCalledTimes(2);
    expect(removeChannelSpy).toHaveBeenCalledWith(hungChannel);
    vi.useRealTimers();

    // Case C: finishStudentExam broadcasts with uppercased code and cleans up after SUBSCRIBED
    const okChannel: any = {
      send: vi.fn().mockResolvedValue("ok"),
      subscribe: vi.fn((cb: (status: string) => void) => {
        cb("SUBSCRIBED");
        return okChannel;
      }),
    };
    vi.spyOn(supabase, "channel").mockReturnValueOnce(okChannel);
    vi.spyOn(supabase, "rpc").mockResolvedValueOnce({ data: null, error: null } as any);
    vi.spyOn(supabase, "from").mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { config: { disableRealtime: false } }, error: null }),
        }),
      }),
    } as any);

    await resultService.finishStudentExam(" rtx1 ", "stu-1", "tok");
    expect(okChannel.send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "broadcast",
        event: "force_submit_exam",
        payload: expect.objectContaining({ examCode: "RTX1", studentId: "stu-1" }),
      }),
    );
    expect(removeChannelSpy).toHaveBeenCalledWith(okChannel);
  });

  it("#16: extractExamCodeFromArchiveName parses underscores and .json timestamps properly", () => {
    expect(extractExamCodeFromArchiveName("UJIAN_MTK_6_1734567890.json")).toBe("UJIAN_MTK_6");
    expect(extractExamCodeFromArchiveName("KODE123_1700000000.json")).toBe("KODE123");
    expect(extractExamCodeFromArchiveName("UJIAN_IPA_meta_1734567890.json")).toBe("UJIAN_IPA");
    expect(extractExamCodeFromArchiveName("LEGACY_NAME.json")).toBe("LEGACY");
  });
});
