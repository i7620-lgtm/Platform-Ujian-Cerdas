import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
  Maximize2,
  Lock,
  Film,
} from "lucide-react";
import { showAlertModal } from "../stores/feedbackStore";
import {
  initMediaPlayUsage,
  readSettledMediaPlayUsage,
  markMediaSessionStarted,
  commitMediaPlayCompleted,
} from "../utils/mediaPlayLimit";

interface ProtectedVideoPlayerProps {
  src: string;
  isTeacher?: boolean;
  maxPlays?: number;
  usageKey?: string;
}

const isYouTubeUrl = (url: string): boolean =>
  url.includes("youtube.com") || url.includes("youtu.be");

const buildYouTubeEmbedUrl = (url: string): string => {
  let embedUrl = url;
  if (url.includes("watch?v=")) {
    embedUrl = url.replace("watch?v=", "embed/");
  } else if (url.includes("youtu.be/")) {
    embedUrl = url.replace("youtu.be/", "www.youtube.com/embed/");
  }
  const separator = embedUrl.includes("?") ? "&" : "?";
  const extras = ["rel=0", "modestbranding=1", "enablejsapi=1"].filter(
    (param) => !embedUrl.includes(param.split("=")[0]),
  );
  return extras.length > 0 ? `${embedUrl}${separator}${extras.join("&")}` : embedUrl;
};

const formatVideoTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
};

export const ProtectedVideoPlayer: React.FC<ProtectedVideoPlayerProps> = ({
  src,
  isTeacher = false,
  maxPlays,
  usageKey,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [progress, setProgress] = useState(0);
  const [ytUnlockedSession, setYtUnlockedSession] = useState(false);

  const isYT = useMemo(() => isYouTubeUrl(src), [src]);
  const ytEmbedUrl = useMemo(() => (isYT ? buildYouTubeEmbedUrl(src) : ""), [isYT, src]);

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
    setYtUnlockedSession(false);
  }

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

  // HTML5 Video event bindings
  useEffect(() => {
    if (isYT) return;
    const video = videoRef.current;
    if (!video) return;

    const handleTimeUpdate = () => {
      if (video.duration) {
        setCurrentTime(video.currentTime);
        setProgress((video.currentTime / video.duration) * 100);
      }
    };
    const handleLoadedMetadata = () => {
      setDuration(video.duration || 0);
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

    video.addEventListener("timeupdate", handleTimeUpdate);
    video.addEventListener("loadedmetadata", handleLoadedMetadata);
    video.addEventListener("play", handlePlay);
    video.addEventListener("pause", handlePause);
    video.addEventListener("ended", handleEnded);
    video.addEventListener("error", handleError);

    return () => {
      video.removeEventListener("timeupdate", handleTimeUpdate);
      video.removeEventListener("loadedmetadata", handleLoadedMetadata);
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("pause", handlePause);
      video.removeEventListener("ended", handleEnded);
      video.removeEventListener("error", handleError);
    };
  }, [isYT, src, isPlayLimited, usageKey, normalizedMaxPlays]);

  // Listen to YouTube IFrame postMessage state changes (state === 0 => ended)
  useEffect(() => {
    if (!isYT || !isPlayLimited) return;
    const handleMessage = (event: MessageEvent) => {
      const iframeWindow = iframeRef.current?.contentWindow;
      if (!iframeWindow || event.source !== iframeWindow) return;
      if (
        event.origin &&
        !/^https:\/\/(?:www\.|m\.)?(?:youtube\.com|youtube-nocookie\.com)$/i.test(
          event.origin,
        )
      ) {
        return;
      }
      if (typeof event.data !== "string") return;
      try {
        const payload = JSON.parse(event.data) as {
          event?: string;
          info?: { playerState?: number };
        };
        if (
          payload.event === "infoDelivery" &&
          payload.info?.playerState === 0
        ) {
          const nextState = commitMediaPlayCompleted(usageKey, normalizedMaxPlays);
          setUsageState(nextState);
          setYtUnlockedSession(false);
        }
      } catch {
        // ignore unrelated postMessages
      }
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [isYT, isPlayLimited, usageKey, normalizedMaxPlays]);

  const toggleVideoPlay = () => {
    if (isQuotaExhausted) {
      void showAlertModal({
        title: "Batas Pemutaran Habis",
        message: "Anda telah mencapai batas maksimal pemutaran video untuk soal ini.",
        tone: "info",
      });
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    if (isPlaying) {
      video.pause();
      setIsPlaying(false);
    } else {
      if (isPlayLimited && !usageState.active) {
        const started = markMediaSessionStarted(usageKey, normalizedMaxPlays);
        setUsageState(started);
      }
      const playPromise = video.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise
          .then(() => setIsPlaying(true))
          .catch(() => {
            setIsPlaying(false);
            void showAlertModal({
              title: "Video Tidak Dapat Diputar",
              message: "Gagal memuat atau memutar video. Ketuk tombol Putar sekali lagi.",
              tone: "warning",
            });
          });
      } else {
        setIsPlaying(true);
      }
    }
  };

  const handleResetVideo = () => {
    if (isQuotaExhausted) return;
    if (isPlayLimited && usageState.active) {
      const nextState = commitMediaPlayCompleted(usageKey, normalizedMaxPlays);
      setUsageState(nextState);
    }
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.currentTime = 0;
      setCurrentTime(0);
      setProgress(0);
      setIsPlaying(false);
    }
  };

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
  };

  const toggleFullscreen = () => {
    const target = containerRef.current;
    if (!target) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else if (target.requestFullscreen) {
      void target.requestFullscreen().catch(() => {});
    }
  };

  const handleStartYouTubeSession = () => {
    if (isQuotaExhausted) return;
    if (isPlayLimited && !usageState.active) {
      const started = markMediaSessionStarted(usageKey, normalizedMaxPlays);
      setUsageState(started);
    }
    setYtUnlockedSession(true);
    try {
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: "command", func: "playVideo", args: [] }),
        "*",
      );
    } catch {
      // ignore
    }
  };

  if (!src) return null;

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Pemutar Video Stimulus"
      data-math-ignore="true"
      draggable={false}
      onContextMenu={(e) => {
        if (!isTeacher) e.preventDefault();
      }}
      onDragStart={(e) => {
        if (!isTeacher) e.preventDefault();
      }}
      className={`mb-4 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950 max-w-xl ${!isTeacher ? "exam-secure-media select-none" : ""}`}
    >
      {/* Top Status Bar */}
      {(isTeacher || isPlayLimited) && (
        <div className="px-3.5 py-2 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200">
            <Film className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />
            <span>Video Stimulus</span>
          </span>
          {isTeacher && normalizedMaxPlays && (
            <span className="text-[11px] font-semibold text-amber-400 tabular-nums">
              Batas siswa: {normalizedMaxPlays}x putar
            </span>
          )}
          {isPlayLimited && normalizedMaxPlays && (
            <span
              aria-live="polite"
              aria-atomic="true"
              className={`text-[11px] font-bold tabular-nums ${
                isQuotaExhausted
                  ? "text-rose-400"
                  : remainingPlays <= 1
                    ? "text-amber-400"
                    : "text-indigo-300"
              }`}
            >
              {isQuotaExhausted
                ? `Batas putar habis (0/${normalizedMaxPlays})`
                : `Sisa putar: ${remainingPlays}/${normalizedMaxPlays}`}
            </span>
          )}
        </div>
      )}

      {/* Viewport */}
      <div className="relative aspect-video bg-black">
        {isYT ? (
          <>
            <iframe
              ref={iframeRef}
              src={ytEmbedUrl}
              loading="lazy"
              className="w-full h-full"
              title="Video Stimulus Soal"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
            {isPlayLimited && (!ytUnlockedSession || isQuotaExhausted) && (
              <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center p-4 text-center z-10">
                {isQuotaExhausted ? (
                  <>
                    <div
                      aria-hidden="true"
                      className="w-12 h-12 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center mb-2"
                    >
                      <Lock className="w-6 h-6" />
                    </div>
                    <p className="text-sm font-bold text-white">
                      Batas Pemutaran Video Habis
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      Video ini hanya dapat diputar maksimal {normalizedMaxPlays} kali.
                    </p>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleStartYouTubeSession}
                      className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs inline-flex items-center gap-2 shadow-sm transition-colors cursor-pointer"
                    >
                      <Play className="w-4 h-4" aria-hidden="true" />
                      <span>
                        Mulai Putar Video (Sisa {remainingPlays}/{normalizedMaxPlays})
                      </span>
                    </button>
                    <p className="text-[11px] text-slate-400 mt-2">
                      Jeda dapat dilanjutkan; kuota berkurang setelah video selesai.
                    </p>
                  </>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <video
              ref={videoRef}
              src={src}
              playsInline
              preload="metadata"
              controlsList="nodownload noplaybackrate"
              disablePictureInPicture
              disableRemotePlayback
              draggable={false}
              aria-label="Video stimulus soal"
              onClick={toggleVideoPlay}
              onContextMenu={(e) => e.preventDefault()}
              onDragStart={(e) => e.preventDefault()}
              className="w-full h-full object-contain cursor-pointer"
            />
            {isQuotaExhausted && (
              <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center p-4 text-center z-10">
                <div
                  aria-hidden="true"
                  className="w-12 h-12 rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center mb-2"
                >
                  <Lock className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-white">
                  Batas Pemutaran Video Habis
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Video ini hanya dapat diputar maksimal {normalizedMaxPlays} kali.
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Custom Download-Free Controls for Direct Video Files */}
      {!isYT && (
        <div className="px-3.5 py-2.5 bg-slate-900 border-t border-slate-800 flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleVideoPlay}
            disabled={isQuotaExhausted}
            aria-label={
              isQuotaExhausted
                ? "Batas pemutaran video habis"
                : isPlaying
                  ? "Jeda Video"
                  : isPlayLimited && normalizedMaxPlays
                    ? `Putar Video (sisa ${remainingPlays} dari ${normalizedMaxPlays})`
                    : "Putar Video"
            }
            className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
              isQuotaExhausted
                ? "bg-slate-800 text-slate-500 cursor-not-allowed"
                : isPlaying
                  ? "bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
            }`}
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
            onClick={handleResetVideo}
            disabled={isQuotaExhausted}
            aria-label="Ulangi video dari awal"
            title={
              isPlayLimited
                ? "Ulangi dari awal (menghabiskan 1 kuota sesi aktif)"
                : "Ulangi video dari awal"
            }
            className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
              isQuotaExhausted
                ? "bg-slate-800/60 text-slate-600 cursor-not-allowed"
                : "bg-slate-800 text-slate-300 hover:bg-slate-700 cursor-pointer"
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <div className="flex-1 min-w-0">
            <div
              role={!isPlayLimited ? "slider" : undefined}
              tabIndex={!isPlayLimited ? 0 : undefined}
              aria-label={!isPlayLimited ? "Penggeser waktu video" : undefined}
              aria-hidden={isPlayLimited ? true : undefined}
              aria-valuemin={!isPlayLimited ? 0 : undefined}
              aria-valuemax={
                !isPlayLimited ? Math.max(0, Math.round(duration || 0)) : undefined
              }
              aria-valuenow={
                !isPlayLimited ? Math.max(0, Math.round(currentTime || 0)) : undefined
              }
              aria-valuetext={
                !isPlayLimited
                  ? `${formatVideoTime(currentTime)} dari ${formatVideoTime(duration)}`
                  : undefined
              }
              className={`h-2 rounded-full bg-slate-800 overflow-hidden relative ${
                isPlayLimited
                  ? ""
                  : "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              }`}
              onClick={(e) => {
                if (!isPlayLimited && videoRef.current && videoRef.current.duration) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pos = (e.clientX - rect.left) / rect.width;
                  videoRef.current.currentTime = pos * videoRef.current.duration;
                }
              }}
              onKeyDown={(e) => {
                if (isPlayLimited || !videoRef.current || !videoRef.current.duration) {
                  return;
                }
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  videoRef.current.currentTime = Math.min(
                    videoRef.current.duration,
                    videoRef.current.currentTime + 5,
                  );
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  videoRef.current.currentTime = Math.max(
                    0,
                    videoRef.current.currentTime - 5,
                  );
                }
              }}
            >
              <div
                className="h-full bg-indigo-500 transition-all duration-100"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          <span className="text-[11px] font-mono text-slate-300 tabular-nums shrink-0">
            {formatVideoTime(currentTime)} / {formatVideoTime(duration)}
          </span>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? "Aktifkan suara" : "Bisukan suara"}
            aria-pressed={isMuted}
            className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            {isMuted ? (
              <VolumeX className="w-4 h-4 text-rose-400" aria-hidden="true" />
            ) : (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Layar penuh video"
            className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};
