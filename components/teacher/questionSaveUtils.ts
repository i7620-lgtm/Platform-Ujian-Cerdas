import type { Question } from "../../types";

export type HtmlSanitizerFn = (html: string) => string;
export type ListParserFn = (val?: string, options?: string[]) => string[];

/**
 * Safely sanitizes rich HTML string fields (`explanation`, `hint`, `solutionSteps`).
 * Handles both standard strings and legacy/malformed array values without throwing `.map` errors.
 */
export function sanitizeRichHtmlField(
  value: unknown,
  sanitizeFn: HtmlSanitizerFn,
): string | undefined {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }

  if (typeof value === "string") {
    return value ? sanitizeFn(value) : undefined;
  }

  if (Array.isArray(value)) {
    const joined = value
      .map((item) => (typeof item === "string" ? sanitizeFn(item) : item != null ? sanitizeFn(String(item)) : ""))
      .filter((item) => item.trim().length > 0)
      .join("<br/>");
    return joined || undefined;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return sanitizeFn(String(value));
  }

  return undefined;
}

/**
 * Sanitizes a single question before saving (used by both TeacherDashboard and CollaboratorView).
 * Guards every array/string field against unexpected runtime shapes.
 */
export function sanitizeQuestionForSave(
  q: Question,
  sanitizeFn: HtmlSanitizerFn,
  parseListFn: ListParserFn,
): Question {
  const safeOptions = Array.isArray(q.options)
    ? q.options.map((opt) =>
        typeof opt === "string" ? sanitizeFn(opt) : opt != null ? sanitizeFn(String(opt)) : "",
      )
    : undefined;

  let sanitizedCorrectAnswer: string | undefined;
  if (q.correctAnswer !== null && q.correctAnswer !== undefined && q.correctAnswer !== "") {
    const rawAnswer =
      typeof q.correctAnswer === "string"
        ? q.correctAnswer
        : Array.isArray(q.correctAnswer)
          ? JSON.stringify(q.correctAnswer)
          : String(q.correctAnswer);

    if (q.questionType === "COMPLEX_MULTIPLE_CHOICE") {
      const parsed = parseListFn(rawAnswer, safeOptions);
      sanitizedCorrectAnswer = JSON.stringify(
        (Array.isArray(parsed) ? parsed : []).map((opt) =>
          typeof opt === "string" ? sanitizeFn(opt) : sanitizeFn(String(opt ?? "")),
        ),
      );
    } else if (q.questionType === "MULTIPLE_CHOICE") {
      try {
        const parsed = JSON.parse(rawAnswer);
        if (Array.isArray(parsed)) {
          sanitizedCorrectAnswer =
            parsed.length > 0 ? sanitizeFn(String(parsed[0] ?? "")) : "";
        } else {
          sanitizedCorrectAnswer = sanitizeFn(rawAnswer);
        }
      } catch {
        sanitizedCorrectAnswer = sanitizeFn(rawAnswer);
      }
    } else {
      sanitizedCorrectAnswer = sanitizeFn(rawAnswer);
    }
  } else {
    sanitizedCorrectAnswer = q.correctAnswer;
  }

  const safeTrueFalseRows = Array.isArray(q.trueFalseRows)
    ? q.trueFalseRows.map((row) => ({
        ...row,
        text: sanitizeFn(typeof row?.text === "string" ? row.text : String(row?.text ?? "")),
      }))
    : undefined;

  const safeMatchingPairs = Array.isArray(q.matchingPairs)
    ? q.matchingPairs.map((pair) => ({
        ...pair,
        left: sanitizeFn(typeof pair?.left === "string" ? pair.left : String(pair?.left ?? "")),
        right: sanitizeFn(typeof pair?.right === "string" ? pair.right : String(pair?.right ?? "")),
      }))
    : undefined;

  const safeCategoryLabels = Array.isArray(q.categoryLabels)
    ? (q.categoryLabels.map((lbl) => sanitizeFn(String(lbl ?? ""))) as Question["categoryLabels"])
    : q.categoryLabels;

  return {
    ...q,
    questionText: sanitizeFn(
      typeof q.questionText === "string" ? q.questionText : String(q.questionText ?? ""),
    ),
    options: safeOptions,
    correctAnswer: sanitizedCorrectAnswer,
    trueFalseRows: safeTrueFalseRows,
    matchingPairs: safeMatchingPairs,
    categoryLabels: safeCategoryLabels,
    explanation: sanitizeRichHtmlField(q.explanation, sanitizeFn),
    hint: sanitizeRichHtmlField(q.hint, sanitizeFn),
    solutionSteps: sanitizeRichHtmlField(q.solutionSteps, sanitizeFn),
  };
}

export function sanitizeQuestionsForSave(
  questions: Question[],
  sanitizeFn: HtmlSanitizerFn,
  parseListFn: ListParserFn,
): Question[] {
  if (!Array.isArray(questions)) return [];
  return questions.map((q) => sanitizeQuestionForSave(q, sanitizeFn, parseListFn));
}
