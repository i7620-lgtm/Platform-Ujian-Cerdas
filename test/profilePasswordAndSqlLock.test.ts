// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { authService } from "../services/auth";
import { supabase } from "../lib/supabase";

describe("Teacher Profile Password Hygiene & SQL Finalized Status Guard", () => {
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
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("never stores password in localStorage and writes cache only after Supabase update succeeds", async () => {
    vi.spyOn(supabase, "from").mockReturnValue({
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    } as any);
    vi.spyOn(supabase.auth, "updateUser").mockResolvedValue({ data: { user: null }, error: null } as any);

    await authService.updateTeacherProfile("teacher-1", {
      fullName: "Budi Santoso",
      school: "SDN 1",
      password: "SuperSecretPassword123!",
    });

    const cachedRaw = localStorage.getItem("profile_extended_teacher-1");
    expect(cachedRaw).not.toBeNull();
    const cached = JSON.parse(cachedRaw!);
    expect(cached.fullName).toBe("Budi Santoso");
    expect(cached.school).toBe("SDN 1");
    expect(cached.password).toBeUndefined();
    expect(cachedRaw).not.toContain("SuperSecretPassword123!");
  });

  it("does not overwrite localStorage profile cache when Supabase profiles update fails", async () => {
    localStorage.setItem(
      "profile_extended_teacher-1",
      JSON.stringify({ fullName: "Nama Lama", school: "SDN Lama" }),
    );

    vi.spyOn(supabase, "from").mockReturnValue({
      update: () => ({
        eq: vi.fn().mockResolvedValue({ error: { message: "DB unavailable" } }),
      }),
    } as any);
    vi.spyOn(supabase.auth, "updateUser").mockResolvedValue({ data: { user: null }, error: null } as any);

    await expect(
      authService.updateTeacherProfile("teacher-1", {
        fullName: "Nama Baru",
        school: "SDN Baru",
        password: "SecretPassword!",
      }),
    ).rejects.toThrow(/Gagal menyimpan profil ke database/i);

    const cached = JSON.parse(localStorage.getItem("profile_extended_teacher-1")!);
    expect(cached.fullName).toBe("Nama Lama");
    expect(cached.school).toBe("SDN Lama");
    expect(cached.password).toBeUndefined();
  });

  it("scrubs legacy plaintext password from localStorage when reading current user profile", async () => {
    localStorage.setItem(
      "profile_extended_teacher-1",
      JSON.stringify({ fullName: "Guru Lama", password: "OldPlaintextPassword" }),
    );

    vi.spyOn(supabase.auth, "getSession").mockResolvedValue({
      data: {
        session: {
          user: {
            id: "teacher-1",
            email: "guru@example.com",
            user_metadata: {},
          },
        },
      },
      error: null,
    } as any);
    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              id: "teacher-1",
              full_name: "Guru Lama",
              school: "SDN 1",
              regency: "Denpasar",
              role: "guru",
              is_premium: false,
            },
            error: null,
          }),
        }),
      }),
    } as any);

    await authService.getCurrentUser();

    const scrubbedRaw = localStorage.getItem("profile_extended_teacher-1");
    expect(scrubbedRaw).not.toBeNull();
    expect(scrubbedRaw).not.toContain("OldPlaintextPassword");
    expect(JSON.parse(scrubbedRaw!).password).toBeUndefined();
  });

  it("blocks non-author callers from overwriting completed or force_closed results in calculate_and_submit_exam.sql", () => {
    const sqlPath = path.resolve(process.cwd(), "calculate_and_submit_exam.sql");
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toMatch(
      /IF v_existing_status IN \('completed', 'force_closed'\) AND \(\s*p_status = 'in_progress' OR NOT v_is_author\s*\)/,
    );
    expect(sql).toMatch(
      /AND \(v_is_author OR status NOT IN \('completed', 'force_closed'\)\);/,
    );
  });
});
