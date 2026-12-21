import React, { useState, useRef, useEffect, useId, useCallback } from "react";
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

import {
  parseDialogueScript,
  assignVoicesToSpeakers,
  type DialogueSpeechChunk,
  type ParsedDialogueScript,
} from "../utils/dialogueSpeech";

const AUDIO_PLAYER_STOP_OTHERS_EVENT = "ujiancerdas:audio-play-started";

const SPEAKER_BADGE_COLORS = [
  "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800",
  "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  "bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800",
];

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
  const playerId = useId();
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
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [audioLoadError, setAudioLoadError] = useState(false);
  const parsedDialogue = React.useMemo<ParsedDialogueScript>(
    () => parseDialogueScript((script || "").trim()),
    [script],
  );
  const availableVoicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const [activeSpeaker, setActiveSpeaker] = useState<{
    label: string;
    slotIndex: number;
  } | null>(null);
  const [speechProgress, setSpeechProgress] = useState<{ index: number; total: number }>(() => ({
    index: 0,
    total: parseDialogueScript((script || "").trim()).chunks.length,
  }));

  // Keep browser speech voices list fresh (Chrome loads voices asynchronously)
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      try {
        availableVoicesRef.current = window.speechSynthesis.getVoices?.() || [];
      } catch {
        availableVoicesRef.current = [];
      }
    };
    loadVoices();
    const synth = window.speechSynthesis;
    if (typeof synth.addEventListener === "function") {
      synth.addEventListener("voiceschanged", loadVoices);
      return () => {
        synth.removeEventListener("voiceschanged", loadVoices);
      };
    }
    return undefined;
  }, []);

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

  const [prevSrc, setPrevSrc] = useState(src);
  if (prevSrc !== src) {
    setPrevSrc(src);
    setAudioLoadError(false);
  }

  const [prevScript, setPrevScript] = useState(script);
  if (prevScript !== script) {
    setPrevScript(script);
    const nextTotal = parseDialogueScript((script || "").trim()).chunks.length;
    setSpeechProgress({ index: 0, total: nextTotal });
    setActiveSpeaker(null);
  }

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
  const speechChunksRef = useRef<DialogueSpeechChunk[]>([]);
  const speechNextIndexRef = useRef<number>(0);

  // Web Speech API state for listeningScript (also serves as fallback if external audio URL fails)
  const hasAudioSrc = Boolean(src && src.trim() !== "");
  const hasScript = Boolean(script && script.trim() !== "");
  const isSpeechMode = (!hasAudioSrc || audioLoadError) && hasScript;

  const stopSpeechPlayback = useCallback((resetIndex = false) => {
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
      setSpeechProgress((prev) => ({ index: 0, total: prev.total }));
      setActiveSpeaker(null);
    }
    setIsPlaying(false);
  }, []);

  // Standard HTML Audio event listeners (never auto-plays; strictly awaits user click)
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
    const handleError = () => {
      setIsPlaying(false);
      if (hasScript) {
        setAudioLoadError(true);
      }
    };
    const handleLoadedMetadata = () => {
      setDuration(audio.duration);
      setAudioLoadError(false);
    };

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
  }, [src, isSpeechMode, isPlayLimited, usageKey, normalizedMaxPlays, hasScript]);

  // Sync HTMLAudio playbackRate when toggled
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Pause this player cleanly whenever another AudioPlayer on the exam page starts playing
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOtherPlayerStarted = (ev: Event) => {
      const detail = (ev as CustomEvent<{ playerId?: string }>).detail;
      if (!detail || detail.playerId === playerId) return;
      if (isSpeechMode) {
        stopSpeechPlayback(false);
      } else if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setIsPlaying(false);
      }
    };
    window.addEventListener(AUDIO_PLAYER_STOP_OTHERS_EVENT, handleOtherPlayerStarted);
    return () => {
      window.removeEventListener(AUDIO_PLAYER_STOP_OTHERS_EVENT, handleOtherPlayerStarted);
    };
  }, [playerId, isSpeechMode, stopSpeechPlayback]);

  // Clean up speech synthesis when unmounted or script changes (never auto-plays on mount)
  useEffect(() => {
    speechNextIndexRef.current = 0;
    speechChunksRef.current = parsedDialogue.chunks;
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
  }, [parsedDialogue]);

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

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent(AUDIO_PLAYER_STOP_OTHERS_EVENT, { detail: { playerId } }),
        );
      }

      if (isPlayLimited && !usageState.active) {
        const started = markMediaSessionStarted(usageKey, normalizedMaxPlays);
        setUsageState(started);
      }

      stopSpeechPlayback(false);
      const chunks =
        speechChunksRef.current.length > 0
          ? speechChunksRef.current
          : parsedDialogue.chunks;
      speechChunksRef.current = chunks;
      if (chunks.length === 0) return;

      const startIndex =
        speechNextIndexRef.current >= chunks.length ? 0 : speechNextIndexRef.current;
      setSpeechProgress({ index: startIndex, total: chunks.length });

      const targetLang = parsedDialogue.detectedLanguage;
      const liveVoices =
        window.speechSynthesis.getVoices?.() || availableVoicesRef.current || [];
      if (liveVoices.length > 0) availableVoicesRef.current = liveVoices;
      const voiceMap = assignVoicesToSpeakers(
        parsedDialogue.speakers,
        liveVoices,
        targetLang,
      );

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
            setActiveSpeaker(null);
            speechNextIndexRef.current = 0;
            setSpeechProgress({ index: chunks.length, total: chunks.length });
            if (isPlayLimited) {
              const nextState = commitMediaPlayCompleted(usageKey, normalizedMaxPlays);
              setUsageState(nextState);
            }
          }
          return;
        }

        const chunk = chunks[index];
        const assignedVoice = voiceMap.get(chunk.speakerKey);

        speechNextIndexRef.current = index;
        setSpeechProgress({ index, total: chunks.length });
        if (parsedDialogue.isDialogue) {
          setActiveSpeaker({ label: chunk.speakerLabel, slotIndex: chunk.slotIndex });
        } else {
          setActiveSpeaker(null);
        }

        const utterance = new SpeechSynthesisUtterance(chunk.text);
        activeUtteranceRef.current = utterance;
        utterance.lang = targetLang;
        if (assignedVoice?.voice) utterance.voice = assignedVoice.voice;
        utterance.rate = Math.max(
          0.7,
          Math.min(1.3, 0.95 * (assignedVoice?.rateMultiplier ?? 1) * playbackRate),
        );
        utterance.pitch = assignedVoice?.pitch ?? 1.0;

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
            const nextChunk = chunks[index + 1];
            const isSpeakerSwitch =
              parsedDialogue.isDialogue &&
              nextChunk.isTurnStart &&
              nextChunk.speakerKey !== chunk.speakerKey;
            speechNextIndexRef.current = index + 1;
            setSpeechProgress({ index: index + 1, total: chunks.length });
            const delay = isSpeakerSwitch
              ? isIOSWebKit()
                ? 380
                : 300
              : isIOSWebKit()
                ? 60
                : 20;
            speechTimerRef.current = setTimeout(() => speakChunkAt(index + 1), delay);
          } else {
            speechNextIndexRef.current = 0;
            setSpeechProgress({ index: chunks.length, total: chunks.length });
            setActiveSpeaker(null);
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
            const estMs = Math.max(12000, Math.min(45000, chunk.text.length * 140));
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
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent(AUDIO_PLAYER_STOP_OTHERS_EVENT, { detail: { playerId } }),
          );
        }
        if (isPlayLimited && !usageState.active) {
          const started = markMediaSessionStarted(usageKey, normalizedMaxPlays);
          setUsageState(started);
        }
        try {
          audioRef.current.playbackRate = playbackRate;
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

  const handleCyclePlaybackRate = () => {
    const nextRate = playbackRate === 1 ? 0.85 : playbackRate === 0.85 ? 1.15 : 1;
    setPlaybackRate(nextRate);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  };

  const formatTime = (time: number) => {
    if (isNaN(time)) return "0:00";
    const min = Math.floor(time / 60);
    const sec = Math.floor(time % 60);
    return `${min}:${sec < 10 ? "0" : ""}${sec}`;
  };

  if (!src && !script) return null;

  const speechPercent =
    speechProgress.total > 0
      ? Math.min(
          100,
          Math.round(
            ((speechProgress.index + (isPlaying && speechProgress.index < speechProgress.total ? 0.5 : 0)) /
              speechProgress.total) *
              100,
          ),
        )
      : isPlaying
        ? 50
        : 0;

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
          autoPlay={false}
          playsInline
          preload="metadata"
          controlsList="nodownload noplaybackrate"
          {...({ disableRemotePlayback: true } as React.AudioHTMLAttributes<HTMLAudioElement>)}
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
              {parsedDialogue.isDialogue
                ? `Multi-Vokal (${parsedDialogue.speakers.length})`
                : "Text-to-Speech"}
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
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 sm:gap-3">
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
          className={`h-10 px-3.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-colors shadow-sm shrink-0 ${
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
            <>
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Habis</span>
            </>
          ) : isPlaying ? (
            <>
              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Jeda</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Putar</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleReset}
          disabled={isQuotaExhausted}
          aria-label="Ulangi audio dari awal"
          className={`h-9 px-2.5 flex items-center justify-center gap-1 rounded-lg text-[11px] font-bold transition-colors shrink-0 ${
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
          <span className="hidden xs:inline sm:inline">Ulangi</span>
        </button>

        <button
          type="button"
          onClick={handleCyclePlaybackRate}
          disabled={isQuotaExhausted}
          aria-label={`Kecepatan audio ${playbackRate}x`}
          title="Ubah kecepatan pemutaran audio (0.85x / 1x / 1.15x)"
          className={`h-9 px-2 flex items-center justify-center rounded-lg text-[11px] font-bold tabular-nums transition-colors shrink-0 ${
            isQuotaExhausted
              ? "bg-slate-100 dark:bg-slate-800/50 text-slate-300 dark:text-slate-600 cursor-not-allowed"
              : "bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 cursor-pointer"
          }`}
        >
          {playbackRate}x
        </button>

        <div className="flex-1 min-w-[140px]">
          <div className="flex justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1 uppercase tracking-wider">
            {isSpeechMode ? (
              <>
                <span className="flex items-center gap-1 truncate">
                  {isQuotaExhausted ? (
                    <span className="text-rose-600 dark:text-rose-400">
                      Batas putar habis
                    </span>
                  ) : isPlaying ? (
                    <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold truncate">
                      {activeSpeaker
                        ? isTeacher
                          ? `Memutar: ${activeSpeaker.label}`
                          : `Pembicara ${activeSpeaker.slotIndex + 1}`
                        : "Sedang memutar"}
                      {speechProgress.total > 1
                        ? ` (${Math.min(speechProgress.index + 1, speechProgress.total)}/${speechProgress.total})`
                        : "..."}
                    </span>
                  ) : usageState.active ? (
                    "Dijeda · klik Putar untuk lanjut"
                  ) : (
                    "Siap · Tekan Putar untuk memulai"
                  )}
                </span>
                <span>{speechPercent}%</span>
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
                className="h-full bg-indigo-500 transition-all duration-300"
                style={{ width: `${speechPercent}%` }}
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
          {parsedDialogue.isDialogue && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {parsedDialogue.speakers.map((sp) => (
                <span
                  key={sp.key}
                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${SPEAKER_BADGE_COLORS[sp.slotIndex % SPEAKER_BADGE_COLORS.length]}`}
                >
                  <span>{sp.label}</span>
                  <span className="opacity-75">
                    ·{" "}
                    {sp.effectiveGender === "male"
                      ? "Pria"
                      : sp.effectiveGender === "female"
                        ? "Wanita"
                        : "Netral"}
                  </span>
                </span>
              ))}
            </div>
          )}
          {script}
        </div>
      )}
    </div>
  );
};
