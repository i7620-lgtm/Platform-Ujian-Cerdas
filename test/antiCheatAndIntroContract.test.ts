// @vitest-environment node
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("Perbaikan #6 & #7 (node contracts): Anti-Cheat Metadata & IDB Resume Intro", () => {
  it("#6: useExamAntiCheat preserves resultId/studentName metadata and guards pagehide during submit", () => {
    const content = fs.readFileSync(
      path.resolve(process.cwd(), "hooks/useExamAntiCheat.ts"),
      "utf8",
    );

    expect(content).toContain("flushAntiCheatLocalProgress");
    expect(content).toContain("resultId: resolvedResultId");
    expect(content).toContain("studentName: student.fullName");
    expect(content).toContain("if (isSubmittingRef.current) return;");
    expect(content).not.toMatch(
      /saveLocalProgress\(storageKey,\s*\{\s*answers:\s*answersRef\.current,\s*logs:\s*logRef\.current,?\s*\}\)/,
    );
  });

  it("#7: useStudentExamLogic dismisses intro when async IndexedDB progress restores answers", () => {
    const content = fs.readFileSync(
      path.resolve(process.cwd(), "components/student/useStudentExamLogic.ts"),
      "utf8",
    );

    expect(content).toContain("hasQuestionAnswers(loadedAnswers)");
    expect(content).toContain("setShowConfigIntro(false);");
  });
});
