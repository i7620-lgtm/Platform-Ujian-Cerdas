import { afterEach, describe, it, expect, vi } from "vitest";
import { supabase } from "../lib/supabase";
import { resultService } from "../services/result";
import {
  requiresUnlockCode,
  canResumeAfterServerUnlockCheck,
} from "../utils/studentLockState";

describe("unlockMode settings helpers", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("requiresUnlockCode", () => {
    it("defaults to true (WITH_CODE) when config or unlockMode is missing", () => {
      expect(requiresUnlockCode(undefined)).toBe(true);
      expect(requiresUnlockCode(null)).toBe(true);
      expect(requiresUnlockCode({})).toBe(true);
    });

    it("returns true for WITH_CODE", () => {
      expect(requiresUnlockCode({ unlockMode: "WITH_CODE" })).toBe(true);
    });

    it("returns false for WITHOUT_CODE", () => {
      expect(requiresUnlockCode({ unlockMode: "WITHOUT_CODE" })).toBe(false);
    });
  });

  describe("canResumeAfterServerUnlockCheck", () => {
    it("fails closed when serverResult is null", () => {
      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: null,
          lockReason: "force_closed",
          currentDeviceId: "dev-1",
        }),
      ).toEqual({ canResume: false, reason: "not_found" });
    });

    it("denies resume when exam was completed by proctor/teacher", () => {
      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: { status: "completed", device_id: "dev-1", answers: {} },
          lockReason: "force_closed",
          currentDeviceId: "dev-1",
        }),
      ).toEqual({ canResume: false, reason: "completed" });
    });

    it("denies resume when server still reports force_closed", () => {
      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: { status: "force_closed", device_id: "dev-1", answers: {} },
          lockReason: "force_closed",
          currentDeviceId: "dev-1",
        }),
      ).toEqual({ canResume: false, reason: "still_locked" });
    });

    it("allows resume when server reports in_progress for force_closed lock", () => {
      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: { status: "in_progress", device_id: null, answers: {} },
          lockReason: "force_closed",
          currentDeviceId: "dev-1",
        }),
      ).toEqual({ canResume: true, reason: "unlocked" });
    });

    it("blocks offline bypass when a newer queued force_closed has not synced to server yet", () => {
      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: {
            status: "in_progress",
            device_id: "dev-1",
            answers: {},
            timestamp: 10_000,
          },
          queuedSubmission: { status: "force_closed", timestamp: 15_000 },
          lockReason: "force_closed",
          currentDeviceId: "dev-1",
        }),
      ).toEqual({ canResume: false, reason: "pending_lock_sync" });
    });

    it("fails closed when queued force_closed exists and server timestamp is missing", () => {
      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: {
            status: "in_progress",
            device_id: "dev-1",
            answers: {},
          },
          queuedSubmission: { status: "force_closed", timestamp: 15_000 },
          lockReason: "force_closed",
          currentDeviceId: "dev-1",
        }),
      ).toEqual({ canResume: false, reason: "pending_lock_sync" });
    });

    it("allows resume when proctor unlocked on server strictly after a stale queued force_closed", () => {
      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: {
            status: "in_progress",
            device_id: null,
            answers: {},
            timestamp: 25_000,
          },
          queuedSubmission: { status: "force_closed", timestamp: 15_000 },
          lockReason: "force_closed",
          currentDeviceId: "dev-1",
        }),
      ).toEqual({ canResume: true, reason: "unlocked" });
    });

    it("denies resume for other_device lock when server device_id differs", () => {
      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: {
            status: "in_progress",
            device_id: "dev-old",
            answers: { _deviceId: "dev-old" },
          },
          lockReason: "other_device",
          currentDeviceId: "dev-new",
        }),
      ).toEqual({ canResume: false, reason: "other_device" });
    });

    it("allows resume for other_device lock when server answers._deviceId differs only if cleared or matching", () => {
      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: {
            status: "in_progress",
            device_id: null,
            answers: { _deviceId: "dev-old" },
          },
          lockReason: "other_device",
          currentDeviceId: "dev-new",
        }),
      ).toEqual({ canResume: false, reason: "other_device" });

      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: {
            status: "in_progress",
            device_id: null,
            answers: {},
          },
          lockReason: "other_device",
          currentDeviceId: "dev-new",
        }),
      ).toEqual({ canResume: true, reason: "unlocked" });

      expect(
        canResumeAfterServerUnlockCheck({
          serverResult: {
            status: "in_progress",
            device_id: "dev-new",
            answers: { _deviceId: "dev-new" },
          },
          lockReason: "other_device",
          currentDeviceId: "dev-new",
        }),
      ).toEqual({ canResume: true, reason: "unlocked" });
    });
  });

  describe("teacher_manage_student_session RPC payload validation", () => {
    it("throws on unlockStudentExam when RPC returns success: false with RESULT_NOT_FOUND", async () => {
      const rpcSpy = vi.spyOn(supabase, "rpc").mockResolvedValueOnce({
        data: { success: false, error: "RESULT_NOT_FOUND" },
        error: null,
      } as any);

      await expect(
        resultService.unlockStudentExam(" ab12cd ", "stu-1", "tok-1"),
      ).rejects.toThrow("Data sesi siswa tidak ditemukan di server.");

      expect(rpcSpy).toHaveBeenCalledWith("teacher_manage_student_session", {
        p_exam_code: "AB12CD",
        p_student_id: "stu-1",
        p_action: "unlock",
        p_proctor_token: "tok-1",
      });
    });

    it("throws on unlockStudentExam when RPC returns success: false with EXAM_NOT_FOUND", async () => {
      vi.spyOn(supabase, "rpc").mockResolvedValueOnce({
        data: { success: false, error: "EXAM_NOT_FOUND" },
        error: null,
      } as any);

      await expect(
        resultService.unlockStudentExam("AB12CD", "stu-1"),
      ).rejects.toThrow("Data ujian tidak ditemukan di server.");
    });

    it("resolves on unlockStudentExam when RPC returns success: true", async () => {
      vi.spyOn(supabase, "rpc").mockResolvedValueOnce({
        data: { success: true, result_id: 99, action: "unlock" },
        error: null,
      } as any);

      await expect(
        resultService.unlockStudentExam("AB12CD", "stu-1"),
      ).resolves.toBeUndefined();
    });

    it("throws on finishStudentExam when RPC returns success: false", async () => {
      vi.spyOn(supabase, "rpc").mockResolvedValueOnce({
        data: { success: false, error: "RESULT_NOT_FOUND" },
        error: null,
      } as any);

      await expect(
        resultService.finishStudentExam("AB12CD", "stu-1"),
      ).rejects.toThrow("Data sesi siswa tidak ditemukan di server.");
    });

    it("throws clear message on unlockStudentExam when RPC returns ALREADY_COMPLETED", async () => {
      vi.spyOn(supabase, "rpc").mockResolvedValueOnce({
        data: { success: false, error: "ALREADY_COMPLETED" },
        error: null,
      } as any);

      await expect(
        resultService.unlockStudentExam("AB12CD", "stu-1"),
      ).rejects.toThrow("Ujian siswa sudah selesai dan tidak dapat dibuka kuncinya kembali.");
    });
  });
});
