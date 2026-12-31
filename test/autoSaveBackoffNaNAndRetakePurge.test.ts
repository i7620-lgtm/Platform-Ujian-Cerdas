// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { sortSubItemAnswerObject } from "../components/student/useStudentExamLogic";
import { OfflineService, offlineService, type QueuedResult } from "../services/offline";
import { clearExamAttemptArtifacts } from "../utils/studentLockState";
import { supabase } from "../lib/supabase";
import { resultService } from "../services/result";
import { evaluateQuestionAnswerStatus } from "../components/teacher/examUtils";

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

const makeQueuedResult = (overrides: Partial<QueuedResult> = {}): QueuedResult => ({
  examCode: "UJN01",
  student: {
    studentId: "UJN01_SDN_1_6A_01",
    fullName: "Budi Santoso",
    class: "6A",
    schoolName: "SDN 1",
    absentNumber: "01",
  },
  answers: { q1: "A" },
  score: 80,
  correctAnswers: 4,
  wrongAnswers: 1,
  totalQuestions: 5,
  activityLog: [],
  timestamp: Date.now(),
  status: "completed",
  ...overrides,
});

describe("Audit #26: auto-save exponential backoff contract", () => {
  it("backs off failed auto-save attempts instead of retrying every 2 seconds and resets on success", () => {
    const filePath = path.resolve(process.cwd(), "components/student/useStudentExamLogic.ts");
    const source = fs.readFileSync(filePath, "utf8");

    expect(source).toContain("autoSaveFailureCountRef");
    expect(source).toContain("nextAutoSaveRetryAtRef");
    expect(source).toContain("Date.now() < nextAutoSaveRetryAtRef.current");
    expect(source).toContain("scheduleAutoSaveBackoff");
    expect(source).toContain("5000 * Math.pow(2, autoSaveFailureCountRef.current - 1)");
    expect(source).toMatch(/if \(res\.ok\) \{[\s\S]*?autoSaveFailureCountRef\.current = 0;[\s\S]*?nextAutoSaveRetryAtRef\.current = 0;/);
    expect(source).toMatch(/\} else \{\s*scheduleAutoSaveBackoff\(\);\s*\}\s*\} catch \{\s*scheduleAutoSaveBackoff\(\);/);
  });
});

describe("Audit #27: sortSubItemAnswerObject preserves legacy non-numeric keys", () => {
  it("sorts numeric keys numerically without corrupting non-numeric keys to NaN", () => {
    const input = {
      "10": "Benar",
      stmt_2: "Salah",
      "2": "Benar",
      rowA: "Pasangan A",
      "0": "Salah",
      stmt_1: "Benar",
    };

    const sorted = sortSubItemAnswerObject(input);
    const keys = Object.keys(sorted);

    expect(keys).not.toContain("NaN");
    expect(keys).toEqual(["0", "2", "10", "rowA", "stmt_1", "stmt_2"]);
    expect(sorted).toEqual(input);
  });

  it("handles empty objects and purely non-numeric legacy keys", () => {
    expect(sortSubItemAnswerObject({})).toEqual({});

    const legacy = { z_key: "B", a_key: "A", m_key: "C" };
    const sorted = sortSubItemAnswerObject(legacy);
    expect(Object.keys(sorted)).toEqual(["a_key", "m_key", "z_key"]);
    expect(sorted).toEqual(legacy);
  });
});

describe("Audit #28: discardQueuedCompleted & retake artifact purge", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("localStorage", fakeLocalStorage);
    vi.stubGlobal("window", {
      localStorage: fakeLocalStorage,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    fakeLocalStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("removes only matching completed items from both syncQueue and failedQueue", async () => {
    const targetCompletedSync = makeQueuedResult({ status: "completed" });
    const targetInProgress = makeQueuedResult({ status: "in_progress" });
    const peerCompleted = makeQueuedResult({
      student: {
        studentId: "UJN01_SDN_1_6A_02",
        fullName: "Siti Aminah",
        class: "6A",
        schoolName: "SDN 1",
        absentNumber: "02",
      },
      status: "completed",
    });
    const otherExamCompleted = makeQueuedResult({
      examCode: "MTK02",
      status: "completed",
    });
    const targetCompletedFailed = makeQueuedResult({
      status: "completed",
      _lastError: "network timeout",
    });
    const targetForceClosedFailed = makeQueuedResult({
      status: "force_closed",
      _lastError: "forced",
    });

    window.localStorage.setItem(
      "exam_sync_queue",
      JSON.stringify([targetCompletedSync, targetInProgress, peerCompleted, otherExamCompleted]),
    );
    window.localStorage.setItem(
      "exam_failed_sync_queue",
      JSON.stringify([targetCompletedFailed, targetForceClosedFailed]),
    );

    const svc = new OfflineService();
    const changed = await svc.discardQueuedCompleted("ujn01", {
      studentId: "UJN01_SDN_1_6A_01",
      fullName: "Budi Santoso",
      class: "6A",
      schoolName: "SDN 1",
      absentNumber: "01",
    });

    expect(changed).toBe(true);

    const remainingSync = JSON.parse(
      window.localStorage.getItem("exam_sync_queue") || "[]",
    ) as QueuedResult[];
    const remainingFailed = JSON.parse(
      window.localStorage.getItem("exam_failed_sync_queue") || "[]",
    ) as QueuedResult[];

    expect(remainingSync).toHaveLength(3);
    expect(remainingSync.some((i) => i.examCode === "UJN01" && i.student.studentId === "UJN01_SDN_1_6A_01" && i.status === "completed")).toBe(false);
    expect(remainingSync.some((i) => i.status === "in_progress")).toBe(true);
    expect(remainingSync.some((i) => i.student.studentId === "UJN01_SDN_1_6A_02")).toBe(true);
    expect(remainingSync.some((i) => i.examCode === "MTK02")).toBe(true);

    expect(remainingFailed).toHaveLength(1);
    expect(remainingFailed[0].status).toBe("force_closed");

    const secondCall = await svc.discardQueuedCompleted("UJN01", "UJN01_SDN_1_6A_01");
    expect(secondCall).toBe(false);
  });

  it("clearExamAttemptArtifacts purges both queued completed and force_closed entries", async () => {
    const completedSpy = vi
      .spyOn(offlineService, "discardQueuedCompleted")
      .mockResolvedValue(true);
    const forceClosedSpy = vi
      .spyOn(offlineService, "discardQueuedForceClosed")
      .mockResolvedValue(true);

    const student = {
      studentId: "UJN01_SDN_1_6A_01",
      fullName: "Budi Santoso",
      class: "6A",
      schoolName: "SDN 1",
      absentNumber: "01",
    };

    await clearExamAttemptArtifacts("ujn01", student);

    expect(completedSpy).toHaveBeenCalledWith("UJN01", student);
    expect(forceClosedSpy).toHaveBeenCalledWith("UJN01", student);
  });

  it("persistRawAnswersBackup never locks status to completed/force_closed or wipes activity_log on RPC failure", async () => {
    const updatePayloads: Array<Record<string, unknown>> = [];
    const upsertPayloads: Array<Record<string, unknown>> = [];

    const mockFrom = vi.spyOn(supabase, "from").mockImplementation(() => {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: 42, answers: { q1: "A" }, status: "in_progress" },
                error: null,
              }),
            }),
            maybeSingle: async () => ({
              data: { id: 42, answers: { q1: "A" }, status: "in_progress" },
              error: null,
            }),
          }),
        }),
        update: (payload: Record<string, unknown>) => {
          updatePayloads.push(payload);
          return {
            eq: async () => ({ error: null }),
          };
        },
        upsert: async (payload: Record<string, unknown>) => {
          upsertPayloads.push(payload);
          return { error: null };
        },
      } as unknown as ReturnType<typeof supabase.from>;
    });

    try {
      const svc = new OfflineService() as unknown as {
        persistRawAnswersBackup: (payload: QueuedResult, numericResultId: number | null) => Promise<boolean>;
      };
      const ok = await svc.persistRawAnswersBackup(
        makeQueuedResult({ status: "completed", activityLog: [] }),
        42,
      );
      expect(ok).toBe(true);
      expect(updatePayloads).toHaveLength(1);
      expect(updatePayloads[0].status).toBe("in_progress");
      expect("activity_log" in updatePayloads[0]).toBe(false);

      mockFrom.mockImplementationOnce(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
        upsert: async (payload: Record<string, unknown>) => {
          upsertPayloads.push(payload);
          return { error: null };
        },
      } as unknown as ReturnType<typeof supabase.from>));

      mockFrom.mockImplementationOnce(() => ({
        upsert: async (payload: Record<string, unknown>) => {
          upsertPayloads.push(payload);
          return { error: null };
        },
      } as unknown as ReturnType<typeof supabase.from>));

      const okUpsert = await svc.persistRawAnswersBackup(
        makeQueuedResult({ status: "force_closed", activityLog: [] }),
        null,
      );
      expect(okUpsert).toBe(true);
      expect(upsertPayloads).toHaveLength(1);
      expect(upsertPayloads[0].status).toBe("in_progress");
    } finally {
      mockFrom.mockRestore();
    }
  });

  it("resultService.persistRawAnswersBackup never locks status to completed/force_closed or wipes activity_log, and blank TF/MATCHING objects evaluate as EMPTY", async () => {
    const updatePayloads: Array<Record<string, unknown>> = [];
    const upsertPayloads: Array<Record<string, unknown>> = [];

    const mockFrom = vi.spyOn(supabase, "from").mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: 77, answers: { q1: "A" }, status: "in_progress" },
            error: null,
          }),
          eq: () => ({
            order: () => ({
              limit: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }),
      update: (payload: Record<string, unknown>) => {
        updatePayloads.push(payload);
        return {
          eq: async () => ({ error: null }),
        };
      },
      upsert: (payload: Record<string, unknown>) => {
        upsertPayloads.push(payload);
        return {
          select: () => ({
            maybeSingle: async () => ({ data: { id: 88 }, error: null }),
          }),
        };
      },
    } as unknown as ReturnType<typeof supabase.from>));

    try {
      const svc = resultService as unknown as {
        persistRawAnswersBackup: (payload: QueuedResult) => Promise<{ ok: boolean; id?: number }>;
      };
      const resUpdate = await svc.persistRawAnswersBackup(
        makeQueuedResult({ id: 77, student: { ...makeQueuedResult().student, resultId: 77 }, status: "completed", activityLog: [] }),
      );
      expect(resUpdate.ok).toBe(true);
      expect(updatePayloads).toHaveLength(1);
      expect(updatePayloads[0].status).toBe("in_progress");
      expect("activity_log" in updatePayloads[0]).toBe(false);

      const resUpsert = await svc.persistRawAnswersBackup(
        makeQueuedResult({ status: "force_closed", activityLog: [] }),
      );
      expect(resUpsert.ok).toBe(true);
      expect(upsertPayloads).toHaveLength(1);
      expect(upsertPayloads[0].status).toBe("in_progress");
    } finally {
      mockFrom.mockRestore();
    }

    expect(
      evaluateQuestionAnswerStatus(
        {
          id: "tf1",
          questionText: "TF",
          questionType: "TRUE_FALSE",
          trueFalseRows: [
            { text: "P1", answer: true },
            { text: "P2", answer: false },
          ],
          correctAnswer: "",
        },
        { tf1: JSON.stringify({ "0": "", "1": "   " }) },
      ),
    ).toBe("EMPTY");

    expect(
      evaluateQuestionAnswerStatus(
        {
          id: "m1",
          questionText: "Match",
          questionType: "MATCHING",
          matchingPairs: [
            { left: "A", right: "1" },
            { left: "B", right: "2" },
          ],
          correctAnswer: "",
        },
        { m1: JSON.stringify({ "0": "", "1": "   " }) },
      ),
    ).toBe("EMPTY");
  });
});
