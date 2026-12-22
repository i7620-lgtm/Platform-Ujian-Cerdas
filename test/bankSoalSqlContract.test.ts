// @vitest-environment node
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("Bank Soal SQL grading contract", () => {
  it("calculate_and_submit_exam.sql filters grading by _qOrder when useBankSoal is enabled and locks _qOrder for non-authors", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "calculate_and_submit_exam.sql"),
      "utf8",
    );
    expect(sql).toContain(
      "v_use_bank_soal := COALESCE(public._uc_parse_bool(p_config->>'useBankSoal'), FALSE);",
    );
    expect(sql).toContain("v_answers->>'_qOrder'");
    expect(sql).toContain(
      "v_use_bank_soal AND v_has_q_order AND NOT (COALESCE(v_q_id, '') = ANY(v_selected_ids))",
    );
    expect(sql).toContain("ELSIF v_kv.key = '_qOrder' AND NOT v_is_author THEN");
  });
});
