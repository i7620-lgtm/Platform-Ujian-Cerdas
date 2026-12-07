import React, { useState, useRef, useEffect } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  Trash2,
  FileText,
  ChevronDown,
  ChevronUp,
  Settings2,
  Lock,
} from "lucide-react";
import { showAlertModal } from "../stores/feedbackStore";
import { isIOSWebKit } from "../utils/platformUtils";
import {
  initMediaPlayUsage,
  readSettledMediaPlayUsage,
  markMediaSessionStarted,
  commitMediaPlayCompleted,
} from "../utils/mediaPlayLimit";

const splitSpeechChunks = (text: string, maxLen = 175): string[] => {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  // Split on sentence terminators without regex lookbehind for older browser compatibility
  const rawSentences = normalized
    .replace(/([.!?;])\s+/g, "$1\n")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of rawSentences) {
    if (sentence.length <= maxLen) {
      chunks.push(sentence);
      continue;
    }
    const words = sentence.split(" ");
    let current = "";
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxLen) {
        current += ` ${word}`;
      } else {
        chunks.push(current);
        current = word;
      }
    }
    if (current) chunks.push(current);
  }
  return chunks.length > 0 ? chunks : [normalized];
};

export interface AudioPlayerProps {
  src?: string;
  script?: string;
  title?: string;
  isTeacher?: boolean;
  maxPlays?: number;
  usageKey?: string;
  onEdit?: () => void;
  onDelete?: () => void;
}

export const AudioPlayer: React.FC<AudioPlayerProps> = ({
  src,
  script,
  title,
  isTeacher = false,
  maxPlays,
  usageKey,
  onEdit,
  onDelete,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const speechSessionRef = useRef(0);
  const speechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [showScript, setShowScript] = useState(false);

  const normalizedMaxPlays =
    typeof maxPlays === "number" && maxPlays > 0 ? Math.floor(maxPlays) : undefined;
  const isPlayLimited = !isTeacher && Boolean(normalizedMaxPlays && usageKey);
  const limitSignature = `${isPlayLimited ? usageKey || "" : "free"}:${normalizedMaxPlays ?? 0}`;

  const [prevLimitSignature, setPrevLimitSignature] = useState(limitSignature);
  const [usageState, setUsageState] = useState(() =>
    isPlayLimited
      ? readSettledMediaPlayUsage(usageKey, normalizedMaxPlays)
      : { used: 0, active: false },
  );

  if (prevLimitSignature !== limitSignature) {
    setPrevLimitSignature(limitSignature);
    setUsageState(
      isPlayLimited
        ? readSettledMediaPlayUsage(usageKey, normalizedMaxPlays)
        : { used: 0, active: false },
    );
  }

  // Persist settled quota state to localStorage when play limit config mounts/changes
  useEffect(() => {
    if (isPlayLimited) {
      initMediaPlayUsage(usageKey, normalizedMaxPlays);
    }
  }, [isPlayLimited, usageKey, normalizedMaxPlays]);

  const remainingPlays =
    isPlayLimited && normalizedMaxPlays
      ? Math.max(0, normalizedMaxPlays - usageState.used)
      : Infinity;
  const isQuotaExhausted = isPlayLimited && remainingPlays <= 0 && !usageState.active;

  // Track active speech chunk index so pause/resume works seamlessly without consuming quota
  const speechChunksRef = useRef<string[]>([]);
  const speechNextIndexRef = useRef<number>(0);

  // Web Speech API state for listeningScript
  const isSpeechMode = (!src || src.trim() === "") && Boolean(script && script.trim());

  // Standard HTML Audio event listeners
  useEffect(() => {
    if (isSpeechMode) return;
    const audio = audioRef.current;
    if (!audio) return;

    const updateProgress = () => {
      if (audio.duration) {
        setCurrentTime(audio.currentTime);
        setProgress((audio.currentTime / audio.duration) * 100);
      }
    };
    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => setIsPlaying(false);
    const handleEnded = () => {
      setIsPlaying(false);
      setProgress(100);
      if (isPlayLimited) {
        const nextState = commitMediaPlayCompleted(usageKey, normalizedMaxPlays);
        setUsageState(nextState);
      }
    };
    const handleError = () => setIsPlaying(false);
    const handleLoadedMetadata = () => setDuration(audio.duration);

    audio.addEventListener("timeupdate", updateProgress);
    audio.addEventListener("play", handlePlay);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);
    audio.addEventListener("loadedmetadata", handleLoadedMetadata);

    return () => {
      audio.removeEventListener("timeupdate", updateProgress);
      audio.removeEventListener("play", handlePlay);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
    };
  }, [src, isSpeechMode, isPlayLimited, usageKey, normalizedMaxPlays]);

  // Clean up speech synthesis when unmounted or script changes
  useEffect(() => {
    speechNextIndexRef.current = 0;
    speechChunksRef.current = splitSpeechChunks((script || "").trim());
    return () => {
      speechSessionRef.current += 1;
      activeUtteranceRef.current = null;
      if (speechTimerRef.current) {
        clearTimeout(speechTimerRef.current);
        speechTimerRef.current = null;
      }
      if (speechWatchdogRef.current) {
        clearTimeout(speechWatchdogRef.current);
        speechWatchdogRef.current = null;
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [script]);

  const stopSpeechPlayback = (resetIndex = false) => {
    speechSessionRef.current += 1;
    activeUtteranceRef.current = null;
    if (speechTimerRef.current) {
      clearTimeout(speechTimerRef.current);
      speechTimerRef.current = null;
    }
    if (speechWatchdogRef.current) {
      clearTimeout(speechWatchdogRef.current);
      speechWatchdogRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (resetIndex) {
      speechNextIndexRef.current = 0;
    }
    setIsPlaying(false);
  };

  const togglePlay = () => {
    if (isQuotaExhausted) {
      void showAlertModal({
        title: "Batas Pemutaran Habis",
        message: "Anda telah mencapai batas maksimal pemutaran audio untuk soal ini.",
        tone: "info",
      });
      return;
    }

    if (isSpeechMode) {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        void showAlertModal({
          title: "Browser Tidak Mendukung",
          message: "Browser Anda tidak mendukung pemutaran suara Web Speech.",
          tone: "warning",
        });
        return;
      }

      if (isPlaying) {
        // Pause: stop speech synthesis at current chunk index without consuming play quota
        stopSpeechPlayback(false);
        return;
      }

      if (isPlayLimited && !usageState.active) {
        const started = markMediaSessionStarted(usageKey, normalizedMaxPlays);
        setUsageState(started);
      }

      stopSpeechPlayback(false);
      const cleanScript = (script || "").trim();
      const chunks =
        speechChunksRef.current.length > 0
          ? speechChunksRef.current
          : splitSpeechChunks(cleanScript);
      speechChunksRef.current = chunks;
      if (chunks.length === 0) return;

      const startIndex =
        speechNextIndexRef.current >= chunks.length ? 0 : speechNextIndexRef.current;

      const englishKeywords = /\b(the|is|are|you|what|where|how|listen|conversation|speaker|excuse|hello|please|thank|good|morning)\b/i;
      const targetLang = englishKeywords.test(cleanScript) ? "en-US" : "id-ID";
      const targetPrefix = targetLang.slice(0, 2).toLowerCase();
      const voices = window.speechSynthesis.getVoices?.() || [];
      const matchedVoice =
        voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix)) ||
        null;

      const sessionId = ++speechSessionRef.current;
      setIsPlaying(true);

      const speakChunkAt = (index: number) => {
        if (speechWatchdogRef.current) {
          clearTimeout(speechWatchdogRef.current);
          speechWatchdogRef.current = null;
        }
        if (speechSessionRef.current !== sessionId || index >= chunks.length) {
          if (speechSessionRef.current === sessionId) {
            activeUtteranceRef.current = null;
            setIsPlaying(false);
            speechNextIndexRef.current = 0;
            if (isPlayLimited) {
              const nextState = commitMediaPlayCompleted(usageKey, normalizedMaxPlays);
              setUsageState(nextState);
            }
          }
          return;
        }

        speechNextIndexRef.current = index;
        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        activeUtteranceRef.current = utterance;
        utterance.lang = targetLang;
        if (matchedVoice) utterance.voice = matchedVoice;
        utterance.rate = 0.95;
        utterance.pitch = 1.0;

        let started = false;
        const clearWatchdog = () => {
          if (speechWatchdogRef.current) {
            clearTimeout(speechWatchdogRef.current);
            speechWatchdogRef.current = null;
          }
        };

        const advanceToNextOrFinish = () => {
          clearWatchdog();
          if (speechSessionRef.current !== sessionId) return;
          activeUtteranceRef.current = null;
          if (index + 1 < chunks.length) {
            speechNextIndexRef.current = index + 1;
            const delay = isIOSWebKit() ? 60 : 20;
            speechTimerRef.current = setTimeout(() => speakChunkAt(index + 1), delay);
          } else {
            speechNextIndexRef.current = 0;
            setIsPlaying(false);
            if (isPlayLimited) {
              const nextState = commitMediaPlayCompleted(usageKey, normalizedMaxPlays);
              setUsageState(nextState);
            }
          }
        };

        utterance.onstart = () => {
          started = true;
          clearWatchdog();
          if (speechSessionRef.current === sessionId) {
            setIsPlaying(true);
            // Failsafe max chunk duration watchdog if legacy WebView silently drops onend
            const estMs = Math.max(12000, Math.min(45000, chunks[index].length * 140));
            speechWatchdogRef.current = setTimeout(() => {
              if (speechSessionRef.current === sessionId) {
                advanceToNextOrFinish();
              }
            }, estMs);
          }
        };
        utterance.onend = advanceToNextOrFinish;
        utterance.onerror = () => {
          clearWatchdog();
          if (speechSessionRef.current === sessionId) {
            activeUtteranceRef.current = null;
            setIsPlaying(false);
          }
        };

        try {
          window.speechSynthesis.speak(utterance);
          // Startup stall watchdog: if old browser never fires onstart or freezes queue
          speechWatchdogRef.current = setTimeout(() => {
            if (!started && speechSessionRef.current === sessionId) {
              try {
                window.speechSynthesis.cancel();
              } catch {
                /* ignore */
              }
              activeUtteranceRef.current = null;
              setIsPlaying(false);
            }
          }, 4500);
        } catch {
          clearWatchdog();
          if (speechSessionRef.current === sessionId) {
            activeUtteranceRef.current = null;
            setIsPlaying(false);
          }
        }
      };

      speakChunkAt(startIndex);
    } else if (audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        if (isPlayLimited && !usageState.active) {
          const started = markMediaSessionStarted(usageKey, normalizedMaxPlays);
          setUsageState(started);
        }
        try {
          const playPromise = audioRef.current.play();
          if (playPromise && typeof playPromise.then === "function") {
            playPromise
              .then(() => {
                setIsPlaying(true);
              })
              .catch(() => {
                setIsPlaying(false);
                void showAlertModal({
                  title: "Audio Tidak Dapat Diputar",
                  message:
                    "Browser memblokir pemutaran otomatis atau file audio gagal dimuat. Ketuk tombol Putar sekali lagi.",
                  tone: "warning",
                });
              });
          } else {
            setIsPlaying(true);
          }
        } catch {
          setIsPlaying(false);
        }
      }
    }
  };

  const handleReset = () => {
    if (isQuotaExhausted) return;

    if (isPlayLimited && usageState.active) {
      const nextState = commitMediaPlayCompleted(usageKey, normalizedMaxPlays);
      setUsageState(nextState);
    }

    if (isSpeechMode) {
      stopSpeechPlayback(true);
    } else if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setCurrentTime(0);
      setProgress(0);
      setIsPlaying(false);
    }
  };

  const formatTime = (time: number) => {
    if (isNaN(time)) return "0:00";
    const min = Math.floor(time / 60);
    const sec = Math.floor(time % 60);
    return `${min}:${sec < 10 ? "0" : ""}${sec}`;
  };

  if (!src && !script) return null;

  return (
    <div
      role="region"
      aria-label={
        title ||
        (isTeacher
          ? isSpeechMode
            ? "Stimulus Audio Listening"
            : "Stimulus Audio Soal"
          : "Pemutar Audio Soal")
      }
      data-math-ignore="true"
      draggable={false}
      onContextMenu={(e) => {
        if (!isTeacher) e.preventDefault();
      }}
      onDragStart={(e) => {
        if (!isTeacher) e.preventDefault();
      }}
      className={`bg-slate-50 dark:bg-slate-900/90 border border-indigo-100 dark:border-indigo-950/60 rounded-2xl p-3.5 shadow-sm w-full max-w-xl transition-colors ${!isTeacher ? "exam-secure-media select-none" : ""}`}
    >
      {!isSpeechMode && src && (
        <audio
          ref={audioRef}
          src={src}
          playsInline
          preload="metadata"
          controlsList="nodownload noplaybackrate"
          disableRemotePlayback
          draggable={false}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
          className="hidden"
        />
      )}

      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div
            aria-hidden="true"
            className="w-6 h-6 rounded-lg bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0"
          >
            <Volume2 className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
            {title ||
              (isTeacher
                ? isSpeechMode
                  ? "Stimulus Audio Listening (Suara Narasi)"
                  : "Stimulus Audio Soal"
                : "Audio Listening Soal")}
          </span>
          {isTeacher && isSpeechMode && (
            <span className="text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
              Text-to-Speech
            </span>
          )}
          {isTeacher && normalizedMaxPlays && (
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
              · Batas siswa: {normalizedMaxPlays}x putar
            </span>
          )}
          {isPlayLimited && normalizedMaxPlays && (
            <span
              aria-live="polite"
              aria-atomic="true"
              className={`text-[11px] font-bold tabular-nums ${
                isQuotaExhausted
                  ? "text-rose-600 dark:text-rose-400"
                  : remainingPlays <= 1
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-indigo-600 dark:text-indigo-400"
              }`}
            >
              ·{" "}
              {isQuotaExhausted
                ? `Batas habis (0/${normalizedMaxPlays})`
                : `Sisa putar: ${remainingPlays}/${normalizedMaxPlays}`}
            </span>
          )}
        </div>

        {/* Action Controls for Teacher */}
        {isTeacher && (
          <div className="flex items-center gap-2">
            {script && (
              <button
                type="button"
                onClick={() => setShowScript(!showScript)}
                aria-expanded={showScript}
                className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                title="Pratinjau naskah untuk guru"
              >
                <FileText className="w-3 h-3" aria-hidden="true" />
                <span>{showScript ? "Tutup Naskah" : "Naskah Guru"}</span>
                {showScript ? (
                  <ChevronUp className="w-3 h-3" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3 h-3" aria-hidden="true" />
                )}
              </button>
            )}

            {onEdit && (
              <button
                type="button"
                onClick={onEdit}
                className="flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 px-2 py-0.5 rounded-md hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors border border-indigo-200 dark:border-indigo-800/80"
                title="Ubah atau atur ulang audio"
              >
                <Settings2 className="w-3 h-3" aria-hidden="true" />
                <span>Kelola Audio</span>
              </button>
            )}

            {onDelete && (
              <button
                type="button"
                onClick={onDelete}
                aria-label="Hapus Audio"
                className="p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/30 rounded-lg transition-colors shrink-0"
                title="Hapus Audio"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Controls and Track */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          disabled={isQuotaExhausted}
          aria-label={
            isQuotaExhausted
              ? "Batas pemutaran audio habis"
              : isPlaying
                ? "Jeda Audio"
                : isPlayLimited && normalizedMaxPlays
                  ? `Putar Audio (sisa ${remainingPlays} dari ${normalizedMaxPlays})`
                  : "Putar Audio"
          }
          className={`w-10 h-10 flex items-center justify-center rounded-xl font-bold transition-colors shadow-sm shrink-0 ${
            isQuotaExhausted
              ? "bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed shadow-none"
              : isPlaying
                ? "bg-amber-600 hover:bg-amber-700 text-white shadow-amber-200 dark:shadow-none cursor-pointer"
                : "bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-200 dark:shadow-none cursor-pointer"
          }`}
          title={
            isQuotaExhausted
              ? "Batas putar habis"
              : isPlaying
                ? "Jeda Audio"
                : "Putar Audio"
          }
        >
          {isQuotaExhausted ? (
            <Lock className="w-4 h-4" aria-hidden="true" />
          ) : isPlaying ? (
            <Pause className="w-4 h-4" aria-hidden="true" />
          ) : (
            <Play className="w-4 h-4 ml-0.5" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={handleReset}
          disabled={isQuotaExhausted}
          aria-label="Ulangi audio dari awal"
          className={`w-9 h-9 flex items-center justify-center rounded-lg transition-colors shrink-0 ${
            isQuotaExhausted
              ? "bg-slate-100 dark:bg-slate-800/50 text-slate-300 dark:text-slate-600 cursor-not-allowed"
              : "bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 cursor-pointer"
          }`}
          title={
            isPlayLimited
              ? "Ulangi dari awal (menghabiskan 1 kuota sesi aktif)"
              : "Ulangi audio dari awal"
          }
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1 uppercase tracking-wider">
            {isSpeechMode ? (
              <>
                <span className="flex items-center gap-1 truncate">
                  {isQuotaExhausted ? (
                    <span className="text-rose-600 dark:text-rose-400">
                      Batas putar habis
                    </span>
                  ) : isPlaying ? (
                    <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold">
                      Sedang memutar audio...
                    </span>
                  ) : usageState.active ? (
                    "Dijeda · lanjutkan tanpa mengurangi kuota"
                  ) : (
                    "Klik putar untuk mendengarkan"
                  )}
                </span>
                <span>Audio Listening</span>
              </>
            ) : (
              <>
                <span className="tabular-nums">{formatTime(currentTime)}</span>
                <span className="tabular-nums">
                  {isQuotaExhausted ? "Batas habis" : formatTime(duration)}
                </span>
              </>
            )}
          </div>

          <div
            role={!isSpeechMode && !isPlayLimited ? "slider" : undefined}
            tabIndex={!isSpeechMode && !isPlayLimited ? 0 : undefined}
            aria-label={
              !isSpeechMode && !isPlayLimited
                ? "Penggeser waktu audio"
                : undefined
            }
            aria-hidden={isSpeechMode || isPlayLimited ? true : undefined}
            aria-valuemin={!isSpeechMode && !isPlayLimited ? 0 : undefined}
            aria-valuemax={
              !isSpeechMode && !isPlayLimited
                ? Math.max(0, Math.round(duration || 0))
                : undefined
            }
            aria-valuenow={
              !isSpeechMode && !isPlayLimited
                ? Math.max(0, Math.round(currentTime || 0))
                : undefined
            }
            aria-valuetext={
              !isSpeechMode && !isPlayLimited
                ? `${formatTime(currentTime)} dari ${formatTime(duration)}`
                : undefined
            }
            className={`h-2.5 rounded-full overflow-hidden relative ${
              isSpeechMode || isPlayLimited
                ? "bg-slate-200 dark:bg-slate-800"
                : "bg-slate-200 dark:bg-slate-700 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            }`}
            onClick={(e) => {
              if (
                !isSpeechMode &&
                !isPlayLimited &&
                audioRef.current &&
                audioRef.current.duration
              ) {
                const rect = e.currentTarget.getBoundingClientRect();
                const pos = (e.clientX - rect.left) / rect.width;
                audioRef.current.currentTime = pos * audioRef.current.duration;
              }
            }}
            onKeyDown={(e) => {
              if (
                isSpeechMode ||
                isPlayLimited ||
                !audioRef.current ||
                !audioRef.current.duration
              ) {
                return;
              }
              if (e.key === "ArrowRight") {
                e.preventDefault();
                audioRef.current.currentTime = Math.min(
                  audioRef.current.duration,
                  audioRef.current.currentTime + 5,
                );
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                audioRef.current.currentTime = Math.max(
                  0,
                  audioRef.current.currentTime - 5,
                );
              }
            }}
          >
            {isSpeechMode ? (
              <div
                className={`h-full bg-indigo-500 transition-all duration-300 ${
                  isPlaying ? "w-full" : usageState.active ? "w-1/2" : "w-0"
                }`}
              />
            ) : (
              <div
                className="absolute top-0 left-0 h-full bg-indigo-500 transition-all duration-100"
                style={{ width: `${progress}%` }}
              />
            )}
          </div>
        </div>
      </div>

      {/* Accordion Naskah Listening HANYA untuk GURU di Editor (Siswa TIDAK AKAN PERNAH melihat ini) */}
      {isTeacher && showScript && script && (
        <div className="mt-3 p-3 bg-white dark:bg-slate-800/90 rounded-xl border border-slate-200 dark:border-slate-700/80 text-xs text-slate-700 dark:text-slate-300 leading-relaxed font-sans whitespace-pre-line max-h-48 overflow-y-auto">
          <div className="font-bold text-[10px] text-amber-600 dark:text-amber-400 uppercase tracking-wider mb-1 flex items-center justify-between">
            <span>Naskah Guru (Dirahasiakan dari Siswa):</span>
            <span className="text-[9px] bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 rounded text-slate-500">
              Hanya terlihat di editor
            </span>
          </div>
          {script}
        </div>
      )}
    </div>
  );
};
