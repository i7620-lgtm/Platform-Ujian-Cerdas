// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  isAnswerMatch,
  stripPrefix,
  evaluateQuestionAnswerStatus,
  calculateExamScore,
} from "../components/teacher/examUtils";
import { authService } from "../services/auth";
import { supabase } from "../lib/supabase";

describe("Main Audit Fixes #1-#4: Decimal Matching, SQL Parity & Auth Error Propagation", () => {
  const store = new Map<string, string>();
  const fakeLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };

  beforeEach(() => {
    vi.stubGlobal("localStorage", fakeLocalStorage);
    localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("#1 (TS): stripPrefix and isAnswerMatch preserve decimals while still stripping valid option prefixes", () => {
    // Decimals must NEVER be truncated
    expect(stripPrefix("1.5")).toBe("1.5");
    expect(stripPrefix("2.5")).toBe("2.5");
    expect(stripPrefix("1.25")).toBe("1.25");
    expect(stripPrefix("3.14")).toBe("3.14");
    expect(isAnswerMatch("1.5", "2.5", "MULTIPLE_CHOICE")).toBe(false);
    expect(isAnswerMatch("1.5", "2.5", "FILL_IN_THE_BLANK")).toBe(false);
    expect(isAnswerMatch("1.25", "3.25", "FILL_IN_THE_BLANK")).toBe(false);
    expect(isAnswerMatch("1.5", "1.5", "FILL_IN_THE_BLANK")).toBe(true);

    // Valid option prefixes must still be stripped
    expect(stripPrefix("A. Jakarta")).toBe("Jakarta");
    expect(stripPrefix("1. Bandung")).toBe("Bandung");
    expect(stripPrefix("B) Surabaya")).toBe("Surabaya");
    expect(stripPrefix("C)Medan")).toBe("Medan");
    expect(stripPrefix("<p><strong>A.</strong> 1 : 2</p>")).toBe("1 : 2</p>");
    expect(stripPrefix("<b>D.</b> 42")).toBe("42");
    expect(stripPrefix("A.<b>10</b>")).toBe("<b>10</b>");
    expect(isAnswerMatch("A. $1:2$", "$1 : 2$", "MULTIPLE_CHOICE", ["$1 : 2$", "$2 : 1$"])).toBe(true);
    expect(isAnswerMatch("1. 5", "5", "MULTIPLE_CHOICE")).toBe(true);
  });

  it("#1-#3 (SQL): calculate_and_submit_exam.sql fixes decimal prefix stripping, direct-match option resolution, and bidirectional CMC matching", () => {
    const sqlPath = path.resolve(process.cwd(), "calculate_and_submit_exam.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");

    // #1: Prefix stripping requires whitespace after '.' and limits prefix token to A-E/1-5
    const matchStart = sql.indexOf("CREATE OR REPLACE FUNCTION public._uc_answer_match(");
    const matchEnd = sql.indexOf("CREATE OR REPLACE FUNCTION public._uc_parse_list(");
    expect(matchStart).toBeGreaterThan(-1);
    expect(matchEnd).toBeGreaterThan(matchStart);
    const matchFn = sql.slice(matchStart, matchEnd);

    expect(matchFn).toContain("^[A-Ea-e1-5](\\.\\s+|\\)\\s*)");
    expect(matchFn).not.toContain("^[A-Za-z0-9]+[\\.\\)]\\s*");

    // Verify mirrored SQL regex behavior directly
    const sqlStrip = (s: string) => s.trim().replace(/^[A-Ea-e1-5](\.\s+|\)\s*)/, "").trim();
    expect(sqlStrip("1.5")).toBe("1.5");
    expect(sqlStrip("2.5")).toBe("2.5");
    expect(sqlStrip("12.5")).toBe("12.5");
    expect(sqlStrip("0.25")).toBe("0.25");
    expect(sqlStrip("A. 1 : 2")).toBe("1 : 2");
    expect(sqlStrip("1. Lima")).toBe("Lima");
    expect(sqlStrip("B)Bandung")).toBe("Bandung");

    // #2: Direct-match guard before treating 0-4 / A-E as option index in both _uc_answer_match & _uc_parse_list
    expect(matchFn).toContain("v_direct_idx");
    expect(matchFn).toContain("RETURN v_ans_idx = v_opt_idx;");

    const parseStart = sql.indexOf("CREATE OR REPLACE FUNCTION public._uc_parse_list(");
    const parseEnd = sql.indexOf("CREATE OR REPLACE FUNCTION public._uc_parse_bool(");
    expect(parseStart).toBeGreaterThan(-1);
    expect(parseEnd).toBeGreaterThan(parseStart);
    const parseFn = sql.slice(parseStart, parseEnd);
    expect(parseFn).toContain("v_direct_match");

    // #3: Bidirectional matching in _uc_compute_exam_score for COMPLEX_MULTIPLE_CHOICE
    const scoreStart = sql.indexOf("CREATE OR REPLACE FUNCTION public._uc_compute_exam_score(");
    const scoreEnd = sql.indexOf("CREATE OR REPLACE FUNCTION public.calculate_and_submit_exam(");
    expect(scoreStart).toBeGreaterThan(-1);
    expect(scoreEnd).toBeGreaterThan(scoreStart);
    const scoreFn = sql.slice(scoreStart, scoreEnd);
    expect(scoreFn).toContain("v_all_keys_matched");
    expect(scoreFn).toContain("IF v_all_matched AND v_all_keys_matched THEN");

    // Mirror TS parity check
    const q = {
      id: "q-cmc",
      questionType: "COMPLEX_MULTIPLE_CHOICE",
      questionText: "Pilih dua",
      options: ["A", "B", "C"],
      correctAnswer: JSON.stringify(["A", "B"]),
    } as any;
    expect(evaluateQuestionAnswerStatus(q, { "q-cmc": JSON.stringify(["A", "A"]) })).toBe("WRONG");
    expect(
      calculateExamScore(
        { code: "TEST", config: {}, questions: [q] } as any,
        { "q-cmc": JSON.stringify(["A", "A"]) },
      ).score,
    ).toBe(0);
  });

  it("#4: updateTeacherProfile rejects when password or email update fails in Supabase Auth", async () => {
    vi.spyOn(supabase, "from").mockReturnValue({
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    } as any);
    vi.spyOn(supabase.auth, "getUser").mockResolvedValue({
      data: { user: { email: "old@school.id" } },
    } as any);
    vi.spyOn(supabase.auth, "updateUser").mockResolvedValue({
      data: { user: null },
      error: { message: "Password is too weak" },
    } as any);

    await expect(
      authService.updateTeacherProfile("teacher-2", {
        fullName: "Guru Hebat",
        password: "short",
      }),
    ).rejects.toThrow(/Gagal memperbarui password.*Password is too weak/i);

    await expect(
      authService.updateTeacherProfile("teacher-2", {
        fullName: "Guru Hebat",
        email: "taken@school.id",
      }),
    ).rejects.toThrow(/Gagal memperbarui email.*Password is too weak/i);
  });

  it("#4: updateTeacherProfile rejects when profiles DB update fails even if auth update succeeds", async () => {
    vi.spyOn(supabase, "from").mockReturnValue({
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: { message: "RLS denied" } }),
      }),
    } as any);
    vi.spyOn(supabase.auth, "updateUser").mockResolvedValue({
      data: { user: null },
      error: null,
    } as any);

    await expect(
      authService.updateTeacherProfile("teacher-3", {
        fullName: "Guru Test",
        school: "SDN 2",
      }),
    ).rejects.toThrow(/Gagal menyimpan profil ke database.*RLS denied/i);
  });

  it("#4: updateTeacherProfile still resolves if non-credential auth metadata sync warns while DB update succeeds", async () => {
    vi.spyOn(supabase, "from").mockReturnValue({
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    } as any);
    vi.spyOn(supabase.auth, "updateUser").mockResolvedValue({
      data: { user: null },
      error: { message: "metadata rate limit" },
    } as any);

    await expect(
      authService.updateTeacherProfile("teacher-4", {
        fullName: "Guru Metadata",
        school: "SDN 3",
      }),
    ).resolves.toBeUndefined();
  });
});
