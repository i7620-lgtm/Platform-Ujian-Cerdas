// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import finalizeHandler, {
  verifyCronAuthorization,
} from "../api/cron/finalize-expired-exams";
import { supabase } from "../lib/supabase";
import { resultService } from "../services/result";

function restoreEnv(key: string, prev: string | undefined) {
  if (prev === undefined) delete process.env[key];
  else process.env[key] = prev;
}

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  return {
    res: {
      setHeader(k: string, v: string) {
        headers[k] = v;
      },
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(data: unknown) {
        body = data;
        return this;
      },
    },
    getStatus: () => statusCode,
    getBody: () => body as Record<string, any>,
    getHeaders: () => headers,
  };
}

describe("Cron /api/cron/finalize-expired-exams & Server Auto-Finalize", () => {
  it("verifies Bearer CRON_SECRET safely", () => {
    expect(verifyCronAuthorization("Bearer super-secret-123", "super-secret-123")).toBe(true);
    expect(verifyCronAuthorization("bearer super-secret-123", "super-secret-123")).toBe(true);
    expect(verifyCronAuthorization("Bearer wrong", "super-secret-123")).toBe(false);
    expect(verifyCronAuthorization("Basic super-secret-123", "super-secret-123")).toBe(false);
    expect(verifyCronAuthorization("", "super-secret-123")).toBe(false);
    expect(verifyCronAuthorization("Bearer super-secret-123", "")).toBe(false);
  });

  it("enforces method, CRON_SECRET, auth, and Supabase server env before calling RPC", async () => {
    const prevCronSecret = process.env.CRON_SECRET;
    const prevSupaUrl = process.env.SUPABASE_URL;
    const prevViteUrl = process.env.VITE_SUPABASE_URL;
    const prevServiceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const originalFetch = globalThis.fetch;

    try {
      // 1. Disallow DELETE
      const m405 = createMockRes();
      await finalizeHandler({ method: "DELETE", headers: {} }, m405.res);
      expect(m405.getStatus()).toBe(405);

      // 2. Missing CRON_SECRET -> 503
      delete process.env.CRON_SECRET;
      const m503 = createMockRes();
      await finalizeHandler({ method: "GET", headers: {} }, m503.res);
      expect(m503.getStatus()).toBe(503);
      expect(m503.getBody().error).toBe("CRON_SECRET_NOT_CONFIGURED");

      // 3. Unauthorized token -> 401
      process.env.CRON_SECRET = "my-cron-secret-value";
      const m401 = createMockRes();
      await finalizeHandler(
        { method: "GET", headers: { authorization: "Bearer bad-token" } },
        m401.res,
      );
      expect(m401.getStatus()).toBe(401);
      expect(m401.getBody().error).toBe("UNAUTHORIZED");

      // 4. Missing SUPABASE_SERVICE_ROLE_KEY -> 503
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      const mMissingKey = createMockRes();
      await finalizeHandler(
        { method: "GET", headers: { authorization: "Bearer my-cron-secret-value" } },
        mMissingKey.res,
      );
      expect(mMissingKey.getStatus()).toBe(503);
      expect(mMissingKey.getBody().error).toBe("SUPABASE_SERVER_CONFIG_MISSING");

      // 5. Authorized valid execution -> calls auto_finalize_expired_exams RPC
      process.env.SUPABASE_URL = "https://example-proj.supabase.co";
      process.env.SUPABASE_SERVICE_ROLE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid_mock_service_role_key";

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input)).toBe(
          "https://example-proj.supabase.co/rest/v1/rpc/auto_finalize_expired_exams",
        );
        expect(init?.method).toBe("POST");
        const parsed = JSON.parse(String(init?.body || "{}"));
        expect(parsed).toEqual({ p_exam_code: "EXAM01", p_limit: 500 });
        return new Response(
          JSON.stringify({ success: true, scanned_count: 12, finalized_count: 3 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const m200 = createMockRes();
      await finalizeHandler(
        {
          method: "GET",
          url: "/api/cron/finalize-expired-exams?examCode=exam01&limit=500",
          headers: { authorization: "Bearer my-cron-secret-value" },
        },
        m200.res,
      );
      expect(m200.getStatus()).toBe(200);
      expect(m200.getBody().success).toBe(true);
      expect(m200.getBody().result).toEqual({
        success: true,
        scanned_count: 12,
        finalized_count: 3,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = originalFetch;
      restoreEnv("CRON_SECRET", prevCronSecret);
      restoreEnv("SUPABASE_URL", prevSupaUrl);
      restoreEnv("VITE_SUPABASE_URL", prevViteUrl);
      restoreEnv("SUPABASE_SERVICE_ROLE_KEY", prevServiceRole);
    }
  });

  it("finishAllExams uses teacher_finish_all_exams RPC and falls back cleanly only when RPC is missing", async () => {
    const rpcSpy = vi.spyOn(supabase, "rpc").mockResolvedValueOnce({
      data: { success: true, updated_count: 4 },
      error: null,
    } as any);
    const fromSpy = vi.spyOn(supabase, "from");

    await resultService.finishAllExams(" mtk01 ", "proc-tok");
    expect(rpcSpy).toHaveBeenCalledWith("teacher_finish_all_exams", {
      p_exam_code: "MTK01",
      p_proctor_token: "proc-tok",
    });
    expect(fromSpy).not.toHaveBeenCalled();

    rpcSpy.mockResolvedValueOnce({
      data: null,
      error: { code: "PGRST202", message: "Could not find the function public.teacher_finish_all_exams" },
    } as any);
    const inMock = vi.fn().mockResolvedValue({ error: null });
    const eqMock = vi.fn().mockReturnValue({ in: inMock });
    const updateMock = vi.fn().mockReturnValue({ eq: eqMock });
    fromSpy.mockReturnValue({ update: updateMock } as any);

    await resultService.finishAllExams("mtk02");
    expect(fromSpy).toHaveBeenCalledWith("results");
    expect(updateMock).toHaveBeenCalledWith({ status: "completed" });
    expect(eqMock).toHaveBeenCalledWith("exam_code", "MTK02");
    expect(inMock).toHaveBeenCalledWith("status", ["in_progress", "force_closed"]);
  });

  it("SQL migration defines authoritative grading on finish, finish_all, and restricted auto_finalize_expired_exams", () => {
    const sqlPath = path.resolve(process.cwd(), "calculate_and_submit_exam.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.teacher_finish_all_exams(");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.teacher_finish_all_exams(TEXT, TEXT) TO anon, authenticated;");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.auto_finalize_expired_exams(");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.auto_finalize_expired_exams(TEXT, INT) FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.auto_finalize_expired_exams(TEXT, INT) TO service_role;");
    expect(sql).toContain("cron.schedule(");
    expect(sql).toContain("uc_auto_finalize_expired_exams");
    expect(sql).toMatch(/WHERE id = v_result_id\s+AND \(exam_code = v_exam_code OR UPPER\(TRIM\(exam_code\)\) = v_clean_code\)\s+AND student_id = p_student_id/s);
    expect(sql).toContain("v_attempted := GREATEST(0, v_total_questions - v_rounded_unanswered);");
    expect(sql).toContain("v_rounded_correct := LEAST(v_attempted, GREATEST(0, ROUND(v_correct_count)::INT));");
    expect(sql).toContain("v_rounded_wrong := GREATEST(0, v_attempted - v_rounded_correct);");
    expect(sql).toContain("'correct_answers', v_rounded_correct");
    expect(sql).toContain("'wrong_answers', v_rounded_wrong");
    expect(sql).toContain("jsonb_array_length(p_activity_log) > 0");
    expect(sql).toContain("v_found_row BOOLEAN := FALSE;");
    expect(sql).not.toContain("IF v_row.id IS NULL THEN");
    expect(sql).toContain("to_char(v_iso_ts AT TIME ZONE v_iana_tz, 'YYYY-MM-DD')");
    expect(sql).not.toContain("WHERE (c->>'token') = v_clean_token");
    expect(sql).toContain("FROM jsonb_each_text(v_ans_obj) AS kv");
    expect(sql).toContain("v_row_ans IS NULL OR public._uc_parse_bool(v_ans_obj->>v_idx::TEXT) IS DISTINCT FROM v_row_ans");
    expect(sql).toContain("p_status NOT IN ('in_progress', 'completed', 'force_closed')");
  });
});

