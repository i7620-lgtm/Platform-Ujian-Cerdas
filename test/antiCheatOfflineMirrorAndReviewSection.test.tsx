// @vitest-environment jsdom
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OfflineService } from "../services/offline";
import { ReviewSection } from "../components/student/result/ReviewSection";
import type { Exam, ExamConfig, Result } from "../types";

const makeConfig = (overrides: Partial<ExamConfig> = {}): ExamConfig => ({
  examMode: "UJIAN",
  timeLimit: 60,
  date: "2026-12-18",
  startTime: "08:00",
  allowRetakes: false,
  detectBehavior: false,
  autoSubmitInactive: false,
  autoSaveInterval: 60,
  shuffleQuestions: false,
  shuffleAnswers: false,
  continueWithPermission: false,
  showResultToStudent: true,
  showCorrectAnswer: true,
  enablePublicStream: false,
  disableRealtime: false,
  trackLocation: false,
  subject: "IPA",
  classLevel: "6",
  examType: "UH",
  description: "",
  ...overrides,
});

describe("Perbaikan #7 & #8 (jsdom): Offline Mirror & ReviewSection", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("#7: OfflineService mirrors only exam_local_* keys to localStorage and cleans prefix", async () => {
    const idbStore = new Map<string, unknown>();
    const makeReq = <T,>(run: () => T) => {
      const req: Record<string, any> = {};
      queueMicrotask(() => {
        try {
          req.result = run();
          req.onsuccess?.({ target: req });
        } catch (err) {
          req.error = err;
          req.onerror?.({ target: req });
        }
      });
      return req;
    };
    const fakeDb = {
      objectStoreNames: { contains: () => true },
      transaction: () => {
        const tx: Record<string, any> = {
          objectStore: () => ({
            put: (val: { key: string }) =>
              makeReq(() => {
                idbStore.set(val.key, val);
                queueMicrotask(() => tx.oncomplete?.());
                return val.key;
              }),
            get: (key: string) => makeReq(() => idbStore.get(key) ?? undefined),
            openCursor: () => {
              const keys = Array.from(idbStore.keys());
              let idx = 0;
              const req: Record<string, any> = {};
              const step = () => {
                queueMicrotask(() => {
                  if (idx < keys.length) {
                    const key = keys[idx++];
                    req.result = {
                      value: idbStore.get(key),
                      delete: () => idbStore.delete(key),
                      continue: step,
                    };
                    req.onsuccess?.({ target: req });
                  } else {
                    req.result = null;
                    req.onsuccess?.({ target: req });
                    tx.oncomplete?.();
                  }
                });
              };
              step();
              return req;
            },
          }),
        };
        return tx;
      },
    };
    vi.stubGlobal("indexedDB", {
      open: () => makeReq(() => fakeDb),
    });

    const svc = new OfflineService();
    const localKey = "exam_local_UJN01_STD1";
    const bigCacheKey = "offline_exam_UJN01";

    await svc.saveLocalProgress(localKey, {
      answers: { q1: "A" },
      resultId: 55,
      studentName: "Siti",
      lastUpdated: 1234,
    });
    await svc.saveLocalProgress(bigCacheKey, { code: "UJN01", questions: [] });

    expect(idbStore.has(localKey)).toBe(true);
    expect(idbStore.has(bigCacheKey)).toBe(true);

    const mirrored = window.localStorage.getItem(localKey);
    expect(mirrored).not.toBeNull();
    expect(JSON.parse(mirrored!).resultId).toBe(55);
    expect(window.localStorage.getItem(bigCacheKey)).toBeNull();

    await svc.clearLocalProgressByPrefix("exam_local_UJN01_");
    expect(window.localStorage.getItem(localKey)).toBeNull();
    expect(idbStore.has(localKey)).toBe(false);
  });

  it("#8: ReviewSection evaluates TRUE_FALSE fallback keys, flexible booleans, and custom weights accurately", () => {
    const exam: Exam = {
      code: "REV001",
      status: "PUBLISHED",
      config: makeConfig({ showCorrectAnswer: true }),
      questions: [
        {
          id: "q_tf_fallback",
          questionText: "<p>Pernyataan IPA</p>",
          questionType: "TRUE_FALSE",
          correctAnswer: JSON.stringify([
            { text: "Air membeku pada 0C", answer: true },
            { text: "Besi lebih ringan dari kapas", answer: false },
          ]),
        },
        {
          id: "q_mc_weighted",
          questionText: "<p>Pilihan berbobot</p>",
          questionType: "MULTIPLE_CHOICE",
          options: ["Opsi A", "Opsi B", "Opsi C"],
          correctAnswer: "Opsi A",
          useCustomWeights: true,
          optionWeights: [1, 3, 0],
        },
      ],
    };

    const result: Result = {
      examCode: "REV001",
      student: {
        studentId: "REV001_6A_01",
        fullName: "Ani",
        class: "6A",
        absentNumber: "1",
      },
      answers: {
        q_tf_fallback: JSON.stringify({ 0: "true", 1: "Salah" }),
        q_mc_weighted: "Opsi B",
      },
      score: 100,
      totalQuestions: 2,
      correctAnswers: 2,
    };

    const html = renderToStaticMarkup(
      React.createElement(ReviewSection, { exam, result }),
    );

    const benarBadgeCount = (html.match(/>Benar<\/span>/g) || []).length;
    expect(benarBadgeCount).toBe(2);
    expect(html).not.toContain(">Salah</span>");
    expect(html).toContain("Air membeku pada 0C");
    expect(html).toContain("Opsi B");
  });
});
