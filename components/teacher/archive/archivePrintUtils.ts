import type { ArchiveTab, Exam, Question, Result } from "../../../types";
import { hydrateMathInContainer } from "../../../utils/mathRenderer";
import {
  compareClassNames,
  extractCleanClassLabel,
  normalizeClassToken,
} from "../../../utils/studentIdentity";
import { checkAnswerStatus, getCalculatedStats } from "./archiveUtils";
import {
  analyzeQuestionTypePerformance,
  calculateAggregateStats,
  parseValidKkmValue,
} from "../examUtils";
import type { ClassAnalysisPrintItem } from "./print/PrintClassAnalysisTable";

export const resolveStudentClassRaw = (
  student:
    | Result["student"]
    | (Result["student"] & { className?: string; class_name?: string })
    | null
    | undefined,
): string => {
  if (!student) return "";
  const legacy = student as Result["student"] & {
    className?: string;
    class_name?: string;
  };
  return String(student.class || legacy.className || legacy.class_name || "").trim();
};

export interface ArchivePrintTabMeta {
  tab: ArchiveTab;
  title: string;
  subtitle: string;
}

export type ArchivePrintDataScope =
  | "CURRENT_VIEW"
  | "ALL_OVERALL"
  | "PER_SCHOOL"
  | "PER_CLASS";

export type ArchivePrintContentMode =
  | "ACTIVE_TAB"
  | "FULL_ARCHIVE"
  | "CUSTOM_SECTIONS";

export interface ArchivePrintSections {
  analysis: boolean;
  classAnalysis: boolean;
  aiAnalysis: boolean;
  students: boolean;
  detail: boolean;
}

export interface ArchivePrintConfig {
  dataScope: ArchivePrintDataScope;
  schoolTarget: string; // "ALL_SPLIT" or exact school name
  classTarget: string; // "ALL_SPLIT" or `${schoolName}___${classToken}`
  contentMode: ArchivePrintContentMode;
  sections: ArchivePrintSections;
}

export interface ArchiveSchoolOption {
  schoolName: string;
  studentCount: number;
}

export interface ArchiveClassOption {
  key: string;
  schoolName: string;
  className: string;
  classToken: string;
  studentCount: number;
  label: string;
}

export type StudentStatsMap = Map<
  string,
  { correct: number; wrong: number; empty: number; score: number; duration: number }
>;

export interface ArchiveStatsSnapshot {
  averageScore: number;
  highestScore: number;
  lowestScore: number;
  totalStudents: number;
  activeStudents?: number;
  unattemptedStudents?: number;
  averageCompletionTime: number;
  categoryStats: { name: string; percentage: number }[];
  levelStats: { name: string; percentage: number }[];
  questionTypeStats: { type: string; typeName: string; percentage: number }[];
  uniqueSchools: string[];
  questionAnalysisData: {
    id: string;
    correctRate: number;
    options?: string[];
    distribution: Record<string, number>;
  }[];
  classAnalysisData: ClassAnalysisPrintItem[];
}

export interface ArchivePrintAiReportItem {
  subTabKey: string;
  title: string;
  badge: string;
  isOverall: boolean;
  content: string;
  scopedResults: Result[];
}

export interface ArchivePrintBundle {
  key: string;
  title: string;
  subtitle: string;
  filterLabel: string;
  selectedSchoolFilter: string;
  schoolBannerName?: string;
  results: Result[];
  stats: ArchiveStatsSnapshot;
  aiReports: ArchivePrintAiReportItem[];
}

export interface ResolvedArchivePrintPlan {
  effectiveSections: ArchivePrintSections;
  bundles: ArchivePrintBundle[];
  includeDetailAppendix: boolean;
  isDetailOnly: boolean;
  isMultiBundle: boolean;
  activeSectionCount: number;
}

export const ALL_ARCHIVE_PRINT_SECTIONS: ArchivePrintSections = {
  analysis: true,
  classAnalysis: true,
  aiAnalysis: true,
  students: true,
  detail: true,
};

export function getSectionsForArchiveTab(tab: ArchiveTab): ArchivePrintSections {
  return {
    analysis: tab === "ANALYSIS",
    classAnalysis: tab === "CLASS_ANALYSIS",
    aiAnalysis: tab === "AI_ANALYSIS",
    students: tab === "STUDENTS",
    detail: tab === "DETAIL",
  };
}

export function resolveEffectivePrintSections(
  config: ArchivePrintConfig,
  activeTab: ArchiveTab,
): ArchivePrintSections {
  if (config.contentMode === "ACTIVE_TAB") {
    return getSectionsForArchiveTab(activeTab);
  }
  if (config.contentMode === "FULL_ARCHIVE") {
    return { ...ALL_ARCHIVE_PRINT_SECTIONS };
  }
  return { ...config.sections };
}

export function countEnabledPrintSections(sections: ArchivePrintSections): number {
  return [
    sections.analysis,
    sections.classAnalysis,
    sections.aiAnalysis,
    sections.students,
    sections.detail,
  ].filter(Boolean).length;
}

export function extractArchiveSchoolOptions(results: Result[]): ArchiveSchoolOption[] {
  const counts = new Map<string, number>();
  for (const r of results) {
    const school = r.student.schoolName || "Tanpa Sekolah";
    counts.set(school, (counts.get(school) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: "base" }))
    .map(([schoolName, studentCount]) => ({ schoolName, studentCount }));
}

export function buildArchiveClassKey(schoolName: string, className: string): string {
  const token = normalizeClassToken(className) || className.toLowerCase();
  return `${schoolName}___${token}`;
}

export function extractArchiveClassOptions(results: Result[]): ArchiveClassOption[] {
  const schoolCount = new Set(results.map((r) => r.student.schoolName || "Tanpa Sekolah")).size;
  const map = new Map<string, ArchiveClassOption>();

  for (const r of results) {
    const schoolName = r.student.schoolName || "Tanpa Sekolah";
    const className =
      extractCleanClassLabel(resolveStudentClassRaw(r.student), r.student.schoolName) ||
      "Tanpa Kelas";
    const classToken = normalizeClassToken(className) || className.toLowerCase();
    const key = `${schoolName}___${classToken}`;
    const existing = map.get(key);
    if (existing) {
      existing.studentCount += 1;
    } else {
      map.set(key, {
        key,
        schoolName,
        className,
        classToken,
        studentCount: 1,
        label: schoolCount > 1 ? `Kelas ${className} — ${schoolName}` : `Kelas ${className}`,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const schoolCmp = a.schoolName.localeCompare(b.schoolName, undefined, {
      numeric: true,
      sensitivity: "base",
    });
    if (schoolCmp !== 0) return schoolCmp;
    return compareClassNames(a.className, b.className, a.schoolName, b.schoolName);
  });
}

export function createDefaultArchivePrintConfig(params: {
  activeTab: ArchiveTab;
  allResults: Result[];
  selectedSchool: string;
  selectedClass: string;
}): ArchivePrintConfig {
  const { activeTab, allResults, selectedSchool, selectedClass } = params;
  const schools = extractArchiveSchoolOptions(allResults);
  const classes = extractArchiveClassOptions(allResults);

  const defaultSchoolTarget =
    selectedSchool !== "ALL" && schools.some((s) => s.schoolName === selectedSchool)
      ? selectedSchool
      : schools.length === 1
        ? schools[0].schoolName
        : "ALL_SPLIT";

  let defaultClassTarget = "ALL_SPLIT";
  if (selectedClass !== "ALL") {
    const selectedClassTok = normalizeClassToken(selectedClass) || selectedClass.toLowerCase();
    const matched = classes.find(
      (c) =>
        (selectedSchool === "ALL" || c.schoolName === selectedSchool) &&
        (c.classToken === selectedClassTok || c.className === selectedClass),
    );
    if (matched) defaultClassTarget = matched.key;
  } else if (classes.length === 1) {
    defaultClassTarget = classes[0].key;
  }

  return {
    dataScope: "CURRENT_VIEW",
    schoolTarget: defaultSchoolTarget,
    classTarget: defaultClassTarget,
    contentMode: "ACTIVE_TAB",
    sections: getSectionsForArchiveTab(activeTab),
  };
}

export function resolveArchivePrintTabMeta(tab: ArchiveTab): ArchivePrintTabMeta {
  switch (tab) {
    case "DETAIL":
      return {
        tab,
        title: "Detail Ujian & Bank Soal",
        subtitle: "Naskah Soal, Kunci Jawaban, dan Pembahasan",
      };
    case "STUDENTS":
      return {
        tab,
        title: "Rekap Hasil Siswa",
        subtitle: "Daftar Lengkap Nilai, Ketepatan Jawaban, dan Durasi Pengerjaan",
      };
    case "ANALYSIS":
      return {
        tab,
        title: "Analisis Soal & Butir Soal",
        subtitle: "Ringkasan Statistik, Penguasaan Materi, dan Tingkat Kesukaran",
      };
    case "CLASS_ANALYSIS":
      return {
        tab,
        title: "Analisis Perbandingan Kelas",
        subtitle: "Ringkasan Performa dan Ketuntasan Siswa per Sekolah & Kelas",
      };
    case "AI_ANALYSIS":
    default:
      return {
        tab: "AI_ANALYSIS",
        title: "Laporan Analisis Lanjutan AI",
        subtitle: "Sebaran Nilai, Diagnosis Pembelajaran, dan Rencana Tindak Lanjut",
      };
  }
}

export interface ActiveAiSubTabContext {
  hasAnalysis: boolean;
  subTabKey: string;
  title: string;
  badge: string;
  content: string;
  scopedResults: Result[];
}

export function resolveActiveAiSubTabContext(params: {
  aiAnalyses?: Record<string, string>;
  aiAnalysisResult?: string | null;
  activeAiSubTab?: string;
  selectedSchool: string;
  selectedClass: string;
  allResults: Result[];
  filteredResults: Result[];
  authorSchool?: string;
  uniqueSchoolsCount: number;
}): ActiveAiSubTabContext {
  const {
    aiAnalyses,
    aiAnalysisResult,
    activeAiSubTab,
    selectedSchool,
    selectedClass,
    allResults,
    filteredResults,
    authorSchool,
    uniqueSchoolsCount,
  } = params;

  const availableKeys =
    aiAnalyses && Object.keys(aiAnalyses).length > 0
      ? Object.keys(aiAnalyses).sort((a, b) => {
          if (a === "OVERALL") return -1;
          if (b === "OVERALL") return 1;
          return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
        })
      : aiAnalysisResult
        ? ["OVERALL"]
        : [];

  const displayedKeys = availableKeys.filter((key) => {
    if (key === "OVERALL") return true;
    const match = key.match(/school_(.*)_class_(.*)/);
    if (match) {
      const schoolName = match[1];
      const className = match[2];
      const matchSchool =
        selectedSchool === "ALL" || schoolName === "ALL" || schoolName === selectedSchool;
      const matchClass = selectedClass === "ALL" || className === selectedClass;
      return matchSchool && matchClass;
    }
    const legacyClass = key.replace("class_", "").trim();
    return selectedClass === "ALL" || legacyClass === selectedClass;
  });

  if (displayedKeys.length === 0) {
    return {
      hasAnalysis: false,
      subTabKey: "OVERALL",
      title: "Analisis Umum (Semua Kelas)",
      badge: "Umum / Makro",
      content: "",
      scopedResults: filteredResults,
    };
  }

  const subTabKey =
    activeAiSubTab && displayedKeys.includes(activeAiSubTab)
      ? activeAiSubTab
      : displayedKeys[0];

  const content =
    (aiAnalyses && aiAnalyses[subTabKey]) || aiAnalysisResult || "";

  if (subTabKey === "OVERALL") {
    return {
      hasAnalysis: Boolean(content.trim()),
      subTabKey,
      title: "Analisis Umum (Semua Kelas)",
      badge: "Umum / Makro",
      content,
      scopedResults: filteredResults,
    };
  }

  const match = subTabKey.match(/school_(.*)_class_(.*)/);
  if (match) {
    const schoolName = match[1];
    const className = match[2];
    const scopedResults = allResults.filter((r) => {
      const rSchool = r.student.schoolName || authorSchool || "ALL";
      const rClass = resolveStudentClassRaw(r.student);
      const matchSchool = schoolName === "ALL" || rSchool === schoolName;
      return matchSchool && rClass === className;
    });
    const isMultiSchool = uniqueSchoolsCount > 1;
    return {
      hasAnalysis: Boolean(content.trim()),
      subTabKey,
      title: isMultiSchool
        ? `Analisis Khusus Kelas ${className} (${schoolName})`
        : `Analisis Khusus Kelas ${className}`,
      badge: isMultiSchool ? `Kelas ${className} (${schoolName})` : `Khusus Kelas ${className}`,
      content,
      scopedResults,
    };
  }

  return {
    hasAnalysis: Boolean(content.trim()),
    subTabKey,
    title: `Analisis: ${subTabKey}`,
    badge: "Khusus",
    content,
    scopedResults: filteredResults,
  };
}

export function isStudentSubmissionBlank(
  result: Result,
  scorableQuestions?: Question[],
): boolean {
  if (!result) return true;
  const answers = result.answers;
  if (!answers || typeof answers !== "object") return true;

  if (scorableQuestions && scorableQuestions.length > 0) {
    const scorable = scorableQuestions.filter(
      (q) => q.questionType !== "INFO" && q.questionType !== "QUESTIONNAIRE",
    );
    if (scorable.length > 0) {
      return scorable.every((q) => {
        const val = answers[q.id];
        if (val === undefined || val === null) return true;
        const str = String(val).trim();
        if (str === "" || str === "[]" || str === "{}") return true;
        return false;
      });
    }
  }

  const keys = Object.keys(answers).filter((k) => !k.startsWith("_"));
  if (keys.length === 0) return true;

  return keys.every((k) => {
    const val = answers[k];
    if (val === undefined || val === null) return true;
    const str = String(val).trim();
    return str === "" || str === "[]" || str === "{}";
  });
}

export function resolveParticipantSchoolLabel(
  exam: Exam,
  results: Result[],
): string {
  if (!results || results.length === 0) return "-";
  const schools = Array.from(
    new Set(
      results
        .map((r) => (r.student.schoolName || "").trim())
        .filter((s) => s.length > 0 && s !== "-" && s.toLowerCase() !== "tanpa sekolah"),
    ),
  );
  if (schools.length === 0) {
    return exam.authorSchool || "-";
  }
  if (schools.length <= 3) {
    return schools.join(", ");
  }
  return `${schools.slice(0, 3).join(", ")}, dkk. (${schools.length} Sekolah)`;
}

export function resolveClassSessionBreakdown(
  results: Result[],
): Array<{
  className: string;
  schoolName: string;
  studentCount: number;
  activeCount: number;
  unattemptedCount: number;
}> {
  if (!results || results.length === 0) return [];
  const classMap = new Map<
    string,
    {
      className: string;
      schoolName: string;
      studentCount: number;
      activeCount: number;
      unattemptedCount: number;
    }
  >();

  for (const r of results) {
    const schoolName = r.student.schoolName || "Tanpa Sekolah";
    const cleanLabel =
      extractCleanClassLabel(resolveStudentClassRaw(r.student), schoolName) ||
      "Tanpa Kelas";
    const key = `${schoolName}___${cleanLabel}`;
    const unattempted = isStudentSubmissionBlank(r);
    const existing = classMap.get(key);
    if (existing) {
      existing.studentCount += 1;
      if (unattempted) existing.unattemptedCount += 1;
      else existing.activeCount += 1;
    } else {
      classMap.set(key, {
        className: cleanLabel,
        schoolName,
        studentCount: 1,
        activeCount: unattempted ? 0 : 1,
        unattemptedCount: unattempted ? 1 : 0,
      });
    }
  }

  return Array.from(classMap.values()).sort((a, b) =>
    compareClassNames(a.className, b.className, a.schoolName, b.schoolName),
  );
}

export function buildArchiveStatsSnapshot(
  exam: Exam,
  targetResults: Result[],
  studentStatsMap?: StudentStatsMap,
): ArchiveStatsSnapshot {
  const isUnattempted = (r: Result) => isStudentSubmissionBlank(r, exam.questions);
  const activeResults = targetResults.filter((r) => !isUnattempted(r));
  const unattemptedResults = targetResults.filter((r) => isUnattempted(r));

  const totalStudents = targetResults.length;
  const activeStudents = activeResults.length;
  const unattemptedStudents = unattemptedResults.length;

  const kkmVal = parseValidKkmValue(exam.config?.kkm);

  const activeScores = activeResults.map(
    (r) =>
      Math.round(
        Number(studentStatsMap?.get(r.student.studentId)?.score ?? r.score ?? 0),
      ) || 0,
  );
  const averageScore =
    activeStudents > 0
      ? Math.round(activeScores.reduce((acc, s) => acc + s, 0) / activeStudents) || 0
      : 0;
  const highestScore = activeStudents > 0 ? Math.max(...activeScores) : 0;
  const lowestScore = activeStudents > 0 ? Math.min(...activeScores) : 0;

  const validTimes = activeResults
    .map((r) =>
      r.completionTime !== undefined && r.completionTime !== null
        ? r.completionTime
        : studentStatsMap?.get(r.student.studentId)?.duration,
    )
    .filter((t): t is number => typeof t === "number" && Number.isFinite(t));

  const averageCompletionTime =
    validTimes.length > 0
      ? Math.round(validTimes.reduce((acc, v) => acc + v, 0) / validTimes.length)
      : 0;

  const uniqueSchools = Array.from(
    new Set(targetResults.map((r) => r.student.schoolName || "Tanpa Sekolah")),
  ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));

  const { categoryStats, levelStats } = calculateAggregateStats(
    exam,
    activeResults.length > 0 ? activeResults : targetResults,
  );
  const questionTypeStats = analyzeQuestionTypePerformance(
    exam,
    activeResults.length > 0 ? activeResults : targetResults,
  );

  const nonInfoQuestions = exam.questions.filter((q) => q.questionType !== "INFO");
  const questionAnalysisData = nonInfoQuestions.map((q) => {
    let correctCount = 0;
    const answerCounts: Record<string, number> = {};
    for (const r of targetResults) {
      const ans = r.answers?.[q.id];
      if (checkAnswerStatus(q, r.answers || {}) === "CORRECT") {
        correctCount += 1;
      }
      if (ans) {
        answerCounts[ans] = (answerCounts[ans] || 0) + 1;
      }
    }
    return {
      id: q.id,
      correctRate:
        activeStudents > 0
          ? Math.round((correctCount / activeStudents) * 100)
          : totalStudents > 0
            ? Math.round((correctCount / totalStudents) * 100)
            : 0,
      distribution: answerCounts,
      options: q.questionType === "MULTIPLE_CHOICE" ? q.options : undefined,
    };
  });

  const classAnalysisData: ClassAnalysisPrintItem[] = [];
  for (const schoolName of uniqueSchools) {
    const schoolResults = targetResults.filter(
      (r) => (r.student.schoolName || "Tanpa Sekolah") === schoolName,
    );
    const classMap = new Map<string, { label: string; rows: Result[] }>();
    for (const r of schoolResults) {
      const cleanLabel =
        extractCleanClassLabel(resolveStudentClassRaw(r.student), r.student.schoolName) ||
        "Tanpa Kelas";
      const tok = normalizeClassToken(cleanLabel) || cleanLabel.toLowerCase();
      const entry = classMap.get(tok);
      if (entry) {
        entry.rows.push(r);
      } else {
        classMap.set(tok, { label: cleanLabel, rows: [r] });
      }
    }

    const sortedClasses = Array.from(classMap.values()).sort((a, b) =>
      compareClassNames(a.label, b.label, schoolName, schoolName),
    );

    for (const { label: className, rows: classResults } of sortedClasses) {
      const activeClassResults = classResults.filter((r) => !isUnattempted(r));
      const unattemptedClassCount = classResults.length - activeClassResults.length;
      const classScores = activeClassResults.map(
        (r) =>
          Math.round(
            Number(studentStatsMap?.get(r.student.studentId)?.score ?? r.score ?? 0),
          ) || 0,
      );
      const classTimes = activeClassResults
        .map((r) => studentStatsMap?.get(r.student.studentId)?.duration ?? (r.completionTime || 0))
        .filter((t) => t > 0);
      const avg =
        activeClassResults.length > 0
          ? Math.round(classScores.reduce((a, b) => a + b, 0) / activeClassResults.length) || 0
          : 0;
      const avgTime =
        classTimes.length > 0
          ? Math.round(classTimes.reduce((a, b) => a + b, 0) / classTimes.length)
          : 0;
      const min = activeClassResults.length > 0 ? Math.min(...classScores) : 0;
      const max = activeClassResults.length > 0 ? Math.max(...classScores) : 0;

      const passCount =
        kkmVal !== undefined
          ? classScores.filter((s) => s >= kkmVal).length
          : undefined;
      const passRate =
        kkmVal !== undefined && activeClassResults.length > 0
          ? Math.round((passCount! / activeClassResults.length) * 100)
          : undefined;

      classAnalysisData.push({
        schoolName,
        className,
        studentCount: classResults.length,
        activeCount: activeClassResults.length,
        unattemptedCount: unattemptedClassCount,
        averageScore: avg,
        averageTime: avgTime,
        lowestScore: min,
        highestScore: max,
        passRate,
        passCount,
        questionTypeStats: analyzeQuestionTypePerformance(
          exam,
          activeClassResults.length > 0 ? activeClassResults : classResults,
        ),
      });
    }
  }

  return {
    averageScore,
    highestScore,
    lowestScore,
    totalStudents,
    activeStudents,
    unattemptedStudents,
    averageCompletionTime,
    categoryStats,
    levelStats,
    questionTypeStats,
    uniqueSchools,
    questionAnalysisData,
    classAnalysisData,
  };
}

function getSortedAiEntries(
  aiAnalyses?: Record<string, string>,
  aiAnalysisResult?: string | null,
): Array<[string, string]> {
  if (aiAnalyses && Object.keys(aiAnalyses).length > 0) {
    return Object.entries(aiAnalyses)
      .filter(([, content]) => Boolean(content && content.trim()))
      .sort(([a], [b]) => {
        if (a === "OVERALL") return -1;
        if (b === "OVERALL") return 1;
        return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
      });
  }
  if (aiAnalysisResult && aiAnalysisResult.trim()) {
    return [["OVERALL", aiAnalysisResult]];
  }
  return [];
}

function parseAiKeySchoolAndClass(key: string): {
  isOverall: boolean;
  schoolName: string | null;
  className: string | null;
} {
  if (key === "OVERALL") {
    return { isOverall: true, schoolName: null, className: null };
  }
  const match = key.match(/^school_(.*)_class_(.*)$/);
  if (match) {
    return {
      isOverall: false,
      schoolName: match[1],
      className: match[2],
    };
  }
  const legacyMatch = key.match(/^class_(.*)$/);
  if (legacyMatch) {
    return {
      isOverall: false,
      schoolName: "ALL",
      className: legacyMatch[1].trim(),
    };
  }
  return { isOverall: false, schoolName: null, className: null };
}

function resolveAiReportsForBundle(params: {
  scope: ArchivePrintDataScope;
  schoolName?: string;
  className?: string;
  classToken?: string;
  allResults: Result[];
  bundleResults: Result[];
  filteredResults: Result[];
  selectedSchool: string;
  selectedClass: string;
  activeAiSubTab?: string;
  aiAnalyses?: Record<string, string>;
  aiAnalysisResult?: string | null;
  authorSchool?: string;
  uniqueSchoolsCount: number;
}): ArchivePrintAiReportItem[] {
  const {
    scope,
    schoolName,
    className,
    classToken,
    allResults,
    bundleResults,
    filteredResults,
    selectedSchool,
    selectedClass,
    activeAiSubTab,
    aiAnalyses,
    aiAnalysisResult,
    authorSchool,
    uniqueSchoolsCount,
  } = params;

  if (scope === "CURRENT_VIEW") {
    const ctx = resolveActiveAiSubTabContext({
      aiAnalyses,
      aiAnalysisResult,
      activeAiSubTab,
      selectedSchool,
      selectedClass,
      allResults,
      filteredResults,
      authorSchool,
      uniqueSchoolsCount,
    });
    if (!ctx.hasAnalysis) return [];
    return [
      {
        subTabKey: ctx.subTabKey,
        title: ctx.title,
        badge: ctx.badge,
        isOverall: ctx.subTabKey === "OVERALL",
        content: ctx.content,
        scopedResults: ctx.scopedResults,
      },
    ];
  }

  const entries = getSortedAiEntries(aiAnalyses, aiAnalysisResult);
  if (entries.length === 0) return [];

  if (scope === "ALL_OVERALL") {
    const overallEntry = entries.find(([k]) => k === "OVERALL");
    if (overallEntry) {
      return [
        {
          subTabKey: "OVERALL",
          title: "Analisis Umum (Semua Kelas)",
          badge: "Umum / Makro",
          isOverall: true,
          content: overallEntry[1],
          scopedResults: allResults,
        },
      ];
    }
    const [fallbackKey, fallbackContent] = entries[0];
    const parsed = parseAiKeySchoolAndClass(fallbackKey);
    return [
      {
        subTabKey: fallbackKey,
        title: parsed.className
          ? `Analisis Khusus Kelas ${parsed.className}`
          : `Analisis: ${fallbackKey}`,
        badge: parsed.className ? `Khusus Kelas ${parsed.className}` : "Khusus",
        isOverall: false,
        content: fallbackContent,
        scopedResults: bundleResults,
      },
    ];
  }

  if (scope === "PER_SCHOOL" && schoolName) {
    const matchedClassReports: ArchivePrintAiReportItem[] = [];
    for (const [key, content] of entries) {
      const parsed = parseAiKeySchoolAndClass(key);
      if (parsed.isOverall || !parsed.className) continue;
      const matchesSchool =
        parsed.schoolName === schoolName ||
        (parsed.schoolName === "ALL" && uniqueSchoolsCount <= 1);
      if (!matchesSchool) continue;

      const clsTok = normalizeClassToken(parsed.className) || parsed.className.toLowerCase();
      const scoped = bundleResults.filter((r) => {
        const rClean =
          extractCleanClassLabel(resolveStudentClassRaw(r.student), r.student.schoolName) ||
          "Tanpa Kelas";
        const rTok = normalizeClassToken(rClean) || rClean.toLowerCase();
        return rClean === parsed.className || rTok === clsTok;
      });
      matchedClassReports.push({
        subTabKey: key,
        title:
          uniqueSchoolsCount > 1
            ? `Analisis Khusus Kelas ${parsed.className} (${schoolName})`
            : `Analisis Khusus Kelas ${parsed.className}`,
        badge:
          uniqueSchoolsCount > 1
            ? `Kelas ${parsed.className} (${schoolName})`
            : `Khusus Kelas ${parsed.className}`,
        isOverall: false,
        content,
        scopedResults: scoped.length > 0 ? scoped : bundleResults,
      });
    }

    if (matchedClassReports.length > 0) {
      return matchedClassReports;
    }

    // Jika hanya ada 1 sekolah secara keseluruhan dan terdapat OVERALL, gunakan OVERALL
    if (uniqueSchoolsCount <= 1) {
      const overallEntry = entries.find(([k]) => k === "OVERALL");
      if (overallEntry) {
        return [
          {
            subTabKey: "OVERALL",
            title: `Analisis Umum (${schoolName})`,
            badge: schoolName,
            isOverall: true,
            content: overallEntry[1],
            scopedResults: bundleResults,
          },
        ];
      }
    }
    return [];
  }

  if (scope === "PER_CLASS" && schoolName && className) {
    const targetTok = classToken || normalizeClassToken(className) || className.toLowerCase();
    for (const [key, content] of entries) {
      const parsed = parseAiKeySchoolAndClass(key);
      if (parsed.isOverall || !parsed.className) continue;
      const matchesSchool =
        parsed.schoolName === schoolName ||
        (parsed.schoolName === "ALL" && uniqueSchoolsCount <= 1);
      if (!matchesSchool) continue;
      const entryTok = normalizeClassToken(parsed.className) || parsed.className.toLowerCase();
      if (parsed.className === className || entryTok === targetTok) {
        return [
          {
            subTabKey: key,
            title:
              uniqueSchoolsCount > 1
                ? `Analisis Khusus Kelas ${className} (${schoolName})`
                : `Analisis Khusus Kelas ${className}`,
            badge:
              uniqueSchoolsCount > 1
                ? `Kelas ${className} (${schoolName})`
                : `Khusus Kelas ${className}`,
            isOverall: false,
            content,
            scopedResults: bundleResults,
          },
        ];
      }
    }
    return [];
  }

  return [];
}

export function resolveArchivePrintBundles(params: {
  exam: Exam;
  allResults: Result[];
  filteredResults: Result[];
  selectedSchool: string;
  selectedClass: string;
  uniqueSchools: string[];
  activeTab: ArchiveTab;
  activeAiSubTab?: string;
  aiAnalyses?: Record<string, string>;
  aiAnalysisResult?: string | null;
  studentStatsMap?: StudentStatsMap;
  config?: ArchivePrintConfig;
  currentSnapshot?: ArchiveStatsSnapshot;
}): ResolvedArchivePrintPlan {
  const {
    exam,
    allResults,
    filteredResults,
    selectedSchool,
    selectedClass,
    uniqueSchools,
    activeTab,
    activeAiSubTab,
    aiAnalyses,
    aiAnalysisResult,
    studentStatsMap,
    config,
    currentSnapshot,
  } = params;

  const resolvedConfig =
    config ||
    createDefaultArchivePrintConfig({
      activeTab,
      allResults,
      selectedSchool,
      selectedClass,
    });

  const effectiveSections = resolveEffectivePrintSections(resolvedConfig, activeTab);
  const activeSectionCount = countEnabledPrintSections(effectiveSections);
  const isDetailOnly =
    effectiveSections.detail &&
    !effectiveSections.analysis &&
    !effectiveSections.classAnalysis &&
    !effectiveSections.aiAnalysis &&
    !effectiveSections.students;

  const totalUniqueSchoolsCount = Math.max(
    uniqueSchools.length,
    extractArchiveSchoolOptions(allResults).length,
  );

  const singleTabTitle = resolveArchivePrintTabMeta(activeTab).title;
  const multiSectionTitle =
    resolvedConfig.contentMode === "FULL_ARCHIVE"
      ? "Laporan Arsip Ujian Lengkap"
      : "Laporan Arsip Ujian";

  const bundles: ArchivePrintBundle[] = [];

  if (resolvedConfig.dataScope === "CURRENT_VIEW") {
    const filterParts: string[] = [];
    if (selectedSchool !== "ALL") filterParts.push(`Sekolah: ${selectedSchool}`);
    if (selectedClass !== "ALL") filterParts.push(`Kelas: ${selectedClass}`);
    const filterLabel =
      filterParts.length > 0 ? filterParts.join(" • ") : "Semua Sekolah & Kelas";

    const stats =
      currentSnapshot || buildArchiveStatsSnapshot(exam, filteredResults, studentStatsMap);

    bundles.push({
      key: "current",
      title:
        resolvedConfig.contentMode === "ACTIVE_TAB"
          ? singleTabTitle
          : multiSectionTitle,
      subtitle:
        resolvedConfig.contentMode === "ACTIVE_TAB"
          ? resolveArchivePrintTabMeta(activeTab).subtitle
          : "Tampilan Aktif Sesuai Filter Layar",
      filterLabel,
      selectedSchoolFilter: selectedSchool,
      results: filteredResults,
      stats,
      aiReports: resolveAiReportsForBundle({
        scope: "CURRENT_VIEW",
        allResults,
        bundleResults: filteredResults,
        filteredResults,
        selectedSchool,
        selectedClass,
        activeAiSubTab,
        aiAnalyses,
        aiAnalysisResult,
        authorSchool: exam.authorSchool,
        uniqueSchoolsCount: totalUniqueSchoolsCount,
      }),
    });
  } else if (resolvedConfig.dataScope === "ALL_OVERALL") {
    const stats = buildArchiveStatsSnapshot(exam, allResults, studentStatsMap);
    bundles.push({
      key: "overall",
      title:
        resolvedConfig.contentMode === "ACTIVE_TAB"
          ? singleTabTitle
          : multiSectionTitle,
      subtitle: "Data Keseluruhan Secara Umum (Semua Sekolah & Kelas)",
      filterLabel: "Semua Sekolah & Kelas",
      selectedSchoolFilter: "ALL",
      results: allResults,
      stats,
      aiReports: resolveAiReportsForBundle({
        scope: "ALL_OVERALL",
        allResults,
        bundleResults: allResults,
        filteredResults: allResults,
        selectedSchool: "ALL",
        selectedClass: "ALL",
        activeAiSubTab,
        aiAnalyses,
        aiAnalysisResult,
        authorSchool: exam.authorSchool,
        uniqueSchoolsCount: totalUniqueSchoolsCount,
      }),
    });
  } else if (resolvedConfig.dataScope === "PER_SCHOOL") {
    const schoolOptions = extractArchiveSchoolOptions(allResults);
    const targetSchools =
      resolvedConfig.schoolTarget === "ALL_SPLIT"
        ? schoolOptions.map((s) => s.schoolName)
        : schoolOptions
            .filter((s) => s.schoolName === resolvedConfig.schoolTarget)
            .map((s) => s.schoolName);

    const finalSchools =
      targetSchools.length > 0
        ? targetSchools
        : schoolOptions.length > 0
          ? [schoolOptions[0].schoolName]
          : [];

    for (const schoolName of finalSchools) {
      const schoolResults = allResults.filter(
        (r) => (r.student.schoolName || "Tanpa Sekolah") === schoolName,
      );
      const stats = buildArchiveStatsSnapshot(exam, schoolResults, studentStatsMap);
      bundles.push({
        key: `school:${schoolName}`,
        title:
          resolvedConfig.contentMode === "ACTIVE_TAB"
            ? singleTabTitle
            : multiSectionTitle,
        subtitle: `Laporan Sekolah — ${schoolName}`,
        filterLabel: `Sekolah: ${schoolName}`,
        selectedSchoolFilter: schoolName,
        schoolBannerName: schoolName,
        results: schoolResults,
        stats,
        aiReports: resolveAiReportsForBundle({
          scope: "PER_SCHOOL",
          schoolName,
          allResults,
          bundleResults: schoolResults,
          filteredResults: schoolResults,
          selectedSchool: schoolName,
          selectedClass: "ALL",
          activeAiSubTab,
          aiAnalyses,
          aiAnalysisResult,
          authorSchool: exam.authorSchool,
          uniqueSchoolsCount: totalUniqueSchoolsCount,
        }),
      });
    }
  } else if (resolvedConfig.dataScope === "PER_CLASS") {
    const classOptions = extractArchiveClassOptions(allResults);
    const targetClasses =
      resolvedConfig.classTarget === "ALL_SPLIT"
        ? classOptions
        : classOptions.filter((c) => c.key === resolvedConfig.classTarget);

    const finalClasses =
      targetClasses.length > 0
        ? targetClasses
        : classOptions.length > 0
          ? [classOptions[0]]
          : [];

    for (const clsOption of finalClasses) {
      const classResults = allResults.filter((r) => {
        const rSchool = r.student.schoolName || "Tanpa Sekolah";
        const rClean =
          extractCleanClassLabel(resolveStudentClassRaw(r.student), r.student.schoolName) ||
          "Tanpa Kelas";
        const rTok = normalizeClassToken(rClean) || rClean.toLowerCase();
        return rSchool === clsOption.schoolName && rTok === clsOption.classToken;
      });
      const stats = buildArchiveStatsSnapshot(exam, classResults, studentStatsMap);
      bundles.push({
        key: `class:${clsOption.key}`,
        title:
          resolvedConfig.contentMode === "ACTIVE_TAB"
            ? singleTabTitle
            : multiSectionTitle,
        subtitle:
          totalUniqueSchoolsCount > 1
            ? `Laporan Kelas ${clsOption.className} — ${clsOption.schoolName}`
            : `Laporan Khusus Kelas ${clsOption.className}`,
        filterLabel: `Sekolah: ${clsOption.schoolName} • Kelas: ${clsOption.className}`,
        selectedSchoolFilter: clsOption.schoolName,
        schoolBannerName: `${clsOption.schoolName} — Kelas ${clsOption.className}`,
        results: classResults,
        stats,
        aiReports: resolveAiReportsForBundle({
          scope: "PER_CLASS",
          schoolName: clsOption.schoolName,
          className: clsOption.className,
          classToken: clsOption.classToken,
          allResults,
          bundleResults: classResults,
          filteredResults: classResults,
          selectedSchool: clsOption.schoolName,
          selectedClass: clsOption.className,
          activeAiSubTab,
          aiAnalyses,
          aiAnalysisResult,
          authorSchool: exam.authorSchool,
          uniqueSchoolsCount: totalUniqueSchoolsCount,
        }),
      });
    }
  }

  return {
    effectiveSections,
    bundles,
    includeDetailAppendix: effectiveSections.detail && !isDetailOnly,
    isDetailOnly,
    isMultiBundle: bundles.length > 1,
    activeSectionCount,
  };
}

function waitAnimationFrames(count = 2): Promise<void> {
  if (typeof requestAnimationFrame === "undefined") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const step = (remaining: number) => {
      if (remaining <= 0) {
        resolve();
        return;
      }
      requestAnimationFrame(() => step(remaining - 1));
    };
    step(count);
  });
}

function waitDelay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForPrintContainerReady(
  container: HTMLElement,
  options?: {
    imageTimeoutMs?: number;
    fontTimeoutMs?: number;
    isCancelled?: () => boolean;
    onProgress?: (message: string) => void;
  },
): Promise<void> {
  const imageTimeoutMs = options?.imageTimeoutMs ?? 3000;
  const fontTimeoutMs = options?.fontTimeoutMs ?? 1500;
  const isCancelled = options?.isCancelled ?? (() => false);

  if (isCancelled()) return;

  // 1. Pastikan seluruh rumus KaTeX di dalam kontainer cetak terhidrasi
  options?.onProgress?.("Merender rumus matematika dan tabel laporan...");
  try {
    hydrateMathInContainer(container);
  } catch {
    // Abaikan kesalahan non-kritis agar cetak tetap berjalan
  }

  // 2. Tunggu font dokumen (termasuk KaTeX) siap
  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await Promise.race([document.fonts.ready, waitDelay(fontTimeoutMs)]);
    } catch {
      // Abaikan
    }
  }
  if (isCancelled()) return;

  // 3. Tunggu seluruh gambar di kontainer selesai dimuat / di-decode
  const images = Array.from(container.querySelectorAll("img"));
  if (images.length > 0) {
    options?.onProgress?.(`Memuat ${images.length} gambar stimulus & diagram...`);
    await Promise.all(
      images.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete) {
              if (typeof img.decode === "function") {
                Promise.race([img.decode().catch(() => {}), waitDelay(600)]).then(() => resolve());
              } else {
                resolve();
              }
              return;
            }
            const timer = setTimeout(() => {
              cleanup();
              resolve();
            }, imageTimeoutMs);
            const cleanup = () => {
              clearTimeout(timer);
              img.removeEventListener("load", onDone);
              img.removeEventListener("error", onDone);
            };
            const onDone = () => {
              cleanup();
              if (typeof img.decode === "function") {
                Promise.race([img.decode().catch(() => {}), waitDelay(600)]).then(() => resolve());
              } else {
                resolve();
              }
            };
            img.addEventListener("load", onDone, { once: true });
            img.addEventListener("error", onDone, { once: true });
          }),
      ),
    );
  }
  if (isCancelled()) return;

  // 4. Beri waktu jika ada grafik Recharts ResponsiveContainer (debounce ~120ms)
  if (container.querySelector(".recharts-responsive-container")) {
    options?.onProgress?.("Mengukur dimensi grafik dan diagram soal...");
    await waitDelay(200);
  }
  if (isCancelled()) return;

  // 5. Tunggu dua frame render agar SVG & tata letak cetak terlukis sempurna
  await waitAnimationFrames(2);
}
