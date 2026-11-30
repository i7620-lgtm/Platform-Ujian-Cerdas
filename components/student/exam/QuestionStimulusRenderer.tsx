import React from "react";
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
    hasAudio &&
    (/\[AUDIO_STIMULUS\]/i.test(optimized) || /data-audio="true"/i.test(optimized));

  if (hasInlineAudioMarker) {
    optimized = optimized.replace(
      /(?:<p[^>]*>)?\s*(?:\[AUDIO_STIMULUS\]|<span[^>]*data-audio="true"[^>]*><\/span>)\s*(?:<\/p>)?/gi,
      '<span data-audio-marker="true"></span>',
    );
  }

  if (!chartData && !hasInlineAudioMarker) {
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

  if (!chartNode && !hasInlineAudioMarker) {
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
                <AudioPlayer
                  src={audioUrl}
                  script={listeningScript}
                  isTeacher={false}
                  maxPlays={maxMediaPlays}
                  usageKey={audioUsageKey}
                />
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
