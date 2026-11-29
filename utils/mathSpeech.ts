const SPEECH_CACHE = new Map<string, string>();
const MAX_CACHE_ENTRIES = 1000;

const GREEK_MAP: Record<string, string> = {
  alpha: "alfa",
  beta: "beta",
  gamma: "gama",
  delta: "delta",
  epsilon: "epsilon",
  varepsilon: "epsilon",
  zeta: "zeta",
  eta: "eta",
  theta: "teta",
  vartheta: "teta",
  iota: "iota",
  kappa: "kapa",
  lambda: "lambda",
  mu: "mu",
  nu: "nu",
  xi: "ksi",
  pi: "pi",
  varpi: "pi",
  rho: "ro",
  varrho: "ro",
  sigma: "sigma",
  varsigma: "sigma",
  tau: "tau",
  upsilon: "upsilon",
  phi: "fi",
  varphi: "fi",
  chi: "khi",
  psi: "psi",
  omega: "omega",
  Gamma: "Gama",
  Delta: "Delta",
  Theta: "Teta",
  Lambda: "Lambda",
  Xi: "Ksi",
  Pi: "Pi",
  Sigma: "Sigma",
  Phi: "Fi",
  Psi: "Psi",
  Omega: "Omega",
};

const FUNCTION_MAP: Record<string, string> = {
  sin: "sinus",
  cos: "kosinus",
  tan: "tangen",
  csc: "kosekan",
  sec: "sekan",
  cot: "kotangen",
  arcsin: "arkus sinus",
  arccos: "arkus kosinus",
  arctan: "arkus tangen",
  sinh: "sinus hiperbolik",
  cosh: "kosinus hiperbolik",
  tanh: "tangen hiperbolik",
  log: "logaritma",
  ln: "logaritma natural",
  lim: "limit",
  max: "maksimum",
  min: "minimum",
  det: "determinan",
  gcd: "FPB",
  exp: "eksponen",
  mod: "modulo",
};

const SYMBOL_MAP: Record<string, string> = {
  times: "kali",
  cdot: "kali",
  ast: "bintang",
  div: "dibagi",
  pm: "plus minus",
  mp: "minus plus",
  neq: "tidak sama dengan",
  ne: "tidak sama dengan",
  approx: "kira-kira sama dengan",
  equiv: "ekuivalen dengan",
  sim: "sebangun dengan",
  cong: "kongruen dengan",
  le: "kurang dari atau sama dengan",
  leq: "kurang dari atau sama dengan",
  ge: "lebih dari atau sama dengan",
  geq: "lebih dari atau sama dengan",
  ll: "jauh lebih kecil dari",
  gg: "jauh lebih besar dari",
  to: "menuju",
  rightarrow: "menuju",
  leftarrow: "dari",
  leftrightarrow: "bolak-balik",
  Rightarrow: "maka",
  implies: "maka",
  Leftarrow: "akibat dari",
  Leftrightarrow: "jika dan hanya jika",
  iff: "jika dan hanya jika",
  in: "elemen dari",
  notin: "bukan elemen dari",
  ni: "memuat",
  subset: "himpunan bagian dari",
  subseteq: "himpunan bagian atau sama dengan",
  supset: "memuat himpunan",
  supseteq: "memuat atau sama dengan",
  cup: "gabungan",
  cap: "irisan",
  setminus: "selisih himpunan",
  emptyset: "himpunan kosong",
  varnothing: "himpunan kosong",
  infty: "tak hingga",
  forall: "untuk semua",
  exists: "terdapat",
  nexists: "tidak terdapat",
  neg: "negasi",
  land: "dan",
  lor: "atau",
  angle: "sudut",
  measuredangle: "besar sudut",
  triangle: "segitiga",
  perp: "tegak lurus",
  parallel: "sejajar",
  degree: "derajat",
  circ: "derajat",
  ldots: "dan seterusnya",
  cdots: "dan seterusnya",
  vdots: "dan seterusnya",
  ddots: "dan seterusnya",
  dots: "dan seterusnya",
  partial: "turunan parsial",
  nabla: "nabla",
  propto: "sebanding dengan",
  prime: "aksen",
  therefore: "oleh karena itu",
  because: "karena",
  quad: " ",
  qquad: " ",
  ",": " ",
  ";": " ",
  ":": " ",
  "!": "",
  "%": "persen",
  "&": " ",
};

const UNIT_EXP_NAMES: Record<string, { sq: string; cu: string; full: string }> = {
  cm: { sq: "sentimeter persegi", cu: "sentimeter kubik", full: "sentimeter" },
  mm: { sq: "milimeter persegi", cu: "milimeter kubik", full: "milimeter" },
  dm: { sq: "desimeter persegi", cu: "desimeter kubik", full: "desimeter" },
  m: { sq: "meter persegi", cu: "meter kubik", full: "meter" },
  km: { sq: "kilometer persegi", cu: "kilometer kubik", full: "kilometer" },
};

const stripOuterDelimiters = (raw: string): string => {
  let clean = raw.trim();
  if (clean.startsWith("$$") && clean.endsWith("$$") && clean.length >= 4) {
    clean = clean.slice(2, -2).trim();
  } else if (clean.startsWith("$") && clean.endsWith("$") && clean.length >= 2) {
    clean = clean.slice(1, -1).trim();
  } else if (clean.startsWith("\\[") && clean.endsWith("\\]") && clean.length >= 4) {
    clean = clean.slice(2, -2).trim();
  } else if (clean.startsWith("\\(") && clean.endsWith("\\)") && clean.length >= 4) {
    clean = clean.slice(2, -2).trim();
  }
  return clean;
};

const findMatchingBrace = (src: string, openIdx: number): number => {
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    if (src[i] === "\\" && i + 1 < src.length) {
      i++;
      continue;
    }
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return src.length - 1;
};

const findMatchingBracket = (src: string, openIdx: number): number => {
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    if (src[i] === "\\" && i + 1 < src.length) {
      i++;
      continue;
    }
    if (src[i] === "[") depth++;
    else if (src[i] === "]") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return src.length - 1;
};

const skipWhitespace = (src: string, idx: number): number => {
  let i = idx;
  while (i < src.length && /\s/.test(src[i])) i++;
  return i;
};

interface ReadArgResult {
  content: string;
  nextIdx: number;
}

const readArgument = (src: string, startIdx: number): ReadArgResult => {
  const i = skipWhitespace(src, startIdx);
  if (i >= src.length) return { content: "", nextIdx: i };

  if (src[i] === "{") {
    const endIdx = findMatchingBrace(src, i);
    return {
      content: src.slice(i + 1, endIdx),
      nextIdx: endIdx + 1,
    };
  }

  if (src[i] === "\\") {
    let j = i + 1;
    if (j < src.length && /[a-zA-Z]/.test(src[j])) {
      while (j < src.length && /[a-zA-Z]/.test(src[j])) j++;
      return { content: src.slice(i, j), nextIdx: j };
    }
    return { content: src.slice(i, Math.min(src.length, i + 2)), nextIdx: Math.min(src.length, i + 2) };
  }

  return { content: src[i], nextIdx: i + 1 };
};

const speakEnvironment = (envName: string, body: string): string => {
  const normalizedEnv = envName.replace(/\*$/, "");
  const rows = body
    .split(/\\\\/)
    .map((r) => r.trim())
    .filter(Boolean);

  if (
    normalizedEnv === "pmatrix" ||
    normalizedEnv === "bmatrix" ||
    normalizedEnv === "vmatrix" ||
    normalizedEnv === "Vmatrix" ||
    normalizedEnv === "matrix"
  ) {
    const spokenRows = rows.map((row, rIdx) => {
      const cols = row
        .split("&")
        .map((c) => translateLatexSegment(c))
        .filter(Boolean);
      return `baris ${rIdx + 1}: ${cols.join(", ")}`;
    });
    return `${normalizedEnv === "vmatrix" ? "determinan matriks" : "matriks"} ${spokenRows.join("; ")}`;
  }

  if (normalizedEnv === "cases") {
    const spokenRows = rows.map((row) => {
      const parts = row
        .split("&")
        .map((p) => translateLatexSegment(p))
        .filter(Boolean);
      return parts.join(", untuk ");
    });
    return spokenRows.join("; atau ");
  }

  const spokenLines = rows.map((row) =>
    translateLatexSegment(row.replace(/&/g, " ")),
  );
  return spokenLines.join("; ");
};

const translateLatexSegment = (latex: string, inLimitContext = false): string => {
  const src = latex.trim();
  if (!src) return "";

  const tokens: string[] = [];
  let i = 0;

  const pushToken = (val: string) => {
    const trimmed = val.trim();
    if (trimmed) tokens.push(trimmed);
  };

  const prevEndedUnaryContext = (): boolean => {
    if (tokens.length === 0) return true;
    const last = tokens[tokens.length - 1];
    return [
      "sama dengan",
      "tidak sama dengan",
      "kira-kira sama dengan",
      "ekuivalen dengan",
      "kurang dari",
      "lebih dari",
      "kurang dari atau sama dengan",
      "lebih dari atau sama dengan",
      "tambah",
      "kurang",
      "kali",
      "dibagi",
      "kurung buka",
      "nilai mutlak",
      ",",
      "menuju",
      "mendekati",
      "maka",
    ].includes(last);
  };

  while (i < src.length) {
    const ch = src[i];

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Commands
    if (ch === "\\") {
      let j = i + 1;
      if (j < src.length && /[a-zA-Z]/.test(src[j])) {
        while (j < src.length && /[a-zA-Z]/.test(src[j])) j++;
        const cmd = src.slice(i + 1, j);
        i = j;

        // Environment: \begin{...} ... \end{...}
        if (cmd === "begin") {
          const envArg = readArgument(src, i);
          const envName = envArg.content.trim();
          const endMarker = `\\end{${envName}}`;
          const endPos = src.indexOf(endMarker, envArg.nextIdx);
          if (endPos !== -1) {
            const body = src.slice(envArg.nextIdx, endPos);
            pushToken(speakEnvironment(envName, body));
            i = endPos + endMarker.length;
            continue;
          }
          i = envArg.nextIdx;
          continue;
        }
        if (cmd === "end") {
          const envArg = readArgument(src, i);
          i = envArg.nextIdx;
          continue;
        }

        // Sizing / styling wrappers we ignore transparently
        if (
          cmd === "left" ||
          cmd === "right" ||
          cmd === "big" ||
          cmd === "Big" ||
          cmd === "bigg" ||
          cmd === "Bigg" ||
          cmd === "displaystyle" ||
          cmd === "textstyle"
        ) {
          const nextNonSpace = skipWhitespace(src, i);
          if (src[nextNonSpace] === "|") {
            if (cmd === "left") {
              pushToken("nilai mutlak dari");
            }
            i = nextNonSpace + 1;
            continue;
          }
          if (src[nextNonSpace] === "." && (cmd === "left" || cmd === "right")) {
            i = nextNonSpace + 1;
            continue;
          }
          continue;
        }

        // Fractions
        if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac" || cmd === "cfrac") {
          const num = readArgument(src, i);
          const den = readArgument(src, num.nextIdx);
          const numSpoken = translateLatexSegment(num.content);
          const denSpoken = translateLatexSegment(den.content);
          pushToken(`${numSpoken} per ${denSpoken}`);
          i = den.nextIdx;
          continue;
        }

        // Binomial
        if (cmd === "binom" || cmd === "dbinom") {
          const top = readArgument(src, i);
          const bot = readArgument(src, top.nextIdx);
          pushToken(
            `kombinasi ${translateLatexSegment(top.content)} dari ${translateLatexSegment(bot.content)}`,
          );
          i = bot.nextIdx;
          continue;
        }

        // Roots
        if (cmd === "sqrt") {
          let nextIdx = skipWhitespace(src, i);
          let degreeSpeech = "";
          if (src[nextIdx] === "[") {
            const endBracket = findMatchingBracket(src, nextIdx);
            const degreeRaw = src.slice(nextIdx + 1, endBracket);
            degreeSpeech = translateLatexSegment(degreeRaw);
            nextIdx = endBracket + 1;
          }
          const radicand = readArgument(src, nextIdx);
          const radSpeech = translateLatexSegment(radicand.content);
          if (degreeSpeech && degreeSpeech !== "2") {
            pushToken(`akar pangkat ${degreeSpeech} dari ${radSpeech}`);
          } else {
            pushToken(`akar kuadrat dari ${radSpeech}`);
          }
          i = radicand.nextIdx;
          continue;
        }

        // Plain text / formatting commands
        if (
          cmd === "text" ||
          cmd === "textrm" ||
          cmd === "textbf" ||
          cmd === "textit" ||
          cmd === "mathrm" ||
          cmd === "mathbf" ||
          cmd === "mathit" ||
          cmd === "operatorname"
        ) {
          const textArg = readArgument(src, i);
          const rawText = textArg.content.trim();
          const lowerText = rawText.toLowerCase();
          i = textArg.nextIdx;

          // Check immediate exponent on unit (e.g., \text{ cm}^2 or \text{ cm}^3)
          const afterWs = skipWhitespace(src, i);
          if (UNIT_EXP_NAMES[lowerText] && src[afterWs] === "^") {
            const expArg = readArgument(src, afterWs + 1);
            const expClean = expArg.content.replace(/[{}]/g, "").trim();
            if (expClean === "2") {
              pushToken(UNIT_EXP_NAMES[lowerText].sq);
              i = expArg.nextIdx;
              continue;
            }
            if (expClean === "3") {
              pushToken(UNIT_EXP_NAMES[lowerText].cu);
              i = expArg.nextIdx;
              continue;
            }
          }

          if (UNIT_EXP_NAMES[lowerText]) {
            pushToken(UNIT_EXP_NAMES[lowerText].full);
          } else {
            pushToken(rawText);
          }
          continue;
        }

        // Vector / accent wrappers
        if (cmd === "vec" || cmd === "overrightarrow") {
          const arg = readArgument(src, i);
          pushToken(`vektor ${translateLatexSegment(arg.content)}`);
          i = arg.nextIdx;
          continue;
        }
        if (cmd === "overline" || cmd === "bar") {
          const arg = readArgument(src, i);
          pushToken(`${translateLatexSegment(arg.content)} bar`);
          i = arg.nextIdx;
          continue;
        }
        if (cmd === "hat") {
          const arg = readArgument(src, i);
          pushToken(`${translateLatexSegment(arg.content)} topi`);
          i = arg.nextIdx;
          continue;
        }

        // Limits, sum, product, integral with optional _ and ^
        if (cmd === "lim") {
          let nextIdx = skipWhitespace(src, i);
          if (src[nextIdx] === "_") {
            const subArg = readArgument(src, nextIdx + 1);
            pushToken(`limit ${translateLatexSegment(subArg.content, true)}`);
            nextIdx = subArg.nextIdx;
          } else {
            pushToken("limit");
          }
          i = nextIdx;
          continue;
        }

        if (cmd === "sum" || cmd === "prod" || cmd === "int") {
          const label =
            cmd === "sum" ? "sigma" : cmd === "prod" ? "perkalian beruntun" : "integral";
          let nextIdx = skipWhitespace(src, i);
          let lower = "";
          let upper = "";

          for (let k = 0; k < 2; k++) {
            nextIdx = skipWhitespace(src, nextIdx);
            if (src[nextIdx] === "_") {
              const subArg = readArgument(src, nextIdx + 1);
              lower = translateLatexSegment(subArg.content);
              nextIdx = subArg.nextIdx;
            } else if (src[nextIdx] === "^") {
              const supArg = readArgument(src, nextIdx + 1);
              upper = translateLatexSegment(supArg.content);
              nextIdx = supArg.nextIdx;
            } else {
              break;
            }
          }

          if (lower && upper) {
            pushToken(`${label} dari ${lower} sampai ${upper}`);
          } else if (lower) {
            pushToken(`${label} dengan ${lower}`);
          } else if (upper) {
            pushToken(`${label} hingga ${upper}`);
          } else {
            pushToken(label);
          }
          i = nextIdx;
          continue;
        }

        // Functions (handle inverse trig like \sin^{-1} and \log_{base})
        if (FUNCTION_MAP[cmd]) {
          const nextIdx = skipWhitespace(src, i);
          if (cmd === "log" && src[nextIdx] === "_") {
            const baseArg = readArgument(src, nextIdx + 1);
            pushToken(`logaritma basis ${translateLatexSegment(baseArg.content)} dari`);
            i = baseArg.nextIdx;
            continue;
          }
          if (src[nextIdx] === "^") {
            const supArg = readArgument(src, nextIdx + 1);
            const cleanSup = supArg.content.replace(/[{}]/g, "").trim();
            if (cleanSup === "-1") {
              pushToken(`invers ${FUNCTION_MAP[cmd]}`);
              i = supArg.nextIdx;
              continue;
            }
          }
          pushToken(FUNCTION_MAP[cmd]);
          continue;
        }

        if (GREEK_MAP[cmd]) {
          pushToken(GREEK_MAP[cmd]);
          continue;
        }

        if (inLimitContext && (cmd === "to" || cmd === "rightarrow")) {
          pushToken("mendekati");
          continue;
        }

        if (SYMBOL_MAP[cmd] !== undefined) {
          pushToken(SYMBOL_MAP[cmd]);
          continue;
        }

        // Fallback unknown command: output readable letters
        pushToken(cmd);
        continue;
      }

      // Single-char escaped symbols like \%, \{, \}, \,
      const escaped = src[j] || "";
      i = Math.min(src.length, j + 1);
      if (escaped === "{") pushToken("kurung kurawal buka");
      else if (escaped === "}") pushToken("kurung kurawal tutup");
      else if (SYMBOL_MAP[escaped] !== undefined) pushToken(SYMBOL_MAP[escaped]);
      else if (escaped) pushToken(escaped);
      continue;
    }

    // Group {...}
    if (ch === "{") {
      const endIdx = findMatchingBrace(src, i);
      const inner = src.slice(i + 1, endIdx);
      pushToken(translateLatexSegment(inner, inLimitContext));
      i = endIdx + 1;
      continue;
    }

    // Superscript ^
    if (ch === "^") {
      const arg = readArgument(src, i + 1);
      const cleanRaw = arg.content.trim();
      i = arg.nextIdx;

      if (cleanRaw === "\\circ" || cleanRaw === "\\degree" || cleanRaw === "°") {
        pushToken("derajat");
        continue;
      }
      if (cleanRaw === "\\prime") {
        pushToken("aksen");
        continue;
      }
      if (cleanRaw === "2") {
        pushToken("kuadrat");
        continue;
      }
      if (cleanRaw === "3") {
        pushToken("pangkat 3");
        continue;
      }
      pushToken(`pangkat ${translateLatexSegment(cleanRaw)}`);
      continue;
    }

    // Subscript _
    if (ch === "_") {
      const arg = readArgument(src, i + 1);
      const cleanRaw = arg.content.trim();
      i = arg.nextIdx;
      pushToken(`indeks ${translateLatexSegment(cleanRaw)}`);
      continue;
    }

    // Numbers (keep decimal comma/dot readable)
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.,]/.test(src[j])) j++;
      let numStr = src.slice(i, j);
      // Avoid swallowing trailing punctuation comma when followed by space
      if (numStr.endsWith(",") && (j >= src.length || /\s/.test(src[j]))) {
        numStr = numStr.slice(0, -1);
        j--;
      }
      if (/^\d+\.\d+$/.test(numStr)) {
        numStr = numStr.replace(".", " koma ");
      }
      pushToken(numStr);
      i = j;
      continue;
    }

    // Plain operators & punctuation
    if (ch === "+") {
      pushToken("tambah");
      i++;
      continue;
    }
    if (ch === "-") {
      pushToken(prevEndedUnaryContext() ? "negatif" : "kurang");
      i++;
      continue;
    }
    if (ch === "=") {
      pushToken("sama dengan");
      i++;
      continue;
    }
    if (ch === "<") {
      if (src[i + 1] === "=") {
        pushToken("kurang dari atau sama dengan");
        i += 2;
      } else {
        pushToken("kurang dari");
        i++;
      }
      continue;
    }
    if (ch === ">") {
      if (src[i + 1] === "=") {
        pushToken("lebih dari atau sama dengan");
        i += 2;
      } else {
        pushToken("lebih dari");
        i++;
      }
      continue;
    }
    if (ch === "*" || ch === "×") {
      pushToken("kali");
      i++;
      continue;
    }
    if (ch === "÷") {
      pushToken("dibagi");
      i++;
      continue;
    }
    if (ch === "±") {
      pushToken("plus minus");
      i++;
      continue;
    }
    if (ch === "≤") {
      pushToken("kurang dari atau sama dengan");
      i++;
      continue;
    }
    if (ch === "≥") {
      pushToken("lebih dari atau sama dengan");
      i++;
      continue;
    }
    if (ch === "≠") {
      pushToken("tidak sama dengan");
      i++;
      continue;
    }
    if (ch === "≈") {
      pushToken("kira-kira sama dengan");
      i++;
      continue;
    }
    if (ch === "°") {
      pushToken("derajat");
      i++;
      continue;
    }
    if (ch === "%") {
      pushToken("persen");
      i++;
      continue;
    }
    if (ch === "!") {
      pushToken("faktorial");
      i++;
      continue;
    }
    if (ch === "(") {
      pushToken("kurung buka");
      i++;
      continue;
    }
    if (ch === ")") {
      pushToken("kurung tutup");
      i++;
      continue;
    }
    if (ch === "[") {
      pushToken("kurung siku buka");
      i++;
      continue;
    }
    if (ch === "]") {
      pushToken("kurung siku tutup");
      i++;
      continue;
    }
    if (ch === "/") {
      pushToken("per");
      i++;
      continue;
    }
    if (ch === ",") {
      pushToken(",");
      i++;
      continue;
    }
    if (ch === ":") {
      pushToken("banding");
      i++;
      continue;
    }

    // Letters / identifiers
    if (/[a-zA-Z]/.test(ch)) {
      let j = i;
      while (j < src.length && /[a-zA-Z]/.test(src[j])) j++;
      const word = src.slice(i, j);
      // Separate adjacent single-letter variables like "xy" or "ab" vs real words/units
      if (word.length === 2 || word.length === 3) {
        const lower = word.toLowerCase();
        if (UNIT_EXP_NAMES[lower]) {
          pushToken(UNIT_EXP_NAMES[lower].full);
        } else if (FUNCTION_MAP[lower]) {
          pushToken(FUNCTION_MAP[lower]);
        } else {
          // Read letter-by-letter only if mixed case or likely variable product, e.g., "xy", "AB"
          pushToken(word.split("").join(" "));
        }
      } else {
        pushToken(word);
      }
      i = j;
      continue;
    }

    pushToken(ch);
    i++;
  }

  return tokens
    .join(" ")
    .replace(/\s+,/g, ",")
    .replace(/\s{2,}/g, " ")
    .trim();
};

/**
 * Menerjemahkan ekspresi LaTeX/KaTeX menjadi kalimat bahasa Indonesia alami
 * untuk dibacakan oleh TalkBack & VoiceOver.
 */
export const latexToIndonesianSpeech = (rawLatex: string): string => {
  if (!rawLatex) return "";
  const trimmed = stripOuterDelimiters(rawLatex);
  if (!trimmed) return "";

  const cached = SPEECH_CACHE.get(trimmed);
  if (cached !== undefined) return cached;

  const normalized = trimmed.replace(/\\\\([a-zA-Z]+)/g, "\\$1");
  let speech = translateLatexSegment(normalized);

  if (!speech) {
    speech = trimmed.replace(/[\\{}]/g, " ").replace(/\s+/g, " ").trim();
  }

  if (SPEECH_CACHE.size >= MAX_CACHE_ENTRIES) {
    const firstKey = SPEECH_CACHE.keys().next().value;
    if (firstKey !== undefined) SPEECH_CACHE.delete(firstKey);
  }
  SPEECH_CACHE.set(trimmed, speech);
  return speech;
};
