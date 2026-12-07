import { beforeEach, describe, expect, it } from "vitest";
import {
  clearExamAttemptArtifacts,
  clearLocalStudentLockArtifacts,
  mergeLocalProgressAfterUnlock,
  shouldTreatSessionAsForceClosed,
} from "../utils/studentLockState";
import {
  filterOutLocalCompletedEntries,
  getLocalCompletedStudents,
  saveLocalCompletedStudent,
  type LocalCompletedEntry,
} from "../utils/studentIdentity";
import { offlineService } from "../services/offline";
import {
  classifyForeignElement,
  evaluateViewportShrinkDimensions,
} from "../utils/kioskSecurity";
import type { Student } from "../types";

const makeStudent = (overrides?: Partial<Student>): Student => ({
  fullName: "Budi Santoso",
  studentId: "UJN01_SDN_1_6A_01",
  class: "6A",
  absentNumber: "01",
  schoolName: "SDN 1",
  ...overrides,
});

describe("Student Lock Precedence & Cleanup", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("lets authoritative server in_progress override stale local force_closed artifacts", () => {
    const serverTs = 1_700_000_100_000;
    const outcome = shouldTreatSessionAsForceClosed({
      isPR: false,
      serverResult: { status: "in_progress", timestamp: serverTs },
      queuedSubmission: { status: "force_closed", timestamp: serverTs - 10_000 },
      localProgress: { status: "force_closed", lastUpdated: serverTs - 5_000 },
      localCompleted: { status: "force_closed", timestamp: serverTs - 5_000 },
    });

    expect(outcome).toEqual({
      isForceClosed: false,
      source: "none",
      shouldClearStaleLocal: true,
    });
  });

  it("keeps force_closed when a genuinely newer offline force_closed queue item exists", () => {
    const serverTs = 1_700_000_100_000;
    const outcome = shouldTreatSessionAsForceClosed({
      isPR: false,
      serverResult: { status: "in_progress", timestamp: serverTs },
      queuedSubmission: { status: "force_closed", timestamp: serverTs + 5_000 },
    });

    expect(outcome).toEqual({
      isForceClosed: true,
      source: "queue",
      shouldClearStaleLocal: false,
    });
  });

  it("never locks sessions in PR mode and uses local fallbacks when offline", () => {
    expect(
      shouldTreatSessionAsForceClosed({
        isPR: true,
        serverResult: { status: "force_closed", timestamp: 1_000 },
        localProgress: { status: "force_closed" },
      }),
    ).toEqual({
      isForceClosed: false,
      source: "none",
      shouldClearStaleLocal: false,
    });

    expect(
      shouldTreatSessionAsForceClosed({
        isPR: false,
        serverResult: null,
        localProgress: { status: "force_closed" },
      }),
    ).toEqual({
      isForceClosed: true,
      source: "local_progress",
      shouldClearStaleLocal: false,
    });
  });

  it("filters only force_closed completed_students entries for the unlocked student", () => {
    const unlockedStudent = makeStudent();
    const otherStudent = makeStudent({
      fullName: "Ani Wijaya",
      studentId: "UJN01_SDN_1_6A_02",
      absentNumber: "02",
    });

    const entries: LocalCompletedEntry[] = [
      {
        student: unlockedStudent,
        status: "force_closed",
        timestamp: 1000,
        updatedAt: 1000,
      },
      {
        student: otherStudent,
        status: "force_closed",
        timestamp: 1000,
        updatedAt: 1000,
      },
      {
        student: unlockedStudent,
        status: "completed",
        timestamp: 900,
        updatedAt: 900,
      },
    ];

    const { next, removed } = filterOutLocalCompletedEntries(entries, unlockedStudent, [
      "force_closed",
    ]);
    expect(removed).toBe(true);
    expect(next).toHaveLength(2);
    expect(next.some((e) => e.student.studentId === otherStudent.studentId)).toBe(true);
    expect(
      next.some(
        (e) =>
          e.student.studentId === unlockedStudent.studentId && e.status === "completed",
      ),
    ).toBe(true);
  });

  it("updates local progress status and active _deviceId after unlock", () => {
    const merged = mergeLocalProgressAfterUnlock(
      {
        answers: { q1: "A", _deviceId: "old_device_1" },
        logs: ["violation"],
        status: "force_closed",
        lastUpdated: 1000,
      },
      "new_device_2",
      2000,
    );

    expect(merged.status).toBe("in_progress");
    expect(merged.answers?._deviceId).toBe("new_device_2");
    expect(merged.answers?.q1).toBe("A");
    expect(merged.lastUpdated).toBe(2000);
  });

  it("discards queued/failed force_closed items and cleans all client lock artifacts", async () => {
    const student = makeStudent();
    const other = makeStudent({
      fullName: "Citra",
      studentId: "UJN01_SDN_1_6A_03",
      absentNumber: "03",
    });

    window.localStorage.setItem(`exam_lock_UJN01_${student.studentId}`, "1");
    saveLocalCompletedStudent("UJN01", student, "force_closed");
    saveLocalCompletedStudent("UJN01", other, "force_closed");

    await offlineService.saveLocalProgress(`exam_local_UJN01_${student.studentId}`, {
      answers: { q1: "B", _deviceId: "stale_dev" },
      status: "force_closed",
      lastUpdated: 500,
    });

    const internalOffline = offlineService as unknown as {
      syncQueue: Array<Record<string, unknown>>;
      failedQueue: Array<Record<string, unknown>>;
    };
    internalOffline.syncQueue = [
      {
        id: 1,
        examCode: "UJN01",
        student,
        answers: {},
        score: 0,
        correctAnswers: 0,
        totalQuestions: 10,
        timestamp: 1000,
        status: "force_closed",
      },
      {
        id: 2,
        examCode: "UJN01",
        student: other,
        answers: {},
        score: 0,
        correctAnswers: 0,
        totalQuestions: 10,
        timestamp: 1000,
        status: "force_closed",
      },
    ];
    internalOffline.failedQueue = [
      {
        id: 3,
        examCode: "UJN01",
        student,
        answers: {},
        score: 0,
        correctAnswers: 0,
        totalQuestions: 10,
        timestamp: 900,
        status: "force_closed",
      },
    ];

    await clearLocalStudentLockArtifacts("UJN01", student, {
      currentDeviceId: "active_dev_9",
    });

    expect(window.localStorage.getItem(`exam_lock_UJN01_${student.studentId}`)).toBeNull();
    const remainingCompleted = getLocalCompletedStudents("UJN01");
    expect(remainingCompleted).toHaveLength(1);
    expect(remainingCompleted[0].student.studentId).toBe(other.studentId);

    expect(offlineService.getSyncQueue()).toHaveLength(1);
    expect(offlineService.getSyncQueue()[0].student.studentId).toBe(other.studentId);
    expect(offlineService.getFailedQueue()).toHaveLength(0);

    const localProg = (await offlineService.getLocalProgress(
      `exam_local_UJN01_${student.studentId}`,
    )) as { status?: string; answers?: Record<string, string> } | null;
    expect(localProg?.status).toBe("in_progress");
    expect(localProg?.answers?._deviceId).toBe("active_dev_9");
  });

  it("clears all retake artifacts for the target student without removing peer state", async () => {
    const student = makeStudent();
    const peer = makeStudent({
      fullName: "Dewi Lestari",
      studentId: "UJN01_SDN_1_6A_04",
      absentNumber: "04",
    });

    window.localStorage.setItem(`exam_lock_UJN01_${student.studentId}`, "1");
    window.localStorage.setItem(`exam_order_UJN01_${student.studentId}`, '{"qOrder":["q1"]}');
    window.localStorage.setItem(`exam_last_q_UJN01_${student.studentId}`, "q1");
    window.localStorage.setItem(`feedback_submitted_UJN01_${student.studentId}`, "1");
    window.localStorage.setItem(`exam_media_play_UJN01_${student.studentId}_q1_audio`, '{"used":2,"active":false}');
    window.localStorage.setItem(`exam_media_play_UJN01_${student.studentId}_q1_video`, '{"used":1,"active":false}');
    window.localStorage.setItem(`exam_order_UJN01_${peer.studentId}`, '{"qOrder":["q2"]}');
    saveLocalCompletedStudent("UJN01", student, "completed");
    saveLocalCompletedStudent("UJN01", peer, "completed");

    await offlineService.saveLocalProgress(`exam_local_UJN01_${student.studentId}`, {
      answers: { q1: "A" },
      status: "completed",
      lastUpdated: 1000,
    });
    await offlineService.saveLocalProgress(`exam_local_UJN01_${peer.studentId}`, {
      answers: { q2: "B" },
      status: "completed",
      lastUpdated: 1000,
    });

    await clearExamAttemptArtifacts("UJN01", student);

    expect(window.localStorage.getItem(`exam_lock_UJN01_${student.studentId}`)).toBeNull();
    expect(window.localStorage.getItem(`exam_order_UJN01_${student.studentId}`)).toBeNull();
    expect(window.localStorage.getItem(`exam_last_q_UJN01_${student.studentId}`)).toBeNull();
    expect(window.localStorage.getItem(`feedback_submitted_UJN01_${student.studentId}`)).toBeNull();
    expect(window.localStorage.getItem(`exam_media_play_UJN01_${student.studentId}_q1_audio`)).toBeNull();
    expect(window.localStorage.getItem(`exam_media_play_UJN01_${student.studentId}_q1_video`)).toBeNull();
    expect(window.localStorage.getItem(`exam_order_UJN01_${peer.studentId}`)).toBe('{"qOrder":["q2"]}');

    expect(await offlineService.getLocalProgress(`exam_local_UJN01_${student.studentId}`)).toBeNull();
    expect(await offlineService.getLocalProgress(`exam_local_UJN01_${peer.studentId}`)).not.toBeNull();
    expect(getLocalCompletedStudents("UJN01").map((e) => e.student.studentId)).toEqual([
      peer.studentId,
    ]);
  });
});

describe("Kiosk Viewport & Foreign DOM Security Heuristics", () => {
  it("allows non-maximized desktop windows without false split-screen lockouts", () => {
    const res = evaluateViewportShrinkDimensions({
      curW: 1100,
      curH: 780,
      availW: 1920,
      availH: 1040,
      baseW: 1100,
      baseH: 780,
      vvHeight: 780,
      isTouch: false,
      isTyping: false,
      enteredFullscreen: false,
    });
    expect(res.isSuspicious).toBe(false);
  });

  it("flags genuine desktop split-screen and narrow side-by-side windows", () => {
    const shrankFromBaseline = evaluateViewportShrinkDimensions({
      curW: 700,
      curH: 900,
      availW: 1440,
      availH: 900,
      baseW: 1440,
      baseH: 900,
      vvHeight: 900,
      isTouch: false,
      isTyping: false,
      enteredFullscreen: false,
    });
    expect(shrankFromBaseline.isSuspicious).toBe(true);
    expect(shrankFromBaseline.reason).toBe("split_screen");

    const exitedFullscreenToHalf = evaluateViewportShrinkDimensions({
      curW: 900,
      curH: 1000,
      availW: 1920,
      availH: 1080,
      baseW: 1000,
      baseH: 1000,
      vvHeight: 1000,
      isTouch: false,
      isTyping: false,
      enteredFullscreen: true,
    });
    expect(exitedFullscreenToHalf.isSuspicious).toBe(true);
    expect(exitedFullscreenToHalf.reason).toBe("split_screen");
  });

  it("ignores mobile soft keyboard height drops while typing, but catches mobile split-screen", () => {
    const softKeyboard = evaluateViewportShrinkDimensions({
      curW: 390,
      curH: 430,
      availW: 390,
      availH: 844,
      baseW: 390,
      baseH: 760,
      vvHeight: 430,
      isTouch: true,
      isTyping: true,
      enteredFullscreen: false,
    });
    expect(softKeyboard.isSuspicious).toBe(false);

    const mobileSplitScreen = evaluateViewportShrinkDimensions({
      curW: 390,
      curH: 380,
      availW: 390,
      availH: 844,
      baseW: 390,
      baseH: 760,
      vvHeight: 380,
      isTouch: true,
      isTyping: false,
      enteredFullscreen: false,
    });
    expect(mobileSplitScreen.isSuspicious).toBe(true);
    expect(mobileSplitScreen.reason).toBe("split_screen");
  });

  it("ignores benign extensions, neutralizes unknown overlays safely, and enforces lock only for AI solvers", () => {
    for (const benign of [
      "bitwarden-popup DIV",
      "1password-extension-icon",
      "darkreader-inline-css STYLE",
      "grammarly-extension GRAMMARLY-EXTENSION",
      "ublock-origin-panel",
    ]) {
      expect(
        classifyForeignElement({
          descriptor: benign,
          tagName: "DIV",
          isWhitelisted: false,
          hasShadowRoot: true,
          hasCustomTagName: true,
          isFloatingOverlay: true,
        }),
      ).toEqual({
        detected: false,
        action: "ignore",
        enforceLock: false,
        neutralizedCount: 0,
      });
    }

    const unknownCustomTag = classifyForeignElement({
      descriptor: "some-os-helper-bar SOME-OS-HELPER-BAR",
      tagName: "SOME-OS-HELPER-BAR",
      isWhitelisted: false,
      hasShadowRoot: true,
      hasCustomTagName: true,
      isFloatingOverlay: true,
    });
    expect(unknownCustomTag.detected).toBe(true);
    expect(unknownCustomTag.action).toBe("neutralize_only");
    expect(unknownCustomTag.enforceLock).toBe(false);

    const translatorBar = classifyForeignElement({
      descriptor: "goog-te-banner-frame IFRAME",
      tagName: "IFRAME",
      isWhitelisted: false,
      hasShadowRoot: false,
      hasCustomTagName: false,
      isFloatingOverlay: true,
    });
    expect(translatorBar.detected).toBe(true);
    expect(translatorBar.action).toBe("neutralize_only");
    expect(translatorBar.enforceLock).toBe(false);

    for (const aiName of [
      "monica-ai-widget MONICA-CHAT",
      "sider-sidebar-container",
      "questionai-solver-panel",
      "chatgpt-helper-root",
    ]) {
      const aiScan = classifyForeignElement({
        descriptor: aiName,
        tagName: "DIV",
        isWhitelisted: false,
        hasShadowRoot: true,
        hasCustomTagName: false,
        isFloatingOverlay: true,
      });
      expect(aiScan.detected).toBe(true);
      expect(aiScan.action).toBe("neutralize_and_lock");
      expect(aiScan.enforceLock).toBe(true);
      expect(aiScan.kind).toBe("ai_extension");
    }
  });
});
