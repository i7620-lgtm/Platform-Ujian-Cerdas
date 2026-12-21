// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mockCreateClient = vi.fn();

vi.mock("@supabase/supabase-js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@supabase/supabase-js")>();
  return {
    ...actual,
    createClient: (...args: any[]) => mockCreateClient(...args),
  };
});

import { handleExamWarmRequest, invalidateExamCache } from "../shared/examContentCore";
import { handleExamDeleteRequest } from "../shared/tursoServerCore";

function restoreEnv(key: string, prev: string | undefined) {
  if (prev === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = prev;
  }
}

describe("Warm Cache Push & Turso Exam Delete Authorization", () => {
  const envSnapshot: Record<string, string | undefined> = {};

  beforeEach(() => {
    envSnapshot.CRON_SECRET = process.env.CRON_SECRET;
    envSnapshot.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    envSnapshot.TURSO_DATABASE_URL = process.env.TURSO_DATABASE_URL;
    envSnapshot.TURSO_AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN;
    envSnapshot.VITE_TURSO_DATABASE_URL = process.env.VITE_TURSO_DATABASE_URL;
    envSnapshot.TURSO_URL = process.env.TURSO_URL;
    envSnapshot.VITE_TURSO_URL = process.env.VITE_TURSO_URL;
    envSnapshot.TURSO_READ_TOKEN = process.env.TURSO_READ_TOKEN;
    envSnapshot.VITE_TURSO_READ_TOKEN = process.env.VITE_TURSO_READ_TOKEN;

    delete process.env.CRON_SECRET;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.TURSO_DATABASE_URL;
    delete process.env.TURSO_AUTH_TOKEN;
    delete process.env.VITE_TURSO_DATABASE_URL;
    delete process.env.TURSO_URL;
    delete process.env.VITE_TURSO_URL;
    delete process.env.TURSO_READ_TOKEN;
    delete process.env.VITE_TURSO_READ_TOKEN;
    mockCreateClient.mockReset();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(envSnapshot)) {
      restoreEnv(k, v);
    }
    invalidateExamCache("WARM01");
    invalidateExamCache("DEL001");
    vi.restoreAllMocks();
  });

  it("blocks unauthenticated POST /warm examBundle push with 401", async () => {
    const res = await handleExamWarmRequest({
      code: "WARM01",
      method: "POST",
      examBundle: {
        code: "WARM01",
        status: "PUBLISHED",
        version: 2,
        config: { subject: "Matematika" },
        questions: [{ id: "q1", questionText: "Palsu?" }],
      },
    });

    expect(res.status).toBe(401);
    expect(res.body?.error).toBe("UNAUTHORIZED_WARM_PUSH_REQUIRED");
    expect(res.body?.warmed).toBe(false);
  });

  it("allows POST /warm examBundle push with valid internal CRON_SECRET and rejects code mismatch", async () => {
    process.env.CRON_SECRET = "internal-warm-secret-xyz";

    const mismatchRes = await handleExamWarmRequest({
      code: "WARM01",
      method: "POST",
      bearerToken: "internal-warm-secret-xyz",
      examBundle: {
        code: "OTHER1",
        status: "PUBLISHED",
        version: 2,
        config: { subject: "Matematika" },
        questions: [{ id: "q1", questionText: "Asli" }],
      },
    });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.body?.error).toBe("EXAM_BUNDLE_CODE_MISMATCH");

    const okRes = await handleExamWarmRequest({
      code: "WARM01",
      method: "POST",
      bearerToken: "internal-warm-secret-xyz",
      examBundle: {
        code: "WARM01",
        status: "PUBLISHED",
        version: 2,
        config: { subject: "Matematika" },
        questions: [{ id: "q1", questionText: "Asli" }],
      },
    });
    expect(okRes.status).toBe(200);
    expect(okRes.body?.warmed).toBe(true);
    expect(okRes.body?.source).toBe("publish_push");
  });

  it("rejects POST /warm examBundle push when bearer token fails teacher write check", async () => {
    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "attacker-id" } }, error: null }),
      },
      from: (table: string) => {
        if (table === "exams") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: {
                    code: "WARM01",
                    author_id: "owner-id",
                    school: "SDN A",
                    config: { collaborators: [] },
                    questions: [],
                    status: "PUBLISHED",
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
              maybeSingle: vi.fn().mockResolvedValue({
                data: { role: "guru", school: "SDN B" },
                error: null,
              }),
            }),
          }),
        };
      },
    };
    mockCreateClient.mockReturnValue(fakeClient);

    const res = await handleExamWarmRequest({
      code: "WARM01",
      method: "POST",
      bearerToken: "jwt-attacker",
      examBundle: {
        code: "WARM01",
        status: "PUBLISHED",
        version: 99,
        config: { subject: "Palsu" },
        questions: [{ id: "q1", questionText: "Diracuni" }],
      },
    });

    expect(res.status).toBe(403);
    expect(res.body?.error).toBe("FORBIDDEN_NOT_EXAM_OWNER");
    expect(res.body?.warmed).toBe(false);
  });

  it("refuses Turso deletion when exam row is hidden/missing and caller is not super_admin", async () => {
    process.env.TURSO_DATABASE_URL = "https://example-turso.turso.io";
    process.env.TURSO_AUTH_TOKEN = "rw-dummy-token";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ results: [] }), { status: 200 }),
    );

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "teacher-b" } }, error: null }),
      },
      from: (table: string) => {
        if (table === "exams") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { role: "guru", school: "SDN B" },
                error: null,
              }),
            }),
          }),
        };
      },
    };
    mockCreateClient.mockReturnValue(fakeClient);

    const res = await handleExamDeleteRequest({
      code: "DEL001",
      bearerToken: "jwt-teacher-b",
    });

    expect(res.status).toBe(404);
    expect(res.body?.success).toBe(false);
    expect(res.body?.tursoDeleted).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("allows super_admin to delete Turso row when exam row is missing without falsely claiming sqlDeleted", async () => {
    process.env.TURSO_DATABASE_URL = "https://example-turso.turso.io";
    process.env.TURSO_AUTH_TOKEN = "rw-dummy-token";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(JSON.stringify({ results: [{ type: "ok" }] }), { status: 200 }),
    );

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "admin-1" } }, error: null }),
      },
      from: (table: string) => {
        if (table === "exams") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { role: "super_admin", school: "PUSAT" },
                error: null,
              }),
            }),
          }),
        };
      },
    };
    mockCreateClient.mockReturnValue(fakeClient);

    const res = await handleExamDeleteRequest({
      code: "DEL001",
      bearerToken: "jwt-super-admin",
    });

    expect(res.status).toBe(200);
    expect(res.body?.success).toBe(true);
    expect(res.body?.tursoDeleted).toBe(true);
    expect(res.body?.sqlDeleted).toBe(false);
    expect(res.body?.reason).toBe("NO_SERVICE_ROLE");
    expect(fetchSpy).toHaveBeenCalled();
  });

  it("returns 503 without deleting Turso when exam lookup fails for non-super_admin", async () => {
    process.env.TURSO_DATABASE_URL = "https://example-turso.turso.io";
    process.env.TURSO_AUTH_TOKEN = "rw-dummy-token";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ results: [] }), { status: 200 }),
    );

    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: "teacher-b" } }, error: null }),
      },
      from: (table: string) => {
        if (table === "exams") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: { message: "RLS/DB timeout" } }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { role: "guru", school: "SDN B" },
                error: null,
              }),
            }),
          }),
        };
      },
    };
    mockCreateClient.mockReturnValue(fakeClient);

    const res = await handleExamDeleteRequest({
      code: "DEL001",
      bearerToken: "jwt-teacher-b",
    });

    expect(res.status).toBe(503);
    expect(res.body?.error).toBe("EXAM_LOOKUP_FAILED");
    expect(res.body?.tursoDeleted).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("mirrors warm auth and delete authorization guards in api/exam-content.ts", () => {
    const apiPath = path.resolve(process.cwd(), "api/exam-content.ts");
    const content = fs.readFileSync(apiPath, "utf8");

    expect(content).toContain("UNAUTHORIZED_WARM_PUSH_REQUIRED");
    expect(content).toContain("isValidInternalWarmSecret");
    expect(content).toContain("EXAM_BUNDLE_CODE_MISMATCH");
    expect(content).toContain("EXAM_NOT_FOUND_OR_FORBIDDEN");
    expect(content).toContain("EXAM_LOOKUP_FAILED");
  });
});
