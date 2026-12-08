export interface KisiKisiItem {
  id: string;
  questionType: string;
  level: string;
  category: string;
  kisiKisi: string;
}

const INFO_QUESTION_TYPES = new Set(['INFO', 'KETERANGAN', 'INFORMASI']);

/**
 * Extracts strictly non-sensitive blueprint metadata (no stems, options, images, or answers)
 * from raw exam questions or pre-filtered kisi-kisi items.
 */
export function extractSafeKisiKisiItems(questions: unknown[]): KisiKisiItem[] {
  if (!Array.isArray(questions)) return [];
  const items: KisiKisiItem[] = [];

  for (let idx = 0; idx < questions.length; idx++) {
    const q = questions[idx] as Record<string, unknown> | null | undefined;
    if (!q || typeof q !== 'object') continue;

    const rawType = String(q.questionType || q.type || 'MULTIPLE_CHOICE').trim();
    if (INFO_QUESTION_TYPES.has(rawType.toUpperCase())) continue;

    items.push({
      id: String(q.id || `kisi_${idx + 1}`),
      questionType: rawType || 'MULTIPLE_CHOICE',
      level: String(q.level || ''),
      category: String(q.category || ''),
      kisiKisi: String(q.kisiKisi || ''),
    });
  }

  return items;
}
