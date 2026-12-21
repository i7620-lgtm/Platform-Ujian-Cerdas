import React from "react";
import { Volume2 } from "lucide-react";
import type { ChartData, Scene3DSpec } from "../../../types";
import { AudioPlayer } from "../../AudioPlayer";
import { ChartRenderer } from "../../ChartRenderer";
import { SafeHtmlStimulus } from "../../SafeHtmlStimulus";
import { Scene3DViewer } from "../../Scene3DViewer";
import { hasInlineAudioStimulusMarker } from "../../../utils/audioStimulusHelper";
import { getSafeAudioUrl } from "../../../utils/mediaWhitelist";
import {
  replaceFirstStimulusMarker,
  stripStimulusMarkers,
} from "../../../utils/stimulusMarker";

export const renderQuestionTextWithChart = (
  html: string,
  chartData: ChartData | undefined,
  audioUrl: string | undefined,
  listeningScript: string | undefined,
  optimizeHtml: (h: string) => string,
  maxMediaPlays?: number,
  audioUsageKey?: string,
  scene3d?: Scene3DSpec,
) => {
  let preparedHtml = html;
  let hadScene3dMarkerBeforeOptimize = false;
  if (scene3d) {
    const replaced = replaceFirstStimulusMarker(
      preparedHtml,
      '<span data-scene3d="true"></span>',
    );
    if (replaced.replaced) {
      preparedHtml = replaced.html;
      hadScene3dMarkerBeforeOptimize = true;
    }
  }

  let optimized = optimizeHtml(preparedHtml);
  if (!scene3d) {
    optimized = stripStimulusMarkers(optimized);
  }
  const hasChartMarker = /\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]/i.test(optimized);
  if (hasChartMarker) {
    optimized = optimized.replace(
      /(?:<p>)?\s*\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]\s*(?:<\/p>)?/gi,
      '<span data-chart="true"></span>',
    );
  }

  let effectiveAudioUrl = getSafeAudioUrl(audioUrl);
  const cleanScript =
    typeof listeningScript === "string" && listeningScript.trim().length > 0
      ? listeningScript.trim()
      : undefined;
  const hasInlineAudioMarker = hasInlineAudioStimulusMarker(optimized);

  if (hasInlineAudioMarker) {
    optimized = optimized.replace(
      /(?:<p[^>]*>)?\s*\\?\[AUDIO_STIMULUS\\?\]\s*(?:<\/p>)?/gi,
      '<span data-audio-marker="true"></span>',
    );
  }

  if (
    !chartData &&
    !hasChartMarker &&
    !hasInlineAudioMarker &&
    !effectiveAudioUrl &&
    !cleanScript &&
    !hadScene3dMarkerBeforeOptimize
  ) {
    return (
      <SafeHtmlStimulus
        html={optimized}
        scene3d={scene3d}
        className="question-content min-w-0"
      />
    );
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(optimized, "text/html");

  const chartNodes = Array.from(doc.querySelectorAll('[data-chart="true"]'));
  const scene3dNodes = scene3d
    ? Array.from(doc.querySelectorAll('[data-scene3d="true"]'))
    : [];
  const allAudioMatches = Array.from(
    doc.querySelectorAll('[data-audio-marker="true"], [data-audio="true"], audio'),
  );
  const audioNodes = allAudioMatches.filter(
    (node) => !allAudioMatches.some((other) => other !== node && other.contains(node)),
  );

  if (!effectiveAudioUrl && audioNodes.length > 0) {
    for (const node of audioNodes) {
      const audioEl = node.tagName === "AUDIO" ? node : node.querySelector("audio");
      if (audioEl) {
        const candidate =
          audioEl.getAttribute("src") ||
          audioEl.querySelector("source")?.getAttribute("src") ||
          undefined;
        const safeSrc = getSafeAudioUrl(candidate);
        if (safeSrc) {
          effectiveAudioUrl = safeSrc;
          break;
        }
      }
    }
  }

  const hasAudio = Boolean(effectiveAudioUrl || cleanScript);

  if (chartNodes.length === 0 && audioNodes.length === 0 && scene3dNodes.length === 0) {
    return (
      <>
        <SafeHtmlStimulus
          html={optimized}
          className="question-content min-w-0"
        />
        {chartData && (
          <div className="my-6 w-full max-w-3xl mx-auto">
            <ChartRenderer data={chartData} />
          </div>
        )}
        {scene3d && <Scene3DViewer scene={scene3d} />}
      </>
    );
  }

  audioNodes.forEach((audioNode) => {
    audioNode.insertAdjacentText("beforebegin", "___AUDIO_MARKER___");
    audioNode.remove();
  });

  chartNodes.forEach((chartNode) => {
    chartNode.insertAdjacentText("beforebegin", "___CHART_MARKER___");
    chartNode.remove();
  });

  scene3dNodes.forEach((sceneNode, idx) => {
    if (idx === 0) {
      sceneNode.insertAdjacentText("beforebegin", "___SCENE3D_MARKER___");
    }
    sceneNode.remove();
  });

  const newHtml = doc.body.innerHTML;
  const audioParts = newHtml.split("___AUDIO_MARKER___");

  return (
    <>
      {audioParts.map((audioPart, aIdx) => {
        const chartParts = audioPart.split("___CHART_MARKER___");
        return (
          <React.Fragment key={aIdx}>
            {chartParts.map((cPart, cIdx) => {
              const sceneParts = cPart.split("___SCENE3D_MARKER___");
              return (
                <React.Fragment key={cIdx}>
                  {sceneParts.map((sPart, sIdx) => (
                    <React.Fragment key={sIdx}>
                      <SafeHtmlStimulus
                        html={sPart}
                        className="question-content min-w-0"
                      />
                      {sIdx < sceneParts.length - 1 && scene3d && (
                        <div className="my-4 w-full">
                          <Scene3DViewer scene={scene3d} />
                        </div>
                      )}
                    </React.Fragment>
                  ))}
                  {cIdx < chartParts.length - 1 && chartData && (
                    <div className="my-6 w-full max-w-3xl mx-auto">
                      <ChartRenderer data={chartData} />
                    </div>
                  )}
                </React.Fragment>
              );
            })}
            {aIdx < audioParts.length - 1 && (
              <div className="my-4">
                {hasAudio ? (
                  <AudioPlayer
                    src={effectiveAudioUrl}
                    script={cleanScript}
                    isTeacher={false}
                    maxPlays={maxMediaPlays}
                    usageKey={audioUsageKey}
                  />
                ) : (
                  <div className="bg-slate-50 dark:bg-slate-900/90 border border-indigo-100 dark:border-indigo-950/60 rounded-2xl p-3.5 shadow-sm w-full max-w-xl flex items-center gap-3">
                    <div
                      aria-hidden="true"
                      className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-900/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0"
                    >
                      <Volume2 className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        Stimulus Audio Menyimak
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Dengarkan materi audio atau naskah percakapan yang dibacakan oleh guru/pengawas ruang ujian.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </React.Fragment>
        );
      })}
      {chartNodes.length === 0 && chartData && (
        <div className="my-6 w-full max-w-3xl mx-auto">
          <ChartRenderer data={chartData} />
        </div>
      )}
      {scene3dNodes.length === 0 && scene3d && <Scene3DViewer scene={scene3d} />}
    </>
  );
};
