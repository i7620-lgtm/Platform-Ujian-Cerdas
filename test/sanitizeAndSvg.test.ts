import React from "react";
import { describe, expect, it } from "vitest";
import { sanitizeHtml } from "../components/teacher/examUtils";
import { renderMathInHtml } from "../utils/mathRenderer";
import {
  freezeSmilInHtml,
  hasSmilAnimationInHtml,
  repairAndSanitizeAiSvgInHtml,
  sanitizeSvgElementInDom,
} from "../utils/svgRepair";
import { renderToStaticMarkup } from "react-dom/server";
import { renderQuestionTextWithChart } from "../components/student/exam/QuestionStimulusRenderer";
import {
  getSafeAudioUrl,
  isBlockedSvgDataUrl,
  isExternalRehostableImageUrl,
  isWhitelistedAudioUrl,
  isWhitelistedImageUrl,
  isWhitelistedVideoUrl,
} from "../utils/mediaWhitelist";
import { sanitizeQuestionForTurso } from "../shared/tursoCryptoCore";
import { insertSvgIntoQuestionText } from "../components/teacher/views/externalAiParser";
import { AudioPlayer } from "../components/AudioPlayer";
import {
  extractAudioUrlFromQuestion,
  extractListeningScriptFromQuestion,
  hasInlineAudioStimulusMarker,
  hasMissingAudioStimulusData,
} from "../utils/audioStimulusHelper";

describe("HTML, SMIL 2D SVG & Media Whitelist Security", () => {
  it("strips dangerous XSS payloads while keeping safe formatting", () => {
    const dirty =
      '<p>Soal <b>Penting</b></p><script>alert(1)</script><img src="https://res.cloudinary.com/demo/image/upload/sample.jpg" onerror="alert(2)" />';
    const clean = sanitizeHtml(dirty);

    expect(clean).toContain("Soal");
    expect(clean).toContain("<b>Penting</b>");
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("onerror");
    expect(clean).toContain("https://res.cloudinary.com/demo/image/upload/sample.jpg");
  });

  it("enforces fail-closed media whitelist for images, audio, and video", () => {
    expect(isBlockedSvgDataUrl("data:image/svg+xml;utf8,<svg></svg>")).toBe(true);
    expect(isWhitelistedImageUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isWhitelistedImageUrl("data:image/png;base64,iVBORw0KGgo=")).toBe(true);
    expect(isWhitelistedImageUrl("https://res.cloudinary.com/demo/image/upload/a.png")).toBe(true);
    expect(isWhitelistedImageUrl("https://evil.example.com/tracker.png")).toBe(false);
    expect(isWhitelistedImageUrl("https://user:pass@res.cloudinary.com/demo/image/upload/a.png")).toBe(false);

    expect(isWhitelistedAudioUrl("https://res.cloudinary.com/demo/video/upload/audio.mp3")).toBe(true);
    expect(isWhitelistedAudioUrl("https://evil.example.com/a.mp3")).toBe(false);
    expect(isWhitelistedAudioUrl("https://user:pass@res.cloudinary.com/demo/video/upload/audio.mp3")).toBe(false);

    expect(isWhitelistedVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(true);
    expect(isWhitelistedVideoUrl("https://evil.example.com/v.mp4")).toBe(false);
    expect(isWhitelistedVideoUrl("https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe(false);

    expect(isExternalRehostableImageUrl("https://upload.wikimedia.org/pic.png")).toBe(true);
    expect(isExternalRehostableImageUrl("http://127.0.0.1/secret.png")).toBe(false);
    expect(isExternalRehostableImageUrl("http://169.254.169.254/latest/meta-data")).toBe(false);
  });

  it("preserves safe SMIL animations on screen and strips heavy filters + unsafe hrefs", () => {
    const smilHtml = `
      <div>
        <svg viewBox="0 0 200 100">
          <defs>
            <filter id="heavyShadow"><feDropShadow dx="2" dy="2" stdDeviation="6" /></filter>
            <path id="orbitTrack" d="M 20 50 L 180 50" />
          </defs>
          <circle cx="20" cy="50" r="10" filter="url(#heavyShadow)" onclick="alert(1)">
            <animate attributeName="cx" from="20" to="180" dur="3s" repeatCount="indefinite" onbegin="alert(2)" />
          </circle>
          <circle r="5">
            <animateMotion dur="3s" repeatCount="indefinite">
              <mpath href="#orbitTrack" />
            </animateMotion>
          </circle>
          <use href="https://evil.example.com/payload.svg#x" />
        </svg>
      </div>
    `;

    const screenClean = sanitizeHtml(smilHtml);
    expect(hasSmilAnimationInHtml(screenClean)).toBe(true);
    expect(screenClean).toContain("<animate");
    expect(screenClean).toContain("<mpath");
    expect(screenClean).toContain('href="#orbitTrack"');
    expect(screenClean).not.toContain("feDropShadow");
    expect(screenClean).not.toContain("heavyShadow");
    expect(screenClean).not.toContain("onclick");
    expect(screenClean).not.toContain("onbegin");
    expect(screenClean).not.toContain("evil.example.com");

    const printClean = sanitizeHtml(smilHtml, { forPrint: true });
    expect(hasSmilAnimationInHtml(printClean)).toBe(false);
    expect(printClean).toContain("<svg");
    expect(printClean).not.toContain("<animate");
    expect(printClean).not.toContain("<animateMotion");
    expect(printClean).not.toContain("<mpath");
  });

  it("repairs unclosed AI SVGs, pads clipped viewBox, and caps heavy Gaussian blur", () => {
    const raw = `<p>Perhatikan gambar:<svg viewBox="0 0 100 100"><defs><filter id="b"><feGaussianBlur stdDeviation="12"/></filter></defs><circle cx="95" cy="95" r="20" /><text x="110" y="50">Titik P</text></p>`;
    const repaired = repairAndSanitizeAiSvgInHtml(raw);

    expect(repaired).toContain("</svg>");
    expect(repaired).toContain("ai-svg-visual");
    expect(repaired).toContain('stdDeviation="2.5"');

    const doc = new DOMParser().parseFromString(repaired, "text/html");
    const svg = doc.querySelector("svg")!;
    const vb = (svg.getAttribute("viewBox") || "").split(/\s+/).map(Number);
    expect(vb.length).toBe(4);
    // Circle at 95 + 20 = 115 plus padding -> expanded past 100
    expect(vb[2]).toBeGreaterThan(100);
    expect(vb[3]).toBeGreaterThan(100);

    // Direct DOM helper check for print mode freezing
    expect(freezeSmilInHtml('<svg><animate attributeName="x" dur="2s"/></svg>')).not.toContain("<animate");
    const svgEl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svgEl.innerHTML = '<rect width="10" height="10"><animate attributeName="x" dur="1s"/></rect>';
    sanitizeSvgElementInDom(svgEl, { forPrint: true });
    expect(svgEl.querySelector("animate")).toBeNull();
  });

  describe("insertSvgIntoQuestionText (Pedagogical Stimulus Positioning)", () => {
    const sampleSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect width="400" height="200" fill="#fff"/></svg>`;

    it("inserts SVG between introductory lead-in and question sentence with double newline", () => {
      const text =
        "Perhatikan pengumuman berikut dengan saksama!\n\nBerdasarkan pengumuman tersebut, siapa yang harus dihubungi untuk mendaftar?";
      const result = insertSvgIntoQuestionText(text, sampleSvg);

      const introIndex = result.indexOf("Perhatikan pengumuman berikut dengan saksama!");
      const svgIndex = result.indexOf("<svg");
      const questionIndex = result.indexOf("Berdasarkan pengumuman tersebut");

      expect(introIndex).toBeGreaterThanOrEqual(0);
      expect(svgIndex).toBeGreaterThan(introIndex);
      expect(questionIndex).toBeGreaterThan(svgIndex);
    });

    it("replaces explicit [STIMULUS] placeholder with the SVG block", () => {
      const text =
        "Amatilah bagan berikut!\n\n[STIMULUS]\n\nBerdasarkan bagan di atas, proses X menunjukkan...";
      const result = insertSvgIntoQuestionText(text, sampleSvg);

      expect(result).not.toContain("[STIMULUS]");
      expect(result).toContain("<svg");
      expect(result.indexOf("Amatilah bagan")).toBeLessThan(result.indexOf("<svg"));
      expect(result.indexOf("<svg")).toBeLessThan(result.indexOf("Berdasarkan bagan"));
    });

    it("inserts SVG between HTML paragraph tags when lead-in is detected", () => {
      const text =
        "<p>Cermatilah poster di bawah ini!</p><p>Apakah pesan moral dari poster tersebut?</p>";
      const result = insertSvgIntoQuestionText(text, sampleSvg);

      const introIndex = result.indexOf("Cermatilah poster di bawah ini!");
      const svgIndex = result.indexOf("<svg");
      const questionIndex = result.indexOf("Apakah pesan moral");

      expect(svgIndex).toBeGreaterThan(introIndex);
      expect(questionIndex).toBeGreaterThan(svgIndex);
    });

    it("splits single-line lead-in ending with ! or : into lead-in -> SVG -> question", () => {
      const text =
        "Perhatikan pengumuman berikut! Berdasarkan pengumuman tersebut, apa syarat pendaftaran?";
      const result = insertSvgIntoQuestionText(text, sampleSvg);

      expect(result.indexOf("Perhatikan pengumuman berikut!")).toBeLessThan(result.indexOf("<svg"));
      expect(result.indexOf("<svg")).toBeLessThan(result.indexOf("Berdasarkan pengumuman tersebut"));
    });

    it("splits single-line lead-in ending with period followed by Capital letter", () => {
      const text =
        "Perhatikan pengumuman berikut ini. Berdasarkan pengumuman tersebut, apa syarat pendaftaran?";
      const result = insertSvgIntoQuestionText(text, sampleSvg);

      expect(result.indexOf("Perhatikan pengumuman berikut ini.")).toBeLessThan(result.indexOf("<svg"));
      expect(result.indexOf("<svg")).toBeLessThan(result.indexOf("Berdasarkan pengumuman tersebut"));
    });

    it("appends SVG at the end as fallback when there is no lead-in sentence", () => {
      const text = "Berapakah hasil dari $2 + 2$?";
      const result = insertSvgIntoQuestionText(text, sampleSvg);

      expect(result.indexOf("Berapakah hasil")).toBeLessThan(result.indexOf("<svg"));
    });
  });

  describe("Listening Audio & Stimulus Script Validation", () => {
    it("converts Google Drive view URL to direct streaming audio URL", () => {
      const driveUrl = "https://drive.google.com/file/d/1a2B3c4D5e6F7g/view?usp=sharing";
      const safe = getSafeAudioUrl(driveUrl);
      expect(safe).toBe("https://drive.google.com/uc?export=download&id=1a2B3c4D5e6F7g");
    });

    it("converts Dropbox share URL to direct raw audio stream URL", () => {
      const dropboxUrl = "https://www.dropbox.com/s/xyz123/conversation.mp3?dl=0";
      const safe = getSafeAudioUrl(dropboxUrl);
      expect(safe).toBe("https://www.dropbox.com/s/xyz123/conversation.mp3?raw=1");
    });

    it("permits safe audio data URLs including m4a iOS voice recordings", () => {
      const m4aData = "data:audio/m4a;base64,AAAAHGZ0eXBtcDQyAAAAAWlzb20=";
      expect(isWhitelistedAudioUrl(m4aData)).toBe(true);
      expect(getSafeAudioUrl(m4aData)).toBe(m4aData);
    });

    it("preserves listeningScript when sanitizing questions for Turso/student delivery", () => {
      const fullQuestion = {
        id: "q-listening-1",
        questionText: "Dengarkan percakapan berikut!\n\n[AUDIO_STIMULUS]\n\nWhat time does Mina wake up?",
        questionType: "MULTIPLE_CHOICE",
        options: ["At 5", "At 6"],
        correctAnswer: "At 5",
        solutionSteps: "Mina mentions waking at 5.",
        explanation: "Clear from audio.",
        listeningScript: "Man: What time do you wake up? Woman: At five o'clock.",
      };

      const sanitized = sanitizeQuestionForTurso(fullQuestion);

      expect(sanitized.listeningScript).toBe("Man: What time do you wake up? Woman: At five o'clock.");
      expect(sanitized.correctAnswer).toBeUndefined();
      expect(sanitized.solutionSteps).toBeUndefined();
      expect(sanitized.explanation).toBeUndefined();
    });

    it("renders AudioPlayer at [AUDIO_STIMULUS] with full interactive buttons and never auto-plays", () => {
      const qText = "Dengarkan percakapan berikut dengan saksama!\n\n[AUDIO_STIMULUS]\n\nWhat time does Mina get up on Saturday?";
      const script = "Man: What time do you usually get up on Saturday, Mina? Woman: At half past five.";

      const renderedNode = renderQuestionTextWithChart(
        qText,
        undefined,
        undefined,
        script,
        (h) => h,
      );

      const htmlOutput = renderToStaticMarkup(renderedNode as React.ReactElement);

      expect(htmlOutput).not.toContain("[AUDIO_STIMULUS]");
      expect(htmlOutput).toContain("Audio Listening Soal");
      expect(htmlOutput).toContain("Putar");
      expect(htmlOutput).toContain("Ulangi");
      expect(htmlOutput).toContain("1x");
      expect(htmlOutput).toContain("Siap · Tekan Putar untuk memulai");
      expect(htmlOutput).not.toMatch(/\bautoplay\b/i);
      expect(htmlOutput).toContain("Dengarkan percakapan berikut dengan saksama!");
      expect(htmlOutput).toContain("What time does Mina get up on Saturday?");
    });

    it("replaces Wysiwyg div[data-audio=true] placeholder cleanly with AudioPlayer", () => {
      const qText =
        '<p>Listen carefully!</p><div class="audio-placeholder-wrapper" data-audio="true"><div class="audio-placeholder-text">🔊 Stimulus Audio Listening (Klik \'Kelola Audio\' di toolbar untuk mengkonfigurasi)</div></div><p>Question 1</p>';
      const script = "Speaker A: Good morning. Speaker B: Good morning.";

      const renderedNode = renderQuestionTextWithChart(
        qText,
        undefined,
        undefined,
        script,
        (h) => h,
      );
      const htmlOutput = renderToStaticMarkup(renderedNode as React.ReactElement);

      expect(htmlOutput).not.toContain("Kelola Audio");
      expect(htmlOutput).not.toContain("audio-placeholder-wrapper");
      expect(htmlOutput).toContain("Audio Listening Soal");
      expect(htmlOutput).toContain("Putar");
      expect(htmlOutput).toContain("Ulangi");
      expect(htmlOutput).toContain("Listen carefully!");
      expect(htmlOutput).toContain("Question 1");
    });

    it("extracts safe inline <audio src> into AudioPlayer without autoplay", () => {
      const qText =
        '<p>Dengarkan rekaman berikut:</p><audio src="https://res.cloudinary.com/demo/video/upload/test.mp3" controls autoplay></audio>';

      const renderedNode = renderQuestionTextWithChart(
        qText,
        undefined,
        undefined,
        undefined,
        (h) => h,
      );
      const htmlOutput = renderToStaticMarkup(renderedNode as React.ReactElement);

      expect(htmlOutput).toContain("https://res.cloudinary.com/demo/video/upload/test.mp3");
      expect(htmlOutput).toContain("Putar");
      expect(htmlOutput).toContain("Ulangi");
      expect(htmlOutput).toContain("1x");
      expect(htmlOutput).not.toMatch(/\bautoplay\b/i);
    });

    it("detects stale bundles missing listeningScript/audioUrl for recovery from origin", () => {
      expect(
        hasMissingAudioStimulusData([
          {
            id: "q1",
            questionText: "Dengarkan percakapan!\n\n[AUDIO_STIMULUS]\n\nPertanyaan?",
          },
        ]),
      ).toBe(true);

      expect(
        hasMissingAudioStimulusData([
          {
            id: "q1",
            questionText: "Dengarkan percakapan!\n\n[AUDIO_STIMULUS]\n\nPertanyaan?",
            listeningScript: "Man: Hello! Woman: Hi!",
          },
        ]),
      ).toBe(false);

      expect(
        hasMissingAudioStimulusData([
          {
            id: "q2",
            questionText: '<audio src="https://res.cloudinary.com/demo/video/upload/test.mp3"></audio>',
          },
        ]),
      ).toBe(false);

      expect(hasInlineAudioStimulusMarker('<div data-audio="true">placeholder</div>')).toBe(true);
      expect(
        extractAudioUrlFromQuestion({
          questionText: '<audio src="https://res.cloudinary.com/demo/video/upload/sample.mp3"></audio>',
        }),
      ).toBe("https://res.cloudinary.com/demo/video/upload/sample.mp3");
      expect(
        extractListeningScriptFromQuestion({
          audio_script: "  Speaker: Test listening script  ",
        }),
      ).toBe("Speaker: Test listening script");
    });

    it("renders AudioPlayer controls (Play, Reset, Speed) directly without autoplay", () => {
      const htmlOutput = renderToStaticMarkup(
        React.createElement(AudioPlayer, {
          src: "https://res.cloudinary.com/demo/video/upload/test.mp3",
          script: "Speaker: Hello students.",
          isTeacher: false,
        }),
      );

      expect(htmlOutput).toContain("Putar");
      expect(htmlOutput).toContain("Ulangi");
      expect(htmlOutput).toContain("1x");
      expect(htmlOutput).not.toMatch(/\bautoplay\b/i);
    });

    it("renders friendly listening prompt and never leaks raw [AUDIO_STIMULUS] when audio/script is absent", () => {
      const qText = "Dengarkan pengumuman berikut dengan saksama!\n\n[AUDIO_STIMULUS]\n\nWhat will the Grade 6 students do tomorrow?";

      const renderedNode = renderQuestionTextWithChart(
        qText,
        undefined,
        undefined,
        undefined,
        (h) => h,
      );

      const htmlOutput = renderToStaticMarkup(renderedNode as React.ReactElement);

      expect(htmlOutput).not.toContain("[AUDIO_STIMULUS]");
      expect(htmlOutput).toContain("Stimulus Audio Menyimak");
      expect(htmlOutput).toContain("Dengarkan pengumuman berikut dengan saksama!");
      expect(htmlOutput).toContain("What will the Grade 6 students do tomorrow?");
    });
  });

  describe("renderMathInHtml mXSS & Inequality Escaping", () => {
    it("preserves plain inequality text (< and >) alongside inline math without creating broken HTML tags", () => {
      const input = "<p>Jika a&lt;b dan b&gt;c, maka $x+1=2$</p>";
      const sanitized = sanitizeHtml(input);
      const rendered = renderMathInHtml(sanitized);

      expect(rendered).toContain("a&lt;b dan b&gt;c");
      expect(rendered).not.toMatch(/<b[\s>]/i);
      expect(rendered).toContain("math-visual");
    });

    it("never resurrects escaped HTML tags or scripts when rendering math in sanitized text", () => {
      const imgPayload = "<p>&lt;img src=x onerror=alert(1)&gt; dan $x=1$</p>";
      const renderedImg = renderMathInHtml(sanitizeHtml(imgPayload));
      expect(renderedImg).not.toMatch(/<img[\s>]/i);
      expect(renderedImg).toContain("&lt;img src=x onerror=alert(1)&gt;");
      expect(renderedImg).toContain("math-visual");

      const scriptPayload = "<p>&lt;script&gt;alert(1)&lt;/script&gt; dan $x=1$</p>";
      const renderedScript = renderMathInHtml(sanitizeHtml(scriptPayload));
      expect(renderedScript).not.toMatch(/<script[\s>]/i);
      expect(renderedScript).toContain("&lt;script&gt;");

      const mathInequality = "<p>Hitung untuk $a < b$ dan $b > c$</p>";
      const renderedMath = renderMathInHtml(sanitizeHtml(mathInequality));
      expect(renderedMath).toContain("math-visual");
      expect(renderedMath).not.toMatch(/<b[\s>]/i);
      expect(renderedMath).not.toMatch(/<img[\s>]/i);

      const xssInsideMath = "<p>$<img src=x onerror=alert(1)>$</p>";
      const renderedMathXss = renderMathInHtml(sanitizeHtml(xssInsideMath));
      expect(renderedMathXss).not.toMatch(/<img[\s>]/i);
    });
  });
});
