import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { Scene3DSpec } from "../types";
import { hasSmilAnimationInHtml } from "../utils/svgRepair";
import { Scene3DViewer } from "./Scene3DViewer";
import { splitHtmlByScene3dMarker } from "../utils/stimulusMarker";

interface SafeHtmlStimulusProps {
  html: string;
  scene3d?: Scene3DSpec;
  className?: string;
  forPrint?: boolean;
  compact3d?: boolean;
  hideControls?: boolean;
  inline?: boolean;
}

const SMIL_IDLE_AUTO_PAUSE_MS = 25_000;

/**
 * Merender konten HTML soal yang telah disanitasi dengan dukungan:
 * 1. Kontrol Putar/Jeda otomatis bila mengandung animasi SVG SMIL native terverifikasi
 *    (serta menghormati prefers-reduced-motion dan jeda otomatis saat idle/di luar layar).
 * 2. Penampil interaktif 3D Three.js (atau blueprint statis saat cetak PDF) bila scene3d tersedia.
 */
export const SafeHtmlStimulus: React.FC<SafeHtmlStimulusProps> = ({
  html,
  scene3d,
  className = "",
  forPrint = false,
  compact3d = false,
  hideControls = false,
  inline = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const hasSmil = useMemo(
    () => !forPrint && hasSmilAnimationInHtml(html),
    [html, forPrint],
  );
  const [smilPaused, setSmilPaused] = useState<boolean>(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }
    return false;
  });
  const [autoIdlePaused, setAutoIdlePaused] = useState<boolean>(false);
  const [isOffscreen, setIsOffscreen] = useState<boolean>(false);
  const [isTabHidden, setIsTabHidden] = useState<boolean>(() =>
    typeof document !== "undefined" ? document.hidden : false,
  );

  // Jeda otomatis animasi SVG SMIL segera saat keluar dari viewport
  useEffect(() => {
    if (!hasSmil || typeof IntersectionObserver === "undefined") return;
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        setIsOffscreen(!entry.isIntersecting);
      },
      { rootMargin: "0px", threshold: 0.08 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasSmil, html]);

  // Jeda otomatis animasi SVG SMIL saat tab/aplikasi tidak aktif
  useEffect(() => {
    if (!hasSmil || typeof document === "undefined") return;
    const onVisibilityChange = () => {
      setIsTabHidden(document.hidden);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [hasSmil]);

  const effectivePaused = smilPaused || isOffscreen || isTabHidden;

  // Jeda otomatis setelah 25 detik animasi SMIL berjalan agar cache raster SVG 2D tidak membengkak
  useEffect(() => {
    if (!hasSmil || effectivePaused) return;
    const timer = setTimeout(() => {
      setAutoIdlePaused(true);
      setSmilPaused(true);
    }, SMIL_IDLE_AUTO_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [hasSmil, effectivePaused, html]);

  useEffect(() => {
    if (!hasSmil || !containerRef.current) return;
    const svgs = containerRef.current.querySelectorAll("svg");
    svgs.forEach((svg) => {
      try {
        if (effectivePaused) {
          if (typeof svg.pauseAnimations === "function") {
            svg.pauseAnimations();
          }
        } else {
          if (typeof svg.unpauseAnimations === "function") {
            svg.unpauseAnimations();
          }
        }
      } catch {
        // Ignore browsers without SVGSVGElement SMIL control methods
      }
    });
  }, [hasSmil, effectivePaused, html]);

  const sceneSplit = useMemo(
    () => (scene3d ? splitHtmlByScene3dMarker(html) : { parts: [html], hasMarker: false }),
    [html, scene3d],
  );

  if (inline) {
    return (
      <span className="inline-block min-w-0 max-w-full align-baseline">
        {scene3d && sceneSplit.hasMarker ? (
          <>
            <span
              ref={containerRef as React.RefObject<HTMLSpanElement>}
              className={`${className} ${hasSmil ? "stimulus-2d-isolated" : ""}`.trim()}
              dangerouslySetInnerHTML={{ __html: sceneSplit.parts[0] || "" }}
            />
            <span className="block my-2 w-full">
              <Scene3DViewer
                scene={scene3d}
                forPrint={forPrint}
                compact={compact3d}
              />
            </span>
            {sceneSplit.parts.slice(1).map((part, idx) => (
              <span
                key={idx}
                className={`${className} ${hasSmil ? "stimulus-2d-isolated" : ""}`.trim()}
                dangerouslySetInnerHTML={{ __html: part }}
              />
            ))}
          </>
        ) : (
          <>
            <span
              ref={containerRef as React.RefObject<HTMLSpanElement>}
              className={`${className} ${hasSmil ? "stimulus-2d-isolated" : ""}`.trim()}
              dangerouslySetInnerHTML={{ __html: html }}
            />
            {scene3d && (
              <Scene3DViewer
                scene={scene3d}
                forPrint={forPrint}
                compact={compact3d}
              />
            )}
          </>
        )}
      </span>
    );
  }

  return (
    <div className="min-w-0 max-w-full">
      {scene3d && sceneSplit.hasMarker ? (
        <div ref={containerRef} className={hasSmil ? "stimulus-2d-isolated" : ""}>
          <div
            className={className}
            dangerouslySetInnerHTML={{ __html: sceneSplit.parts[0] || "" }}
          />
          <div className="my-3 w-full">
            <Scene3DViewer
              scene={scene3d}
              forPrint={forPrint}
              compact={compact3d}
            />
          </div>
          {sceneSplit.parts.slice(1).map((part, idx) => (
            <div
              key={idx}
              className={className}
              dangerouslySetInnerHTML={{ __html: part }}
            />
          ))}
        </div>
      ) : (
        <div
          ref={containerRef}
          className={`${className} ${hasSmil ? "stimulus-2d-isolated" : ""}`.trim()}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
      {hasSmil && !hideControls && (
        <div className="print:hidden no-lightbox mt-1.5 flex justify-center">
          <button
            type="button"
            onClick={() => {
              setAutoIdlePaused(false);
              setSmilPaused((p) => !p);
            }}
            title={
              smilPaused && autoIdlePaused
                ? "Animasi dijeda otomatis untuk hemat memori — klik untuk memutar ulang"
                : smilPaused
                  ? "Putar animasi diagram"
                  : "Jeda animasi diagram"
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:border-indigo-300 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors shadow-2xs cursor-pointer"
          >
            {smilPaused ? (
              <>
                <Play className="w-3 h-3" />
                <span>Putar Animasi Diagram</span>
              </>
            ) : (
              <>
                <Pause className="w-3 h-3" />
                <span>Jeda Animasi Diagram</span>
              </>
            )}
          </button>
        </div>
      )}
      {scene3d && !sceneSplit.hasMarker && (
        <Scene3DViewer
          scene={scene3d}
          forPrint={forPrint}
          compact={compact3d}
        />
      )}
    </div>
  );
};
