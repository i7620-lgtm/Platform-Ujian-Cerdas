import { describe, it, expect } from "vitest";
import {
  hasStimulusMarker,
  replaceFirstStimulusMarker,
  splitHtmlByScene3dMarker,
  stripStimulusMarkers,
} from "../utils/stimulusMarker";
import {
  parseDialogueScript,
  inferSpeakerGender,
  assignVoicesToSpeakers,
  applySpeakerGenderTagToScript,
  detectScriptLanguage,
} from "../utils/dialogueSpeech";

const makeVoice = (
  name: string,
  lang: string,
  voiceURI = name,
): SpeechSynthesisVoice =>
  ({
    name,
    lang,
    voiceURI,
    default: false,
    localService: true,
  }) as SpeechSynthesisVoice;

describe("stimulusMarker", () => {
  it("detects and splits [STIMULUS] paragraph marker accurately", () => {
    const html =
      "<p>Made ingin menulis teks deskripsi.</p><p>[STIMULUS]</p><p>Kalimat manakah yang benar?</p>";
    expect(hasStimulusMarker(html)).toBe(true);

    const split = splitHtmlByScene3dMarker(html);
    expect(split.hasMarker).toBe(true);
    expect(split.parts).toHaveLength(2);
    expect(split.parts[0]).toBe("<p>Made ingin menulis teks deskripsi.</p>");
    expect(split.parts[1]).toBe("<p>Kalimat manakah yang benar?</p>");
  });

  it("handles duplicate [STIMULUS] markers without duplicating the 3D scene", () => {
    const html = "<p>Intro</p><p>[STIMULUS]</p><p>Tengah</p><p>[STIMULUS]</p><p>Tanya?</p>";
    const split = splitHtmlByScene3dMarker(html);
    expect(split.hasMarker).toBe(true);
    expect(split.parts).toHaveLength(2);
    expect(split.parts[1]).toBe("<p>Tengah</p><p>Tanya?</p>");
  });

  it("splits on data-scene3d placeholder emitted in editors/renderers", () => {
    const html =
      '<p>Amati model!</p><div class="scene3d-placeholder-wrapper" data-scene3d="true"><div class="scene3d-placeholder-text">3D</div></div><p>Gagasan pokok?</p>';
    const split = splitHtmlByScene3dMarker(html);
    expect(split.hasMarker).toBe(true);
    expect(split.parts[0]).toBe("<p>Amati model!</p>");
    expect(split.parts[1]).toBe("<p>Gagasan pokok?</p>");
  });

  it("replaces first marker and preserves surrounding text when inline", () => {
    const html = "<p>Teks awal</p><p> [STIMULUS] </p><p>Teks akhir</p>";
    const res = replaceFirstStimulusMarker(html, '<span data-scene3d="true"></span>');
    expect(res.replaced).toBe(true);
    expect(res.html).toBe('<p>Teks awal</p><span data-scene3d="true"></span><p>Teks akhir</p>');
  });

  it("strips [STIMULUS] and [ai_svg: ...] cleanly on delete", () => {
    const html = "<p>Teks awal</p><p>[STIMULUS]</p><p>[ai_svg: diagram sel]</p><p>Teks akhir</p>";
    expect(stripStimulusMarkers(html)).toBe("<p>Teks awal</p><p>Teks akhir</p>");
  });
});

describe("dialogueSpeech", () => {
  it("parses a 2-speaker Indonesian conversation and strips speaker labels from spoken text", () => {
    const script = [
      "Andi: Halo Siti, kamu mau pergi ke mana pagi ini?",
      "Siti: Hai Andi! Aku mau ke perpustakaan untuk meminjam buku.",
      "Andi: Boleh aku ikut?",
    ].join("\n");

    const parsed = parseDialogueScript(script);
    expect(parsed.isDialogue).toBe(true);
    expect(parsed.detectedLanguage).toBe("id-ID");
    expect(parsed.speakers).toHaveLength(2);
    expect(parsed.speakers[0].label).toBe("Andi");
    expect(parsed.speakers[0].effectiveGender).toBe("male");
    expect(parsed.speakers[1].label).toBe("Siti");
    expect(parsed.speakers[1].effectiveGender).toBe("female");

    expect(parsed.turns[0].text).toBe("Halo Siti, kamu mau pergi ke mana pagi ini?");
    expect(parsed.turns[1].text).toBe("Hai Andi! Aku mau ke perpustakaan untuk meminjam buku.");
    expect(parsed.chunks[0].text).toBe("Halo Siti, kamu mau pergi ke mana pagi ini?");
    expect(parsed.chunks[1].text).toBe("Hai Andi!");
    expect(parsed.chunks[1].isTurnStart).toBe(true);
    expect(parsed.chunks[2].text).toBe("Aku mau ke perpustakaan untuk meminjam buku.");
    expect(parsed.chunks[2].isTurnStart).toBe(false);
    expect(parsed.chunks[3].speakerKey).toBe("andi");
  });

  it("splits single-line inline dialog into distinct speakers", () => {
    const script = "Man: Excuse me, where is the bank? Woman: Go straight and turn left.";
    const parsed = parseDialogueScript(script);
    expect(parsed.isDialogue).toBe(true);
    expect(parsed.detectedLanguage).toBe("en-US");
    expect(parsed.speakers.map((s) => s.label)).toEqual(["Man", "Woman"]);
    expect(parsed.chunks.map((c) => c.text)).toEqual([
      "Excuse me, where is the bank?",
      "Go straight and turn left.",
    ]);
  });

  it("alternates neutral speakers (Speaker A / Speaker B) so they get contrasting vocals", () => {
    const script = "Speaker A: Good morning!\nSpeaker B: Good morning, how can I help you?";
    const parsed = parseDialogueScript(script);
    expect(parsed.isDialogue).toBe(true);
    expect(parsed.speakers[0].effectiveGender).not.toBe(parsed.speakers[1].effectiveGender);
    expect(parsed.speakers[0].defaultPitch).not.toBe(parsed.speakers[1].defaultPitch);
  });

  it("assigns distinct SpeechSynthesisVoice objects when multiple voices are available", () => {
    const script = "Andi: Selamat pagi.\nSiti: Selamat pagi juga.";
    const parsed = parseDialogueScript(script);
    const voices = [
      makeVoice("Microsoft Gadis Online (Natural) - Indonesian", "id-ID"),
      makeVoice("Microsoft Ardi Online (Natural) - Indonesian", "id-ID"),
    ];
    const assigned = assignVoicesToSpeakers(parsed.speakers, voices, "id-ID");
    const andiVoice = assigned.get("andi")!;
    const sitiVoice = assigned.get("siti")!;
    expect(andiVoice.voice?.name).toContain("Ardi");
    expect(sitiVoice.voice?.name).toContain("Gadis");
    expect(andiVoice.usesDistinctVoiceObject).toBe(true);
    expect(sitiVoice.usesDistinctVoiceObject).toBe(true);
  });

  it("separates pitch and rate when device only has 1 Indonesian voice", () => {
    const script = "Andi: Halo.\nSiti: Hai.";
    const parsed = parseDialogueScript(script);
    const voices = [makeVoice("Google Bahasa Indonesia", "id-ID")];
    const assigned = assignVoicesToSpeakers(parsed.speakers, voices, "id-ID");
    const andiVoice = assigned.get("andi")!;
    const sitiVoice = assigned.get("siti")!;
    expect(andiVoice.pitch).toBeLessThan(sitiVoice.pitch);
    expect(Math.abs(sitiVoice.pitch - andiVoice.pitch)).toBeGreaterThanOrEqual(0.25);
  });

  it("supports honorifics and manual gender tag override", () => {
    expect(inferSpeakerGender("Bu Made")).toBe("female");
    expect(inferSpeakerGender("Pak Putu")).toBe("male");
    expect(inferSpeakerGender("Ni Luh")).toBe("female");
    expect(inferSpeakerGender("I Wayan")).toBe("male");

    const script = "Putu: Halo!\nMade: Hai!";
    const updated = applySpeakerGenderTagToScript(script, "Putu", "female");
    expect(updated).toContain("Putu (Wanita): Halo!");
    const parsed = parseDialogueScript(updated);
    expect(parsed.speakers[0].genderOverride).toBe("female");
    expect(parsed.speakers[0].effectiveGender).toBe("female");
    expect(parsed.chunks[0].text).toBe("Halo!");
  });

  it("does not misclassify monologue metadata labels or URLs as multi-speaker", () => {
    const mono = "Catatan: Dengarkan pengumuman berikut dengan baik. Kunjungi https://sekolah.id untuk info.";
    const parsed = parseDialogueScript(mono);
    expect(parsed.isDialogue).toBe(false);
    expect(detectScriptLanguage(mono)).toBe("id-ID");
  });
});
