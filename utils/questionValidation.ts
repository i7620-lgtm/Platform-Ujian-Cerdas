import type { Question } from "../types";

const stripHtmlText = (html: unknown): string => {
  if (typeof html !== "string") return "";
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
};

const hasRichMediaTag = (html: unknown): boolean => {
  if (typeof html !== "string") return false;
  return /<(img|svg|audio|video|table|iframe|canvas|math)\b/i.test(html);
};

export const isStubQuestion = (q: Partial<Question> | null | undefined): boolean => {
  if (!q || typeof q !== "object") return true;

  if (stripHtmlText(q.questionText).length > 0 || hasRichMediaTag(q.questionText)) {
    return false;
  }

  if (
    Array.isArray(q.options) &&
    q.options.some((opt) => stripHtmlText(opt).length > 0 || hasRichMediaTag(opt))
  ) {
    return false;
  }

  if (
    (typeof q.correctAnswer === "string" && stripHtmlText(q.correctAnswer).length > 0) ||
    (Array.isArray(q.correctAnswer) && q.correctAnswer.length > 0)
  ) {
    return false;
  }

  if (Array.isArray(q.matchingPairs) && q.matchingPairs.length > 0) {
    return false;
  }

  if (Array.isArray(q.trueFalseRows) && q.trueFalseRows.length > 0) {
    return false;
  }

  if (
    Boolean(q.imageUrl && String(q.imageUrl).trim()) ||
    Boolean(q.audioUrl && String(q.audioUrl).trim()) ||
    Boolean(q.videoUrl && String(q.videoUrl).trim()) ||
    Boolean(q.scene3d) ||
    Boolean(q.chartData)
  ) {
    return false;
  }

  return true;
};

export const hasValidExamQuestions = (questions: unknown): boolean => {
  if (!Array.isArray(questions) || questions.length === 0) return false;
  return questions.some((q) => !isStubQuestion(q as Partial<Question>));
};

export const hasOnlyStubQuestions = (questions: unknown): boolean => {
  if (!Array.isArray(questions) || questions.length === 0) return false;
  return questions.every((q) => isStubQuestion(q as Partial<Question>));
};

const INFO_QUESTION_TYPES = new Set(["INFO", "KETERANGAN", "INFORMASI"]);

export const isInfoQuestionType = (q: unknown): boolean => {
  if (!q || typeof q !== "object") return false;
  const item = q as Partial<Question> & { type?: string };
  const qType = String(item?.questionType || item?.type || "")
    .toUpperCase()
    .trim();
  return INFO_QUESTION_TYPES.has(qType);
};

export const hasScorableExamQuestions = (questions: unknown): boolean => {
  if (!Array.isArray(questions) || questions.length === 0) return false;
  return questions.some((q) => {
    const item = q as Partial<Question> & { type?: string };
    return !isInfoQuestionType(item) && !isStubQuestion(item);
  });
};
