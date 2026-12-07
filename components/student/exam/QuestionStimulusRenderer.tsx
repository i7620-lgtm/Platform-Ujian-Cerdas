import React from "react";
import { Volume2 } from "lucide-react";
import type { ChartData, Scene3DSpec } from "../../../types";
import { AudioPlayer } from "../../AudioPlayer";
import { ChartRenderer } from "../../ChartRenderer";
import { SafeHtmlStimulus } from "../../SafeHtmlStimulus";
import { Scene3DViewer } from "../../Scene3DViewer";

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
  let optimized = optimizeHtml(html);
  if (/\\?\[\s*(?:ai_svg|STIMULUS)/i.test(optimized)) {
    optimized = optimized.replace(
      /(?:<p[^>]*>)?\s*\\?\[\s*(?:ai_svg|STIMULUS)(?::\s*[^\]]*)?\s*\\?\]\s*(?:<\/p>)?/gi,
      "",
    );
  }
  if (/\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]/i.test(optimized)) {
    optimized = optimized.replace(
      /(?:<p>)?\s*\\?\[(CHART|DIAGRAM|GRAFIK).*?\\?\]\s*(?:<\/p>)?/gi,
      '<span data-chart="true"></span>',
    );
  }

  const hasAudio = Boolean(audioUrl || listeningScript);
  const hasInlineAudioMarker =
    /\[AUDIO_STIMULUS\]/i.test(optimized) || /data-audio="true"/i.test(optimized);

  if (hasInlineAudioMarker) {
    optimized = optimized.replace(
      /(?:<p[^>]*>)?\s*(?:\\?\[AUDIO_STIMULUS\\?\]|<span[^>]*data-audio="true"[^>]*><\/span>)\s*(?:<\/p>)?/gi,
      '<span data-audio-marker="true"></span>',
    );
  }

  // Fallback purge for any stray audio stimulus markers so raw bracket text never displays
  optimized = optimized.replace(
    /(?:<p[^>]*>)?\s*\\?\[AUDIO_STIMULUS\\?\]\s*(?:<\/p>)?/gi,
    hasAudio ? '<span data-audio-marker="true"></span>' : "",
  );

  if (!chartData && !hasInlineAudioMarker && !hasAudio) {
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

  const chartNode = doc.querySelector('[data-chart="true"]');
  const audioNode = doc.querySelector('[data-audio-marker="true"]');

  if (!chartNode && !audioNode) {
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

  if (audioNode) {
    audioNode.insertAdjacentText("beforebegin", "___AUDIO_MARKER___");
    audioNode.remove();
  }

  if (chartNode) {
    chartNode.insertAdjacentText("beforebegin", "___CHART_MARKER___");
    chartNode.remove();
  }

  const newHtml = doc.body.innerHTML;
  const audioParts = newHtml.split("___AUDIO_MARKER___");

  return (
    <>
      {audioParts.map((audioPart, aIdx) => {
        const chartParts = audioPart.split("___CHART_MARKER___");
        return (
          <React.Fragment key={aIdx}>
            {chartParts.map((cPart, cIdx) => (
              <React.Fragment key={cIdx}>
                <SafeHtmlStimulus
                  html={cPart}
                  className="question-content min-w-0"
                />
                {cIdx < chartParts.length - 1 && (
                  <div className="my-6 w-full max-w-3xl mx-auto">
                    <ChartRenderer data={chartData} />
                  </div>
                )}
              </React.Fragment>
            ))}
            {aIdx < audioParts.length - 1 && (
              <div className="my-4">
                {hasAudio ? (
                  <AudioPlayer
                    src={audioUrl}
                    script={listeningScript}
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
      {!chartNode && chartData && (
        <div className="my-6 w-full max-w-3xl mx-auto">
          <ChartRenderer data={chartData} />
        </div>
      )}
      {scene3d && <Scene3DViewer scene={scene3d} />}
    </>
  );
};
