import { describe, expect, it } from "vitest";
import { generateSmartFallbackQuestions } from "../services/smartFallbackGenerator";
import { analyticsService } from "../services/analyticsService";
import type { Exam, ExamConfig, Result, TeacherProfile } from "../types";

const createBaseConfig = (overrides: Partial<ExamConfig> = {}): ExamConfig => ({
  examMode: "UJIAN",
  timeLimit: 60,
  date: "2026-12-01",
  startTime: "08:00",
  allowRetakes: false,
  detectBehavior: false,
  autoSubmitInactive: false,
  autoSaveInterval: 10,
  shuffleQuestions: false,
  shuffleAnswers: false,
  continueWithPermission: false,
  showResultToStudent: true,
  showCorrectAnswer: false,
  enablePublicStream: false,
  disableRealtime: false,
  trackLocation: false,
  subject: "Matematika",
  classLevel: "9",
  examType: "UH",
  description: "Evaluasi",
  ...overrides,
});

describe("Perbaikan #1: smartFallbackGenerator MATCHING pairs & #2: AnalyticsService filtering", () => {
  it("generates Cartesian MATCHING fallback questions with left/right properties (never leftText/rightText)", () => {
    const quadQuestions = generateSmartFallbackQuestions({
      count: 1,
      subject: "Matematika",
      types: ["Menjodohkan"],
      blueprint: "Grafik fungsi kuadrat pada bidang kartesius",
      includeImages: true,
    });

    expect(quadQuestions).toHaveLength(1);
    const quadPairs = quadQuestions[0].matchingPairs;
    expect(quadPairs && quadPairs.length).toBeGreaterThan(0);
    quadPairs?.forEach((pair) => {
      expect(typeof pair.left).toBe("string");
      expect(pair.left.length).toBeGreaterThan(0);
      expect(typeof pair.right).toBe("string");
      expect(pair.right.length).toBeGreaterThan(0);
      expect("leftText" in pair).toBe(false);
      expect("rightText" in pair).toBe(false);
    });

    const triangleQuestions = generateSmartFallbackQuestions({
      count: 1,
      subject: "Matematika",
      types: ["Menjodohkan"],
      blueprint: "Koordinat kartesius segitiga ABC",
      includeImages: true,
    });

    expect(triangleQuestions).toHaveLength(1);
    const triPairs = triangleQuestions[0].matchingPairs;
    expect(triPairs && triPairs.length).toBeGreaterThan(0);
    triPairs?.forEach((pair) => {
      expect(typeof pair.left).toBe("string");
      expect(pair.left.length).toBeGreaterThan(0);
      expect(typeof pair.right).toBe("string");
      expect(pair.right.length).toBeGreaterThan(0);
      expect("leftText" in pair).toBe(false);
      expect("rightText" in pair).toBe(false);
    });
  });

  it("normalizes school names for admin_sekolah and filters by regency for super_admin", () => {
    const exams: Record<string, Exam> = {
      EX1: {
        code: "EX1",
        authorId: "t1",
        authorSchool: "  SMA Negeri 1 Denpasar ",
        questions: [],
        config: createBaseConfig({ description: "Ujian Wilayah Kota Denpasar" }),
      },
      EX2: {
        code: "EX2",
        authorId: "t2",
        authorSchool: "SMA Negeri 1 Badung",
        questions: [],
        config: createBaseConfig({ description: "Ujian Wilayah Kabupaten Badung" }),
      },
    };

    const results: Result[] = [
      {
        student: {
          studentId: "s1",
          fullName: "Andi",
          class: "9A",
          absentNumber: "1",
          schoolName: "sma negeri 1 denpasar",
        },
        examCode: "EX1",
        answers: {},
        score: 90,
        totalQuestions: 10,
        correctAnswers: 9,
        timestamp: Date.now(),
      },
      {
        student: {
          studentId: "s2",
          fullName: "Budi",
          class: "9B",
          absentNumber: "2",
          schoolName: "SMA Negeri 1 Badung",
        },
        examCode: "EX2",
        answers: {},
        score: 85,
        totalQuestions: 10,
        correctAnswers: 8,
        timestamp: Date.now(),
      },
    ];

    const adminProfile: TeacherProfile = {
      id: "admin-1",
      fullName: "Admin",
      accountType: "admin_sekolah",
      school: "SMA Negeri 1 Denpasar",
    };

    const adminFiltered = analyticsService.filterResultsByRoleAndCriteria(
      results,
      exams,
      adminProfile,
      { dateRange: "all", classLevel: "ALL", school: "ALL" },
    );
    expect(adminFiltered.filteredResults.map((r) => r.examCode)).toEqual(["EX1"]);

    const superAdminProfile: TeacherProfile = {
      id: "sa-1",
      fullName: "Super Admin",
      accountType: "super_admin",
      school: "-",
    };

    const regencyFiltered = analyticsService.filterResultsByRoleAndCriteria(
      results,
      exams,
      superAdminProfile,
      { dateRange: "all", classLevel: "ALL", regency: "Denpasar" },
    );
    expect(regencyFiltered.filteredResults.map((r) => r.examCode)).toEqual(["EX1"]);
  });
});
