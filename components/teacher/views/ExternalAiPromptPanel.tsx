import React, { useState, useMemo } from "react";
import {
  Sparkles,
  Copy,
  Check,
  ExternalLink,
  ClipboardPaste,
  FileText,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  PlusCircle,
  GraduationCap,
  BookOpen,
  Eye,
  CheckSquare,
  Sliders,
  Headphones,
  Box,
  PlayCircle,
  Landmark,
  ShieldCheck,
  History,
} from "lucide-react";
import type { Question } from "../../../types";
import {
  buildExternalAiPrompt,
  type AssessmentStandard,
  type CognitiveFramework,
} from "./externalAiPromptBuilder";
import { parseExternalAiOutput, type ParseResult } from "./externalAiParser";
import { rehostQuestionExternalMedia } from "../../../utils/mediaRehost";
import { showAlertModal } from "../../../stores/feedbackStore";
import { SafeHtmlStimulus } from "../../SafeHtmlStimulus";
import { sanitizeHtml } from "../examUtils";
import { hasSmilAnimationInHtml } from "../../../utils/svgRepair";
import { QUESTION_TYPE_MARKER_META } from "../../../utils/questionTypeInstruction";
import {
  SKD_CPNS_FOCUS_OPTIONS,
  SKD_CPNS_FORMASI_LIST,
  SKD_CPNS_TOTAL_QUESTIONS,
  computeSkdCpnsDistribution,
  getDefaultSkdCpnsMaterialIds,
  getMaterialsForSubtest,
  getSkdCpnsFormasiMeta,
  type SkdCpnsFocusProfile,
  type SkdCpnsFormasi,
  type SkdCpnsSubtest,
} from "../../../utils/skdCpnsPresets";

interface ExternalAiPromptPanelProps {
  onQuestionsGenerated: (questions: Question[], mode: "manual" | "auto") => void;
  onCancel?: () => void;
}

const GRADE_OPTIONS = [
  "Kelas 1 SD (Fase A)",
  "Kelas 2 SD (Fase A)",
  "Kelas 3 SD (Fase B)",
  "Kelas 4 SD (Fase B)",
  "Kelas 5 SD (Fase C)",
  "Kelas 6 SD (Fase C)",
  "Kelas 7 SMP (Fase D)",
  "Kelas 8 SMP (Fase D)",
  "Kelas 9 SMP (Fase D)",
  "Kelas 10 SMA/SMK (Fase E)",
  "Kelas 11 SMA/SMK (Fase F)",
  "Kelas 12 SMA/SMK (Fase F)",
];

const QUESTION_TYPES_LIST = [
  { id: "Pilihan Ganda", label: "PG (Pilihan Ganda)" },
  { id: "Pilihan Ganda Kompleks", label: "PGK (MCMA)" },
  { id: "Benar/Salah", label: "PGK (Kategori / Benar-Salah)" },
  { id: "Menjodohkan", label: "Matching (Menjodohkan)" },
  { id: "Isian Singkat", label: "Isian Singkat" },
  { id: "Esai", label: "Esai / Uraian" },
  { id: "Kuisioner", label: "Kuisioner / Angket (Non-Skor)" },
];

const TKA_LEVELS = [
  { id: "Level 1 - Pemahaman", label: "L1 Pemahaman", desc: "LOTS" },
  { id: "Level 2 - Penerapan", label: "L2 Penerapan", desc: "MOTS" },
  { id: "Level 3 - Penalaran", label: "L3 Penalaran", desc: "HOTS" },
];

const BLOOM_LEVELS = [
  { id: "C1 - Mengingat", label: "C1 Mengingat", desc: "Fakta" },
  { id: "C2 - Memahami", label: "C2 Memahami", desc: "Konsep" },
  { id: "C3 - Mengaplikasikan", label: "C3 Aplikasi", desc: "Penerapan" },
  { id: "C4 - Menganalisis", label: "C4 Analisis", desc: "Struktur" },
  { id: "C5 - Mengevaluasi", label: "C5 Evaluasi", desc: "Penilaian" },
  { id: "C6 - Mencipta", label: "C6 Kreasi", desc: "Solusi" },
];

const AI_LAUNCHERS = [
  {
    name: "Gemini",
    url: "https://gemini.google.com",
    bg: "bg-blue-600 hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600",
  },
  {
    name: "ChatGPT",
    url: "https://chatgpt.com",
    bg: "bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-700 dark:hover:bg-emerald-600",
  },
  {
    name: "Claude",
    url: "https://claude.ai",
    bg: "bg-amber-600 hover:bg-amber-700 dark:bg-amber-700 dark:hover:bg-amber-600",
  },
  {
    name: "DeepSeek",
    url: "https://chat.deepseek.com",
    bg: "bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-700 dark:hover:bg-indigo-600",
  },
];

const getSubjectsForStandardAndGrade = (standard: AssessmentStandard, grade: string): string[] => {
  if (standard === "tka_bskap") {
    if (grade.includes("SMA") || grade.includes("SMK") || grade.includes("Fase E") || grade.includes("Fase F")) {
      return ["Bahasa Indonesia", "Bahasa Inggris", "Matematika", "Umum / Lainnya"];
    }
    return ["Bahasa Indonesia", "Matematika", "Umum / Lainnya"];
  }

  let subjects: string[] = [];

  if (grade.includes("Fase A")) {
    subjects = [
      "Bahasa Indonesia",
      "Bahasa Inggris",
      "Matematika",
      "Muatan Lokal",
      "Pendidikan Agama dan Budi Pekerti",
      "Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)",
      "Pendidikan Pancasila",
      "Seni Budaya",
    ];
  } else if (grade.includes("Fase B") || grade.includes("Fase C")) {
    subjects = [
      "Bahasa Indonesia",
      "Bahasa Inggris",
      "Ilmu Pengetahuan Alam dan Sosial (IPAS)",
      "Matematika",
      "Muatan Lokal",
      "Pendidikan Agama dan Budi Pekerti",
      "Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)",
      "Pendidikan Pancasila",
      "Seni Budaya",
    ];
  } else if (grade.includes("Fase D")) {
    subjects = [
      "Bahasa Indonesia",
      "Bahasa Inggris",
      "Ilmu Pengetahuan Alam (IPA)",
      "Ilmu Pengetahuan Sosial (IPS)",
      "Informatika",
      "Matematika",
      "Muatan Lokal",
      "Pendidikan Agama dan Budi Pekerti",
      "Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)",
      "Pendidikan Pancasila",
      "Seni Budaya",
    ];
  } else if (grade.includes("Fase E")) {
    subjects = [
      "Bahasa Indonesia",
      "Bahasa Inggris",
      "Biologi",
      "Ekonomi",
      "Fisika",
      "Geografi",
      "Informatika",
      "Kimia",
      "Matematika",
      "Muatan Lokal",
      "Pendidikan Agama dan Budi Pekerti",
      "Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)",
      "Pendidikan Pancasila",
      "Sejarah",
      "Seni Budaya",
      "Sosiologi",
    ];
  } else {
    subjects = [
      "Antropologi",
      "Bahasa Indonesia",
      "Bahasa Indonesia Tingkat Lanjut",
      "Bahasa Inggris",
      "Bahasa Inggris Tingkat Lanjut",
      "Biologi",
      "Ekonomi",
      "Fisika",
      "Geografi",
      "Informatika",
      "Kimia",
      "Matematika",
      "Matematika Tingkat Lanjut",
      "Muatan Lokal",
      "Pendidikan Agama dan Budi Pekerti",
      "Pendidikan Jasmani, Olahraga, dan Kesehatan (PJOK)",
      "Pendidikan Pancasila",
      "Sejarah",
      "Sejarah Tingkat Lanjut",
      "Seni Budaya",
      "Sosiologi",
    ];
  }

  const sorted = [...subjects].sort((a, b) => a.localeCompare(b, "id"));
  return [...sorted, "Umum / Lainnya"];
};

export const ExternalAiPromptPanel: React.FC<ExternalAiPromptPanelProps> = ({
  onQuestionsGenerated,
}) => {
  const [activeStep, setActiveStep] = useState<"builder" | "importer">("builder");

  const [standard, setStandard] = useState<AssessmentStandard>("kurikulum_merdeka");
  const [gradeClass, setGradeClass] = useState("Kelas 6 SD (Fase C)");

  const availableSubjects = useMemo(() => {
    return getSubjectsForStandardAndGrade(standard, gradeClass);
  }, [standard, gradeClass]);

  const [subjectState, setSubjectState] = useState("");
  const [customSubject, setCustomSubject] = useState("");

  const activeSubject = availableSubjects.includes(subjectState)
    ? subjectState
    : availableSubjects[0] || "Matematika";

  const [cognitiveFramework, setCognitiveFramework] = useState<CognitiveFramework>("TKA");
  const [selectedTkaLevels, setSelectedTkaLevels] = useState<string[]>([
    "Level 2 - Penerapan",
    "Level 3 - Penalaran",
  ]);
  const [selectedBloomLevels, setSelectedBloomLevels] = useState<string[]>([
    "C3 - Mengaplikasikan",
    "C4 - Menganalisis",
  ]);

  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(5);
  const [enableScoreWeighting, setEnableScoreWeighting] = useState<boolean>(true);
  const [selectedTypes, setSelectedTypes] = useState<string[]>([
    "Pilihan Ganda",
    "Pilihan Ganda Kompleks",
    "Benar/Salah",
  ]);
  const [kisiKisi, setKisiKisi] = useState("");
  const [includeVisuals, setIncludeVisuals] = useState(true);
  const [enableAnimatedSvg, setEnableAnimatedSvg] = useState(false);
  const [enableVisual3d, setEnableVisual3d] = useState(false);
  const [enableAnimated3d, setEnableAnimated3d] = useState(false);
  const [includeAudioVideo, setIncludeAudioVideo] = useState(false);
  const [showVisualPreview, setShowVisualPreview] = useState(false);

  // State khusus standar SKD CPNS
  const [cpnsSubtest, setCpnsSubtest] = useState<SkdCpnsSubtest>("CAMPURAN");
  const [cpnsIncludeLegacy, setCpnsIncludeLegacy] = useState(false);
  const [cpnsSelectedMaterials, setCpnsSelectedMaterials] = useState<string[]>(() =>
    getDefaultSkdCpnsMaterialIds("CAMPURAN", false),
  );
  const [cpnsFocusProfile, setCpnsFocusProfile] = useState<SkdCpnsFocusProfile>("STANDAR_CAT");
  const [cpnsFormasi, setCpnsFormasi] = useState<SkdCpnsFormasi>("umum");

  const [copied, setCopied] = useState(false);
  const [launchNotice, setLaunchNotice] = useState<string | null>(null);

  const [pastedText, setPastedText] = useState("");
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [isDeploying, setIsDeploying] = useState(false);

  const isCpns = standard === "skd_cpns";

  const cpnsAvailableMaterials = useMemo(
    () => getMaterialsForSubtest(cpnsSubtest, cpnsIncludeLegacy),
    [cpnsSubtest, cpnsIncludeLegacy],
  );

  const cpnsGroupedMaterials = useMemo(() => {
    const map = new Map<string, typeof cpnsAvailableMaterials>();
    for (const item of cpnsAvailableMaterials) {
      const list = map.get(item.group) || [];
      list.push(item);
      map.set(item.group, list);
    }
    return Array.from(map.entries());
  }, [cpnsAvailableMaterials]);

  const cpnsDistribution = useMemo(
    () => computeSkdCpnsDistribution(count, cpnsSubtest),
    [count, cpnsSubtest],
  );

  const cpnsFormasiMeta = useMemo(
    () => getSkdCpnsFormasiMeta(cpnsFormasi),
    [cpnsFormasi],
  );

  const activeCognitiveLevels =
    cognitiveFramework === "TKA" ? selectedTkaLevels : selectedBloomLevels;

  const handleSelectStandard = (next: AssessmentStandard) => {
    setStandard(next);
    if (next === "skd_cpns") {
      if (count < 10) setCount(10);
      setIncludeAudioVideo(false);
    } else if (count > 50) {
      setCount(50);
    }
  };

  const handleSelectCpnsSubtest = (nextSubtest: SkdCpnsSubtest) => {
    setCpnsSubtest(nextSubtest);
    setCpnsSelectedMaterials(getDefaultSkdCpnsMaterialIds(nextSubtest, cpnsIncludeLegacy));
    if (nextSubtest === "TWK") setCount(30);
    else if (nextSubtest === "TIU") setCount(35);
    else if (nextSubtest === "TKP") setCount(45);
    else if (count === 30 || count === 35 || count === 45) setCount(20);
  };

  const handleToggleCpnsLegacy = () => {
    const nextLegacy = !cpnsIncludeLegacy;
    setCpnsIncludeLegacy(nextLegacy);
    const allowedIds = getMaterialsForSubtest(cpnsSubtest, nextLegacy).map((m) => m.id);
    if (nextLegacy) {
      const addedLegacyIds = getMaterialsForSubtest(cpnsSubtest, true)
        .filter((m) => m.isLegacy)
        .map((m) => m.id);
      setCpnsSelectedMaterials((prev) => Array.from(new Set([...prev, ...addedLegacyIds])));
    } else {
      const filtered = cpnsSelectedMaterials.filter((id) => allowedIds.includes(id));
      setCpnsSelectedMaterials(
        filtered.length > 0 ? filtered : getDefaultSkdCpnsMaterialIds(cpnsSubtest, false),
      );
    }
  };

  const toggleCpnsMaterial = (id: string) => {
    if (cpnsSelectedMaterials.includes(id)) {
      const remaining = cpnsSelectedMaterials.filter((m) => m !== id);
      const validRemaining = remaining.filter((mId) =>
        cpnsAvailableMaterials.some((mat) => mat.id === mId),
      );
      if (validRemaining.length > 0) {
        setCpnsSelectedMaterials(remaining);
      }
    } else {
      setCpnsSelectedMaterials([...cpnsSelectedMaterials, id]);
    }
  };

  const toggleCognitiveLevel = (levelId: string) => {
    if (cognitiveFramework === "TKA") {
      if (selectedTkaLevels.includes(levelId)) {
        if (selectedTkaLevels.length > 1) {
          setSelectedTkaLevels(selectedTkaLevels.filter((l) => l !== levelId));
        }
      } else {
        setSelectedTkaLevels([...selectedTkaLevels, levelId]);
      }
    } else {
      if (selectedBloomLevels.includes(levelId)) {
        if (selectedBloomLevels.length > 1) {
          setSelectedBloomLevels(selectedBloomLevels.filter((l) => l !== levelId));
        }
      } else {
        setSelectedBloomLevels([...selectedBloomLevels, levelId]);
      }
    }
  };

  const effectiveSubjectName =
    activeSubject === "Umum / Lainnya"
      ? customSubject.trim() || "Mata Pelajaran Umum"
      : activeSubject;

  const effectiveRequestedTypes = isCpns
    ? ["Pilihan Ganda"]
    : selectedTypes.length > 0
      ? selectedTypes
      : ["Pilihan Ganda"];

  const generatedPrompt = buildExternalAiPrompt({
    standard,
    subject: effectiveSubjectName,
    gradeClass,
    topic: topic.trim() || "Topik Utama Pembelajaran",
    count,
    questionTypes: effectiveRequestedTypes,
    cognitiveFramework,
    cognitiveLevels: activeCognitiveLevels,
    kisiKisi,
    includeVisuals,
    enableVisual2d: includeVisuals,
    enableAnimatedSvg: includeVisuals && enableAnimatedSvg,
    enableVisual3d,
    enableAnimated3d: enableVisual3d && enableAnimated3d,
    includeAudioVideo: isCpns ? false : includeAudioVideo,
    enableScoreWeighting,
    defaultScoreWeight: 1,
    cpnsSubtest,
    cpnsSelectedMaterials,
    cpnsIncludeLegacyPatterns: cpnsIncludeLegacy,
    cpnsFocusProfile,
    cpnsFormasi,
  });

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      console.error("Gagal menyalin prompt:", e);
    }
  };

  const handleLaunchAi = async (aiName: string, url: string) => {
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      setLaunchNotice(`Prompt disalin! Membuka ${aiName}...`);
      setTimeout(() => setLaunchNotice(null), 3000);
    } catch (e) {
      console.error("Gagal menyalin prompt:", e);
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const toggleType = (typeId: string) => {
    if (selectedTypes.includes(typeId)) {
      if (selectedTypes.length > 1) {
        setSelectedTypes(selectedTypes.filter((t) => t !== typeId));
      }
    } else {
      setSelectedTypes([...selectedTypes, typeId]);
    }
  };

  const handleTextChange = (text: string) => {
    setPastedText(text);
    if (text.trim()) {
      const result = parseExternalAiOutput(text, effectiveRequestedTypes);
      setParseResult(result);
    } else {
      setParseResult(null);
    }
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        handleTextChange(text);
      }
    } catch (e) {
      console.error("Gagal membaca clipboard:", e);
    }
  };

  const handleDeployQuestions = async () => {
    if (!parseResult || !parseResult.success || parseResult.questions.length === 0 || isDeploying) {
      return;
    }

    setIsDeploying(true);
    try {
      const processedQuestions: Question[] = [];
      let totalRejected = 0;

      for (const q of parseResult.questions) {
        const res = await rehostQuestionExternalMedia(q, {
          allowDataUrlFallback: true,
        });
        processedQuestions.push(res.question);
        totalRejected += res.rejectedUrls.length;
      }

      if (totalRejected > 0) {
        void showAlertModal({
          title: "Sebagian Gambar Eksternal Diblokir",
          message: `${totalRejected} tautan gambar pihak ketiga di luar whitelist CDN gagal disimpan otomatis ke CDN resmi dan telah ditolak demi keamanan. Anda dapat mengunggah gambar pengganti langsung di editor soal.`,
          tone: "warning",
        });
      }

      onQuestionsGenerated(processedQuestions, "auto");
    } finally {
      setIsDeploying(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border-2 border-indigo-100 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden transition-all duration-300 max-w-7xl mx-auto">
      {/* Header Banner Ultra-Kompak */}
      <div className="bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-700 px-4 py-3 text-white">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="bg-white/20 backdrop-blur-md px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase flex items-center gap-1 shrink-0">
              <Sparkles className="w-3 h-3 text-yellow-300 fill-yellow-300" />
              Prompt & Impor Soal
            </span>
            <h3 className="text-base font-black text-white tracking-tight truncate">
              Rancang & Impor Soal AI
            </h3>
          </div>

          {/* Step Nav Toggle */}
          <div className="flex items-center bg-black/20 p-0.5 rounded-xl border border-white/10 shrink-0 self-start sm:self-auto">
            <button
              onClick={() => setActiveStep("builder")}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeStep === "builder"
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-white/80 hover:text-white"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              1. Rancang Prompt
            </button>
            <button
              onClick={() => setActiveStep("importer")}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeStep === "importer"
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-white/80 hover:text-white"
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              2. Impor & Deploy
              {parseResult?.success && (
                <span className="bg-emerald-500 text-white text-[9px] px-1.5 py-0.2 rounded-full font-extrabold">
                  {parseResult.questions.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Body - Ultra Kompak */}
      <div className="p-3.5 sm:p-4 md:p-5">
        {activeStep === "builder" ? (
          /* STEP 1: ADAPTIVE 3-STANDARD LAYOUT */
          <div className="space-y-3">
            {/* STANDAR ACUAN SOAL — 3 PILIHAN UTAMA */}
            <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Standar Acuan Soal
                </label>
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Pilih 1 standar — tampilan form &amp; isi prompt otomatis menyesuaikan tanpa tumpang tindih
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectStandard("kurikulum_merdeka")}
                  aria-pressed={standard === "kurikulum_merdeka"}
                  className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                    standard === "kurikulum_merdeka"
                      ? "border-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 shadow-sm ring-1 ring-indigo-500/40"
                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300"
                  }`}
                >
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    standard === "kurikulum_merdeka"
                      ? "bg-indigo-600 text-white"
                      : "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400"
                  }`}>
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-xs leading-tight flex items-center justify-between gap-1">
                      <span className="truncate">Kurikulum Merdeka</span>
                      {standard === "kurikulum_merdeka" && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-300 shrink-0 stroke-[3]" />}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      CP/TP · SD–SMA/SMK
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectStandard("tka_bskap")}
                  aria-pressed={standard === "tka_bskap"}
                  className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                    standard === "tka_bskap"
                      ? "border-purple-600 bg-purple-50 dark:bg-purple-950/60 text-purple-800 dark:text-purple-200 shadow-sm ring-1 ring-purple-500/40"
                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300"
                  }`}
                >
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    standard === "tka_bskap"
                      ? "bg-purple-600 text-white"
                      : "bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400"
                  }`}>
                    <GraduationCap className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-xs leading-tight flex items-center justify-between gap-1">
                      <span className="truncate">TKA Kemendikdasmen</span>
                      {standard === "tka_bskap" && <Check className="w-3.5 h-3.5 text-purple-600 dark:text-purple-300 shrink-0 stroke-[3]" />}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      BSKAP 047/H/AN/2025
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectStandard("skd_cpns")}
                  aria-pressed={standard === "skd_cpns"}
                  className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                    standard === "skd_cpns"
                      ? "border-amber-600 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 shadow-sm ring-1 ring-amber-500/40"
                      : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300"
                  }`}
                >
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    standard === "skd_cpns"
                      ? "bg-amber-600 text-white"
                      : "bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400"
                  }`}>
                    <Landmark className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-xs leading-tight flex items-center justify-between gap-1">
                      <span className="truncate">SKD CPNS (CAT BKN)</span>
                      {standard === "skd_cpns" && <Check className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300 shrink-0 stroke-[3]" />}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      KepmenPANRB 674/2026
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {isCpns ? (
              /* MODE KHUSUS SKD CPNS (CAT BKN) */
              <>
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
                  {/* KIRI: SUBTES, FORMASI, JUMLAH & VISUAL */}
                  <div className="lg:col-span-5 bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-3">
                    {/* Subtes SKD */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                        Subtes SKD CPNS
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1.5">
                        {([
                          { id: "CAMPURAN", label: "Campuran", sub: "30 : 35 : 45" },
                          { id: "TWK", label: "TWK", sub: "Wawasan Kebangsaan" },
                          { id: "TIU", label: "TIU", sub: "Intelegensia Umum" },
                          { id: "TKP", label: "TKP", sub: "Karakteristik Pribadi" },
                        ] as Array<{ id: SkdCpnsSubtest; label: string; sub: string }>).map((item) => {
                          const active = cpnsSubtest === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => handleSelectCpnsSubtest(item.id)}
                              aria-pressed={active}
                              className={`px-2.5 py-2 rounded-lg border text-left transition-all ${
                                active
                                  ? "border-amber-600 bg-amber-600 text-white shadow-sm"
                                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-amber-300"
                              }`}
                            >
                              <div className="text-xs font-extrabold leading-tight">{item.label}</div>
                              <div className={`text-[10px] truncate ${active ? "text-amber-50" : "text-slate-500 dark:text-slate-400"}`}>
                                {item.sub}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Jalur Formasi & Ambang Batas */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        Jalur Formasi (Acuan Ambang Batas)
                      </label>
                      <select
                        aria-label="Jalur Formasi SKD CPNS"
                        value={cpnsFormasi}
                        onChange={(e) => setCpnsFormasi(e.target.value as SkdCpnsFormasi)}
                        className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-amber-500 outline-none shadow-sm"
                      >
                        {SKD_CPNS_FORMASI_LIST.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[10px] font-semibold text-amber-900 dark:text-amber-200 leading-snug">
                        <ShieldCheck className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          {cpnsFormasiMeta.summary} · 110 soal / 100 mnt · Tanpa nilai minus
                        </span>
                      </div>
                    </div>

                    {/* Acuan Versi Kisi-Kisi */}
                    <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <History className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                            Sertakan Pola Lama 2021–2024
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            Analogi kata, ketidaksamaan &amp; jaring kubus
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label="Sertakan Pola Lama 2021–2024"
                        aria-pressed={cpnsIncludeLegacy}
                        onClick={handleToggleCpnsLegacy}
                        className={`w-8 h-4.5 rounded-full transition-colors relative p-0.5 shrink-0 ${
                          cpnsIncludeLegacy ? "bg-amber-600" : "bg-slate-300 dark:bg-slate-700"
                        }`}
                      >
                        <div
                          className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                            cpnsIncludeLegacy ? "translate-x-3.5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>

                    {/* Jumlah Soal & Distribusi Proporsional */}
                    <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-700/60">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          Jumlah Soal (maks. {SKD_CPNS_TOTAL_QUESTIONS})
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                          {cpnsDistribution.twk > 0 ? `TWK ${cpnsDistribution.twk}` : ""}
                          {cpnsDistribution.twk > 0 && (cpnsDistribution.tiu > 0 || cpnsDistribution.tkp > 0) ? " · " : ""}
                          {cpnsDistribution.tiu > 0 ? `TIU ${cpnsDistribution.tiu}` : ""}
                          {cpnsDistribution.tiu > 0 && cpnsDistribution.tkp > 0 ? " · " : ""}
                          {cpnsDistribution.tkp > 0 ? `TKP ${cpnsDistribution.tkp}` : ""}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="number"
                          aria-label="Jumlah Soal SKD CPNS"
                          min={1}
                          max={SKD_CPNS_TOTAL_QUESTIONS}
                          value={count}
                          onChange={(e) =>
                            setCount(
                              Math.max(
                                1,
                                Math.min(SKD_CPNS_TOTAL_QUESTIONS, parseInt(e.target.value) || 1),
                              ),
                            )
                          }
                          className="w-14 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1 text-xs font-bold text-slate-800 dark:text-slate-100 text-center outline-none focus:ring-2 focus:ring-amber-500 shadow-sm"
                        />
                        <div className="flex flex-wrap gap-1">
                          {[10, 20, 30, 35, 45, 110].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setCount(n)}
                              className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all ${
                                count === n
                                  ? "bg-amber-600 text-white shadow-sm"
                                  : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                              }`}
                            >
                              {n}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Visual 2D / 3D (tanpa Audio/Listening & tanpa toggle Bobot manual) */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200 dark:border-slate-700/60">
                      <div
                        className="flex flex-wrap items-center gap-1.5 bg-white dark:bg-slate-800 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700"
                        title="Aktifkan SVG 2D presisi untuk TIU Figural (Matriks 3x3, Serial & Analogi Gambar)"
                      >
                        <Eye className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0">
                          Visual 2D (Figural)
                        </span>
                        <button
                          type="button"
                          aria-label="Sakelar Visual 2D SVG"
                          aria-pressed={includeVisuals}
                          onClick={() => {
                            const next = !includeVisuals;
                            setIncludeVisuals(next);
                            if (!next) setEnableAnimatedSvg(false);
                          }}
                          className={`w-8 h-4.5 rounded-full transition-colors relative p-0.5 shrink-0 ${
                            includeVisuals ? "bg-amber-600" : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <div
                            className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                              includeVisuals ? "translate-x-3.5" : "translate-x-0"
                            }`}
                          />
                        </button>
                        <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />
                        <button
                          type="button"
                          disabled={!includeVisuals}
                          aria-label="Animasikan Visual 2D"
                          aria-pressed={includeVisuals && enableAnimatedSvg}
                          onClick={() => includeVisuals && setEnableAnimatedSvg((v) => !v)}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                            !includeVisuals
                              ? "opacity-45 cursor-not-allowed bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400"
                              : enableAnimatedSvg
                                ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 text-emerald-700 dark:text-emerald-300"
                                : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-slate-300"
                          }`}
                        >
                          <PlayCircle className="w-3 h-3 shrink-0" />
                          <span>Animasikan</span>
                        </button>
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-1.5 bg-white dark:bg-slate-800 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700"
                        title="Aktifkan model 3D untuk jaring-jaring / rotasi kubus & bangun ruang TIU"
                      >
                        <Box className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0">
                          Visual 3D
                        </span>
                        <button
                          type="button"
                          aria-label="Sakelar Visual 3D Interaktif"
                          aria-pressed={enableVisual3d}
                          onClick={() => {
                            const next = !enableVisual3d;
                            setEnableVisual3d(next);
                            if (!next) setEnableAnimated3d(false);
                          }}
                          className={`w-8 h-4.5 rounded-full transition-colors relative p-0.5 shrink-0 ${
                            enableVisual3d ? "bg-cyan-600" : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <div
                            className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                              enableVisual3d ? "translate-x-3.5" : "translate-x-0"
                            }`}
                          />
                        </button>
                        <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />
                        <button
                          type="button"
                          disabled={!enableVisual3d}
                          aria-label="Animasikan Visual 3D"
                          aria-pressed={enableVisual3d && enableAnimated3d}
                          onClick={() => enableVisual3d && setEnableAnimated3d((v) => !v)}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                            !enableVisual3d
                              ? "opacity-45 cursor-not-allowed bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400"
                              : enableAnimated3d
                                ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 text-emerald-700 dark:text-emerald-300"
                                : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-slate-300"
                          }`}
                        >
                          <PlayCircle className="w-3 h-3 shrink-0" />
                          <span>Animasikan</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* KANAN: PROFIL POLA SKD + MATERI & KISI-KISI BAKU */}
                  <div className="lg:col-span-7 bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-3 flex flex-col justify-between">
                    {/* Profil Pola & Kedalaman (pengganti Tingkat Kognitif TKA/Bloom) */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                          Profil Kedalaman &amp; Pola Soal SKD
                        </label>
                        <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          Pengganti Level Sekolah
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {SKD_CPNS_FOCUS_OPTIONS.map((opt) => {
                          const active = cpnsFocusProfile === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setCpnsFocusProfile(opt.id)}
                              aria-pressed={active}
                              className={`p-2 rounded-lg border text-left transition-all ${
                                active
                                  ? "border-amber-600 bg-amber-600 text-white shadow-sm"
                                  : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-amber-300"
                              }`}
                            >
                              <div className="text-[11px] font-bold leading-tight">{opt.label}</div>
                              <div className={`text-[9.5px] leading-tight mt-0.5 ${active ? "text-amber-50" : "text-slate-500 dark:text-slate-400"}`}>
                                {opt.shortDesc}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Materi & Kisi-Kisi Baku SKD CPNS */}
                    <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700/60">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                          Materi &amp; Kisi-Kisi Baku ({cpnsSelectedMaterials.filter((id) => cpnsAvailableMaterials.some((m) => m.id === id)).length}/{cpnsAvailableMaterials.length})
                        </label>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setCpnsSelectedMaterials(cpnsAvailableMaterials.map((m) => m.id))
                            }
                            className="text-[10px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                          >
                            Pilih Semua
                          </button>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <button
                            type="button"
                            onClick={() => {
                              setCpnsIncludeLegacy(false);
                              setCpnsSelectedMaterials(
                                getDefaultSkdCpnsMaterialIds(cpnsSubtest, false),
                              );
                            }}
                            className="text-[10px] font-bold text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
                          >
                            Reset 2026
                          </button>
                        </div>
                      </div>

                      <div className="max-h-[215px] overflow-y-auto pr-1 space-y-2">
                        {cpnsGroupedMaterials.map(([groupName, items]) => (
                          <div key={groupName} className="space-y-1">
                            <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tracking-wide">
                              {groupName}
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {items.map((item) => {
                                const isChecked = cpnsSelectedMaterials.includes(item.id);
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    title={item.indicators}
                                    aria-pressed={isChecked}
                                    onClick={() => toggleCpnsMaterial(item.id)}
                                    className={`px-2 py-1 rounded-lg border text-[11px] font-semibold transition-all flex items-center gap-1 ${
                                      isChecked
                                        ? "border-amber-600 bg-amber-600 text-white font-bold shadow-sm"
                                        : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-amber-300"
                                    }`}
                                  >
                                    <span>{item.label}</span>
                                    {item.tag && (
                                      <span
                                        className={`text-[9px] font-extrabold px-1 rounded ${
                                          isChecked
                                            ? "bg-white/25 text-white"
                                            : item.isLegacy
                                              ? "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                                              : "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
                                        }`}
                                      >
                                        {item.tag}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Ringkasan Format Baku SKD */}
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-semibold text-slate-700 dark:text-slate-300">
                      <span>Bentuk: <strong>5 Opsi PG (A–E)</strong></span>
                      <span>TWK &amp; TIU: <strong>Benar 5 · Salah 0</strong></span>
                      <span>TKP: <strong>Skor 1–5 otomatis</strong></span>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              /* MODE SEKOLAH: KURIKULUM MERDEKA & TKA KEMENDIKDASMEN */
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              
              {/* KIRI ATAS: PARAMETER DASAR */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-3">
                {/* Jenjang & Mata Pelajaran (Inline Grid 2 Kolom) */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Jenjang / Kelas
                    </label>
                    <select
                      value={gradeClass}
                      onChange={(e) => setGradeClass(e.target.value)}
                      className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 outline-none shadow-sm"
                    >
                      {GRADE_OPTIONS.map((grd) => (
                        <option key={grd} value={grd}>
                          {grd}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Mata Pelajaran
                    </label>
                    <select
                      value={activeSubject}
                      onChange={(e) => setSubjectState(e.target.value)}
                      className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:ring-2 focus:ring-indigo-500 outline-none shadow-sm"
                    >
                      {availableSubjects.map((sub) => (
                        <option key={sub} value={sub}>
                          {sub}
                        </option>
                      ))}
                    </select>
                  </div>

                  {activeSubject === "Umum / Lainnya" && (
                    <div className="col-span-2 pt-0.5">
                      <input
                        type="text"
                        placeholder="Tuliskan nama mata pelajaran..."
                        value={customSubject}
                        onChange={(e) => setCustomSubject(e.target.value)}
                        className="w-full bg-white dark:bg-slate-800 border border-indigo-300 dark:border-indigo-700 rounded-lg px-3 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 outline-none shadow-sm"
                      />
                    </div>
                  )}
                </div>

                {/* 3. Materi Pokok / Topik Utama */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Materi Pokok / Topik Utama
                  </label>
                  <input
                    type="text"
                    placeholder="Misal: Luas & Keliling Bangun Gabungan, Cerita Fabel..."
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 outline-none shadow-sm"
                  />
                </div>

                {/* 4. Jumlah Butir Soal & Sakelar Visual (Gabungan Baris Kompak) */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 border-t border-slate-200 dark:border-slate-700/60">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Jumlah Soal:
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={count}
                      onChange={(e) => setCount(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-14 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-1.5 py-1 text-xs font-bold text-slate-800 dark:text-slate-100 text-center outline-none focus:ring-2 focus:ring-indigo-500 shadow-sm"
                    />
                    <div className="flex gap-1">
                      {[3, 5, 10, 15].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setCount(n)}
                          className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all ${
                            count === n
                              ? "bg-indigo-600 text-white shadow-sm"
                              : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Sakelar Bobot Per Opsi Kompak (Mirip Visual SVG) */}
                  <div className="flex items-center gap-1.5 bg-white dark:bg-slate-800 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                    <Sliders className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0">
                      Bobot Per Opsi
                    </span>
                    <button
                      type="button"
                      onClick={() => setEnableScoreWeighting(!enableScoreWeighting)}
                      className={`w-8 h-4.5 rounded-full transition-colors relative p-0.5 shrink-0 ${
                        enableScoreWeighting ? "bg-amber-600" : "bg-slate-300 dark:bg-slate-700"
                      }`}
                      title={enableScoreWeighting ? "Pembobotan kustom per opsi aktif (A=4, B=3, C=2, D=1, dll.)" : "Pembobotan per opsi nonaktif"}
                    >
                      <div
                        className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                          enableScoreWeighting ? "translate-x-3.5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Sakelar Visual 2D (SVG) + Sub-sakelar Animasi SMIL */}
                  <div className="flex flex-wrap items-center gap-1.5 bg-white dark:bg-slate-800 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700" title="Aktifkan pembuatan gambar 2D presisi tinggi (Poster, Infografis, Bagan, Geometri 2D SVG)">
                    <Eye className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0">
                      Visual 2D
                    </span>
                    <button
                      type="button"
                      aria-label="Sakelar Visual 2D SVG"
                      aria-pressed={includeVisuals}
                      onClick={() => {
                        const next = !includeVisuals;
                        setIncludeVisuals(next);
                        if (!next) setEnableAnimatedSvg(false);
                      }}
                      className={`w-8 h-4.5 rounded-full transition-colors relative p-0.5 shrink-0 ${
                        includeVisuals ? "bg-indigo-600" : "bg-slate-300 dark:bg-slate-700"
                      }`}
                    >
                      <div
                        className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                          includeVisuals ? "translate-x-3.5" : "translate-x-0"
                        }`}
                      />
                    </button>

                    {/* Sub-sakelar Animasi Bergerak 2D (SMIL) */}
                    <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />
                    <button
                      type="button"
                      disabled={!includeVisuals}
                      aria-label="Animasikan Visual 2D"
                      aria-pressed={includeVisuals && enableAnimatedSvg}
                      onClick={() => includeVisuals && setEnableAnimatedSvg((v) => !v)}
                      title={
                        includeVisuals
                          ? "Izinkan AI menyisipkan animasi bergerak SVG SMIL native pada materi dinamis (statis saat cetak PDF)"
                          : "Aktifkan Visual 2D terlebih dahulu untuk mengaktifkan animasi 2D"
                      }
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                        !includeVisuals
                          ? "opacity-45 cursor-not-allowed bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400"
                          : enableAnimatedSvg
                            ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 text-emerald-700 dark:text-emerald-300"
                            : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-slate-300"
                      }`}
                    >
                      <PlayCircle className="w-3 h-3 shrink-0" />
                      <span>Animasikan</span>
                    </button>
                  </div>

                  {/* Sakelar Visual 3D (Three.js Interaktif) + Sub-sakelar Animasi 3D */}
                  <div className="flex flex-wrap items-center gap-1.5 bg-white dark:bg-slate-800 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700" title="Aktifkan pembuatan model 3D interaktif Three.js untuk bangun ruang, struktur molekul, tata surya, atau fisika spasial (statis saat cetak PDF)">
                    <Box className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0">
                      Visual 3D
                    </span>
                    <button
                      type="button"
                      aria-label="Sakelar Visual 3D Interaktif"
                      aria-pressed={enableVisual3d}
                      onClick={() => {
                        const next = !enableVisual3d;
                        setEnableVisual3d(next);
                        if (!next) setEnableAnimated3d(false);
                      }}
                      className={`w-8 h-4.5 rounded-full transition-colors relative p-0.5 shrink-0 ${
                        enableVisual3d ? "bg-cyan-600" : "bg-slate-300 dark:bg-slate-700"
                      }`}
                    >
                      <div
                        className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                          enableVisual3d ? "translate-x-3.5" : "translate-x-0"
                        }`}
                      />
                    </button>

                    {/* Sub-sakelar Animasi Bergerak 3D */}
                    <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" aria-hidden="true" />
                    <button
                      type="button"
                      disabled={!enableVisual3d}
                      aria-label="Animasikan Visual 3D"
                      aria-pressed={enableVisual3d && enableAnimated3d}
                      onClick={() => enableVisual3d && setEnableAnimated3d((v) => !v)}
                      title={
                        enableVisual3d
                          ? "Izinkan AI menambahkan animasi gerak pada model 3D (rotasi, orbit, osilasi, autoRotate; statis saat cetak PDF)"
                          : "Aktifkan Visual 3D terlebih dahulu untuk mengaktifkan animasi 3D"
                      }
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                        !enableVisual3d
                          ? "opacity-45 cursor-not-allowed bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400"
                          : enableAnimated3d
                            ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-400 text-emerald-700 dark:text-emerald-300"
                            : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-slate-300"
                      }`}
                    >
                      <PlayCircle className="w-3 h-3 shrink-0" />
                      <span>Animasikan</span>
                    </button>
                  </div>

                  {/* Sakelar Audio / Listening Kompak */}
                  <div className="flex items-center gap-1.5 bg-white dark:bg-slate-800 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700" title="Aktifkan naskah dialog listening atau media audio/video untuk soal menyimak">
                    <Headphones className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0">
                      Audio / Listening
                    </span>
                    <button
                      type="button"
                      onClick={() => setIncludeAudioVideo(!includeAudioVideo)}
                      className={`w-8 h-4.5 rounded-full transition-colors relative p-0.5 shrink-0 ${
                        includeAudioVideo ? "bg-indigo-600" : "bg-slate-300 dark:bg-slate-700"
                      }`}
                    >
                      <div
                        className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                          includeAudioVideo ? "translate-x-3.5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* KANAN ATAS: KOGNITIF & BENTUK SOAL (CHIP TOMBOL RAPAT) */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-3 flex flex-col justify-between">
                
                {/* 1. Tingkat Kognitif (Tabs + Chips Rapat) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                      Tingkat Kognitif
                    </label>
                    <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold bg-indigo-50 dark:bg-indigo-950 px-2 py-0.2 rounded-full border border-indigo-200 dark:border-indigo-800">
                      {activeCognitiveLevels.length} dipilih
                    </span>
                  </div>

                  {/* Mini Tab Switcher */}
                  <div className="flex rounded-lg bg-slate-200 dark:bg-slate-700/60 p-0.5 border border-slate-300 dark:border-slate-600">
                    <button
                      type="button"
                      onClick={() => setCognitiveFramework("TKA")}
                      className={`flex-1 py-1 rounded-md text-[11px] font-bold transition-all ${
                        cognitiveFramework === "TKA"
                          ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900"
                      }`}
                    >
                      {standard === "kurikulum_merdeka" ? "Level 1–3" : "TKA (Level 1-3)"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCognitiveFramework("BLOOM")}
                      className={`flex-1 py-1 rounded-md text-[11px] font-bold transition-all ${
                        cognitiveFramework === "BLOOM"
                          ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900"
                      }`}
                    >
                      Bloom (C1-C6)
                    </button>
                  </div>

                  {/* Chip Tombol Rapat Flex Wrap */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {(cognitiveFramework === "TKA" ? TKA_LEVELS : BLOOM_LEVELS).map((lvl) => {
                      const isChecked = activeCognitiveLevels.includes(lvl.id);
                      return (
                        <button
                          key={lvl.id}
                          type="button"
                          onClick={() => toggleCognitiveLevel(lvl.id)}
                          className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all flex items-center gap-1.5 ${
                            isChecked
                              ? "border-indigo-500 bg-indigo-600 text-white font-bold shadow-sm"
                              : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300"
                          }`}
                        >
                          <span>{lvl.label}</span>
                          {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Bentuk Soal yang Dihasilkan (Chips Rapat) */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700/60">
                  <div className="flex items-center justify-between">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                      Bentuk Soal yang Dihasilkan
                    </label>
                    <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold bg-indigo-50 dark:bg-indigo-950 px-2 py-0.2 rounded-full border border-indigo-200 dark:border-indigo-800">
                      {selectedTypes.length} tipe
                    </span>
                  </div>

                  {/* Chip Tombol Rapat Flex Wrap */}
                  <div className="flex flex-wrap gap-1.5">
                    {QUESTION_TYPES_LIST.map((qt) => {
                      const isChecked = selectedTypes.includes(qt.id);
                      return (
                        <button
                          key={qt.id}
                          type="button"
                          onClick={() => toggleType(qt.id)}
                          className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition-all flex items-center gap-1.5 ${
                            isChecked
                              ? "border-indigo-500 bg-indigo-600 text-white font-bold shadow-sm"
                              : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300"
                          }`}
                        >
                          <span>{qt.label}</span>
                          {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

              </div>

            </div>
            )}

            {/* GRID 2-KOLOM BAWAH */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
              
              {/* KIRI BAWAH: INDIKATOR SPESIFIK */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {isCpns
                    ? "Catatan Tambahan / Indikator Khusus SKD (Opsional)"
                    : "Kisi-kisi / Indikator Spesifik (Opsional)"}
                </label>
                <textarea
                  rows={2}
                  placeholder={
                    isCpns
                      ? "Misal: Perbanyak studi kasus pasal UUD 1945 & gratifikasi di TWK, atau fokuskan TIU pada matriks overlay & perbandingan 3 data..."
                      : "Diberikan stimulus cerita kontekstual, murid dapat menentukan keliling bangun..."
                  }
                  value={kisiKisi}
                  onChange={(e) => setKisiKisi(e.target.value)}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg p-2 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 outline-none shadow-sm"
                />
              </div>

              {/* KANAN BAWAH: TOMBOL LANJUTKAN & JAMINAN PEMBAHASAN */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col justify-between space-y-2">
                <div className="flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 p-2 rounded-lg border border-emerald-200 dark:border-emerald-800/60">
                  <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-semibold text-[11px] leading-tight">
                    {isCpns
                      ? "Prompt khusus SKD CPNS terisolasi penuh: 5 opsi A–E, kisi-kisi KepmenPANRB 674/2026, bobot TWK/TIU = 5 & TKP = 1–5, plus pembahasan lengkap."
                      : "Prompt otomatis mengajarkan penanda & teks khusus (mis. PG Kompleks, Benar/Salah, Menjodohkan) serta pembahasan lengkap."}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveStep("importer")}
                  className={`w-full text-white font-bold py-2.5 px-4 rounded-xl text-xs transition-all flex items-center justify-center gap-2 shadow-md active:scale-95 ${
                    isCpns
                      ? "bg-amber-600 hover:bg-amber-700"
                      : "bg-indigo-600 hover:bg-indigo-700"
                  }`}
                >
                  <span>Lanjut ke Langkah 2: Salin Prompt &amp; Impor Soal</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

            </div>

          </div>
        ) : (
          /* STEP 2: ULTRA-KOMPAK 3-KOLOM WORKFLOW & IMPOR AI */
          <div className="space-y-3">
            
            {/* Notification Toast */}
            {launchNotice && (
              <div className="p-2.5 rounded-lg bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 animate-fade-in shadow-sm">
                <CheckCircle2 className="w-4 h-4" />
                <span>{launchNotice}</span>
              </div>
            )}

            {/* 3-COLUMN WORKFLOW GRID */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              
              {/* KOLOM 1: SALIN PROMPT */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col justify-between space-y-2">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-md bg-indigo-600 text-white font-extrabold text-[11px] flex items-center justify-center shrink-0">
                      1
                    </span>
                    <h4 className="font-bold text-slate-800 dark:text-slate-100 text-xs">
                      Salin Prompt Aplikasi
                    </h4>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Standar aktif:{" "}
                    <strong>
                      {standard === "skd_cpns"
                        ? "SKD CPNS (CAT BKN)"
                        : standard === "tka_bskap"
                          ? "TKA Kemendikdasmen"
                          : "Kurikulum Merdeka"}
                    </strong>
                    .
                  </p>

                  <div className="relative group">
                    <pre className="w-full h-[200px] bg-slate-900 text-slate-200 text-[10px] font-mono p-3 rounded-lg overflow-y-auto whitespace-pre-wrap leading-relaxed border border-slate-800 shadow-inner">
                      {generatedPrompt}
                    </pre>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className={`w-full py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-sm ${
                    copied
                      ? "bg-emerald-600 text-white"
                      : "bg-indigo-600 text-white hover:bg-indigo-700 active:scale-95"
                  }`}
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Prompt Tersalin!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Klik untuk Salin Prompt
                    </>
                  )}
                </button>
              </div>

              {/* KOLOM 2: PILIH AI */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col justify-between space-y-2">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-md bg-purple-600 text-white font-extrabold text-[11px] flex items-center justify-center shrink-0">
                      2
                    </span>
                    <h4 className="font-bold text-slate-800 dark:text-slate-100 text-xs">
                      Pilih AI yang Diinginkan
                    </h4>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Klik tombol untuk menyalin prompt & membuka web AI:
                  </p>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {AI_LAUNCHERS.map((ai) => (
                      <button
                        key={ai.name}
                        type="button"
                        onClick={() => handleLaunchAi(ai.name, ai.url)}
                        className={`${ai.bg} text-white p-2.5 rounded-lg transition-all shadow-sm flex flex-col items-center justify-center gap-0.5 group active:scale-95`}
                      >
                        <div className="flex items-center gap-1 font-bold text-xs">
                          <span>{ai.name}</span>
                          <ExternalLink className="w-3 h-3 opacity-80 group-hover:opacity-100" />
                        </div>
                        <span className="text-[9px] text-white/80 font-normal">
                          Copas & Buka
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-2 bg-indigo-50 dark:bg-indigo-950/40 rounded-lg border border-indigo-200 dark:border-indigo-800 text-[10px] text-indigo-700 dark:text-indigo-300 leading-tight">
                  💡 <strong>Petunjuk:</strong> Tekan <code>Ctrl+V</code> di web AI setelah tab terbuka.
                </div>
              </div>

              {/* KOLOM 3: TEMPEL HASIL */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col justify-between space-y-2">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-md bg-emerald-600 text-white font-extrabold text-[11px] flex items-center justify-center shrink-0">
                      3
                    </span>
                    <h4 className="font-bold text-slate-800 dark:text-slate-100 text-xs">
                      Tempel Hasil ke Aplikasi
                    </h4>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                    Tempelkan balasan teks JSON dari AI di kotak ini:
                  </p>

                  <textarea
                    rows={6}
                    placeholder="Tempelkan balasan teks JSON dari AI di sini... Format terdeteksi otomatis!"
                    value={pastedText}
                    onChange={(e) => handleTextChange(e.target.value)}
                    className="w-full bg-slate-900 text-slate-100 text-[10px] font-mono p-2.5 rounded-lg border border-slate-700 placeholder:text-slate-500 focus:ring-2 focus:ring-emerald-500 outline-none leading-relaxed h-[130px]"
                  />

                  {parseResult?.success ? (
                    <div className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold flex flex-col gap-0.5">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          Terdeteksi:
                        </span>
                        <span>{parseResult.totalParsed} Butir Soal</span>
                      </div>
                      {(() => {
                        const counts = new Map<string, number>();
                        for (const q of parseResult.questions) {
                          const label = QUESTION_TYPE_MARKER_META[q.questionType]?.shortLabel || q.questionType;
                          counts.set(label, (counts.get(label) || 0) + 1);
                        }
                        if (counts.size === 0) return null;
                        return (
                          <div className="text-[10px] font-semibold text-emerald-900/80 dark:text-emerald-200/90 pt-0.5 border-t border-emerald-200 dark:border-emerald-900/50 leading-snug">
                            {Array.from(counts.entries())
                              .map(([label, n]) => `${label}: ${n}`)
                              .join(" · ")}
                          </div>
                        );
                      })()}
                      {(() => {
                        const twkCount = parseResult.questions.filter((q) =>
                          /^TWK\b/i.test(q.category || ""),
                        ).length;
                        const tiuCount = parseResult.questions.filter((q) =>
                          /^TIU\b/i.test(q.category || ""),
                        ).length;
                        const tkpCount = parseResult.questions.filter(
                          (q) =>
                            /^TKP\b/i.test(q.category || "") ||
                            (q.useCustomWeights &&
                              Array.isArray(q.optionWeights) &&
                              q.optionWeights.length === 5 &&
                              [1, 2, 3, 4, 5].every((n) => q.optionWeights!.includes(n))),
                        ).length;
                        if (twkCount + tiuCount + tkpCount === 0) return null;
                        const nonFiveOptCount = parseResult.questions.filter(
                          (q) => !Array.isArray(q.options) || q.options.length !== 5,
                        ).length;
                        return (
                          <div className="text-[10px] font-semibold text-amber-800 dark:text-amber-300 pt-0.5 border-t border-emerald-200 dark:border-emerald-900/50 space-y-0.5">
                            <div>
                              SKD: {[
                                twkCount > 0 ? `TWK ${twkCount}` : "",
                                tiuCount > 0 ? `TIU ${tiuCount}` : "",
                                tkpCount > 0 ? `TKP ${tkpCount}` : "",
                              ].filter(Boolean).join(" · ")}
                            </div>
                            {nonFiveOptCount > 0 && (
                              <div className="text-rose-700 dark:text-rose-300">
                                Catatan: {nonFiveOptCount} soal belum memiliki tepat 5 opsi (A–E).
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {parseResult.questions.some(q =>
                        q.useCustomWeights ||
                        (q.optionWeights && q.optionWeights.length > 0) ||
                        (q.trueFalseRows && q.trueFalseRows.some(r => r.trueWeight !== undefined)) ||
                        (q.matchingPairs && q.matchingPairs.some(p => p.weight !== undefined))
                      ) && (
                        <div className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1 pt-0.5 border-t border-emerald-200 dark:border-emerald-900/50">
                          <Sliders className="w-3 h-3 text-amber-600" />
                          <span>
                            {isCpns
                              ? "Bobot Berjenjang TKP (1–5) Aktif"
                              : "Bobot Per Opsi / Baris Aktif"}
                          </span>
                        </div>
                      )}
                      {(() => {
                        const svgCount = parseResult.questions.filter((q) =>
                          q.questionText?.includes("<svg"),
                        ).length;
                        const smilCount = parseResult.questions.filter((q) =>
                          hasSmilAnimationInHtml(q.questionText || ""),
                        ).length;
                        const scene3dCount = parseResult.questions.filter((q) =>
                          Boolean(q.scene3d),
                        ).length;
                        if (svgCount === 0 && scene3dCount === 0) return null;
                        return (
                          <div className="text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 flex flex-wrap items-center justify-between gap-1 pt-0.5 border-t border-emerald-200 dark:border-emerald-900/50">
                            <span>
                              Visual: {svgCount > 0 ? `${svgCount} SVG` : ""}
                              {smilCount > 0 ? ` (${smilCount} SMIL)` : ""}
                              {svgCount > 0 && scene3dCount > 0 ? " · " : ""}
                              {scene3dCount > 0 ? `${scene3dCount} Model 3D` : ""}
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowVisualPreview((v) => !v)}
                              className="underline font-bold hover:text-indigo-900 dark:hover:text-indigo-100 cursor-pointer"
                            >
                              {showVisualPreview ? "Tutup Pratinjau" : "Lihat Pratinjau"}
                            </button>
                          </div>
                        );
                      })()}
                    </div>
                  ) : parseResult && !parseResult.success ? (
                    <div className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-[10px] flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <span className="truncate">{parseResult.error}</span>
                    </div>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="w-full py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm active:scale-95"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Tempel dari Clipboard
                </button>
              </div>

            </div>

            {showVisualPreview && parseResult?.success && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3 max-h-[420px] overflow-y-auto">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Pratinjau Visual Soal Terdeteksi (2D / SMIL / 3D)
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowVisualPreview(false)}
                    className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {parseResult.questions
                    .map((q, qIdx) => ({ q, qIdx }))
                    .filter(({ q }) => q.questionText?.includes("<svg") || Boolean(q.scene3d))
                    .map(({ q, qIdx }) => (
                      <div
                        key={q.id || qIdx}
                        className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          <span>
                            Soal #{qIdx + 1} · {QUESTION_TYPE_MARKER_META[q.questionType]?.shortLabel || q.questionType}
                          </span>
                          <span>
                            {q.scene3d
                              ? "Visual 3D Interaktif"
                              : hasSmilAnimationInHtml(q.questionText)
                                ? "SVG Animasi SMIL"
                                : "SVG 2D"}
                          </span>
                        </div>
                        <SafeHtmlStimulus
                          html={sanitizeHtml(q.questionText || "")}
                          scene3d={q.scene3d}
                          compact3d={true}
                          className="prose prose-xs dark:prose-invert max-w-none"
                        />
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* FULL-WIDTH BOTTOM BAR: DEPLOY BUTTON */}
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <button
                type="button"
                disabled={!parseResult?.success || parseResult.questions.length === 0 || isDeploying}
                onClick={handleDeployQuestions}
                className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:dark:bg-slate-800 disabled:text-slate-400 text-white font-black py-3 px-5 rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 active:scale-95 text-sm"
              >
                <PlusCircle className="w-5 h-5" />
                <span>
                  {isDeploying
                    ? "Memverifikasi & Menyimpan Media ke CDN..."
                    : parseResult?.success && parseResult.questions.length > 0
                      ? `Deploy ${parseResult.questions.length} Soal ke Editor (+Nomor Akhir)`
                      : "Deploy Soal ke Editor"}
                </span>
              </button>

              <div className="flex justify-between items-center px-1">
                <button
                  type="button"
                  onClick={() => setActiveStep("builder")}
                  className="text-xs text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300 font-semibold transition-colors"
                >
                  ← Kembali Edit Parameter Prompt (Langkah 1)
                </button>
                <span className="text-[10px] text-slate-400">
                  Aplikasi Ujian Cerdas • Generator Prompt AI
                </span>
              </div>
            </div>

          </div>
        )}
      </div>
    </div>
  );
};

export default ExternalAiPromptPanel;
