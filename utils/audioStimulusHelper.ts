import { getSafeAudioUrl } from './mediaWhitelist';

export function hasInlineAudioStimulusMarker(html?: unknown): boolean {
  if (typeof html !== 'string' || !html) return false;
  return (
    /\[AUDIO_STIMULUS\]/i.test(html) ||
    /data-audio(?:-marker)?=["']?true["']?/i.test(html) ||
    /<audio\b/i.test(html)
  );
}

export function extractAudioUrlFromQuestion(q: Record<string, any> | null | undefined): string | undefined {
  if (!q || typeof q !== 'object') return undefined;
  const candidate =
    q.audioUrl ||
    q.audio_url ||
    q.audioLink ||
    q.audio ||
    undefined;

  const safeDirect = getSafeAudioUrl(candidate);
  if (safeDirect) return safeDirect;

  if (typeof q.questionText === 'string' && /<audio\b/i.test(q.questionText)) {
    const match =
      q.questionText.match(/<audio[^>]*\bsrc=["']([^"']+)["']/i) ||
      q.questionText.match(/<source[^>]*\bsrc=["']([^"']+)["']/i);
    if (match && match[1]) {
      return getSafeAudioUrl(match[1]);
    }
  }

  return undefined;
}

export function extractListeningScriptFromQuestion(q: Record<string, any> | null | undefined): string | undefined {
  if (!q || typeof q !== 'object') return undefined;
  const raw =
    q.listeningScript ||
    q.listening_script ||
    q.naskahAudio ||
    q.naskah_audio ||
    q.audioScript ||
    q.audio_script ||
    q.dialogueScript ||
    q.script ||
    q.transcript;

  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Detects stale Turso or IndexedDB exam bundles created before listeningScript was preserved.
 * If any question contains an inline audio marker (`[AUDIO_STIMULUS]` or `data-audio="true"`)
 * yet lacks both `audioUrl` and `listeningScript`, the client should re-fetch from origin `/test?fresh=1`.
 */
export function hasMissingAudioStimulusData(questions: unknown): boolean {
  if (!Array.isArray(questions) || questions.length === 0) return false;
  return questions.some((q) => {
    if (!q || typeof q !== 'object') return false;
    const item = q as Record<string, any>;
    if (!hasInlineAudioStimulusMarker(item.questionText)) return false;
    const audioUrl = extractAudioUrlFromQuestion(item);
    const listeningScript = extractListeningScriptFromQuestion(item);
    return !audioUrl && !listeningScript;
  });
}
