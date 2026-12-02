import test from "node:test";
import assert from "node:assert/strict";
import { computeInvitationCountdown } from "./invitationCountdownUtils";
import type { ExamConfig } from "../../types";

const baseConfig = (overrides: Partial<ExamConfig> = {}): ExamConfig => ({
  examMode: "UJIAN",
  timezone: "WIB",
  startDate: "2026-12-10",
  endDate: "2026-12-10",
  timeLimit: 90,
  date: "2026-12-10",
  startTime: "08:00",
  endTime: "10:00",
  allowRetakes: false,
  detectBehavior: false,
  autoSubmitInactive: false,
  autoSaveInterval: 30,
  shuffleQuestions: false,
  shuffleAnswers: false,
  continueWithPermission: false,
  showResultToStudent: true,
  showCorrectAnswer: true,
  enablePublicStream: false,
  disableRealtime: false,
  trackLocation: false,
  subject: "Matematika",
  classLevel: "IX",
  examType: "SAS",
  description: "",
  ...overrides,
});

test("PR mode is immediately started with null timeLeft", () => {
  const res = computeInvitationCountdown(baseConfig({ examMode: "PR" }), Date.now());
  assert.equal(res.isStarted, true);
  assert.equal(res.timeLeft, null);
});

test("upcoming exam returns exact countdown parts without mutating state", () => {
  // 2026-12-10 08:00 WIB = 2026-12-10 01:00:00 UTC
  const targetUtc = Date.UTC(2026, 11, 10, 1, 0, 0);
  // 1 day, 2 hours, 3 minutes, 4 seconds before start
  const nowMs = targetUtc - (((1 * 24 + 2) * 60 + 3) * 60 + 4) * 1000;
  const res = computeInvitationCountdown(baseConfig(), nowMs);

  assert.equal(res.isStarted, false);
  assert.deepEqual(res.timeLeft, { d: 1, h: 2, m: 3, s: 4 });
});

test("started exam returns isStarted=true when nowMs >= startTime", () => {
  const targetUtc = Date.UTC(2026, 11, 10, 1, 0, 0);
  const res = computeInvitationCountdown(baseConfig(), targetUtc + 5000);

  assert.equal(res.isStarted, true);
  assert.equal(res.timeLeft, null);
});
