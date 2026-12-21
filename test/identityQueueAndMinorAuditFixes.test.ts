// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildAbsentSelectOptions,
  resolveAbsentInfo,
  stripClassCapacity,
} from "../utils/studentIdentity";
import { formatDurationHuman } from "../utils/telemetryUtils";
import { toAbsoluteUtcTimestamp } from "../utils/timezoneUtils";
import { sanitizeHtml } from "../components/teacher/examUtils";
import { OfflineService } from "../services/offline";
import { resultService } from "../services/result";
import { supabase } from "../lib/supabase";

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

describe("Audit #29: identity, hyphenated school names, absent sorting & pagination", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("splits hyphenated school names using the last hyphen instead of truncating the school name", () => {
    expect(stripClassCapacity("SDN Al-Falah-6A(32)")).toEqual({
      schoolName: "SDN Al-Falah",
      className: "6A",
      limit: 32,
    });
    expect(stripClassCapacity("SMPN 1-7B")).toEqual({
      schoolName: "SMPN 1",
      className: "7B",
      limit: null,
    });
  });

  it("preserves full significant digits in resolveAbsentInfo without slicing left digits", () => {
    expect(resolveAbsentInfo("105", 2)).toEqual({
      display: "105",
      sortOrder: 105,
      rawText: "105",
      isTruncated: false,
    });
    expect(resolveAbsentInfo("007", 2)).toEqual({
      display: "07",
      sortOrder: 7,
      rawText: "007",
      isTruncated: false,
    });
  });

  it("sorts numeric absent numbers including 0 and deduplicates zero-padded equivalents", () => {
    const options = buildAbsentSelectOptions([
      { absent_number: "10", student_name: "Sepuluh" },
      { absent_number: "0", student_name: "Nol" },
      { absent_number: "2", student_name: "Dua" },
      { absent_number: "01", student_name: "Satu" },
      { absent_number: "1", student_name: "Satu Dup" },
    ]);

    expect(options.map((o) => o.value)).toEqual(["0", "01", "2", "10"]);
  });

  it("matches duplicate absent checks case-insensitively on school and class", async () => {
    const rangeMock = vi.fn().mockResolvedValue({
      data: [
        {
          student_id: "UJN01_SDN 1_6A_05",
          student_name: "Budi Santoso",
          class_name: "SDN 1 - 6A",
        },
      ],
      error: null,
    });
    vi.spyOn(supabase, "from").mockReturnValue({
      select: () => ({
        eq: () => ({
          range: rangeMock,
        }),
      }),
    } as any);

    const dup = await resultService.findDuplicateAbsentStudent(
      "ujn01",
      "6a",
      "sdn 1",
      "5",
      "Andi Wijaya",
    );
    expect(dup).toEqual({ fullName: "Budi Santoso" });
  });

  it("paginates registered_students fetch beyond 1,000 rows in useStudentEntryForm and removes 3,000 cap in resultService", () => {
    const entrySrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/student/useStudentEntryForm.ts"),
      "utf8",
    );
    const resultSrc = fs.readFileSync(
      path.resolve(process.cwd(), "services/result.ts"),
      "utf8",
    );
    expect(entrySrc).toContain("fetchAllRegisteredStudents");
    expect(entrySrc).toContain(".range(from, from + PAGE_SIZE - 1)");
    expect(resultSrc).not.toContain("while (from < 3000)");
  });
});

describe("Audit #30: schoolKey whitespace normalization & case-insensitive queue deduplication", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", fakeLocalStorage);
    vi.stubGlobal("window", {
      localStorage: fakeLocalStorage,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    window.localStorage.clear();
  });

  afterEach(() => {
    fakeLocalStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("collapses internal whitespace consistently for schoolKey in tursoSchoolStore and api mirror", () => {
    const storeSrc = fs.readFileSync(
      path.resolve(process.cwd(), "shared/tursoSchoolStore.ts"),
      "utf8",
    );
    const apiSrc = fs.readFileSync(
      path.resolve(process.cwd(), "api/exam-content.ts"),
      "utf8",
    );
    expect(storeSrc).toContain(
      "const schoolKey = String(record.schoolName || '').trim().replace(/\\s+/g, ' ').toLowerCase();",
    );
    expect(apiSrc).toContain(
      "cleanRegStr(resolveRegSchoolAndClassFromTag(tc, '').schoolName, 160).toLowerCase() === schoolKey",
    );
  });

  it("deduplicates queued items case- and whitespace-insensitively in OfflineService.addToQueue", async () => {
    window.localStorage.setItem(
      "exam_sync_queue",
      JSON.stringify([
        {
          examCode: " ujn01 ",
          student: {
            studentId: " UJN01_SDN1_6A_01 ",
            fullName: "Budi",
            class: "6A",
            schoolName: "SDN1",
            absentNumber: "01",
          },
          answers: { q1: "A" },
          score: 0,
          correctAnswers: 0,
          totalQuestions: 0,
          status: "in_progress",
          timestamp: 1000,
        },
      ]),
    );
    const svc = new OfflineService();
    await svc.addToQueue(
      {
        examCode: "UJN01",
        student: {
          studentId: "ujn01_sdn1_6a_01",
          fullName: "Budi",
          class: "6A",
          schoolName: "SDN1",
          absentNumber: "01",
        },
        answers: { q1: "B" },
        score: 0,
        correctAnswers: 0,
        totalQuestions: 0,
        status: "in_progress",
        timestamp: 2000,
      },
      { skipImmediateProcess: true },
    );

    const savedQueue = JSON.parse(window.localStorage.getItem("exam_sync_queue") || "[]");
    expect(savedQueue).toHaveLength(1);
    expect(savedQueue[0].answers.q1).toBe("B");
  });
});

describe("Audit #31: stale closures, side effects, SSR sanitizeHtml, caches & minor fixes", () => {
  it("guards negative/non-finite durations and uses 23:59:59.999 for inclusive end-of-day timestamps", () => {
    expect(formatDurationHuman(-15)).toBe("0 detik");
    expect(formatDurationHuman(Number.POSITIVE_INFINITY)).toBe("0 detik");
    expect(formatDurationHuman(90)).toBe("1m 30d");

    const endTs = toAbsoluteUtcTimestamp("2026-11-26", "24:00", "WIB", true);
    expect(new Date(endTs).toISOString()).toBe("2026-11-26T16:59:59.999Z");
  });

  it("strips dangerous scripts, handlers, and javascript: URLs even in SSR without window", () => {
    const cleaned = sanitizeHtml(
      '<p onclick="evil()">Halo</p><script>alert(1)</script><a href="javascript:alert(2)">klik</a>',
    );
    expect(cleaned).not.toContain("<script");
    expect(cleaned).not.toContain("onclick=");
    expect(cleaned).not.toContain("javascript:");
    expect(cleaned).toContain("Halo");
  });

  it("keeps core #31 safeguards across exam, archive, ongoing/finished modal, and edge caches", () => {
    const examSrc = fs.readFileSync(path.resolve(process.cwd(), "services/exam.ts"), "utf8");
    const archiveSrc = fs.readFileSync(path.resolve(process.cwd(), "services/archive.ts"), "utf8");
    const finishedSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/modals/selesai/useFinishedExamModal.ts"),
      "utf8",
    );
    const ongoingSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/modals/berlangsung/useOngoingExamModal.ts"),
      "utf8",
    );
    const coreSrc = fs.readFileSync(path.resolve(process.cwd(), "shared/examContentCore.ts"), "utf8");
    const apiSrc = fs.readFileSync(path.resolve(process.cwd(), "api/exam-content.ts"), "utf8");
    const logicSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/student/useStudentExamLogic.ts"),
      "utf8",
    );
    const entrySrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/student/useStudentEntryForm.ts"),
      "utf8",
    );

    expect(examSrc).toContain("let latestKnownVersion = currentVersion;");
    expect(examSrc).toContain("error: uploadError");
    expect(examSrc).toContain("const escapedSchool = String(profile.school)");
    expect(archiveSrc).toContain("const sanitizedSchoolFilter = (() => {");
    expect(archiveSrc).toContain(".replace(/[%_,()\"]/g, ' ')");
    expect(finishedSrc).toContain("setResults((prev) => prev.filter((r) => r.student.studentId !== studentId));");
    expect(ongoingSrc).toContain("if (!localResultsRef.current.some((r) => r.id === newData.id))");
    expect(coreSrc).toContain("status: 503, error: 'DATABASE_UNAVAILABLE'");
    expect(apiSrc).toContain("status: 503, error: 'DATABASE_UNAVAILABLE'");
    expect(coreSrc).toContain("const metaEntry: CachedMetaBundle = {");
    expect(apiSrc).toContain("const metaEntry: CachedMetaBundle = {");
    expect(logicSrc).toContain("if (!/\\bloading\\s*=/i.test(nextAttrs))");
    expect(entrySrc).toContain('else if (registeredData.length > 0) {\n        setFullName("");');
  });
});
