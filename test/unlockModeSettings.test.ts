import { describe, it, expect } from "vitest";
import {
  requiresUnlockCode,
  canResumeAfterServerUnlockCheck,
} from "../utils/studentLockState";

describe("unlockMode settings helpers", () => {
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
});
