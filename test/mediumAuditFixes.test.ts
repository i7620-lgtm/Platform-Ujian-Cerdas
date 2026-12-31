// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockDnsLookup = vi.fn();
vi.mock("node:dns/promises", () => ({
  default: { lookup: (...args: any[]) => mockDnsLookup(...args) },
  lookup: (...args: any[]) => mockDnsLookup(...args),
}));

const capturedSheets: Record<string, any[][]> = {};
let capturedFilename = "";
vi.mock("xlsx", async () => {
  const actual = await vi.importActual<typeof import("xlsx")>("xlsx");
  return {
    ...actual,
    writeFile: (_wb: any, filename: string) => {
      capturedFilename = filename;
      _wb.SheetNames.forEach((name: string) => {
        capturedSheets[name] = actual.utils.sheet_to_json(_wb.Sheets[name], { header: 1 });
      });
    },
  };
});

import { fetchSafeExternalRasterImage } from "../server/mediaProxy";
import { downloadArchiveExcel } from "../components/teacher/archive/archiveExcelExporter";
import { archiveService } from "../services/archive";
import { authService } from "../services/auth";
import { supabase } from "../lib/supabase";

describe("Medium-priority audit fixes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(capturedSheets).forEach((k) => delete capturedSheets[k]);
    capturedFilename = "";
  });

  it("blocks bracketed IPv6 literals and DNS-resolved hex IPv4-mapped IPv6 addresses in media proxy", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(fetchSafeExternalRasterImage("http://[::1]/secret.png")).rejects.toThrow(/IP privat|lokal/i);
    await expect(fetchSafeExternalRasterImage("http://[::ffff:127.0.0.1]/secret.png")).rejects.toThrow(/IP privat|lokal/i);
    await expect(fetchSafeExternalRasterImage("http://[::ffff:169.254.169.254]/meta.png")).rejects.toThrow(/IP privat|lokal/i);

    mockDnsLookup.mockResolvedValueOnce([{ address: "::ffff:a9fe:a9fe", family: 6 }]);
    await expect(fetchSafeExternalRasterImage("http://rebind.example/img.png")).rejects.toThrow(/IP internal/i);

    mockDnsLookup.mockResolvedValueOnce([{ address: "::ffff:7f00:1", family: 6 }]);
    await expect(fetchSafeExternalRasterImage("http://loopback.example/img.png")).rejects.toThrow(/IP internal/i);

    mockDnsLookup.mockResolvedValueOnce([{ address: "0:0:0:0:0:ffff:0a00:0001", family: 6 }]);
    await expect(fetchSafeExternalRasterImage("http://rfc1918.example/img.png")).rejects.toThrow(/IP internal/i);

    expect(fetchSpy).not.toHaveBeenCalled();

    // Ensure both server/mediaProxy.ts and api/media-proxy.ts keep timeout active until after readLimitedBuffer
    const serverProxySrc = fs.readFileSync(path.resolve(process.cwd(), "server/mediaProxy.ts"), "utf8");
    const vercelProxySrc = fs.readFileSync(path.resolve(process.cwd(), "api/media-proxy.ts"), "utf8");
    for (const src of [serverProxySrc, vercelProxySrc]) {
      expect(src).toContain("extractMappedIpv4FromIpv6");
      expect(src).toContain("requestWithPinnedIp");
      expect(src).toContain("pinnedLookup");
      const readIdx = src.indexOf("readLimitedBuffer(response, MAX_IMAGE_BYTES)");
      const clearIdx = src.indexOf("clearTimeout(", readIdx);
      expect(readIdx).toBeGreaterThan(-1);
      expect(clearIdx).toBeGreaterThan(readIdx);
    }

    fetchSpy.mockRestore();
  });

  it("uses dynamic KKM, separates same-named classes across schools, and sanitizes filename in Excel export", () => {
    const exam: any = {
      code: "EX:123/A",
      config: {
        subject: "Matematika/IPA: Bab 1",
        examType: "UH",
        classLevel: "6",
        timeLimit: 60,
        kkm: 60,
      },
      questions: [
        { id: "q1", questionType: "MULTIPLE_CHOICE", questionText: "1+1=?", options: ["1", "2"], correctAnswer: "2" },
        { id: "q2", questionType: "MULTIPLE_CHOICE", questionText: "2+2=?", options: ["3", "4"], correctAnswer: "4" },
        { id: "q3", questionType: "MULTIPLE_CHOICE", questionText: "3+3=?", options: ["5", "6"], correctAnswer: "6" },
      ],
    };

    const results: any[] = [
      {
        student: { fullName: "Ani", studentId: "1", absentNumber: "01", class: "6A", schoolName: "SDN 1" },
        answers: { q1: "2", q2: "4", q3: "5" }, // score 67 >= KKM 60
        score: 67,
        status: "completed",
      },
      {
        student: { fullName: "Budi", studentId: "2", absentNumber: "02", class: "6A", schoolName: "SDN 2" },
        answers: { q1: "2", q2: "4", q3: "6" }, // score 100 >= KKM 60
        score: 100,
        status: "completed",
      },
    ];

    downloadArchiveExcel(exam, results);

    const kelasSheet = capturedSheets["Analisis Kelas"];
    expect(kelasSheet[0][6]).toBe("Lulus (>=60)");
    expect(kelasSheet[0][7]).toBe("Tidak Lulus (<60)");
    expect(kelasSheet.length).toBe(3); // Header + 6A (SDN 1) + 6A (SDN 2)
    expect(kelasSheet[1][0]).toBe("6A (SDN 1)");
    expect(kelasSheet[1][6]).toBe("1");
    expect(kelasSheet[1][7]).toBe("0");
    expect(kelasSheet[2][0]).toBe("6A (SDN 2)");
    expect(kelasSheet[2][6]).toBe("1");
    expect(capturedFilename).toBe("Data_Mentah_Matematika_IPA_ Bab 1_EX_123_A.xlsx");
  });

  it("enforces admin_sekolah scoping and paginates getAnalyticsData past 1,000 rows", async () => {
    vi.spyOn(authService, "_verifyRole").mockResolvedValue({
      id: "adm-1",
      fullName: "Admin",
      school: "SDN Harapan",
      accountType: "admin_sekolah",
    } as any);

    const orSpy = vi.fn();
    const rangeSpy = vi
      .fn()
      .mockResolvedValueOnce({
        data: Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, school_name: "SDN Harapan" })),
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ id: "r1000", school_name: "SDN Harapan" }],
        error: null,
      });

    const queryObj: any = {
      or: (...args: any[]) => {
        orSpy(...args);
        return queryObj;
      },
      ilike: () => queryObj,
      order: () => queryObj,
      range: rangeSpy,
    };
    vi.spyOn(supabase, "from").mockReturnValue({ select: () => queryObj } as any);

    // Caller tries to omit school filter (or spoof another school)
    const rows = await archiveService.getAnalyticsData({ school: "SDN Lain" });
    expect(rows.length).toBe(1001);
    expect(orSpy).toHaveBeenCalledWith("school_name.ilike.%SDN Harapan%,class_level.ilike.%SDN Harapan%");
    expect(rangeSpy).toHaveBeenCalledTimes(2);
    expect(rangeSpy).toHaveBeenNthCalledWith(1, 0, 999);
    expect(rangeSpy).toHaveBeenNthCalledWith(2, 1000, 1999);
  });

  it("paginates archive storage listing past 1,000 files", async () => {
    const listSpy = vi
      .fn()
      .mockResolvedValueOnce({
        data: Array.from({ length: 1000 }, (_, i) => ({ name: `EX${String(i).padStart(4, "0")}_123.json`, created_at: "2026-01-01" })),
        error: null,
      })
      .mockResolvedValueOnce({
        data: [{ name: "EXLAST_123.json", created_at: "2026-01-02" }],
        error: null,
      });

    vi.spyOn(supabase.storage, "from").mockReturnValue({ list: listSpy } as any);

    const codes = await archiveService.getArchivedExamCodes(true);
    expect(codes?.has("EX0000")).toBe(true);
    expect(codes?.has("EXLAST")).toBe(true);
    expect(listSpy).toHaveBeenCalledTimes(2);
    expect(listSpy).toHaveBeenNthCalledWith(1, "", expect.objectContaining({ limit: 1000, offset: 0 }));
    expect(listSpy).toHaveBeenNthCalledWith(2, "", expect.objectContaining({ limit: 1000, offset: 1000 }));
  });

  it("aligns SQL custom-weight _grade_* override and get_exam_kisi_kisi INFO/KETERANGAN/INFORMASI filtering", () => {
    const sqlSrc = fs.readFileSync(path.resolve(process.cwd(), "calculate_and_submit_exam.sql"), "utf8");

    const manualBranches = sqlSrc.match(/IF v_manual_grade IS NOT NULL AND v_manual_grade <> '' THEN/g) || [];
    expect(manualBranches.length).toBeGreaterThanOrEqual(4);

    expect(sqlSrc).toContain(
      "UPPER(TRIM(COALESCE(v_q->>'questionType', v_q->>'type', ''))) NOT IN ('INFO', 'KETERANGAN', 'INFORMASI')",
    );
    expect(sqlSrc).toContain(
      "COALESCE(NULLIF(TRIM(v_q->>'questionType'), ''), NULLIF(TRIM(v_q->>'type'), ''), 'MULTIPLE_CHOICE')",
    );
  });
});
