import React, { useState, useEffect, useRef } from "react";
import {
  X,
  Volume2,
  Upload,
  Type,
  Play,
  Pause,
  RotateCcw,
  Trash2,
  Check,
  AlertCircle,
  HelpCircle,
  Users,
} from "lucide-react";
import { showAlertModal, showConfirmModal } from "../../../stores/feedbackStore";
import { isWhitelistedAudioUrl } from "../../../utils/mediaWhitelist";
import {
  parseDialogueScript,
  assignVoicesToSpeakers,
  applySpeakerGenderTagToScript,
  detectScriptLanguage,
  type SpeakerGender,
} from "../../../utils/dialogueSpeech";

export interface QuestionAudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAudioUrl?: string;
  initialScript?: string;
  initialMaxPlays?: number;
  onSave: (data: {
    audioUrl?: string;
    listeningScript?: string;
    maxMediaPlays?: number;
  }) => void;
}

export const QuestionAudioModal: React.FC<QuestionAudioModalProps> = ({
  isOpen,
  onClose,
  initialAudioUrl = "",
  initialScript = "",
  initialMaxPlays,
  onSave,
}) => {
  const isInitialScriptDefault = Boolean(initialScript && (!initialAudioUrl || initialAudioUrl.trim() === ""));
  const [activeTab, setActiveTab] = useState<"upload" | "tts">(isInitialScriptDefault ? "tts" : "upload");
  const [maxPlaysInput, setMaxPlaysInput] = useState<string>(
    typeof initialMaxPlays === "number" && initialMaxPlays > 0 ? String(initialMaxPlays) : "",
  );

  // Tab 1: Upload / URL state
  const [audioUrl, setAudioUrl] = useState(initialAudioUrl || "");
  const [uploadFileName, setUploadFileName] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Tab 2: Text-to-Speech state
  const [script, setScript] = useState(initialScript || "");
  const initialLanguage = detectScriptLanguage(initialScript || "");
  const [language, setLanguage] = useState<"id-ID" | "en-US">(initialLanguage);
  const [speechRate, setSpeechRate] = useState<number>(0.95);
  const [isTestingSpeech, setIsTestingSpeech] = useState(false);
  const [activePreviewSpeaker, setActivePreviewSpeaker] = useState<string | null>(null);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        return window.speechSynthesis.getVoices?.() || [];
      } catch {
        return [];
      }
    }
    return [];
  });
  const speechSessionRef = useRef(0);
  const speechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const parsedDialogue = React.useMemo(
    () => parseDialogueScript(script),
    [script],
  );
  const voiceAssignments = React.useMemo(
    () => assignVoicesToSpeakers(parsedDialogue.speakers, availableVoices, language),
    [parsedDialogue.speakers, availableVoices, language],
  );
  const langVoiceCount = React.useMemo(() => {
    const prefix = language.slice(0, 2).toLowerCase();
    return availableVoices.filter((v) =>
      v.lang.toLowerCase().startsWith(prefix),
    ).length;
  }, [availableVoices, language]);

  // Load voices & keep fresh when browser finishes initializing speech engine
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const syncVoices = () => {
      try {
        setAvailableVoices(window.speechSynthesis.getVoices?.() || []);
      } catch {
        setAvailableVoices([]);
      }
    };
    syncVoices();
    const synth = window.speechSynthesis;
    if (typeof synth.addEventListener === "function") {
      synth.addEventListener("voiceschanged", syncVoices);
      return () => {
        synth.removeEventListener("voiceschanged", syncVoices);
      };
    }
    return undefined;
  }, []);

  const stopTestSpeech = () => {
    speechSessionRef.current += 1;
    if (speechTimerRef.current) {
      clearTimeout(speechTimerRef.current);
      speechTimerRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsTestingSpeech(false);
    setActivePreviewSpeaker(null);
  };

  // Clean up speech synthesis when unmounted
  useEffect(() => {
    return () => {
      speechSessionRef.current += 1;
      if (speechTimerRef.current) {
        clearTimeout(speechTimerRef.current);
        speechTimerRef.current = null;
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  if (!isOpen) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 3 * 1024 * 1024) {
      void showAlertModal({
        title: "Berkas Audio Terlalu Besar",
        message: "Ukuran berkas audio terlalu besar (maksimal 3MB).",
        tone: "warning",
      });
      return;
    }

    setUploadFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const result = ev.target?.result as string;
      setAudioUrl(result);
    };
    reader.readAsDataURL(file);
  };

  const handleTestSpeech = () => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      void showAlertModal({
        title: "Browser Tidak Mendukung",
        message: "Browser Anda tidak mendukung Web Speech Synthesis.",
        tone: "warning",
      });
      return;
    }

    if (isTestingSpeech) {
      stopTestSpeech();
      return;
    }

    stopTestSpeech();
    const textToSpeak = script.trim();
    if (!textToSpeak) {
      void showAlertModal({
        title: "Naskah Belum Diisi",
        message: "Silakan ketik atau tempel naskah teks yang ingin dibacakan terlebih dahulu.",
        tone: "warning",
      });
      return;
    }

    const parsed = parseDialogueScript(textToSpeak);
    const chunks = parsed.chunks;
    if (chunks.length === 0) return;

    const liveVoices =
      window.speechSynthesis.getVoices?.() || availableVoices || [];
    const voiceMap = assignVoicesToSpeakers(parsed.speakers, liveVoices, language);
    const sessionId = ++speechSessionRef.current;
    setIsTestingSpeech(true);

    const speakChunk = (idx: number) => {
      if (speechSessionRef.current !== sessionId || idx >= chunks.length) {
        if (speechSessionRef.current === sessionId) {
          setIsTestingSpeech(false);
          setActivePreviewSpeaker(null);
        }
        return;
      }

      const chunk = chunks[idx];
      const assigned = voiceMap.get(chunk.speakerKey);
      setActivePreviewSpeaker(parsed.isDialogue ? chunk.speakerLabel : null);

      const utterance = new SpeechSynthesisUtterance(chunk.text);
      utterance.lang = language;
      if (assigned?.voice) utterance.voice = assigned.voice;
      utterance.rate = Math.max(
        0.7,
        Math.min(1.3, speechRate * (assigned?.rateMultiplier ?? 1)),
      );
      utterance.pitch = assigned?.pitch ?? 1.0;

      const advance = () => {
        if (speechSessionRef.current !== sessionId) return;
        if (idx + 1 < chunks.length) {
          const next = chunks[idx + 1];
          const isSwitch =
            parsed.isDialogue &&
            next.isTurnStart &&
            next.speakerKey !== chunk.speakerKey;
          speechTimerRef.current = setTimeout(
            () => speakChunk(idx + 1),
            isSwitch ? 300 : 40,
          );
        } else {
          setIsTestingSpeech(false);
          setActivePreviewSpeaker(null);
        }
      };

      utterance.onend = advance;
      utterance.onerror = () => {
        if (speechSessionRef.current === sessionId) {
          setIsTestingSpeech(false);
          setActivePreviewSpeaker(null);
        }
      };

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        if (speechSessionRef.current === sessionId) {
          setIsTestingSpeech(false);
          setActivePreviewSpeaker(null);
        }
      }
    };

    speakChunk(0);
  };

  const getParsedMaxPlays = (): number | undefined => {
    const trimmed = maxPlaysInput.trim();
    if (!trimmed) return undefined;
    const parsed = parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
    return Math.min(20, parsed);
  };

  const handleSave = () => {
    stopTestSpeech();
    const maxMediaPlays = getParsedMaxPlays();

    if (activeTab === "upload") {
      const cleanUrl = audioUrl.trim();
      if (!cleanUrl) {
        void showAlertModal({
          title: "Audio Belum Dipilih",
          message: "Silakan unggah berkas audio atau masukkan tautan URL audio terlebih dahulu.",
          tone: "warning",
        });
        return;
      }
      if (!isWhitelistedAudioUrl(cleanUrl)) {
        void showAlertModal({
          title: "Tautan Audio Di Luar Whitelist",
          message: "URL audio eksternal tidak diizinkan oleh strict whitelist CDN resmi aplikasi. Silakan unggah berkas audio secara langsung atau gunakan URL dari penyimpanan resmi aplikasi.",
          tone: "warning",
        });
        return;
      }
      onSave({
        audioUrl: cleanUrl,
        listeningScript: undefined,
        maxMediaPlays,
      });
    } else {
      const cleanScript = script.trim();
      if (!cleanScript) {
        void showAlertModal({
          title: "Naskah Belum Diisi",
          message: "Silakan ketik naskah teks percakapan atau cerita narasi listening terlebih dahulu.",
          tone: "warning",
        });
        return;
      }
      onSave({
        audioUrl: undefined,
        listeningScript: cleanScript,
        maxMediaPlays,
      });
    }
    onClose();
  };

  const handleRemoveAudio = async () => {
    const confirmed = await showConfirmModal({
      title: "Hapus Stimulus Audio?",
      message: "Apakah Anda yakin ingin menghapus stimulus audio dari soal ini?",
      tone: "danger",
      confirmLabel: "Hapus Audio",
    });
    if (confirmed) {
      stopTestSpeech();
      onSave({
        audioUrl: undefined,
        listeningScript: undefined,
        maxMediaPlays: undefined,
      });
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-xl overflow-hidden border border-slate-100 dark:border-slate-800 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4.5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-white dark:bg-slate-900 sticky top-0 z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <Volume2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-800 dark:text-white">
                Kelola Stimulus Audio / Listening
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pilih sumber berkas audio atau buat audio otomatis dari naskah teks.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Buttons */}
        <div className="p-4 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-800">
          <div className="grid grid-cols-2 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setActiveTab("upload");
                stopTestSpeech();
              }}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-bold transition-all ${
                activeTab === "upload"
                  ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Unggah Berkas / URL Audio</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab("tts");
              }}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-bold transition-all ${
                activeTab === "tts"
                  ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900"
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>Buat dari Teks (Suara Otomatis)</span>
            </button>
          </div>
        </div>

        {/* Tab Content */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {activeTab === "upload" ? (
            <div className="space-y-4">
              {/* File upload box */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Unggah Berkas Audio Lokal
                </label>
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="audio/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-5 text-center cursor-pointer hover:border-indigo-500 hover:bg-indigo-50/30 dark:hover:bg-indigo-950/20 transition-all group"
                >
                  <div className="w-10 h-10 rounded-full bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 mx-auto mb-2 group-hover:scale-110 transition-transform">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    {uploadFileName || "Klik untuk memilih berkas audio (MP3, WAV, OGG, M4A)"}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Maksimal 3MB agar pemuatan ujian siswa instan dan responsif.
                  </p>
                </div>
              </div>

              {/* URL input */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Atau Masukkan Tautan URL Audio
                </label>
                <input
                  type="url"
                  value={audioUrl}
                  onChange={(e) => {
                    setAudioUrl(e.target.value);
                    setUploadFileName("");
                  }}
                  placeholder="https://example.com/audio/conversation.mp3"
                  className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none"
                />
              </div>

              {/* Audio preview */}
              {audioUrl && (
                <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-2 flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Pratinjau Pemutaran Audio:</span>
                  </div>
                  <audio
                    controls
                    controlsList="nodownload"
                    onContextMenu={(e) => e.preventDefault()}
                    src={audioUrl}
                    className="w-full h-9"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Protection notice banner */}
              <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 rounded-xl flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
                <HelpCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div>
                  <span className="font-bold block">Proteksi Kerahasiaan Naskah Listening:</span>
                  <p className="text-[11px] text-amber-700 dark:text-amber-400/90 leading-relaxed mt-0.5">
                    Teks yang Anda ketik di bawah akan dibacakan otomatis sebagai suara audio di ruang ujian, dan <b>teks naskah disembunyikan 100% dari siswa</b> agar asesmen menyimak tetap valid dan objektif.
                  </p>
                </div>
              </div>

              {/* Script Textarea */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Naskah Dialog / Monolog Narasi yang Dibacakan:
                  </label>
                  {parsedDialogue.isDialogue && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                      <Users className="w-3 h-3" />
                      {parsedDialogue.speakers.length} Vokal Berbeda
                    </span>
                  )}
                </div>
                <textarea
                  rows={5}
                  value={script}
                  onChange={(e) => setScript(e.target.value)}
                  placeholder={"Contoh dialog:\nSpeaker A: Excuse me, where is the library?\nSpeaker B: Go straight ahead and turn right at the traffic light.\nSpeaker A: Thank you very much!"}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none leading-relaxed font-sans"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Tips multi-vokal: tulis nama pembicara di awal baris (mis. <b>Andi:</b> dan <b>Siti:</b>, atau <b>Man:</b> dan <b>Woman:</b>). Label nama tidak ikut dibacakan dan setiap tokoh otomatis memakai vokal berbeda.
                </p>
              </div>

              {/* Multi-speaker voice profile controls */}
              {parsedDialogue.isDialogue && (
                <div className="p-3 bg-indigo-50/60 dark:bg-indigo-950/25 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-900 dark:text-indigo-200">
                      <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      Pengaturan Vokal per Pembicara
                    </span>
                    <span className="text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                      {langVoiceCount >= 2
                        ? `${langVoiceCount} suara perangkat tersedia`
                        : "Separasi nada & tempo aktif"}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {parsedDialogue.speakers.map((sp) => {
                      const assigned = voiceAssignments.get(sp.key);
                      const isActive = activePreviewSpeaker === sp.label;
                      const currentSelection: SpeakerGender | "auto" =
                        sp.genderOverride || "auto";
                      return (
                        <div
                          key={sp.key}
                          className={`flex items-center justify-between gap-2 p-2 rounded-lg border transition-colors ${
                            isActive
                              ? "bg-white dark:bg-slate-800 border-indigo-400 dark:border-indigo-500"
                              : "bg-white/80 dark:bg-slate-900/70 border-indigo-100 dark:border-indigo-900/50"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block truncate">
                              {sp.label}
                            </span>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
                              {assigned?.voiceLabel || "Vokal otomatis"}
                            </span>
                          </div>
                          <select
                            aria-label={`Pilih jenis vokal untuk ${sp.label}`}
                            value={currentSelection}
                            onChange={(e) => {
                              const nextGender = e.target.value as SpeakerGender | "auto";
                              setScript((prev) =>
                                applySpeakerGenderTagToScript(prev, sp.label, nextGender),
                              );
                            }}
                            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold text-slate-800 dark:text-slate-200 outline-none focus:border-indigo-500"
                          >
                            <option value="auto">
                              Otomatis (
                              {sp.effectiveGender === "male"
                                ? "Pria"
                                : sp.effectiveGender === "female"
                                  ? "Wanita"
                                  : "Netral"}
                              )
                            </option>
                            <option value="male">Vokal Pria</option>
                            <option value="female">Vokal Wanita</option>
                            <option value="neutral">Vokal Netral</option>
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Language and Speed settings */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Bahasa Pelafalan Suara:
                  </label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as any)}
                    className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:ring-1 focus:ring-indigo-500 outline-none"
                  >
                    <option value="id-ID">Bahasa Indonesia (id-ID)</option>
                    <option value="en-US">Bahasa Inggris (en-US)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                    Kecepatan Pembacaan:
                  </label>
                  <select
                    value={speechRate}
                    onChange={(e) => setSpeechRate(parseFloat(e.target.value))}
                    className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:ring-1 focus:ring-indigo-500 outline-none"
                  >
                    <option value={0.85}>Perlahan (0.85x) - Rekomendasi Pemula</option>
                    <option value={0.95}>Normal Ramah (0.95x)</option>
                    <option value={1.0}>Standar Asli (1.0x)</option>
                    <option value={1.15}>Cepat (1.15x)</option>
                  </select>
                </div>
              </div>

              {/* Speech test button */}
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                    Uji Dengar Suara Narasi
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {isTestingSpeech && activePreviewSpeaker
                      ? `Sedang memutar vokal: ${activePreviewSpeaker}`
                      : "Pastikan suara terdengar jelas sebelum disematkan ke soal siswa."}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleTestSpeech}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all shadow-sm ${
                    isTestingSpeech
                      ? "bg-amber-600 hover:bg-amber-700 text-white"
                      : "bg-indigo-600 hover:bg-indigo-700 text-white"
                  }`}
                >
                  {isTestingSpeech ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>Hentikan Suara</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>Uji Dengar</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Batas Putar Siswa (Per Soal) */}
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  Batas Putar Siswa (Per Soal)
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Jeda tetap dapat dilanjutkan; kuota berkurang setelah selesai atau putar ulang.
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {[
                  { label: "Tanpa Batas", value: "" },
                  { label: "1x", value: "1" },
                  { label: "2x", value: "2" },
                  { label: "3x", value: "3" },
                ].map((preset) => {
                  const active = maxPlaysInput.trim() === preset.value;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setMaxPlaysInput(preset.value)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                        active
                          ? "bg-indigo-600 text-white"
                          : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={maxPlaysInput}
                  onChange={(e) => setMaxPlaysInput(e.target.value)}
                  placeholder="Lainnya"
                  aria-label="Batas jumlah putar khusus"
                  className="w-16 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-200 text-center tabular-nums outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
          {(initialAudioUrl || initialScript) ? (
            <button
              type="button"
              onClick={handleRemoveAudio}
              className="flex items-center gap-1 text-xs font-bold text-rose-600 hover:text-rose-700 dark:text-rose-400 px-3 py-2 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus Audio Soal</span>
            </button>
          ) : <div />}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-200/80 dark:hover:bg-slate-800 transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-all shadow-indigo-200 dark:shadow-none"
            >
              <Check className="w-4 h-4" />
              <span>Terapkan Audio ke Soal</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
