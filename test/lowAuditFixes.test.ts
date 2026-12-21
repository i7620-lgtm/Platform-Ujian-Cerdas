// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

describe("Low-priority audit fixes", () => {
  it("keeps Sheet1 in classes/targetClassTags when it has students and skips empty Sheet1", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/studentDataUtils.ts"),
      "utf8",
    );
    expect(src).toContain("let sheetStudentCount = 0;");
    expect(src).toContain('(className !== "Sheet1" || sheetStudentCount > 0)');

    // Also sanity-check XLSX sheet_to_json assumption used in parseStudentExcelFile
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["Nomor Absen", "Nama Lengkap"],
      [1, "Ani"],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
    expect(wb.SheetNames).toEqual(["Sheet1"]);
  });

  it("filters expired or closed exams inside WHERE clause before LIMIT in auto_finalize_expired_exams", () => {
    const sqlSrc = fs.readFileSync(
      path.resolve(process.cwd(), "calculate_and_submit_exam.sql"),
      "utf8",
    );
    const fnStart = sqlSrc.indexOf("CREATE OR REPLACE FUNCTION public.auto_finalize_expired_exams");
    const fnEnd = sqlSrc.indexOf("REVOKE ALL ON FUNCTION public.auto_finalize_expired_exams", fnStart);
    const fnBody = sqlSrc.slice(fnStart, fnEnd);

    const whereDeadlineIdx = fnBody.indexOf("NOW() > (public._uc_compute_student_deadline(");
    const orderIdx = fnBody.indexOf("ORDER BY r.updated_at ASC");
    const limitIdx = fnBody.indexOf("LIMIT v_safe_limit");

    expect(whereDeadlineIdx).toBeGreaterThan(-1);
    expect(whereDeadlineIdx).toBeLessThan(orderIdx);
    expect(limitIdx).toBeGreaterThan(orderIdx);
  });

  it("gates detailed Turso diagnostics behind constant-time CRON_SECRET bearer auth in /api/health", () => {
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), "server.ts"), "utf8");
    expect(serverSrc).toContain("crypto.timingSafeEqual(");
    expect(serverSrc).toContain("checkTurso && isAuthorizedDiag");
    expect(serverSrc).toContain("process.env.CRON_SECRET");
  });

  it("escapes fallback kisi-kisi indicator text and uses local date for AnalyticsView CSV export", () => {
    const kisiSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "components/teacher/modals/berlangsung/PrintKisiKisiModal.tsx",
      ),
      "utf8",
    );
    expect(kisiSrc).toContain("const escapeHtmlText =");
    expect(kisiSrc).toContain("const safeCategory = escapeHtmlText(");
    expect(kisiSrc).toContain("const safeSnippet = escapeHtmlText(snippet);");

    const analyticsSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/views/AnalyticsView.tsx"),
      "utf8",
    );
    expect(analyticsSrc).not.toContain("new Date().toISOString().slice(0, 10)");
    expect(analyticsSrc).toContain("now.getFullYear()");
    expect(analyticsSrc).toContain("now.getMonth() + 1");
    expect(analyticsSrc).toContain("now.getDate()");
  });

  it("gates Vercel api/health diagnostics and Turso ping behind constant-time CRON_SECRET bearer auth", async () => {
    const prevEnv = { ...process.env };
    const { default: healthHandler } = await import("../api/health");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ results: [{ type: "ok" }] }), { status: 200 }),
    );
    const makeRes = () => {
      let body: any = null;
      const res = {
        setHeader: vi.fn(),
        status: () => res,
        json: (b: any) => {
          body = b;
          return res;
        },
        end: () => res,
        getBody: () => body,
      };
      return res;
    };

    try {
      process.env.TURSO_DATABASE_URL = "https://example.turso.io";
      process.env.TURSO_AUTH_TOKEN = "eyJhbGciOiJub25lIn0.eyJhIjoicncifQ.sig";
      process.env.TURSO_EXAM_SECRET = "supersecretvalue1234567890";
      process.env.SUPABASE_SERVICE_ROLE_KEY = "x".repeat(40);
      process.env.CRON_SECRET = "cronsecret123";

      const unauthRes = makeRes();
      await healthHandler(
        { method: "GET", url: "/api/health?check=turso", query: { check: "turso" }, headers: {} },
        unauthRes,
      );
      expect(unauthRes.getBody().status).toBe("ok");
      expect(unauthRes.getBody().turso).toBeUndefined();
      expect(fetchSpy).not.toHaveBeenCalled();

      const authRes = makeRes();
      await healthHandler(
        {
          method: "GET",
          url: "/api/health?check=turso",
          query: { check: "turso" },
          headers: { authorization: "Bearer cronsecret123" },
        },
        authRes,
      );
      expect(authRes.getBody().turso?.pingAttempted).toBe(true);
      expect(authRes.getBody().turso?.pingOk).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
      process.env = prevEnv;
    }
  });

  it("sanitizes q.kisiKisi in KisiKisiModal and mirrors 24:00 handling in api/exam-content.ts", () => {
    const kisiModalSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/KisiKisiModal.tsx"),
      "utf8",
    );
    expect(kisiModalSrc).toContain('import { sanitizeHtml } from "./examUtils";');
    expect(kisiModalSrc).toContain("renderMathInHtml(sanitizeHtml(q.kisiKisi, { forPrint: true }))");
    expect(kisiModalSrc).toContain("!isInfoQuestionType(q)");

    const examContentSrc = fs.readFileSync(
      path.resolve(process.cwd(), "api/exam-content.ts"),
      "utf8",
    );
    expect(examContentSrc).toContain("isEndOfDay: true");
    expect(examContentSrc).toContain("return isEndOfDay ? ms + 24 * 60 * 60 * 1000 : ms;");
  });

  it("separates multi-school same-named classes in parseStudentDataExcel and handles 24:00 in SQL timestamp parser", async () => {
    const { parseStudentDataExcel } = await import("../components/teacher/studentDataUtils");
    const wb = XLSX.utils.book_new();
    const s1 = XLSX.utils.aoa_to_sheet([
      ["Nama sekolah", "SDN 1"],
      ["Nama kelas", "6A"],
      ["nomor absen", "nama siswa"],
      ["1", "Ani"],
      ["2", "Budi"],
    ]);
    const s2 = XLSX.utils.aoa_to_sheet([
      ["Nama sekolah", "SDN 2"],
      ["Nama kelas", "6A"],
      ["nomor absen", "nama siswa"],
      ["1", "Cici"],
    ]);
    XLSX.utils.book_append_sheet(wb, s1, "SDN1_6A");
    XLSX.utils.book_append_sheet(wb, s2, "SDN2_6A");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    const origFR = (globalThis as any).FileReader;
    (globalThis as any).FileReader = class {
      onload: any;
      onerror: any;
      readAsBinaryString() {
        this.onload?.({ target: { result: buf.toString("binary") } });
      }
    };
    try {
      const parsed = await parseStudentDataExcel({} as File);
      expect(parsed.targetClassTags).toEqual(["SDN 1-6A(2)", "SDN 2-6A(1)"]);
      expect(parsed.classes).toEqual(["6A"]);
      expect(parsed.students[0].schoolName).toBe("SDN 1");
      expect(parsed.students[2].schoolName).toBe("SDN 2");
    } finally {
      (globalThis as any).FileReader = origFR;
    }

    const sqlSrc = fs.readFileSync(
      path.resolve(process.cwd(), "calculate_and_submit_exam.sql"),
      "utf8",
    );
    expect(sqlSrc).toContain("IF v_raw_hh = 24 AND v_raw_mm = 0 AND p_is_end THEN");
    expect(sqlSrc).toContain("+ (v_days_add * INTERVAL '1 day')");
  });
});
