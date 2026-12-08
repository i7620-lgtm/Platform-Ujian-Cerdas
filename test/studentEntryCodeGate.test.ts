import { describe, expect, it } from "vitest";
import { getExamCodeGateState } from "../components/student/studentEntryCodeGate";

describe("Student Entry Exam Code Gate", () => {
  it("locks identity fields when exam code is empty or shorter than 6 characters", () => {
    expect(getExamCodeGateState("", "idle", "")).toEqual({
      normalizedCode: "",
      isCompleteLength: false,
      isExamDetected: false,
      areIdentityFieldsLocked: true,
    });

    expect(getExamCodeGateState(" ab12 ", "found", "AB12")).toEqual({
      normalizedCode: "AB12",
      isCompleteLength: false,
      isExamDetected: false,
      areIdentityFieldsLocked: true,
    });
  });

  it("locks identity fields while checking, not_found, or network_error", () => {
    for (const status of ["idle", "checking", "not_found", "network_error"] as const) {
      const state = getExamCodeGateState("MTK06A", status, "MTK06A");
      expect(state.isCompleteLength).toBe(true);
      expect(state.isExamDetected).toBe(false);
      expect(state.areIdentityFieldsLocked).toBe(true);
    }
  });

  it("locks identity fields immediately if current 6-char code mismatches detectedExamCode", () => {
    const state = getExamCodeGateState("IPA06B", "found", "MTK06A");
    expect(state.normalizedCode).toBe("IPA06B");
    expect(state.isCompleteLength).toBe(true);
    expect(state.isExamDetected).toBe(false);
    expect(state.areIdentityFieldsLocked).toBe(true);
  });

  it("unlocks identity fields only when 6-char code matches verified detectedExamCode case-insensitively", () => {
    const state = getExamCodeGateState(" mtk06a ", "found", "MTK06A");
    expect(state).toEqual({
      normalizedCode: "MTK06A",
      isCompleteLength: true,
      isExamDetected: true,
      areIdentityFieldsLocked: false,
    });
  });
});
