export interface ExamScheduleGateResult {
  allowed: boolean;
  reason?: 'EXAM_NOT_STARTED_YET';
  startsAt?: number;
}

function getTzOffsetHours(rawTz?: unknown): number {
  const upper = String(rawTz || 'WIB').trim().toUpperCase();
  if (upper === 'WIT') return 9;
  if (upper === 'WITA') return 8;
  return 7;
}

function normalizeDateStr(rawDate?: unknown, tz?: unknown): string {
  const trimmed = String(rawDate || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('T')) {
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
      const ms = Date.parse(trimmed);
      if (Number.isFinite(ms)) {
        const shifted = new Date(ms + getTzOffsetHours(tz) * 3600_000);
        const y = shifted.getUTCFullYear();
        const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
        const d = String(shifted.getUTCDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
    }
    const part = trimmed.split('T')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(part)) return part;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const shifted = new Date(parsed.getTime() + getTzOffsetHours(tz) * 3600_000);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const d = String(shifted.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return '';
}

function parseTimeParts(rawTime?: unknown): {
  hh: string;
  mm: string;
  minutes: number;
  isEndOfDay: boolean;
} {
  const trimmed = String(rawTime || '00:00').trim();
  const [hStr, mStr] = trimmed.split(':');
  const rawH = parseInt(hStr || '0', 10);
  const rawM = parseInt(mStr || '0', 10);
  if (rawH === 24 && (!Number.isFinite(rawM) || rawM === 0)) {
    return {
      hh: '00',
      mm: '00',
      minutes: 24 * 60,
      isEndOfDay: true,
    };
  }
  const h = Math.max(0, Math.min(23, Number.isFinite(rawH) ? rawH : 0));
  const m = Math.max(0, Math.min(59, Number.isFinite(rawM) ? rawM : 0));
  return {
    hh: String(h).padStart(2, '0'),
    mm: String(m).padStart(2, '0'),
    minutes: h * 60 + m,
    isEndOfDay: false,
  };
}

function toUtcTimestampMs(dateStr: string, timeStr: unknown, tz: unknown): number | null {
  const cleanDate = normalizeDateStr(dateStr, tz);
  if (!cleanDate) return null;
  const { hh, mm, isEndOfDay } = parseTimeParts(timeStr);
  const offsetHours = getTzOffsetHours(tz);
  const offsetStr = `+${String(offsetHours).padStart(2, '0')}:00`;
  const ms = Date.parse(`${cleanDate}T${hh}:${mm}:00${offsetStr}`);
  if (!Number.isFinite(ms)) return null;
  return isEndOfDay ? ms + 24 * 60 * 60 * 1000 : ms;
}

/**
 * Enforce server-side schedule gate so unauthenticated users cannot obtain
 * encrypted questions, options, or decryption keys before the exam officially starts.
 */
export function evaluateExamContentScheduleGate(
  config: Record<string, any> | null | undefined,
  status?: string,
  nowMs: number = Date.now()
): ExamScheduleGateResult {
  const cfg = config && typeof config === 'object' ? config : {};
  const examMode = String(cfg.examMode || '').trim().toUpperCase();
  if (examMode === 'PR') {
    return { allowed: true };
  }
  if (String(status || '').trim() === 'closed' || Boolean(cfg.isFinished)) {
    return { allowed: true };
  }

  const tz = cfg.timezone || 'WIB';
  const rawStartDate = normalizeDateStr(cfg.startDate || cfg.date, tz);
  const globalStartMs = rawStartDate
    ? toUtcTimestampMs(rawStartDate, cfg.startTime || '00:00', tz)
    : null;

  if (globalStartMs !== null && nowMs < globalStartMs) {
    return {
      allowed: false,
      reason: 'EXAM_NOT_STARTED_YET',
      startsAt: globalStartMs,
    };
  }

  if (cfg.enableDailyWindow && Array.isArray(cfg.dailySessions) && cfg.dailySessions.length > 0) {
    const specificStarts: number[] = [];
    let hasAllDaysSession = false;
    let earliestAllDaysMinutes = Infinity;

    for (const session of cfg.dailySessions) {
      if (!session || typeof session !== 'object') continue;
      if (session.dateMode === 'SPECIFIC_DATE' && session.date) {
        const ms = toUtcTimestampMs(String(session.date), session.startTime || '00:00', tz);
        if (ms !== null) specificStarts.push(ms);
      } else {
        hasAllDaysSession = true;
        const { minutes } = parseTimeParts(session.startTime || '00:00');
        if (minutes < earliestAllDaysMinutes) {
          earliestAllDaysMinutes = minutes;
        }
      }
    }

    if (!hasAllDaysSession && specificStarts.length > 0) {
      const earliestSpecificStart = Math.min(...specificStarts);
      if (nowMs < earliestSpecificStart) {
        return {
          allowed: false,
          reason: 'EXAM_NOT_STARTED_YET',
          startsAt: earliestSpecificStart,
        };
      }
    } else if (hasAllDaysSession && rawStartDate && earliestAllDaysMinutes < Infinity) {
      const hh = String(Math.floor(earliestAllDaysMinutes / 60)).padStart(2, '0');
      const mm = String(earliestAllDaysMinutes % 60).padStart(2, '0');
      const dayOneFirstStartMs = toUtcTimestampMs(rawStartDate, `${hh}:${mm}`, tz);
      if (dayOneFirstStartMs !== null && nowMs < dayOneFirstStartMs) {
        return {
          allowed: false,
          reason: 'EXAM_NOT_STARTED_YET',
          startsAt: dayOneFirstStartMs,
        };
      }
    }
  }

  return { allowed: true };
}
