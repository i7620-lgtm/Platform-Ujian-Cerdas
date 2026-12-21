/**
 * Utilitas pemrosesan naskah audio listening multi-vokal (dialog).
 * Mendeteksi pergantian pembicara secara otomatis, menghapus pembacaan label
 * nama pembicara ("Speaker A:", "Andi (Pria):"), inferensi gender suara,
 * serta alokasi vokal/pitch/rate yang berbeda untuk setiap pembicara.
 */

export type SpeakerGender = "male" | "female" | "neutral";

export interface DialogueSpeaker {
  key: string;
  label: string;
  slotIndex: number;
  genderHint: SpeakerGender;
  genderOverride?: SpeakerGender;
  effectiveGender: SpeakerGender;
  defaultPitch: number;
  defaultRateMultiplier: number;
}

export interface DialogueTurn {
  speakerKey: string;
  speakerLabel: string;
  slotIndex: number;
  text: string;
  chunks: string[];
}

export interface DialogueSpeechChunk {
  text: string;
  speakerKey: string;
  speakerLabel: string;
  slotIndex: number;
  isTurnStart: boolean;
  turnIndex: number;
}

export interface ParsedDialogueScript {
  isDialogue: boolean;
  speakers: DialogueSpeaker[];
  turns: DialogueTurn[];
  chunks: DialogueSpeechChunk[];
  detectedLanguage: "id-ID" | "en-US";
}

export interface AssignedSpeakerVoice {
  speakerKey: string;
  voice: SpeechSynthesisVoice | null;
  pitch: number;
  rateMultiplier: number;
  usesDistinctVoiceObject: boolean;
  voiceLabel: string;
}

const NON_SPEAKER_LABELS = new Set([
  "http",
  "https",
  "ftp",
  "www",
  "mailto",
  "tel",
  "note",
  "notes",
  "catatan",
  "contoh",
  "example",
  "tip",
  "tips",
  "judul",
  "title",
  "topik",
  "topic",
  "tema",
  "theme",
  "situasi",
  "setting",
  "lokasi",
  "location",
  "waktu",
  "time",
  "tempat",
  "place",
  "konteks",
  "context",
  "soal",
  "pertanyaan",
  "question",
  "questions",
  "jawaban",
  "answer",
  "petunjuk",
  "hint",
  "instruksi",
  "instruction",
  "instructions",
  "durasi",
  "duration",
  "keterangan",
  "info",
  "informasi",
  "nb",
  "ps",
]);

const FEMALE_TOKENS = new Set([
  "woman",
  "girl",
  "female",
  "lady",
  "ladies",
  "mother",
  "mom",
  "mum",
  "mommy",
  "wife",
  "sister",
  "daughter",
  "aunt",
  "grandma",
  "grandmother",
  "she",
  "ms",
  "mrs",
  "miss",
  "madam",
  "waitress",
  "actress",
  "queen",
  "princess",
  "nurse",
  "bride",
  "wanita",
  "perempuan",
  "cewek",
  "gadis",
  "ibu",
  "bu",
  "bunda",
  "mama",
  "mbak",
  "tante",
  "nenek",
  "nona",
  "nyonya",
  "putri",
  "ni",
  "siti",
  "ani",
  "rina",
  "maya",
  "dewi",
  "ayu",
  "sari",
  "fitri",
  "dina",
  "nina",
  "lisa",
  "anna",
  "sarah",
  "sara",
  "emily",
  "emma",
  "olivia",
  "sophia",
  "mia",
  "jessica",
  "maria",
  "linda",
  "susan",
  "helen",
  "alice",
  "grace",
  "claire",
  "kate",
  "laura",
  "julia",
  "amanda",
  "rachel",
  "hannah",
  "chloe",
  "ella",
  "bella",
  "nadia",
  "intan",
  "lestari",
  "wulan",
  "indah",
  "kartika",
  "citra",
  "tiara",
  "melati",
  "bunga",
  "ratna",
  "yuni",
  "mega",
  "desi",
  "tika",
  "tari",
  "nia",
  "lia",
  "tia",
  "via",
  "zara",
  "farah",
  "aisyah",
  "fatimah",
  "zahra",
  "salma",
  "hanifah",
  "diah",
  "dian",
  "endah",
  "susanti",
  "wati",
  "rahma",
  "siska",
  "fanny",
  "novi",
  "vera",
  "yanti",
  "dinda",
  "bella",
  "salwa",
  "nabila",
  "amira",
  "hana",
  "karen",
  "amy",
  "sally",
  "lily",
  "lucy",
  "maya",
  "diana",
  "rika",
  "rena",
  "mita",
  "gita",
  "vita",
  "shinta",
  "sinta",
  "laras",
  "anggun",
  "sekar",
  "widya",
  "aulia",
  "alya",
  "rara",
  "lala",
  "kirana",
]);

const MALE_TOKENS = new Set([
  "man",
  "boy",
  "male",
  "gentleman",
  "father",
  "dad",
  "daddy",
  "husband",
  "brother",
  "son",
  "uncle",
  "grandpa",
  "grandfather",
  "he",
  "mr",
  "sir",
  "waiter",
  "actor",
  "king",
  "prince",
  "groom",
  "pria",
  "laki",
  "cowok",
  "pemuda",
  "ayah",
  "pak",
  "bapak",
  "papa",
  "mas",
  "bang",
  "abang",
  "om",
  "paman",
  "kakek",
  "tuan",
  "putra",
  "i",
  "budi",
  "andi",
  "joko",
  "agus",
  "dedi",
  "eko",
  "fajar",
  "hadi",
  "hendra",
  "imam",
  "irfan",
  "rizki",
  "rizky",
  "reza",
  "rama",
  "raka",
  "rangga",
  "rafi",
  "dimas",
  "bayu",
  "bagus",
  "arif",
  "anton",
  "alvin",
  "adit",
  "aditya",
  "teguh",
  "tono",
  "wahyu",
  "yusuf",
  "zaki",
  "john",
  "michael",
  "david",
  "james",
  "robert",
  "william",
  "richard",
  "thomas",
  "charles",
  "daniel",
  "matthew",
  "mark",
  "paul",
  "peter",
  "ben",
  "tom",
  "jack",
  "leo",
  "max",
  "lucas",
  "noah",
  "oliver",
  "ethan",
  "liam",
  "ryan",
  "kevin",
  "brian",
  "jason",
  "eric",
  "adam",
  "chris",
  "dan",
  "joe",
  "nick",
  "steve",
  "mike",
  "bob",
  "george",
  "henry",
  "frank",
  "arthur",
  "farhan",
  "faisal",
  "fikri",
  "gilang",
  "ilham",
  "iqbal",
  "naufal",
  "raihan",
  "satria",
  "surya",
  "taufik",
  "yoga",
  "yudi",
  "donny",
  "doni",
  "dika",
  "bima",
  "arya",
  "galih",
  "rendi",
  "rendy",
  "deni",
  "roni",
  "udin",
  "asep",
  "dadang",
  "slamet",
  "bambang",
  "sugeng",
  "eko",
  "heru",
  "rudi",
  "aldi",
  "aldo",
  "alif",
  "zain",
  "hasan",
  "ali",
  "umar",
]);

const FEMALE_HONORIFICS = /^(?:bu|ibu|bunda|ny|nyonya|nona|mbak|tante|nenek|mrs|ms|miss|madam|ma'am|ni)(?:\.|\s|$)/i;
const MALE_HONORIFICS = /^(?:pak|bapak|ayah|mas|bang|abang|om|paman|kakek|tuan|mr|sir)(?:\.|\s|$)/i;

const FEMALE_VOICE_HINTS =
  /\b(female|woman|girl|samantha|victoria|karen|moira|tessa|fiona|veena|allison|ava|susan|zira|aria|jenny|sonia|libby|natasha|gadis|damayanti|siti|amelia|emma|olivia|maya|joanna|salli|kimberly|kendra|ivy|nicole|amy|serena|kate|heather|laura|linda|eva|claire|catherine|michelle|martha|grace|ella|chloe|elsa|anna|nina|dewi|sari|google\s+bahasa\s+indonesia|indo.*female|id-id-gadis|en-us-aria|en-us-jenny|en-us-ava|en-us-emma|en-gb-sonia|en-gb-libby)\b/i;

const MALE_VOICE_HINTS =
  /\b(male|man|boy|daniel|alex|fred|oliver|arthur|david|mark|guy|christopher|eric|ryan|liam|william|ardi|andika|rizky|budi|tom|aaron|james|john|robert|paul|matthew|joey|justin|brian|russell|gordon|lee|rishi|nathan|evan|reed|rocko|eddy|grandpa|albert|ralph|bruce|junior|id-id-ardi|en-us-guy|en-us-andrew|en-us-brian|en-us-christopher|en-us-eric|en-gb-ryan|en-gb-thomas)\b/i;

const VOICE_TAG_REGEX =
  /\s*[([]\s*(pria|laki(?:-laki)?|cowok|male|m|wanita|perempuan|cewek|female|f|netral|neutral)\s*[)\]]\s*$/i;

const parseGenderTag = (rawTag: string): SpeakerGender | undefined => {
  const norm = rawTag.trim().toLowerCase();
  if (/^(pria|laki(?:-laki)?|cowok|male|m)$/.test(norm)) return "male";
  if (/^(wanita|perempuan|cewek|female|f)$/.test(norm)) return "female";
  if (/^(netral|neutral)$/.test(norm)) return "neutral";
  return undefined;
};

export const inferSpeakerGender = (label: string): SpeakerGender => {
  const cleaned = label
    .replace(VOICE_TAG_REGEX, "")
    .replace(/[()[\]{}*_]/g, " ")
    .replace(/\./g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "neutral";

  if (FEMALE_HONORIFICS.test(cleaned)) return "female";
  if (MALE_HONORIFICS.test(cleaned)) return "male";

  const tokens = cleaned.toLowerCase().split(/\s+/);
  for (const tok of tokens) {
    if (FEMALE_TOKENS.has(tok) && tok !== "i") return "female";
    if (MALE_TOKENS.has(tok) && tok !== "i") return "male";
  }

  // Cek "I Made" / "I Putu" / "I Wayan" (gelar depan Bali laki-laki)
  if (/^i\s+[a-z]{3,}/i.test(cleaned)) return "male";

  return "neutral";
};

export const splitSpeechChunks = (text: string, maxLen = 175): string[] => {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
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

export const detectScriptLanguage = (script: string): "id-ID" | "en-US" => {
  const englishKeywords =
    /\b(the|is|are|you|what|where|how|listen|conversation|speaker|excuse|hello|please|thank|good|morning|would|could|should|have|has|been|there|their|this|that)\b/i;
  const indonesianKeywords =
    /\b(yang|dan|di|ke|dari|untuk|dengan|ini|itu|adalah|apa|siapa|bagaimana|dimana|di mana|kamu|aku|saya|kita|kami|mereka|halo|terima kasih|selamat|pagi|siang|sore|malam|tidak|bisa|mau|pergi|buku)\b/i;
  const enMatches = (script.match(new RegExp(englishKeywords.source, "gi")) || []).length;
  const idMatches = (script.match(new RegExp(indonesianKeywords.source, "gi")) || []).length;
  if (idMatches > enMatches && idMatches >= 2) return "id-ID";
  if (enMatches >= 1 && enMatches >= idMatches) return "en-US";
  return "id-ID";
};

const extractSpeakerLine = (
  rawLine: string,
): { label: string; genderOverride?: SpeakerGender; text: string } | null => {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  // Abaikan URL / jam / bullet kosong
  if (/^https?:\/\//i.test(trimmed)) return null;

  // Format: optional bullet/bracket/bold -> Speaker Label (optional tag) -> colon -> spoken text
  const match = trimmed.match(
    /^(?:[-*•]\s*)?(?:\*{1,2})?(?:\[)?([A-Za-z][A-Za-z0-9 .'\-()[\]]{0,36}?)(?:\])?(?:\*{1,2})?\s*:\s*(?:\*{1,2})?\s*([\s\S]*)$/,
  );
  if (!match) return null;

  let rawLabel = (match[1] || "").trim().replace(/^\*+|\*+$/g, "").trim();
  const text = (match[2] || "").trim().replace(/^\*+|\*+$/g, "").trim();
  if (!rawLabel || !text) return null;

  // Tolak jika label terlalu banyak kata (> 4 kata) atau berisi karakter aneh
  const labelWithoutTag = rawLabel.replace(VOICE_TAG_REGEX, "").trim();
  if (!labelWithoutTag || labelWithoutTag.length > 28) return null;
  if (labelWithoutTag.split(/\s+/).length > 4) return null;
  if (NON_SPEAKER_LABELS.has(labelWithoutTag.toLowerCase())) return null;
  if (/^\d+$/.test(labelWithoutTag)) return null;

  let genderOverride: SpeakerGender | undefined;
  const tagMatch = rawLabel.match(VOICE_TAG_REGEX);
  if (tagMatch && tagMatch[1]) {
    genderOverride = parseGenderTag(tagMatch[1]);
    rawLabel = labelWithoutTag;
  }

  return {
    label: rawLabel.replace(/\s+/g, " ").trim(),
    genderOverride,
    text,
  };
};

/**
 * Jika dialog ditulis dalam 1 baris tanpa enter, mis:
 * "Man: Hello! Woman: Hi there! Man: How are you?"
 * pisahkan sebelum setiap label pembicara setelah tanda akhir kalimat.
 */
const expandInlineDialogueLines = (script: string): string => {
  const normalized = script.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  const expanded: string[] = [];

  for (const line of lines) {
    // Deteksi pola `<akhir kalimat> <Label>:` di tengah baris
    const split = line.replace(
      /([.!?])\s+((?:Speaker\s+[A-Z0-9]+|Pembicara\s+[A-Z0-9]+|Man|Woman|Boy|Girl|Male|Female|Narrator|Narator|Pria|Wanita|Guru|Siswa|Murid|Dokter|Pasien|Petugas|Pelanggan|Customer|Waiter|Waitress|Interviewer|Host|Guest|Mr\.?\s+[A-Z][a-z]+|Mrs\.?\s+[A-Z][a-z]+|Ms\.?\s+[A-Z][a-z]+|Pak\s+[A-Z][a-z]+|Bu\s+[A-Z][a-z]+|Ibu\s+[A-Z][a-z]+|Ayah\s+[A-Z][a-z]+|[A-Z][a-z]{1,14})(?:\s*[([]\s*(?:pria|laki(?:-laki)?|cowok|male|m|wanita|perempuan|cewek|female|f|netral|neutral)\s*[)\]])?\s*:)/g,
      "$1\n$2",
    );
    expanded.push(split);
  }

  return expanded.join("\n");
};

const getDefaultVocalProfile = (
  gender: SpeakerGender,
  occurrenceIndexForGender: number,
): { pitch: number; rateMultiplier: number } => {
  if (gender === "male") {
    return occurrenceIndexForGender % 2 === 0
      ? { pitch: 0.80, rateMultiplier: 0.96 }
      : { pitch: 0.68, rateMultiplier: 0.92 };
  }
  if (gender === "female") {
    return occurrenceIndexForGender % 2 === 0
      ? { pitch: 1.18, rateMultiplier: 1.02 }
      : { pitch: 1.30, rateMultiplier: 1.05 };
  }
  return occurrenceIndexForGender % 2 === 0
    ? { pitch: 0.96, rateMultiplier: 0.98 }
    : { pitch: 1.10, rateMultiplier: 1.01 };
};

export const parseDialogueScript = (rawScript: string): ParsedDialogueScript => {
  const cleanScript = (rawScript || "").trim();
  const detectedLanguage = detectScriptLanguage(cleanScript);
  if (!cleanScript) {
    return {
      isDialogue: false,
      speakers: [],
      turns: [],
      chunks: [],
      detectedLanguage,
    };
  }

  const expanded = expandInlineDialogueLines(cleanScript);
  const lines = expanded.split("\n");

  const rawTurns: Array<{
    speakerKey: string;
    speakerLabel: string;
    genderOverride?: SpeakerGender;
    text: string;
  }> = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const extracted = extractSpeakerLine(trimmed);
    if (extracted) {
      rawTurns.push({
        speakerKey: extracted.label.toLowerCase(),
        speakerLabel: extracted.label,
        genderOverride: extracted.genderOverride,
        text: extracted.text,
      });
    } else if (rawTurns.length > 0) {
      // Baris lanjutan milik pembicara yang sedang aktif
      rawTurns[rawTurns.length - 1].text += ` ${trimmed}`;
    } else {
      rawTurns.push({
        speakerKey: "__narrator__",
        speakerLabel: "Narator",
        text: trimmed,
      });
    }
  }

  const speakerOrder: string[] = [];
  const speakerMeta = new Map<
    string,
    { label: string; genderHint: SpeakerGender; genderOverride?: SpeakerGender }
  >();

  for (const turn of rawTurns) {
    if (!speakerMeta.has(turn.speakerKey)) {
      speakerOrder.push(turn.speakerKey);
      speakerMeta.set(turn.speakerKey, {
        label: turn.speakerLabel,
        genderHint:
          turn.speakerKey === "__narrator__"
            ? "neutral"
            : inferSpeakerGender(turn.speakerLabel),
        genderOverride: turn.genderOverride,
      });
    } else if (turn.genderOverride) {
      const existing = speakerMeta.get(turn.speakerKey)!;
      if (!existing.genderOverride) {
        existing.genderOverride = turn.genderOverride;
      }
    }
  }

  const namedSpeakers = speakerOrder.filter((k) => k !== "__narrator__");
  const isDialogue = namedSpeakers.length >= 2;

  if (!isDialogue) {
    // Monolog: tetap hapus prefix jika hanya ada 1 label pembicara (mis. "Narrator: ...")
    const singleText =
      namedSpeakers.length === 1
        ? rawTurns.map((t) => t.text).join(" ").trim()
        : cleanScript;
    const chunks = splitSpeechChunks(singleText);
    const singleSpeaker: DialogueSpeaker = {
      key: "__narrator__",
      label: namedSpeakers.length === 1 ? speakerMeta.get(namedSpeakers[0])!.label : "Narator",
      slotIndex: 0,
      genderHint: namedSpeakers.length === 1 ? speakerMeta.get(namedSpeakers[0])!.genderHint : "neutral",
      genderOverride: namedSpeakers.length === 1 ? speakerMeta.get(namedSpeakers[0])!.genderOverride : undefined,
      effectiveGender:
        (namedSpeakers.length === 1
          ? speakerMeta.get(namedSpeakers[0])!.genderOverride ||
            speakerMeta.get(namedSpeakers[0])!.genderHint
          : "neutral"),
      defaultPitch: 1.0,
      defaultRateMultiplier: 1.0,
    };
    return {
      isDialogue: false,
      speakers: [singleSpeaker],
      turns: [
        {
          speakerKey: singleSpeaker.key,
          speakerLabel: singleSpeaker.label,
          slotIndex: 0,
          text: singleText,
          chunks,
        },
      ],
      chunks: chunks.map((text, idx) => ({
        text,
        speakerKey: singleSpeaker.key,
        speakerLabel: singleSpeaker.label,
        slotIndex: 0,
        isTurnStart: idx === 0,
        turnIndex: 0,
      })),
      detectedLanguage,
    };
  }

  // Tetapkan gender efektif: jika semua/sebagian netral, selang-seling pria & wanita agar 2 vokal pasti kontras!
  const genderCounts: Record<SpeakerGender, number> = {
    male: 0,
    female: 0,
    neutral: 0,
  };
  let nextAutoGender: SpeakerGender = "male";

  const speakers: DialogueSpeaker[] = speakerOrder.map((key, slotIndex) => {
    const meta = speakerMeta.get(key)!;
    let effectiveGender: SpeakerGender;
    if (meta.genderOverride) {
      effectiveGender = meta.genderOverride;
    } else if (meta.genderHint !== "neutral") {
      effectiveGender = meta.genderHint;
    } else if (key === "__narrator__") {
      effectiveGender = "neutral";
    } else {
      // Pilih gender yang paling sedikit digunakan agar pembicara netral (Speaker A/B) terdengar kontras
      if (genderCounts.male < genderCounts.female) {
        effectiveGender = "male";
      } else if (genderCounts.female < genderCounts.male) {
        effectiveGender = "female";
      } else {
        effectiveGender = nextAutoGender;
        nextAutoGender = nextAutoGender === "male" ? "female" : "male";
      }
    }

    const occ = genderCounts[effectiveGender];
    genderCounts[effectiveGender] += 1;
    const profile = getDefaultVocalProfile(effectiveGender, occ);

    return {
      key,
      label: meta.label,
      slotIndex,
      genderHint: meta.genderHint,
      genderOverride: meta.genderOverride,
      effectiveGender,
      defaultPitch: profile.pitch,
      defaultRateMultiplier: profile.rateMultiplier,
    };
  });

  const speakerByKey = new Map(speakers.map((s) => [s.key, s]));
  const turns: DialogueTurn[] = [];
  const allChunks: DialogueSpeechChunk[] = [];

  rawTurns.forEach((rawTurn, turnIndex) => {
    const speaker = speakerByKey.get(rawTurn.speakerKey)!;
    const turnChunks = splitSpeechChunks(rawTurn.text);
    if (turnChunks.length === 0) return;

    turns.push({
      speakerKey: speaker.key,
      speakerLabel: speaker.label,
      slotIndex: speaker.slotIndex,
      text: rawTurn.text,
      chunks: turnChunks,
    });

    turnChunks.forEach((chunkText, cIdx) => {
      allChunks.push({
        text: chunkText,
        speakerKey: speaker.key,
        speakerLabel: speaker.label,
        slotIndex: speaker.slotIndex,
        isTurnStart: cIdx === 0,
        turnIndex,
      });
    });
  });

  return {
    isDialogue: true,
    speakers,
    turns,
    chunks: allChunks,
    detectedLanguage,
  };
};

const classifyVoiceGender = (voice: SpeechSynthesisVoice): SpeakerGender => {
  const name = `${voice.name || ""} ${voice.voiceURI || ""}`;
  if (FEMALE_VOICE_HINTS.test(name)) return "female";
  if (MALE_VOICE_HINTS.test(name)) return "male";
  return "neutral";
};

const voiceIdentity = (voice: SpeechSynthesisVoice): string =>
  `${voice.voiceURI || ""}|${voice.name || ""}|${voice.lang || ""}`;

/**
 * Mengalokasikan objek SpeechSynthesisVoice yang berbeda untuk setiap pembicara
 * apabila tersedia di perangkat, serta menyesuaikan pitch/kecepatan secara
 * terukur agar tetap kontras walau perangkat hanya memiliki 1 suara bahasa tsb.
 */
export const assignVoicesToSpeakers = (
  speakers: DialogueSpeaker[],
  availableVoices: SpeechSynthesisVoice[],
  targetLang: "id-ID" | "en-US",
): Map<string, AssignedSpeakerVoice> => {
  const result = new Map<string, AssignedSpeakerVoice>();
  const prefix = targetLang.slice(0, 2).toLowerCase();

  const exactMatches = availableVoices.filter(
    (v) => v.lang.toLowerCase() === targetLang.toLowerCase(),
  );
  const prefixMatches = availableVoices.filter(
    (v) =>
      v.lang.toLowerCase() !== targetLang.toLowerCase() &&
      v.lang.toLowerCase().startsWith(prefix),
  );
  const candidates = [...exactMatches, ...prefixMatches];

  const maleVoices = candidates.filter((v) => classifyVoiceGender(v) === "male");
  const femaleVoices = candidates.filter((v) => classifyVoiceGender(v) === "female");
  const neutralVoices = candidates.filter((v) => classifyVoiceGender(v) === "neutral");

  const usedVoiceIds = new Set<string>();
  const assignedVoiceUsageCount = new Map<string, number>();

  const pickVoice = (desired: SpeakerGender): SpeechSynthesisVoice | null => {
    if (candidates.length === 0) return null;

    const preferredPool =
      desired === "male"
        ? [...maleVoices, ...neutralVoices, ...femaleVoices]
        : desired === "female"
          ? [...femaleVoices, ...neutralVoices, ...maleVoices]
          : [...neutralVoices, ...femaleVoices, ...maleVoices];

    // 1. Utamakan suara yang sesuai gender & belum dipakai pembicara lain
    const unusedPreferred = preferredPool.find(
      (v) => !usedVoiceIds.has(voiceIdentity(v)),
    );
    if (unusedPreferred) return unusedPreferred;

    // 2. Fallback: pakai ulang suara dari preferred pool (pitch/rate tetap dibedakan)
    return preferredPool[0] || candidates[0] || null;
  };

  for (const speaker of speakers) {
    const chosenVoice = pickVoice(speaker.effectiveGender);
    const id = chosenVoice ? voiceIdentity(chosenVoice) : "__default__";
    const priorUses = assignedVoiceUsageCount.get(id) || 0;
    const isSharedWithAnother = priorUses > 0;
    assignedVoiceUsageCount.set(id, priorUses + 1);
    if (chosenVoice) usedVoiceIds.add(id);

    const chosenGender = chosenVoice ? classifyVoiceGender(chosenVoice) : "neutral";
    const voiceMatchesDesired =
      chosenVoice !== null &&
      chosenGender !== "neutral" &&
      chosenGender === speaker.effectiveGender;

    // Jika dua pembicara memakai voice object berbeda yang sudah sesuai gender,
    // cukup gunakan nudge pitch halus agar terdengar natural.
    // Jika berbagi voice object yang sama (mis. Android hanya punya 1 suara id-ID),
    // gunakan separasi pitch yang jelas supaya 2 tokoh mudah dibedakan.
    let pitch = speaker.defaultPitch;
    let rateMultiplier = speaker.defaultRateMultiplier;

    if (!isSharedWithAnother && voiceMatchesDesired) {
      pitch = speaker.effectiveGender === "male" ? 0.96 : 1.04;
      rateMultiplier = 1.0;
    } else if (!isSharedWithAnother && chosenVoice && speakers.length >= 2) {
      // Berbeda voice object tapi gender belum terkonfirmasi dari nama suara
      pitch =
        speaker.effectiveGender === "male"
          ? 0.88
          : speaker.effectiveGender === "female"
            ? 1.12
            : 1.0;
      rateMultiplier = speaker.defaultRateMultiplier;
    }

    const genderLabel =
      speaker.effectiveGender === "male"
        ? "Pria"
        : speaker.effectiveGender === "female"
          ? "Wanita"
          : "Netral";

    result.set(speaker.key, {
      speakerKey: speaker.key,
      voice: chosenVoice,
      pitch: Math.max(0.65, Math.min(1.4, pitch)),
      rateMultiplier,
      usesDistinctVoiceObject: !isSharedWithAnother && chosenVoice !== null,
      voiceLabel: chosenVoice
        ? `${genderLabel} · ${chosenVoice.name.replace(/Microsoft |Google |Apple /gi, "").trim()}`
        : `Vokal ${genderLabel}`,
    });
  }

  return result;
};

/**
 * Mengubah atau menghapus tag gender manual `(Pria)` / `(Wanita)` pada semua
 * kemunculan label pembicara tertentu di dalam naskah listening.
 */
export const applySpeakerGenderTagToScript = (
  script: string,
  targetSpeakerLabel: string,
  newGender: SpeakerGender | "auto",
): string => {
  if (!script || !targetSpeakerLabel) return script;
  const escapedTarget = targetSpeakerLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tagText =
    newGender === "male"
      ? " (Pria)"
      : newGender === "female"
        ? " (Wanita)"
        : newGender === "neutral"
          ? " (Netral)"
          : "";

  const expanded = expandInlineDialogueLines(script);
  const lineRegex = new RegExp(
    `^(\\s*(?:[-*•]\\s*)?(?:\\*{1,2})?(?:\\[)?)(${escapedTarget})(?:\\s*[\\(\\[]\\s*(?:pria|laki(?:-laki)?|cowok|male|m|wanita|perempuan|cewek|female|f|netral|neutral)\\s*[\\)\\]])?((?:\\])?(?:\\*{1,2})?\\s*:)`,
    "i",
  );

  return expanded
    .split("\n")
    .map((line) => line.replace(lineRegex, `$1$2${tagText}$3`))
    .join("\n");
};
