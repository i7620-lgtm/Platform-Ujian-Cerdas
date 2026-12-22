import React, { useState } from "react";
import type { Question, QuestionType } from "../../types";
import {
  TrashIcon,
  ArrowPathIcon,
  SparklesIcon,
  PlusCircleIcon,
  LightBulbIcon,
  AcademicCapIcon,
  ChevronDownIcon,
  ChevronUpIcon,
} from "../Icons";
import { WysiwygEditor } from "./WysiwygEditor";
import { useExamEditorStore } from "../../stores/examEditorStore";
import { useExamEditorUIStore } from "../../stores/examEditorUIStore";
import { MultipleChoiceEditor } from "./question-editors/MultipleChoiceEditor";
import { ComplexMultipleChoiceEditor } from "./question-editors/ComplexMultipleChoiceEditor";
import { TrueFalseEditor } from "./question-editors/TrueFalseEditor";
import { MatchingEditor } from "./question-editors/MatchingEditor";
import { ShortAnswerEditor } from "./question-editors/ShortAnswerEditor";
import { QuestionnaireEditor } from "./question-editors/QuestionnaireEditor";
import { AudioPlayer } from "../AudioPlayer";
import { ProtectedVideoPlayer } from "../ProtectedVideoPlayer";
import { Volume2, Film, Box, Pencil } from "lucide-react";
import { QuestionAudioModal } from "./modals/QuestionAudioModal";
import { showConfirmModal } from "../../stores/feedbackStore";
import { getSafeAudioUrl, getSafeVideoUrl } from "../../utils/mediaWhitelist";
import { Scene3DViewer } from "../Scene3DViewer";
import { validateAndNormalizeScene3D } from "../../utils/scene3dValidator";
import { stripStimulusMarkers } from "../../utils/stimulusMarker";
import { getBankSoalLevelCategory } from "../../utils/bankSoal";

const BANK_SOAL_LEVEL_SUGGESTIONS = [
  "Mudah (LOTS)",
  "Sedang (MOTS)",
  "Sulit (HOTS)",
  "Level 1 - Pemahaman",
  "Level 2 - Penerapan",
  "Level 3 - Penalaran",
  "C1 - Mengingat",
  "C2 - Memahami",
  "C3 - Mengaplikasikan",
  "C4 - Menganalisis",
  "C5 - Mengevaluasi",
  "C6 - Mencipta",
];

const LEVEL_CATEGORY_META = {
  mudah: {
    label: "Mudah",
    className: "text-emerald-600 dark:text-emerald-400",
  },
  sedang: {
    label: "Sedang",
    className: "text-amber-600 dark:text-amber-400",
  },
  sulit: {
    label: "Sulit",
    className: "text-rose-600 dark:text-rose-400",
  },
  unassigned: {
    label: "Belum terbaca",
    className: "text-slate-400 dark:text-slate-500",
  },
} as const;

interface QuestionCardProps {
  q: Question;
  index: number;
  questionNumber: number;
}

export const QuestionCard = React.memo(
  ({
    q,
    index,
    questionNumber,
  }: QuestionCardProps) => {
    const handleTypeChange = useExamEditorStore((s) => s.handleTypeChange);
    const handleDeleteQuestion = useExamEditorStore((s) => s.handleDeleteQuestion);
    const handleCategoryChange = useExamEditorStore((s) => s.handleCategoryChange);
    const handleLevelChange = useExamEditorStore((s) => s.handleLevelChange);
    const handleScoreWeightChange = useExamEditorStore((s) => s.handleScoreWeightChange);
    const handleKisiKisiChange = useExamEditorStore((s) => s.handleKisiKisiChange);
    const handleHintChange = useExamEditorStore((s) => s.handleHintChange);
    const handleSolutionStepsChange = useExamEditorStore((s) => s.handleSolutionStepsChange);
    const handleQuestionTextChange = useExamEditorStore((s) => s.handleQuestionTextChange);

    const setEditingChartTarget = useExamEditorUIStore((s) => s.setEditingChartTarget);
    const setInsertIndex = useExamEditorUIStore((s) => s.setInsertIndex);
    const setTypeSelectionModalOpen = useExamEditorUIStore((s) => s.setTypeSelectionModalOpen);
    const validation = useExamEditorUIStore((s) => s.questionValidation[q.id]);
    const clearQuestionValidationField = useExamEditorUIStore((s) => s.clearQuestionValidationField);

    const [isHintOpen, setIsHintOpen] = useState(false);
    const [isStepsOpen, setIsStepsOpen] = useState(false);
    const [isAudioModalOpen, setIsAudioModalOpen] = useState(false);
    const [isEditing3d, setIsEditing3d] = useState(false);
    const [scene3dEditTab, setScene3dEditTab] = useState<"simple" | "json">("simple");
    const [scene3dDraftTitle, setScene3dDraftTitle] = useState("");
    const [scene3dDraftCaption, setScene3dDraftCaption] = useState("");
    const [scene3dDraftAutoRotate, setScene3dDraftAutoRotate] = useState(false);
    const [scene3dDraftObjects, setScene3dDraftObjects] = useState<
      Array<{ name: string; color: string; speed: number; syncGroup: string; hasAnim: boolean }>
    >([]);
    const [scene3dJsonText, setScene3dJsonText] = useState("");
    const [scene3dError, setScene3dError] = useState<string | null>(null);
    const stripHtml = (html?: unknown) => {
      if (!html) return "";
      const str = Array.isArray(html) ? html.join(" ") : String(html);
      return str.replace(/<[^>]*>/g, "").trim();
    };
    const hasHint = Boolean(stripHtml(q.hint));
    const hasSteps = Boolean(stripHtml(q.solutionSteps));

    const openEdit3dDrawer = () => {
      if (!q.scene3d) return;
      if (isEditing3d) {
        setIsEditing3d(false);
        setScene3dError(null);
        return;
      }
      setScene3dDraftTitle(q.scene3d.title || "");
      setScene3dDraftCaption(q.scene3d.caption || "");
      setScene3dDraftAutoRotate(Boolean(q.scene3d.autoRotate));
      setScene3dDraftObjects(
        (q.scene3d.objects || []).map((obj) => ({
          name: obj.name || obj.type,
          color: obj.material?.color || "#3B82F6",
          speed: obj.animation?.speed ?? 1,
          syncGroup: obj.animation?.syncGroup || "",
          hasAnim: Boolean(obj.animation && obj.animation.type !== "none"),
        })),
      );
      setScene3dJsonText(JSON.stringify(q.scene3d, null, 2));
      setScene3dError(null);
      setIsEditing3d(true);
    };

    const handleSaveSimple3d = () => {
      if (!q.scene3d) return;
      const merged = {
        ...q.scene3d,
        title: scene3dDraftTitle.trim() || undefined,
        caption: scene3dDraftCaption.trim() || undefined,
        autoRotate: scene3dDraftAutoRotate,
        objects: (q.scene3d.objects || []).map((obj, idx) => {
          const edited = scene3dDraftObjects[idx];
          if (!edited) return obj;
          return {
            ...obj,
            name: edited.name.trim() || undefined,
            material: {
              ...(obj.material || { preset: "glossy" as const }),
              color: edited.color || obj.material?.color || "#3B82F6",
            },
            animation: obj.animation
              ? {
                  ...obj.animation,
                  speed: Number.isFinite(edited.speed) ? edited.speed : obj.animation.speed,
                  syncGroup: edited.syncGroup.trim() || undefined,
                }
              : undefined,
          };
        }),
      };
      const normalized = validateAndNormalizeScene3D(merged);
      if (!normalized) {
        setScene3dError("Skema 3D tidak valid setelah perubahan. Periksa input Anda.");
        return;
      }
      useExamEditorStore.getState().handleUpdateQuestion(q.id, { scene3d: normalized });
      setScene3dJsonText(JSON.stringify(normalized, null, 2));
      setScene3dError(null);
      setIsEditing3d(false);
    };

    const handleSaveJson3d = () => {
      try {
        const parsed = JSON.parse(scene3dJsonText);
        const normalized = validateAndNormalizeScene3D(parsed);
        if (!normalized) {
          setScene3dError(
            "Skema JSON 3D tidak valid. Pastikan properti 'objects' terisi dengan tipe objek yang didukung.",
          );
          return;
        }
        useExamEditorStore.getState().handleUpdateQuestion(q.id, { scene3d: normalized });
        setScene3dError(null);
        setIsEditing3d(false);
      } catch {
        setScene3dError("Format JSON tidak valid. Periksa tanda koma, kurung, dan kutipan.");
      }
    };

    const toggleHint = () => {
      const isDesktopOrTablet = typeof window !== "undefined" && window.innerWidth >= 768;
      if (isDesktopOrTablet) {
        const nextState = !(isHintOpen || isStepsOpen);
        setIsHintOpen(nextState);
        setIsStepsOpen(nextState);
      } else {
        setIsHintOpen(!isHintOpen);
      }
    };

    const toggleSteps = () => {
      const isDesktopOrTablet = typeof window !== "undefined" && window.innerWidth >= 768;
      if (isDesktopOrTablet) {
        const nextState = !(isHintOpen || isStepsOpen);
        setIsHintOpen(nextState);
        setIsStepsOpen(nextState);
      } else {
        setIsStepsOpen(!isStepsOpen);
      }
    };

    const openHint = () => {
      const isDesktopOrTablet = typeof window !== "undefined" && window.innerWidth >= 768;
      setIsHintOpen(true);
      if (isDesktopOrTablet) {
        setIsStepsOpen(true);
      }
    };

    const openSteps = () => {
      const isDesktopOrTablet = typeof window !== "undefined" && window.innerWidth >= 768;
      setIsStepsOpen(true);
      if (isDesktopOrTablet) {
        setIsHintOpen(true);
      }
    };

    return (
      <React.Fragment key={q.id}>
        <div
          id={q.id}
          className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 group transition-all duration-300 hover:shadow-md relative overflow-hidden scroll-mt-28"
        >
          {/* Header Bar Terintegrasi (Bebas dari Overlap pada Tablet & Mobile) */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-gray-100 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/60">
            <div className="flex items-center gap-2.5">
              {q.questionType === "INFO" ? (
                <div className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center font-black text-xs">
                  i
                </div>
              ) : (
                <span className="w-7 h-7 rounded-lg bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center font-black text-xs tracking-tight">
                  {String(questionNumber).padStart(2, "0")}
                </span>
              )}
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {q.questionType === "INFO"
                  ? "Informasi / Teks Bacaan"
                  : `Soal #${questionNumber}`}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative inline-block bg-white dark:bg-slate-800 rounded-lg shadow-2xs">
                <select
                  value={q.questionType}
                  onChange={(e) =>
                    handleTypeChange(q.id, e.target.value as QuestionType)
                  }
                  className="appearance-none bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200 py-1.5 pl-3 pr-7 rounded-lg text-[10px] font-bold uppercase tracking-wider cursor-pointer hover:border-gray-300 dark:hover:border-slate-600 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                >
                  <option value="MULTIPLE_CHOICE">Pilihan Ganda</option>
                  <option value="COMPLEX_MULTIPLE_CHOICE">PG Kompleks</option>
                  <option value="TRUE_FALSE">Benar / Salah</option>
                  <option value="MATCHING">Menjodohkan</option>
                  <option value="ESSAY">Esai / Uraian</option>
                  <option value="FILL_IN_THE_BLANK">Isian Singkat</option>
                  <option value="QUESTIONNAIRE">Kuisioner / Angket</option>
                  <option value="INFO">Info / Teks</option>
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-gray-400 dark:text-slate-400">
                  <svg
                    className="fill-current h-3 w-3"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 20 20"
                  >
                    <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z" />
                  </svg>
                </div>
              </div>

              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  const confirmed = await showConfirmModal({
                    title: "Hapus Soal?",
                    message: "Apakah Anda yakin ingin menghapus soal ini? Perubahan ini belum dapat dibatalkan setelah disimpan.",
                    tone: "danger",
                    confirmLabel: "Hapus Soal",
                  });
                  if (confirmed) {
                    handleDeleteQuestion(q.id);
                  }
                }}
                className="p-1.5 bg-white dark:bg-slate-800 text-gray-400 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 border border-gray-200 dark:border-slate-700 transition-colors shadow-2xs"
                title="Hapus Soal"
              >
                <TrashIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="p-5 md:p-6 relative">
            <div className="w-full min-w-0">
                {q.questionType !== "INFO" && (
                  <>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-1">
                            Kategori Soal <span className="text-red-500 font-black">*</span>
                          </label>
                          <input
                            type="text"
                            value={q.category || ""}
                            onChange={(e) => {
                              handleCategoryChange(q.id, e.target.value);
                              if (validation?.category) {
                                clearQuestionValidationField(q.id, "category");
                              }
                            }}
                            className={`w-full p-2 bg-slate-50 dark:bg-slate-900 border rounded-lg text-xs font-medium focus:ring-1 focus:ring-primary outline-none text-slate-800 dark:text-slate-200 placeholder:text-slate-400 transition-all ${
                              validation?.category
                                ? "border-red-500 ring-2 ring-red-200 dark:ring-red-900/50 bg-red-50/30"
                                : "border-gray-200 dark:border-slate-700"
                            }`}
                            placeholder="Contoh: Aljabar, Teks Prosedur"
                          />
                          {validation?.category && (
                            <p className="text-[10px] text-red-600 dark:text-red-400 font-semibold mt-1">
                              * Wajib diisi
                            </p>
                          )}
                        </div>
                        <div>
                          {(() => {
                            const trimmedLevel = (q.level || "").trim();
                            const levelCategory = getBankSoalLevelCategory(trimmedLevel);
                            const showCategory =
                              q.questionType !== "INFO" &&
                              q.questionType !== "QUESTIONNAIRE" &&
                              trimmedLevel.length > 0;
                            const datalistId = `bank-soal-level-suggestions-${q.id}`;
                            return (
                              <>
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                                    Level Soal <span className="text-red-500 font-black">*</span>
                                  </label>
                                  {showCategory && (
                                    <span
                                      className={`text-[10px] font-bold tracking-wide ${LEVEL_CATEGORY_META[levelCategory].className}`}
                                      title="Klasifikasi otomatis untuk proporsi Bank Soal"
                                    >
                                      {LEVEL_CATEGORY_META[levelCategory].label}
                                    </span>
                                  )}
                                </div>
                                <input
                                  type="text"
                                  list={datalistId}
                                  value={q.level || ""}
                                  onChange={(e) => {
                                    handleLevelChange(q.id, e.target.value);
                                    if (validation?.level) {
                                      clearQuestionValidationField(q.id, "level");
                                    }
                                  }}
                                  className={`w-full p-2 bg-slate-50 dark:bg-slate-900 border rounded-lg text-xs font-medium focus:ring-1 focus:ring-primary outline-none text-slate-800 dark:text-slate-200 placeholder:text-slate-400 transition-all ${
                                    validation?.level
                                      ? "border-red-500 ring-2 ring-red-200 dark:ring-red-900/50 bg-red-50/30"
                                      : "border-gray-200 dark:border-slate-700"
                                  }`}
                                  placeholder="Contoh: Level 1, Sedang, HOTS"
                                />
                                <datalist id={datalistId}>
                                  {BANK_SOAL_LEVEL_SUGGESTIONS.map((option) => (
                                    <option key={option} value={option} />
                                  ))}
                                </datalist>
                                {validation?.level && (
                                  <p className="text-[10px] text-red-600 dark:text-red-400 font-semibold mt-1">
                                    * Wajib diisi
                                  </p>
                                )}
                              </>
                            );
                          })()}
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-1">
                            Bobot Nilai {q.questionType !== "QUESTIONNAIRE" && <span className="text-red-500 font-black">*</span>}
                          </label>
                          {q.questionType === "QUESTIONNAIRE" ? (
                            <div className="w-full p-2 bg-slate-100/90 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold text-indigo-700 dark:text-indigo-300 flex items-center justify-between">
                              <span>0 Poin</span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 font-black">
                                Non-Skor
                              </span>
                            </div>
                          ) : (
                            <>
                              <input
                                type="number"
                                min="1"
                                value={q.scoreWeight ?? 1}
                                onChange={(e) => {
                                  handleScoreWeightChange(
                                    q.id,
                                    parseInt(e.target.value) || 1,
                                  );
                                  if (validation?.scoreWeight) {
                                    clearQuestionValidationField(q.id, "scoreWeight");
                                  }
                                }}
                                className={`w-full p-2 bg-slate-50 dark:bg-slate-900 border rounded-lg text-xs font-medium focus:ring-1 focus:ring-primary outline-none text-slate-800 dark:text-slate-200 placeholder:text-slate-400 transition-all ${
                                  validation?.scoreWeight
                                    ? "border-red-500 ring-2 ring-red-200 dark:ring-red-900/50 bg-red-50/30"
                                    : "border-gray-200 dark:border-slate-700"
                                }`}
                                placeholder="Default: 1"
                              />
                              {validation?.scoreWeight && (
                                <p className="text-[10px] text-red-600 dark:text-red-400 font-semibold mt-1">
                                  * Wajib bernilai minimal 1
                                </p>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {q.questionType !== "QUESTIONNAIRE" && q.questionType !== "ESSAY" && q.questionType !== "FILL_IN_THE_BLANK" && (
                        <div className="mb-4 flex items-center justify-between bg-slate-50 dark:bg-slate-900/40 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                           <div className="flex items-center gap-2">
                              <div className={`p-1.5 rounded-lg ${q.useCustomWeights ? 'bg-primary/10 text-primary' : 'bg-slate-200 dark:bg-slate-800 text-slate-400'}`}>
                                <SparklesIcon className="w-4 h-4" />
                              </div>
                              <div>
                                <h5 className="text-[11px] font-black text-slate-700 dark:text-slate-200 uppercase tracking-tight">Pembobotan per Jawaban</h5>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">Tentukan skor berbeda untuk masing-masing opsi/pernyataan.</p>
                              </div>
                           </div>
                           <label className="relative inline-flex items-center cursor-pointer">
                              <input 
                                type="checkbox" 
                                checked={!!q.useCustomWeights}
                                onChange={(e) => useExamEditorStore.getState().handleUpdateQuestion(q.id, { useCustomWeights: e.target.checked })}
                                className="sr-only peer" 
                              />
                              <div className="w-10 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all dark:border-gray-600 peer-checked:bg-primary"></div>
                           </label>
                        </div>
                      )}

                      <div className="mb-4">
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest block">
                            Kisi-Kisi Materi <span className="normal-case font-normal text-slate-400 dark:text-slate-500">(Opsional)</span>
                          </label>
                        </div>
                        <WysiwygEditor
                          value={q.kisiKisi || ""}
                          onChange={(val) => handleKisiKisiChange(q.id, val)}
                          placeholder="Tulis kisi-kisi materi di sini (opsional)..."
                          minHeight="70px"
                        />
                      </div>
                    </>
                  )}

                  <WysiwygEditor
                    value={q.questionText}
                    onChange={(val) => handleQuestionTextChange(q.id, val)}
                    placeholder={
                      q.questionType === "INFO"
                        ? "Tulis informasi atau teks bacaan di sini..."
                        : "Tulis pertanyaan di sini..."
                    }
                    minHeight="80px"
                    onAudioClick={() => setIsAudioModalOpen(true)}
                    onAudioDelete={() => {
                      let updatedText = q.questionText || "";
                      updatedText = updatedText
                        .replace(/(?:<p[^>]*>)?\s*\[AUDIO_STIMULUS\]\s*(?:<\/p>)?/gi, "")
                        .trim();
                      useExamEditorStore.getState().handleUpdateQuestion(q.id, {
                        audioUrl: undefined,
                        listeningScript: undefined,
                        maxMediaPlays: q.videoUrl ? q.maxMediaPlays : undefined,
                        questionText: updatedText,
                      });
                    }}
                    audioUrl={getSafeAudioUrl(q.audioUrl)}
                    listeningScript={q.listeningScript}
                    maxMediaPlays={q.maxMediaPlays}
                    onChartClick={(chartType) =>
                      setEditingChartTarget({
                        qId: q.id,
                        type: "question",
                        preferredType: chartType,
                      })
                    }
                    chartData={q.chartData}
                    scene3d={q.scene3d}
                    renderScene3d={() =>
                      q.scene3d ? (
                        <div className="p-3.5 rounded-2xl border border-cyan-200 dark:border-cyan-900/60 bg-cyan-50/40 dark:bg-slate-900/60 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                              <Box className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                              <span>Visual 3D Interaktif (Three.js)</span>
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={openEdit3dDrawer}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                  isEditing3d
                                    ? "bg-cyan-600 text-white border-cyan-600"
                                    : "bg-white dark:bg-slate-800 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800 hover:bg-cyan-50 dark:hover:bg-cyan-950/40"
                                }`}
                              >
                                <Pencil className="w-3 h-3" />
                                <span>{isEditing3d ? "Tutup Edit 3D" : "Edit 3D"}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsEditing3d(false);
                                  const cleanedText = stripStimulusMarkers(q.questionText || "");
                                  useExamEditorStore
                                    .getState()
                                    .handleUpdateQuestion(q.id, {
                                      scene3d: undefined,
                                      questionText: cleanedText,
                                      visualStimulusType: cleanedText.includes("<svg") ? "ai_svg" : "none",
                                    });
                                }}
                                className="px-2 py-1 rounded-lg text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              >
                                Hapus Visual 3D
                              </button>
                            </div>
                          </div>

                      {isEditing3d && (
                        <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-cyan-200/80 dark:border-cyan-800/70 space-y-3">
                          <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setScene3dEditTab("simple");
                                  setScene3dError(null);
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                                  scene3dEditTab === "simple"
                                    ? "bg-cyan-600 text-white"
                                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                                }`}
                              >
                                Editor Ringkas
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setScene3dJsonText(JSON.stringify(q.scene3d, null, 2));
                                  setScene3dEditTab("json");
                                  setScene3dError(null);
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                                  scene3dEditTab === "json"
                                    ? "bg-cyan-600 text-white"
                                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                                }`}
                              >
                                JSON Lanjutan
                              </button>
                            </div>
                          </div>

                          {scene3dError && (
                            <div className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                              {scene3dError}
                            </div>
                          )}

                          {scene3dEditTab === "simple" ? (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div>
                                  <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
                                    Judul Model 3D
                                  </label>
                                  <input
                                    type="text"
                                    value={scene3dDraftTitle}
                                    onChange={(e) => setScene3dDraftTitle(e.target.value)}
                                    placeholder="Judul adegan 3D"
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-1 focus:ring-cyan-500"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase mb-1">
                                    Keterangan / Caption
                                  </label>
                                  <input
                                    type="text"
                                    value={scene3dDraftCaption}
                                    onChange={(e) => setScene3dDraftCaption(e.target.value)}
                                    placeholder="Catatan singkat di bawah model"
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-1 focus:ring-cyan-500"
                                  />
                                </div>
                              </div>

                              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={scene3dDraftAutoRotate}
                                  onChange={(e) => setScene3dDraftAutoRotate(e.target.checked)}
                                  className="rounded border-slate-300 text-cyan-600 focus:ring-cyan-500"
                                />
                                <span>Putar kamera otomatis secara perlahan (Auto-Rotate)</span>
                              </label>

                              {scene3dDraftObjects.length > 0 && (
                                <div className="space-y-1.5">
                                  <p className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase">
                                    Komponen Objek ({scene3dDraftObjects.length})
                                  </p>
                                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
                                    {scene3dDraftObjects.map((objItem, oIdx) => (
                                      <div
                                        key={oIdx}
                                        className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 text-xs"
                                      >
                                        <input
                                          type="color"
                                          value={/^#[0-9a-f]{6}$/i.test(objItem.color) ? objItem.color : "#3B82F6"}
                                          onChange={(e) => {
                                            const next = [...scene3dDraftObjects];
                                            next[oIdx] = { ...next[oIdx], color: e.target.value };
                                            setScene3dDraftObjects(next);
                                          }}
                                          className="w-7 h-7 rounded border border-slate-300 dark:border-slate-600 cursor-pointer bg-transparent p-0"
                                          title="Warna komponen"
                                        />
                                        <input
                                          type="text"
                                          value={objItem.name}
                                          onChange={(e) => {
                                            const next = [...scene3dDraftObjects];
                                            next[oIdx] = { ...next[oIdx], name: e.target.value };
                                            setScene3dDraftObjects(next);
                                          }}
                                          placeholder={`Objek #${oIdx + 1}`}
                                          className="flex-1 min-w-[110px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100"
                                        />
                                        {objItem.hasAnim && (
                                          <>
                                            <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                              <span>Kecepatan:</span>
                                              <input
                                                type="number"
                                                min="0.1"
                                                max="4"
                                                step="0.1"
                                                value={objItem.speed}
                                                onChange={(e) => {
                                                  const next = [...scene3dDraftObjects];
                                                  next[oIdx] = {
                                                    ...next[oIdx],
                                                    speed: parseFloat(e.target.value) || 1,
                                                  };
                                                  setScene3dDraftObjects(next);
                                                }}
                                                className="w-14 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100"
                                              />
                                            </label>
                                            <input
                                              type="text"
                                              value={objItem.syncGroup}
                                              onChange={(e) => {
                                                const next = [...scene3dDraftObjects];
                                                next[oIdx] = { ...next[oIdx], syncGroup: e.target.value };
                                                setScene3dDraftObjects(next);
                                              }}
                                              placeholder="syncGroup (opsional)"
                                              className="w-28 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-800 dark:text-slate-100"
                                            />
                                          </>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <div className="flex justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsEditing3d(false);
                                    setScene3dError(null);
                                  }}
                                  className="px-3 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  onClick={handleSaveSimple3d}
                                  className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-600 hover:bg-cyan-700 text-white cursor-pointer"
                                >
                                  Simpan Perubahan 3D
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <textarea
                                value={scene3dJsonText}
                                onChange={(e) => setScene3dJsonText(e.target.value)}
                                rows={8}
                                spellCheck={false}
                                className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-cyan-500"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsEditing3d(false);
                                    setScene3dError(null);
                                  }}
                                  className="px-3 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  onClick={handleSaveJson3d}
                                  className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-600 hover:bg-cyan-700 text-white cursor-pointer"
                                >
                                  Terapkan JSON 3D
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <Scene3DViewer scene={q.scene3d} compact={true} />
                        </div>
                      ) : null
                    }
                  />

                  {getSafeVideoUrl(q.videoUrl) && (
                    <div className="mt-4 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                          <Film className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <span>Video Stimulus Soal</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                            Batas Putar Siswa:
                          </span>
                          {[
                            { label: "Bebas", val: undefined },
                            { label: "1x", val: 1 },
                            { label: "2x", val: 2 },
                            { label: "3x", val: 3 },
                          ].map((opt) => {
                            const active = (q.maxMediaPlays || undefined) === opt.val;
                            return (
                              <button
                                key={opt.label}
                                type="button"
                                onClick={() =>
                                  useExamEditorStore
                                    .getState()
                                    .handleUpdateQuestion(q.id, { maxMediaPlays: opt.val })
                                }
                                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                                  active
                                    ? "bg-indigo-600 text-white"
                                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                          <button
                            type="button"
                            onClick={() =>
                              useExamEditorStore
                                .getState()
                                .handleUpdateQuestion(q.id, { videoUrl: undefined })
                            }
                            className="px-2 py-1 rounded-lg text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            Hapus Video
                          </button>
                        </div>
                      </div>
                      <ProtectedVideoPlayer
                        src={getSafeVideoUrl(q.videoUrl)!}
                        isTeacher={true}
                        maxPlays={q.maxMediaPlays}
                      />
                    </div>
                  )}

                  {q.questionType === "MULTIPLE_CHOICE" && (
                    <MultipleChoiceEditor q={q} />
                  )}

                  {q.questionType === "COMPLEX_MULTIPLE_CHOICE" && (
                    <ComplexMultipleChoiceEditor q={q} />
                  )}

                  {q.questionType === "TRUE_FALSE" && (
                    <TrueFalseEditor q={q} />
                  )}

                  {q.questionType === "MATCHING" && (
                    <MatchingEditor q={q} />
                  )}

                  {(q.questionType === "FILL_IN_THE_BLANK" ||
                    q.questionType === "ESSAY") && (
                    <ShortAnswerEditor q={q} />
                  )}

                  {q.questionType === "QUESTIONNAIRE" && (
                    <QuestionnaireEditor q={q} />
                  )}

                  {/* Petunjuk Pengerjaan & Langkah Pengerjaan (Collapsible - Tertutup Default, Hijau Saat Terisi) */}
                  {q.questionType !== "INFO" && q.questionType !== "QUESTIONNAIRE" && (
                    <div className="mt-5 pt-4 border-t border-dashed border-gray-200 dark:border-slate-700">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 items-start">
                        {/* 1. Petunjuk Pengerjaan */}
                        <div
                          className={`flex flex-col rounded-xl border transition-all duration-200 shadow-2xs overflow-hidden ${
                            hasHint
                              ? "bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-700/80"
                              : "bg-slate-50/60 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={toggleHint}
                            className="w-full p-3 flex items-center justify-between text-left cursor-pointer hover:bg-black/2 dark:hover:bg-white/2 transition-colors select-none"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <LightBulbIcon
                                className={`w-4 h-4 shrink-0 ${
                                  hasHint
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-slate-400 dark:text-slate-500"
                                }`}
                              />
                              <label
                                className={`text-[11px] font-black uppercase tracking-wider truncate cursor-pointer ${
                                  hasHint
                                    ? "text-emerald-900 dark:text-emerald-300"
                                    : "text-slate-700 dark:text-slate-300"
                                }`}
                              >
                                Petunjuk Pengerjaan
                              </label>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  hasHint
                                    ? "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                    : "bg-slate-200/70 dark:bg-slate-700 text-slate-500 dark:text-slate-400"
                                }`}
                              >
                                {hasHint ? "✓ Terisi" : "Opsional"}
                              </span>
                              {isHintOpen ? (
                                <ChevronUpIcon
                                  className={`w-3.5 h-3.5 ${
                                    hasHint
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-slate-400 dark:text-slate-500"
                                  }`}
                                />
                              ) : (
                                <ChevronDownIcon
                                  className={`w-3.5 h-3.5 ${
                                    hasHint
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-slate-400 dark:text-slate-500"
                                  }`}
                                />
                              )}
                            </div>
                          </button>

                          {!isHintOpen && hasHint && (
                            <div
                              onClick={openHint}
                              className="px-3 pb-2.5 text-[11px] text-emerald-800 dark:text-emerald-300 truncate cursor-pointer hover:underline opacity-90"
                              title="Klik untuk membuka editor"
                            >
                              {stripHtml(q.hint)}
                            </div>
                          )}

                          {isHintOpen && (
                            <div className="p-3 pt-2 border-t border-dashed border-gray-200 dark:border-slate-700/80">
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 leading-relaxed">
                                Bimbingan scaffolding konsep / rumus awal tanpa membocorkan kunci/jawaban akhir.
                              </p>
                              <WysiwygEditor
                                value={q.hint || ""}
                                onChange={(val) => handleHintChange(q.id, val)}
                                placeholder="Tulis petunjuk pengerjaan (petunjuk saja bukan jawaban)..."
                                minHeight="75px"
                              />
                            </div>
                          )}
                        </div>

                        {/* 2. Pembahasan Jawaban */}
                        <div
                          className={`flex flex-col rounded-xl border transition-all duration-200 shadow-2xs overflow-hidden ${
                            hasSteps
                              ? "bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-700/80"
                              : "bg-slate-50/60 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={toggleSteps}
                            className="w-full p-3 flex items-center justify-between text-left cursor-pointer hover:bg-black/2 dark:hover:bg-white/2 transition-colors select-none"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <AcademicCapIcon
                                className={`w-4 h-4 shrink-0 ${
                                  hasSteps
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-slate-400 dark:text-slate-500"
                                }`}
                              />
                              <label
                                className={`text-[11px] font-black uppercase tracking-wider truncate cursor-pointer ${
                                  hasSteps
                                    ? "text-emerald-900 dark:text-emerald-300"
                                    : "text-slate-700 dark:text-slate-300"
                                }`}
                              >
                                Pembahasan Jawaban
                              </label>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  hasSteps
                                    ? "bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                    : "bg-slate-200/70 dark:bg-slate-700 text-slate-500 dark:text-slate-400"
                                }`}
                              >
                                {hasSteps ? "✓ Terisi" : "Opsional"}
                              </span>
                              {isStepsOpen ? (
                                <ChevronUpIcon
                                  className={`w-3.5 h-3.5 ${
                                    hasSteps
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-slate-400 dark:text-slate-500"
                                  }`}
                                />
                              ) : (
                                <ChevronDownIcon
                                  className={`w-3.5 h-3.5 ${
                                    hasSteps
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-slate-400 dark:text-slate-500"
                                  }`}
                                />
                              )}
                            </div>
                          </button>

                          {!isStepsOpen && hasSteps && (
                            <div
                              onClick={openSteps}
                              className="px-3 pb-2.5 text-[11px] text-emerald-800 dark:text-emerald-300 truncate cursor-pointer hover:underline opacity-90"
                              title="Klik untuk membuka editor"
                            >
                              {stripHtml(q.solutionSteps)}
                            </div>
                          )}

                          {isStepsOpen && (
                            <div className="p-3 pt-2 border-t border-dashed border-gray-200 dark:border-slate-700/80">
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2 leading-relaxed">
                                Pembahasan jawaban dan tahapan penyelesaian lengkap dari awal sampai akhir (dapat dibuka siswa pada ulasan nilai).
                              </p>
                              <WysiwygEditor
                                value={q.solutionSteps || ""}
                                onChange={(val) => handleSolutionStepsChange(q.id, val)}
                                placeholder="Tulis pembahasan jawaban dan langkah penyelesaian lengkap di sini..."
                                minHeight="75px"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
          </div>

          {/* Modal Kelola Audio Listening (Upload Berkas / Suara Narasi Otomatis) */}
          {isAudioModalOpen && (
            <QuestionAudioModal
              isOpen={isAudioModalOpen}
              onClose={() => setIsAudioModalOpen(false)}
              initialAudioUrl={q.audioUrl}
              initialScript={q.listeningScript}
              initialMaxPlays={q.maxMediaPlays}
              onSave={(data) => {
                let updatedQuestionText = q.questionText || "";
                const hasAudio = Boolean(data.audioUrl || data.listeningScript);
                const hasMarker = /\[AUDIO_STIMULUS\]/i.test(updatedQuestionText);

                if (hasAudio && !hasMarker) {
                  updatedQuestionText = `<p>[AUDIO_STIMULUS]</p>\n` + updatedQuestionText;
                } else if (!hasAudio && hasMarker) {
                  updatedQuestionText = updatedQuestionText.replace(/(?:<p[^>]*>)?\s*\[AUDIO_STIMULUS\]\s*(?:<\/p>)?/gi, "").trim();
                }

                useExamEditorStore.getState().handleUpdateQuestion(q.id, {
                  audioUrl: data.audioUrl,
                  listeningScript: data.listeningScript,
                  maxMediaPlays: data.maxMediaPlays,
                  questionText: updatedQuestionText,
                });
              }}
            />
          )}
        </div>
        <div className="relative py-2 group/insert">
          <div
            className="absolute inset-0 flex items-center"
            aria-hidden="true"
          >
            <div className="w-full border-t border-gray-200 dark:border-slate-700 group-hover/insert:border-primary/30 transition-colors"></div>
          </div>
          <div className="relative flex justify-center">
            <button
              onClick={() => {
                setInsertIndex(index);
                setTypeSelectionModalOpen(true);
              }}
              className="bg-white dark:bg-slate-900 text-gray-400 dark:text-slate-500 group-hover/insert:text-primary dark:group-hover/insert:text-primary group-hover/insert:bg-primary/5 dark:group-hover/insert:bg-primary/20 px-4 py-1 text-xs font-semibold rounded-full border border-gray-200 dark:border-slate-700 group-hover/insert:border-primary/30 shadow-sm transition-all transform hover:scale-105 flex items-center gap-1 opacity-0 group-hover/insert:opacity-100 focus:opacity-100"
            >
              <PlusCircleIcon className="w-4 h-4" /> Sisipkan Soal
            </button>
          </div>
        </div>
      </React.Fragment>
    );
  },
  (prev, next) => {
    return (
      prev.q === next.q &&
      prev.index === next.index &&
      prev.questionNumber === next.questionNumber
    );
  },
);
