import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "../lib/supabase";
import { examService } from "../services/exam";
import { resultService } from "../services/result";
import { archiveService } from "../services/archive";
import * as tursoExamClient from "../services/tursoExamClient";
import { getCalculatedStats } from "../components/teacher/archive/archiveUtils";
import { recoverArchiveQuestionsFromSource } from "../components/teacher/archive/archiveRecoveryUtils";
import { ArchiveDetailUjianView } from "../components/teacher/archive/ArchiveExamDetails";
import { FinishedAnalysisTab } from "../components/teacher/modals/selesai/FinishedAnalysisTab";
import type { Exam, Question, Result } from "../types";

function makeValidQuestions(): Question[] {
  return [
    {
      id: "q-orig-0",
      questionType: "MULTIPLE_CHOICE",
      questionText: "<p>Ibu kota Indonesia adalah?</p>",
      options: ["Jakarta", "Bandung", "Surabaya", "Medan"],
      correctAnswer: "Jakarta",
      category: "Pengetahuan Umum",
      level: "L1",
      scoreWeight: 1,
    },
    {
      id: "q-orig-1",
      questionType: "MULTIPLE_CHOICE",
      questionText: "<p>Hasil dari 5 + 7 adalah?</p>",
      options: ["10", "11", "12", "13"],
      correctAnswer: "12",
      category: "Matematika",
      level: "L1",
      scoreWeight: 1,
    },
  ];
}

function makeBaseExam(overrides: Partial<Exam> = {}): Exam {
  return {
    code: "KC0Q9S",
    authorId: "teacher-1",
    authorName: "Guru Bahasa",
    authorSchool: "SD Negeri 2 Padangsambian",
    status: "PUBLISHED",
    createdAt: "2026-12-13T10:00:00.000Z",
    questions: makeValidQuestions(),
    config: {
      subject: "Bahasa Indonesia",
      classLevel: "Kelas 6",
      examType: "SAS",
      date: "2026-12-13T08:00:00.000Z",
      startDate: "2026-12-13T08:00:00.000Z",
      endDate: "2026-12-13T10:00:00.000Z",
      timeLimit: 90,
      kkm: 75,
      isFinished: false,
      ...(overrides.config || {}),
    } as Exam["config"],
    ...overrides,
  };
}

async function renderIntoContainer(element: React.ReactElement): Promise<{
  container: HTMLDivElement;
  unmount: () => void;
}> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  flushSync(() => {
    root.render(element);
  });
  await new Promise((resolve) => setTimeout(resolve, 25));
  return {
    container,
    unmount: () => {
      flushSync(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe("Exam Question Persistence, Archive Safety & Recovery", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    (examService as any).teacherExamsMemoryCache = {};
    (examService as any).teacherExamPendingSyncSet = new Set();
    (examService as any).teacherExamSyncedKnownSet = new Set();
    (examService as any).deletedExamTombstones = new Map();
    (examService as any).hasHydratedLocalExams = true;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refuses stub-only kisi-kisi payload in saveExam so original questions cannot be wiped", async () => {
    const updateSpy = vi.fn();
    vi.spyOn(supabase, "from").mockImplementation(() => ({ update: updateSpy }) as any);

    const stubOnlyExam = makeBaseExam({
      questions: [
        {
          id: "q-stub-1",
          questionType: "MULTIPLE_CHOICE",
          questionText: "",
          options: [],
          correctAnswer: "",
          category: "Membaca",
          level: "L2",
          kisiKisi: "Menentukan ide pokok",
        },
      ],
    });

    await expect(
      examService.saveExam(stubOnlyExam, { bypassConfirmation: true }),
    ).rejects.toThrow(/hanya kisi-kisi/i);
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("preserves existing SQL DB questions in saveExam when incoming exam is questionsDeferred", async () => {
    const dbQuestions = makeValidQuestions();
    const updatedPayloads: any[] = [];

    vi.spyOn(tursoExamClient, "syncExamToTursoFromClient").mockResolvedValue({
      attempted: false,
      ok: true,
    } as any);
    vi.spyOn(examService as any, "syncRegisteredStudents").mockResolvedValue(undefined);
    vi.spyOn(examService as any, "warmExamEdgeCache").mockResolvedValue(undefined);

    let selectCall = 0;
    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "exams") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => {
                selectCall += 1;
                if (selectCall === 1) {
                  return {
                    data: {
                      code: "KC0Q9S",
                      author_id: "teacher-1",
                      config: { version: 2 },
                    },
                    error: null,
                  };
                }
                return {
                  data: { questions: dbQuestions },
                  error: null,
                };
              },
            }),
          }),
          update: (payload: any) => {
            updatedPayloads.push(payload);
            return {
              eq: () => ({
                select: async () => ({
                  data: [{ code: "KC0Q9S" }],
                  error: null,
                }),
              }),
            };
          },
        } as any;
      }
      return {} as any;
    });

    const deferredExam = makeBaseExam({
      questionsDeferred: true,
      questions: [],
    });

    await examService.saveExam(deferredExam, { bypassConfirmation: true });

    expect(updatedPayloads.length).toBeGreaterThan(0);
    expect(updatedPayloads[0].questions).toHaveLength(2);
    expect(updatedPayloads[0].questions[0].questionText).toContain("Ibu kota Indonesia");
  });

  it("preserves local cached questions during stopExamOverall when providedExam is deferred", async () => {
    const cachedQuestions = makeValidQuestions();
    const localExam = makeBaseExam({
      questions: cachedQuestions,
      questionsDeferred: false,
    });
    examService.saveLocalTeacherExam(localExam);

    vi.spyOn(resultService, "finishAllExams").mockResolvedValue(undefined);
    vi.spyOn(tursoExamClient, "syncExamToTursoFromClient").mockResolvedValue({
      attempted: false,
      ok: true,
    } as any);
    vi.spyOn(examService as any, "warmExamEdgeCache").mockResolvedValue(undefined);

    const dbUpdatePayloads: any[] = [];
    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "exams") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  code: "KC0Q9S",
                  author_id: "teacher-1",
                  school: "SD Negeri 2 Padangsambian",
                  config: localExam.config,
                  status: "PUBLISHED",
                },
                error: null,
              }),
            }),
          }),
          update: (payload: any) => {
            dbUpdatePayloads.push(payload);
            return {
              eq: async () => ({ error: null }),
            };
          },
        } as any;
      }
      return {} as any;
    });

    const deferredProvidedExam = makeBaseExam({
      questions: [],
      questionsDeferred: true,
    });

    const stopped = await resultService.stopExamOverall("KC0Q9S", deferredProvidedExam);

    expect(stopped).not.toBeNull();
    expect(stopped?.questionsDeferred).toBe(false);
    expect(stopped?.questions).toHaveLength(2);
    expect(stopped?.config.isFinished).toBe(true);
    expect(dbUpdatePayloads.length).toBeGreaterThan(0);
    expect(dbUpdatePayloads[0].questions).toBeUndefined();
  });

  it("aborts performFullArchive before touching exam_summaries or deleteExam when questions are missing", async () => {
    const emptyExam = makeBaseExam({ questions: [], questionsDeferred: true });

    vi.spyOn(examService, "getExamForArchive").mockResolvedValue(emptyExam);
    const deleteExamSpy = vi.spyOn(examService, "deleteExam");
    const uploadArchiveSpy = vi.spyOn(archiveService, "uploadArchive");
    const fromSpy = vi.spyOn(supabase, "from");

    await expect(archiveService.performFullArchive(emptyExam)).rejects.toThrow(
      /data asli.*dipertahankan/i,
    );

    expect(fromSpy).not.toHaveBeenCalled();
    expect(uploadArchiveSpy).not.toHaveBeenCalled();
    expect(deleteExamSpy).not.toHaveBeenCalled();
  });

  it("preserves stored student scores in getCalculatedStats when archive questions are empty or unmapped", () => {
    const brokenExam = makeBaseExam({ questions: [] });
    const students33: Result[] = Array.from({ length: 33 }, (_, i) => ({
      examCode: "KC0Q9S",
      student: {
        studentId: `stu-${i + 1}`,
        fullName: `Siswa ${i + 1}`,
        schoolName: "SD Negeri 2 Padangsambian",
        class: "6A",
        absentNumber: String(i + 1),
      },
      answers: {
        "q-1765000000000-0-abc12": "Jakarta",
        "q-1765000000000-1-xyz98": "12",
      },
      score: 50 + (i % 50),
      correctAnswers: 10 + (i % 10),
      totalQuestions: 20,
      completionTime: 420,
      timestamp: Date.parse("2026-12-13T09:00:00.000Z"),
    }));

    const calculatedScores = students33.map((r) => getCalculatedStats(r, brokenExam));
    expect(calculatedScores).toHaveLength(33);
    calculatedScores.forEach((stats, idx) => {
      expect(stats.score).toBe(students33[idx].score);
      expect(stats.correct).toBe(students33[idx].correctAnswers);
    });

    // Also guard against score zeroing when scorable questions exist but IDs do not overlap
    const unrelatedExam = makeBaseExam({ questions: makeValidQuestions() });
    const preserved = getCalculatedStats(students33[0], unrelatedExam);
    expect(preserved.score).toBe(students33[0].score);
    expect(preserved.correct).toBe(students33[0].correctAnswers);
  });

  it("recovers questions from a duplicated source archive and remaps cloned q-<ts>-<idx>-<rand> IDs", () => {
    const brokenExam = makeBaseExam({
      questions: [],
      questionsDeferred: true,
    });
    const brokenResults: Result[] = [
      {
        examCode: "KC0Q9S",
        student: {
          studentId: "stu-1",
          fullName: "Siswa Satu",
          schoolName: "SD Negeri 2 Padangsambian",
          class: "6A",
          absentNumber: "1",
        },
        answers: {
          "q-1797150000000-0-k9m2p": "Jakarta",
          "q-1797150000000-1-r4t8w": "12",
        },
        score: 100,
        correctAnswers: 2,
        totalQuestions: 2,
        completionTime: 300,
        timestamp: Date.parse("2026-12-13T09:00:00.000Z"),
      },
    ];

    const sourceArchivePayload = {
      exam: makeBaseExam({ code: "ORIG01", questions: makeValidQuestions() }),
      results: [],
    };

    const recovery = recoverArchiveQuestionsFromSource(
      { exam: brokenExam, results: brokenResults },
      sourceArchivePayload,
    );

    expect(recovery.ok).toBe(true);
    expect(recovery.matchMode).toBe("DUPLICATE_INDEX_ID");
    expect(recovery.restoredCount).toBe(2);
    expect(recovery.matchedAnswerIdsCount).toBe(2);
    expect(recovery.archiveData?.exam.questions[0].id).toBe("q-1797150000000-0-k9m2p");
    expect(recovery.archiveData?.exam.questions[1].id).toBe("q-1797150000000-1-r4t8w");
    expect(recovery.archiveData?.results[0].score).toBe(100);
    expect(recovery.archiveData?.results[0].correctAnswers).toBe(2);
  });

  it("renders recovery UI in ArchiveDetailUjianView and reload UI in FinishedAnalysisTab when questions are empty", async () => {
    const emptyExam = makeBaseExam({ questions: [], questionsDeferred: true });

    const detailView = await renderIntoContainer(
      <ArchiveDetailUjianView
        exam={emptyExam}
        participantCount={33}
        onAutoRetryRecover={vi.fn()}
        onRecoverFromFile={vi.fn()}
      />,
    );

    expect(detailView.container.textContent).toContain("Naskah Soal Tidak Tersedia pada Arsip");
    expect(detailView.container.textContent).toContain("33 siswa tetap aman");
    expect(detailView.container.textContent).toContain("Pilih File JSON Sumber");
    detailView.unmount();

    const retryMock = vi.fn();
    const finishedView = await renderIntoContainer(
      <FinishedAnalysisTab
        displayExam={emptyExam}
        results={[]}
        averageScore={82}
        highestScore={95}
        lowestScore={60}
        totalStudents={33}
        averageCompletionTime={600}
        formatDuration={(s) => `${s || 0}s`}
        categoryStats={[]}
        levelStats={[]}
        questionTypeStats={[]}
        questionStats={[]}
        handleUpdateKey={vi.fn()}
        onRetryLoadQuestions={retryMock}
      />,
    );

    expect(finishedView.container.textContent).toContain("Data Butir Soal Belum Termuat");
    expect(finishedView.container.textContent).toContain("Muat Ulang Soal");
    const retryBtn = Array.from(finishedView.container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Muat Ulang Soal"),
    );
    expect(retryBtn).toBeDefined();
    retryBtn?.click();
    expect(retryMock).toHaveBeenCalledTimes(1);
    finishedView.unmount();
  });
});
