// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { supabase } from "../lib/supabase";
import { broadcastForceSubmitOverChannel, resultService } from "../services/result";

describe("Realtime & Mode Operasi fixes", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reuses an already-joined exam-room channel without removing it", async () => {
    const activeChannel = {
      topic: "realtime:exam-room-ABC1",
      state: "joined",
      send: vi.fn().mockResolvedValue("ok"),
    };
    const getChannelsSpy = vi
      .spyOn(supabase, "getChannels")
      .mockReturnValue([activeChannel as any]);
    const channelSpy = vi.spyOn(supabase, "channel");
    const removeChannelSpy = vi.spyOn(supabase, "removeChannel");

    await broadcastForceSubmitOverChannel(" abc1 ", {
      examCode: "ABC1",
      studentId: "stu-1",
    });

    expect(getChannelsSpy).toHaveBeenCalledTimes(1);
    expect(activeChannel.send).toHaveBeenCalledWith({
      type: "broadcast",
      event: "force_submit_exam",
      payload: { examCode: "ABC1", studentId: "stu-1" },
    });
    expect(channelSpy).not.toHaveBeenCalled();
    expect(removeChannelSpy).not.toHaveBeenCalled();
  });

  it("skips Realtime broadcast in finishStudentExam when disableRealtime is undefined", async () => {
    const channelSpy = vi.spyOn(supabase, "channel");
    vi.spyOn(supabase, "rpc").mockResolvedValueOnce({ data: null, error: null } as any);
    vi.spyOn(supabase, "from").mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { config: {} }, error: null }),
        }),
      }),
    } as any);

    await resultService.finishStudentExam("leg1", "stu-legacy", "tok");
    expect(channelSpy).not.toHaveBeenCalled();
  });

  it("uses distinct student-result channel names in App.tsx and useStudentExamLogic.ts", () => {
    const appContent = readFileSync(resolve(process.cwd(), "App.tsx"), "utf8");
    const studentLogicContent = readFileSync(
      resolve(process.cwd(), "components/student/useStudentExamLogic.ts"),
      "utf8",
    );

    expect(appContent).toContain("student-result-identity-");
    expect(studentLogicContent).toContain("student-result-status-");
    expect(appContent).not.toMatch(/channel\(`student-result-\$\{/);
    expect(studentLogicContent).not.toMatch(/channel\(`student-result-\$\{/);
  });

  it("keeps Mode Operasi explanation concise with concurrent limits and no backdrop-blur", () => {
    const modalContent = readFileSync(
      resolve(
        process.cwd(),
        "components/teacher/features/exam-editor/components/ConfigInfoModal.tsx",
      ),
      "utf8",
    );

    expect(modalContent).toContain("500–1.000+");
    expect(modalContent).toContain("150–180");
    expect(modalContent).not.toMatch(/supabase/i);
    expect(modalContent).not.toContain("backdrop-blur");
  });
});
