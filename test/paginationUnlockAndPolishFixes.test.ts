// @vitest-environment node
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { examService } from "../services/exam";
import { supabase } from "../lib/supabase";
import { formatDateInIndonesianTimezone } from "../utils/timezoneUtils";

describe("Follow-up Audit Fixes #5-#7: Pagination, SQL Token Normalization & URL/Date Polish", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("#5: syncRegisteredStudents paginates backup fetch past 1,000 rows without losing other-school students", async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({
      exam_code: "EXAM1",
      school_name: "SDN Lama",
      class_name: "6A",
      student_name: `Siswa ${i + 1}`,
      absent_number: String(i + 1),
      is_active: false,
    }));
    const page2 = [
      {
        exam_code: "EXAM1",
        school_name: "SDN Jauh",
        class_name: "6B",
        student_name: "Siswa 1001",
        absent_number: "1",
        is_active: true,
      },
    ];

    const rangeCalls: Array<[number, number]> = [];
    const insertedBatches: any[][] = [];

    vi.spyOn(supabase, "from").mockImplementation((table: string) => {
      if (table === "registered_students") {
        return {
          select: () => ({
            eq: () => ({
              range: async (from: number, to: number) => {
                rangeCalls.push([from, to]);
                return from === 0
                  ? { data: page1, error: null }
                  : { data: page2, error: null };
              },
            }),
          }),
          delete: () => ({
            eq: async () => ({ error: null }),
          }),
          insert: async (batch: any[]) => {
            insertedBatches.push(batch);
            return { error: null };
          },
        } as any;
      }
      return {} as any;
    });

    await (examService as any).syncRegisteredStudents({
      code: "EXAM1",
      authorSchool: "SDN Baru",
      config: {
        registeredStudents: [
          {
            school_name: "SDN Baru",
            class_name: "6A",
            student_name: "Andi",
            absent_number: "1",
          },
        ],
      },
    });

    expect(rangeCalls).toEqual([
      [0, 999],
      [1000, 1999],
    ]);

    const allInserted = insertedBatches.flat();
    expect(allInserted.some((r) => r.school_name === "SDN Baru" && r.student_name === "Andi")).toBe(true);
    expect(allInserted.some((r) => r.school_name === "SDN Jauh" && r.student_name === "Siswa 1001")).toBe(true);
    expect(allInserted).toHaveLength(1002);
  });

  it("#5: useInvitationModal and useUserManagementView paginate with range() and drop .limit(2500)", () => {
    const inviteSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/useInvitationModal.ts"),
      "utf8",
    );
    expect(inviteSrc).not.toContain(".limit(2500)");
    expect(inviteSrc).toContain(".range(from, from + PAGE_SIZE - 1)");

    const userMgmtSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/useUserManagementView.ts"),
      "utf8",
    );
    expect(userMgmtSrc).toContain("const fetchAllPages");
    expect(userMgmtSrc).toContain('fetchAllPages(\n        "exams"');
    expect(userMgmtSrc).toContain('fetchAllPages(\n        "results"');
    expect(userMgmtSrc).toContain('fetchAllPages("exam_summaries", "*")');
  });

  it("#6: SQL unlock token RPCs and helper normalize exam_code with UPPER(TRIM(...))", () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), "calculate_and_submit_exam.sql"),
      "utf8",
    );

    const helperStart = sql.indexOf("CREATE OR REPLACE FUNCTION public._uc_is_authorized_proctor_or_teacher(");
    const helperEnd = sql.indexOf("CREATE OR REPLACE FUNCTION public.generate_unlock_token(");
    const genStart = helperEnd;
    const genEnd = sql.indexOf("CREATE OR REPLACE FUNCTION public.verify_unlock_token(");
    const verStart = genEnd;
    const verEnd = sql.indexOf("CREATE OR REPLACE FUNCTION public.teacher_manage_student_session(");

    expect(helperStart).toBeGreaterThan(-1);
    expect(genStart).toBeGreaterThan(helperStart);
    expect(verStart).toBeGreaterThan(genStart);
    expect(verEnd).toBeGreaterThan(verStart);

    const helperSql = sql.slice(helperStart, helperEnd);
    const genSql = sql.slice(genStart, genEnd);
    const verSql = sql.slice(verStart, verEnd);

    expect(helperSql).toContain("v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));");
    expect(helperSql).toContain("UPPER(TRIM(code)) = v_clean_code");

    expect(genSql).toContain("v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));");
    expect(genSql).toContain("UPPER(TRIM(exam_code)) = v_clean_code");

    expect(verSql).toContain("v_clean_code TEXT := UPPER(TRIM(COALESCE(p_exam_code, '')));");
    expect(verSql).toContain("UPPER(TRIM(exam_code)) = v_clean_code");

    const manageStart = sql.indexOf("CREATE OR REPLACE FUNCTION public.teacher_manage_student_session(");
    const manageEnd = sql.indexOf("GRANT EXECUTE ON FUNCTION public.teacher_manage_student_session(", manageStart);
    expect(manageStart).toBeGreaterThan(-1);
    expect(manageEnd).toBeGreaterThan(manageStart);
    const manageSql = sql.slice(manageStart, manageEnd);
    expect(manageSql).toContain("v_row.status = 'completed'");
    expect(manageSql).toContain("AND status <> 'completed'");
    expect(manageSql).toContain("'ALREADY_COMPLETED'");
  });

  it("#7: safe URL/noopener guards, escaped stylesheet href, and Indonesian timezone archive fallback date", () => {
    const analysisSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/views/QuestionAnalysisItem.tsx"),
      "utf8",
    );
    expect(analysisSrc).toContain("getSafeImageUrl(q.optionImages[i]!)");
    expect(analysisSrc).toContain('window.open(safeOptionImg, "_blank", "noopener,noreferrer")');

    const archiveAiSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/archive/ArchiveAiPromptPanel.tsx"),
      "utf8",
    );
    expect(archiveAiSrc).toContain('window.open(url, "_blank", "noopener,noreferrer")');

    const extAiSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/views/ExternalAiPromptPanel.tsx"),
      "utf8",
    );
    expect(extAiSrc).toContain('window.open(url, "_blank", "noopener,noreferrer")');

    const bookGenSrc = fs.readFileSync(
      path.resolve(process.cwd(), "components/teacher/useBookGenerator.ts"),
      "utf8",
    );
    expect(bookGenSrc).toContain("/^(https?:\\/\\/|\\/)/i.test(rawHref)");
    expect(bookGenSrc).toContain('.replace(/"/g, "&quot;")');

    const archiveSrc = fs.readFileSync(
      path.resolve(process.cwd(), "services/archive.ts"),
      "utf8",
    );
    expect(archiveSrc).toContain("formatDateInIndonesianTimezone(Date.now(), exam.config.timezone || 'WIB')");
    expect(archiveSrc).not.toContain("new Date().toISOString().split('T')[0]");

    // Verify 01:00 WIB on 2026-12-20 (= 2026-12-19T18:00:00Z) formats as 2026-12-20, not 2026-12-19
    expect(formatDateInIndonesianTimezone(Date.parse("2026-12-19T18:00:00Z"), "WIB")).toBe("2026-12-20");
  });
});
