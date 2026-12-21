// @vitest-environment node
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("SQL Safe Casts & Atomic School Registration Ordering", () => {
  it("defines _uc_parse_bool and _uc_safe_numeric helpers and JSON array fallback in calculate_and_submit_exam.sql", () => {
    const sqlPath = path.resolve(process.cwd(), "calculate_and_submit_exam.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toContain("CREATE OR REPLACE FUNCTION public._uc_parse_bool(");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public._uc_safe_numeric(");
    expect(sql).toContain("'benar'");
    expect(sql).toContain("'salah'");

    // Inside _uc_compute_exam_score, TF and MATCHING use safe parsing and JSON fallback
    const fnStart = sql.indexOf("CREATE OR REPLACE FUNCTION public._uc_compute_exam_score(");
    const fnEnd = sql.indexOf("-- ====================================================================\n-- RPC 1:", fnStart);
    const body = fnEnd > fnStart ? sql.slice(fnStart, fnEnd) : sql.slice(fnStart);

    expect(body).toContain("public._uc_safe_numeric(");
    expect(body).toContain("public._uc_parse_bool(");
    expect(body).toContain("jsonb_typeof(v_correct_ans_text::JSONB) = 'array'");
    expect(body).not.toContain("(v_tf_rows->v_idx->>'answer')::BOOLEAN");
    expect(body).not.toContain("MAX(val::NUMERIC)");
    expect(body).not.toContain("SUM(CASE WHEN val::NUMERIC");
    expect(body).not.toContain("(p->>'weight')::NUMERIC");
  });

  it("prioritizes atomic register_school_for_exam RPC before direct update in both server core and api/exam-content.ts", () => {
    for (const rel of ["shared/schoolRegistrationServer.ts", "api/exam-content.ts"]) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      const rpcIdx = content.indexOf(".rpc(\n    'register_school_for_exam'");
      const rpcIdxInline = content.indexOf(".rpc('register_school_for_exam'");
      const effectiveRpcIdx = rpcIdx >= 0 ? rpcIdx : rpcIdxInline;
      const serviceUpdateIdx = content.indexOf("if (!persistedToExamConfig && isServiceRole)");

      expect(effectiveRpcIdx).toBeGreaterThan(-1);
      expect(serviceUpdateIdx).toBeGreaterThan(-1);
      expect(effectiveRpcIdx).toBeLessThan(serviceUpdateIdx);
    }
  });

  it("#9: StudentFeedbackModal clears auto-close timeout on unmount and manual close", () => {
    const content = fs.readFileSync(
      path.resolve(process.cwd(), "components/student/result/StudentFeedbackModal.tsx"),
      "utf8",
    );

    expect(content).toContain("autoCloseTimerRef");
    expect(content).toContain("clearAutoCloseTimer");
    expect(content).toContain("clearTimeout(autoCloseTimerRef.current)");
    expect(content).toContain("return () => {\n      clearAutoCloseTimer();\n    };");
  });

  it("#10 & #11: calculate_and_submit_exam.sql uses safe config casts, case-insensitive exam lookup, advisory lock, and unique_violation fallback", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "calculate_and_submit_exam.sql"),
      "utf8",
    );

    expect(sql).toContain("CREATE OR REPLACE FUNCTION public._uc_safe_int(");
    expect(sql).not.toContain("(v_exam.config->>'isOlympiadMode')::BOOLEAN");
    expect(sql).not.toContain("correctMultiplier')::NUMERIC");
    expect(sql).not.toContain("wrongMultiplier')::NUMERIC");
    expect(sql).not.toContain("emptyMultiplier')::NUMERIC");
    expect(sql).not.toContain("(v_config->>'isFinished')::BOOLEAN");
    expect(sql).not.toContain("(v_sess->>'isGeneral')::BOOLEAN");
    expect(sql).not.toContain("(v_config->>'version')::INT");
    expect(sql).not.toContain("(v_config->>'enableDailyWindow')::BOOLEAN");
    expect(sql).not.toContain("(v_exam.config->>'version')::INT");
    expect(sql).not.toContain("(p_config->>'allowOvertime')::BOOLEAN");
    expect(sql).not.toContain("(v_row.config->>'isFinished')::BOOLEAN");

    expect(sql).toContain("WHERE code = v_clean_code OR UPPER(TRIM(code)) = v_clean_code");
    expect(sql).toContain("pg_advisory_xact_lock(");
    expect(sql).toContain("EXCEPTION WHEN unique_violation THEN");
  });

  it("#12: tursoServerCore.ts and api/exam-content.ts paginate registered_students reconcile with rollback and paginate storage cleanup on delete", () => {
    for (const rel of ["shared/tursoServerCore.ts", "api/exam-content.ts"]) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      const reconcileStart = content.indexOf("async function reconcileRegisteredStudentsOnServer");
      const reconcileEnd = content.indexOf("\n}\n", reconcileStart);
      const reconcileBody =
        reconcileStart >= 0 && reconcileEnd > reconcileStart
          ? content.slice(reconcileStart, reconcileEnd + 3)
          : "";

      expect(reconcileBody).not.toBe("");
      expect(reconcileBody).not.toContain(".limit(2500)");
      expect(reconcileBody).toContain(".range(from, from + PAGE_SIZE - 1)");
      expect(reconcileBody).toContain("const { error: insErr } = await primaryDb");
      expect(reconcileBody).toContain("attempting rollback");

      const deleteStart = content.indexOf("async function handleExamDeleteRequest(");
      const deleteEnd = content.indexOf("\n}\n", deleteStart);
      const deleteSlice =
        deleteStart >= 0 && deleteEnd > deleteStart
          ? content.slice(deleteStart, deleteEnd + 3)
          : "";
      expect(deleteSlice).toContain("const { data: files, error: listErr } = await bucket.list(code, {");
    }
  });
});

