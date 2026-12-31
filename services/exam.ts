import { supabase } from '../lib/supabase';
import { authService } from './auth';
import type { Exam, Question, TeacherProfile, ExamConfig, ResultStatus } from '../types';
import { compressImage, calculateExamScore, cleanupQuestionContent, parseFlexibleBool, parseList } from '../components/teacher/examUtils';
import { uploadToCloudinary } from './cloudinary';
import { offlineService } from './offline';
import { clearExamLocalCache } from '../utils/cacheHygiene';
import { ContentModerator, ModerationError } from './contentModeration';
import {
    getSafeAudioUrl,
    getSafeImageUrl,
    getSafeVideoUrl,
    isWhitelistedAudioUrl,
    isWhitelistedImageUrl,
    isWhitelistedVideoUrl,
} from '../utils/mediaWhitelist';
import { rehostQuestionExternalMedia } from '../utils/mediaRehost';
import {
    buildTeacherAuthHeaders,
    deleteExamFromTursoFromClient,
    deleteExamOnServerFromClient,
    ensureTursoClientReady,
    fetchAndDecryptTursoExamBundle,
    fetchTursoExamMeta,
    fetchTursoPublicExamMeta,
    fetchTursoPublicKisiKisi,
    hydrateTursoClientConnectionConfig,
    isTursoClientConfigured,
    syncExamToTursoFromClient,
} from './tursoExamClient';
import { useTursoSessionStore } from '../stores/tursoSessionStore';
import { extractSafeKisiKisiItems, type KisiKisiItem } from '../shared/kisiKisiUtils';
import { evaluateExamContentScheduleGate } from '../shared/examScheduleGate';
import { safeLocalStorage } from '../utils/legacyPolyfills';
import { hasMissingAudioStimulusData } from '../utils/audioStimulusHelper';
import {
    parseStoredQuestionOrder,
    resolveOrderedQuestions,
    selectBankSoalQuestions,
} from '../utils/bankSoal';
import {
    doesStudentBelongToTargetTag,
    isSessionTargetTagEquivalent,
} from '../components/teacher/dailySessionClassUtils';
import { resolveSchoolAndClassFromTag } from '../components/teacher/schoolSessionUtils';
import { hasOnlyStubQuestions, hasValidExamQuestions } from '../utils/questionValidation';
import {
    detectUserIndonesianTimezone,
    formatDateInIndonesianTimezone,
} from '../utils/timezoneUtils';

export { ModerationError };

// Helper: Get file extension safely from data URI
const getExtFromDataUrl = (dataUrl: string, defaultExt: string = 'png'): string => {
    if (!dataUrl) return defaultExt;
    const mimeMatch = dataUrl.match(/^data:([^;,]+)/);
    if (!mimeMatch) return defaultExt;
    const mime = mimeMatch[1].toLowerCase();
    if (mime.includes('svg')) return 'svg';
    if (mime.includes('png')) return 'png';
    if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
    if (mime.includes('webp')) return 'webp';
    if (mime.includes('gif')) return 'gif';
    if (mime.includes('mp3') || mime.includes('mpeg')) return 'mp3';
    if (mime.includes('wav')) return 'wav';
    if (mime.includes('ogg')) return 'ogg';
    const sub = mime.split('/')[1];
    return sub ? sub.replace(/[^a-zA-Z0-9]/g, '') : defaultExt;
};

// Helper: Convert Data URI (Base64, UTF-8 SVG, etc.) to Blob for Upload
const base64ToBlob = (dataUrl: string): Blob => {
    if (!dataUrl || typeof dataUrl !== 'string') {
        return new Blob([], { type: 'application/octet-stream' });
    }

    const commaIndex = dataUrl.indexOf(',');
    const header = commaIndex !== -1 ? dataUrl.slice(0, commaIndex) : '';
    let content = commaIndex !== -1 ? dataUrl.slice(commaIndex + 1) : dataUrl;

    const mimeMatch = header.match(/^data:([^;,]+)/);
    const mime = mimeMatch ? mimeMatch[1] : (header.includes('image') ? 'image/png' : 'application/octet-stream');
    const isBase64 = header.toLowerCase().includes(';base64') || commaIndex === -1;

    // If content contains URL encoding (like %20, %2B, %3D), decode it first
    if (content.includes('%')) {
        try {
            content = decodeURIComponent(content);
        } catch {
            // Keep original content if decode fails
        }
    }

    if (isBase64) {
        try {
            // Strip whitespace, newlines, and convert URL-safe base64
            let cleanB64 = content.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
            // Filter to only valid base64 characters
            cleanB64 = cleanB64.replace(/[^A-Za-z0-9+/=]/g, '');
            // Remove any trailing padding characters to correctly re-pad
            cleanB64 = cleanB64.replace(/=+$/, '');
            
            // Correct length modulo 4
            const remainder = cleanB64.length % 4;
            if (remainder === 2) {
                cleanB64 += '==';
            } else if (remainder === 3) {
                cleanB64 += '=';
            } else if (remainder === 1) {
                cleanB64 = cleanB64.slice(0, -1);
            }

            if (cleanB64.length > 0) {
                const bstr = atob(cleanB64);
                const u8arr = new Uint8Array(bstr.length);
                for (let i = 0; i < bstr.length; i++) {
                    u8arr[i] = bstr.charCodeAt(i);
                }
                return new Blob([u8arr], { type: mime });
            }
        } catch (e) {
            console.warn("Gagal atob base64, mencoba alternatif decodeURIComponent:", e);
        }
    }

    // Handle non-base64 or failed base64 data URIs (e.g. data:image/svg+xml;utf8,... or percent-encoded data URLs)
    try {
        const decoded = decodeURIComponent(content);
        return new Blob([decoded], { type: mime });
    } catch {
        return new Blob([content], { type: mime });
    }
};

// Helper: Convert URL to Base64 for Archiving
const urlToBase64 = async (url: string): Promise<string | null> => {
    try {
        const response = await fetch(url);
        const blob = await response.blob();
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    } catch {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'Anonymous';
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.width;
                canvas.height = img.height;
                const ctx = canvas.getContext('2d');
                if (!ctx) return resolve(null);
                try {
                    ctx.drawImage(img, 0, 0);
                    resolve(canvas.toDataURL('image/png'));
                } catch {
                    console.warn("Canvas tainted, cannot convert to base64:", url);
                    resolve(null);
                }
            };
            img.onerror = () => {
                console.warn("Failed to load image for base64 conversion:", url);
                resolve(null);
            };
            img.src = url;
        });
    }
};

// Helper: Upload media to Cloudinary (zero Supabase egress) with fallback to Supabase Storage
const uploadMediaWithFallback = async (
    src: string,
    examCode: string,
    contextId: string,
    type: 'img' | 'audio',
    index?: number
): Promise<{ url: string; bucketPath?: string } | null> => {
    // 1. Prioritize Cloudinary (Free egress, global CDN, auto-optimized)
    try {
        const cloudUrl = await uploadToCloudinary(src);
        if (cloudUrl) {
            return { url: cloudUrl };
        }
    } catch (err) {
        console.warn('Cloudinary upload attempt failed, falling back to Supabase Storage:', err);
    }

    // 2. Safe Fallback: Supabase Storage
    try {
        const defaultExt = type === 'img' ? 'png' : 'mp3';
        const blob = base64ToBlob(src);
        const ext = getExtFromDataUrl(src, defaultExt);
        const suffix = index !== undefined ? `_${index}` : '';
        const filename = `${examCode}/${contextId}_${type}_${Date.now()}${suffix}.${ext}`;
        const { data, error: uploadError } = await supabase.storage.from('soal').upload(filename, blob, { upsert: true, cacheControl: '31536000' });
        if (uploadError) {
            console.error(`Fallback upload ${type} to Supabase returned error:`, uploadError);
            return null;
        }
        if (data) {
            const { data: publicUrlData } = supabase.storage.from('soal').getPublicUrl(filename);
            return { url: publicUrlData.publicUrl, bucketPath: filename };
        }
    } catch (e) {
        console.error(`Fallback upload ${type} to Supabase failed:`, e);
    }
    return null;
};

// Helper: Bounded concurrency runner for media uploads
async function runWithConcurrency<T>(tasks: (() => Promise<T>)[], limit = 4): Promise<T[]> {
    const results: T[] = new Array(tasks.length);
    let nextIndex = 0;
    const worker = async () => {
        while (nextIndex < tasks.length) {
            const current = nextIndex++;
            results[current] = await tasks[current]();
        }
    };
    const workers = Array.from({ length: Math.min(limit, tasks.length) }, () => worker());
    await Promise.all(workers);
    return results;
}

// Helper: shuffle array (Fisher-Yates)
function shuffleArray<T>(array: T[]): T[] {
    const newArr = [...array];
    for (let i = newArr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [newArr[i], newArr[j]] = [newArr[j], newArr[i]];
    }
    return newArr;
}

export class ExamService {
    sanitizeHtmlString(html: string): string {
        if (!html || typeof html !== 'string') return html;
        if (!html.includes('<')) return html;
        if (typeof DOMParser === 'undefined') return html;

        try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(html, 'text/html');

            // Security hardening: Strip dangerous tags (preserving raw LaTeX/text until render)
            const dangerousTags = ['script', 'iframe', 'object', 'embed', 'applet', 'meta', 'link', 'base', 'noscript'];
            dangerousTags.forEach((tag) => {
                const elements = doc.getElementsByTagName(tag);
                for (let i = elements.length - 1; i >= 0; i--) {
                    elements[i].parentNode?.removeChild(elements[i]);
                }
            });

            const isMathOrGeometryStyle = (el: Element) =>
                el.closest('.math-visual, .katex, .katex-html, .katex-mathml, .math-fallback, math, .MathJax, .mjx-container, .math-tex, .geometry-shape, svg') !== null;

            const styleElements = doc.getElementsByTagName('style');
            for (let i = styleElements.length - 1; i >= 0; i--) {
                if (!isMathOrGeometryStyle(styleElements[i])) {
                    styleElements[i].parentNode?.removeChild(styleElements[i]);
                }
            }

            const uriAttrs = ['href', 'src', 'xlink:href', 'formaction', 'action', 'poster'];
            const allElements = doc.body.querySelectorAll('*');
            for (let i = 0; i < allElements.length; i++) {
                const el = allElements[i];

                // Strip inline event handlers (on*)
                const attrs = el.attributes;
                for (let j = attrs.length - 1; j >= 0; j--) {
                    if (attrs[j].name.toLowerCase().startsWith('on')) {
                        el.removeAttribute(attrs[j].name);
                    }
                }

                // Strip dangerous URI schemes while keeping safe raster image/audio data URIs
                uriAttrs.forEach((attrName) => {
                    const val = el.getAttribute(attrName);
                    if (val) {
                        const normalized = Array.from(val)
                            .filter((ch) => ch.charCodeAt(0) > 32)
                            .join('')
                            .toLowerCase();
                        const isDangerousProtocol =
                            normalized.startsWith('javascript:') ||
                            normalized.startsWith('vbscript:') ||
                            normalized.startsWith('data:text/html') ||
                            normalized.startsWith('data:image/svg+xml') ||
                            (normalized.startsWith('data:') &&
                             !normalized.startsWith('data:image/') &&
                             !normalized.startsWith('data:audio/') &&
                             !normalized.startsWith('data:video/'));
                        if (isDangerousProtocol) {
                            el.removeAttribute(attrName);
                        }
                    }
                });

                const tagLower = el.tagName.toLowerCase();
                if (tagLower === 'img') {
                    const src = el.getAttribute('src') || '';
                    if (!isWhitelistedImageUrl(src)) {
                        el.parentNode?.removeChild(el);
                        continue;
                    }
                } else if (tagLower === 'audio') {
                    const src = el.getAttribute('src');
                    if (src !== null && !isWhitelistedAudioUrl(src)) {
                        el.parentNode?.removeChild(el);
                        continue;
                    }
                } else if (tagLower === 'video') {
                    const src = el.getAttribute('src');
                    if (src !== null && !isWhitelistedVideoUrl(src)) {
                        el.parentNode?.removeChild(el);
                        continue;
                    }
                    const poster = el.getAttribute('poster');
                    if (poster && !isWhitelistedImageUrl(poster)) {
                        el.removeAttribute('poster');
                    }
                } else if (tagLower === 'source') {
                    const src = el.getAttribute('src') || '';
                    const parentTag = el.parentElement?.tagName.toLowerCase();
                    const allowed = parentTag === 'video' ? isWhitelistedVideoUrl(src) : isWhitelistedAudioUrl(src);
                    if (!allowed) {
                        el.parentNode?.removeChild(el);
                        continue;
                    }
                }

                const styleAttr = el.getAttribute('style');
                if (styleAttr && styleAttr.includes('--tw-')) {
                    const newStyle = styleAttr.split(';')
                        .map(style => style.trim())
                        .filter(style => style && !style.startsWith('--tw-'))
                        .join('; ');
                    
                    if (newStyle) {
                        el.setAttribute('style', newStyle);
                    } else {
                        el.removeAttribute('style');
                    }
                }
                
                if (el.classList.contains('chart-placeholder')) {
                    el.removeAttribute('style');
                    el.innerHTML = '<span class="chart-placeholder-text">📊 Diagram</span>';
                }
            }

            return doc.body.innerHTML;
        } catch {
            return html;
        }
    }

    sanitizeConfigForStudent(config: ExamConfig, status?: string): ExamConfig {
        const clean = { ...(config || {}) } as ExamConfig;
        if (Array.isArray(clean.collaborators)) {
            clean.collaborators = clean.collaborators.map((c) => ({
                label: c.label,
                role: c.role,
                createdAt: c.createdAt,
                token: '',
            }));
        }
        delete (clean as any).removedTargetClasses;
        if (status === 'closed') {
            clean.isFinished = true;
        }
        return clean;
    }

    stripAnswersFromQuestion(q: Question): Question {
        const sanitizedQ = { ...q, options: q.options ? [...q.options] : undefined } as Question;
        
        // SECURITY FIX: Remove correct answers, explanations, grading weights, & author prompts before sending to client
        delete sanitizedQ.correctAnswer;
        delete sanitizedQ.explanation;
        delete sanitizedQ.solutionSteps;
        delete sanitizedQ.correctAnswerChart;
        delete sanitizedQ.optionWeights;
        delete sanitizedQ.imagePrompt;
        delete sanitizedQ.svgPrompt;
        
        if (sanitizedQ.trueFalseRows) {
            sanitizedQ.trueFalseRows = sanitizedQ.trueFalseRows.map(row => {
                const newRow = row && typeof row === 'object' ? { ...row } : ({} as typeof row);
                delete newRow.answer;
                delete newRow.trueWeight;
                delete newRow.falseWeight;
                return newRow;
            });
        }
        
        if (sanitizedQ.matchingPairs) {
            const rightList = sanitizedQ.matchingPairs.map(p => ({
                right: p.right,
                rightChart: p.rightChart
            }));
            const shuffledRight = shuffleArray(rightList);
            sanitizedQ.matchingPairs = sanitizedQ.matchingPairs.map((pair, idx) => ({
                left: pair.left,
                leftChart: pair.leftChart,
                right: shuffledRight[idx]?.right ?? pair.right,
                rightChart: shuffledRight[idx]?.rightChart
            }));
        }
        
        return sanitizedQ;
    }

    buildStudentEdgeBundle(exam: Exam, version: number) {
        const cleanStatus = exam.status || 'PUBLISHED';
        const sanitizedConfig = this.sanitizeConfigForStudent(exam.config, cleanStatus);
        (sanitizedConfig as any).version = version;
        return {
            code: (exam.code || '').trim().toUpperCase(),
            authorId: exam.authorId,
            authorName: exam.authorName || (sanitizedConfig as any)?.authorName || 'Pengajar',
            authorSchool: exam.authorSchool || '',
            status: cleanStatus,
            version,
            config: sanitizedConfig,
            questions: (exam.questions || []).map(q => this.stripAnswersFromQuestion(q)),
        };
    }

    private async fetchEdgeMeta(
        code: string,
        isPreview = false
    ): Promise<{
        ok: boolean;
        statusCode: number;
        data?: {
            code: string;
            authorId?: string;
            authorName?: string;
            authorSchool?: string;
            status: string;
            version: number;
            config: ExamConfig;
        };
        errorCode?: string;
        networkError?: boolean;
    }> {
        try {
            const response = await fetch(`/api/exam-content/${code}/meta?preview=${isPreview}`);
            const contentType = response.headers.get('content-type') || '';
            if (!contentType.includes('application/json')) {
                return { ok: false, statusCode: response.status, networkError: true };
            }
            const json = await response.json();
            if (response.ok && json?.success && json?.config) {
                if (json.tursoUrl) {
                    useTursoSessionStore.getState().setTursoUrl(json.tursoUrl);
                }
                if (json.tursoReadToken) {
                    useTursoSessionStore.getState().setTursoReadToken(json.tursoReadToken);
                }
                return {
                    ok: true,
                    statusCode: response.status,
                    data: {
                        code: json.code || code,
                        authorId: json.authorId,
                        authorName: json.authorName || json.config?.authorName || 'Pengajar',
                        authorSchool: json.authorSchool || '',
                        status: json.status || 'PUBLISHED',
                        version: typeof json.version === 'number' ? json.version : (json.config?.version || 1),
                        config: json.config as ExamConfig,
                    },
                };
            }
            return {
                ok: false,
                statusCode: response.status,
                errorCode: json?.error,
                networkError: response.status >= 500,
            };
        } catch {
            return { ok: false, statusCode: 0, networkError: true };
        }
    }

    sanitizeExamForStudent(
        exam: Exam,
        studentId?: string,
        includeAnswers = false,
        preferredQOrderRaw?: string | null,
    ): Exam {
        if (studentId === 'monitor') {
            return {
                ...exam,
                questions: includeAnswers ? exam.questions : exam.questions.map(q => this.stripAnswersFromQuestion(q))
            };
        }

        // ANTI-LEAK: Jika hanya memeriksa jadwal (misal kartu undangan / pre-login), jangan kirim naskah soal sama sekali
        if (studentId === 'check_schedule') {
            return { ...exam, questions: [], questionsDeferred: true };
        }

        if (!studentId) {
            let questionsToProcess = selectBankSoalQuestions([...exam.questions], exam.config);
            if (exam.config.shuffleQuestions) {
                questionsToProcess = shuffleArray(questionsToProcess);
            }
            const sanitizedQuestions = questionsToProcess.map(q => {
                const sanitizedQ = { ...q, options: q.options ? [...q.options] : undefined } as Question;
                if (exam.config.shuffleAnswers) {
                    if ((sanitizedQ.questionType === 'MULTIPLE_CHOICE' || sanitizedQ.questionType === 'COMPLEX_MULTIPLE_CHOICE') && sanitizedQ.options) {
                        sanitizedQ.options = shuffleArray(sanitizedQ.options);
                    }
                }
                return includeAnswers ? sanitizedQ : this.stripAnswersFromQuestion(sanitizedQ);
            });
            return { ...exam, questions: sanitizedQuestions };
        }

        const STORAGE_KEY_ORDER = `exam_order_${exam.code}_${studentId}`;
        let orderMap: { qOrder: string[]; optOrders: Record<string, string[]> } | null = null;
        
        try {
            const stored = safeLocalStorage.getItem(STORAGE_KEY_ORDER);
            if (stored) orderMap = JSON.parse(stored);
        } catch { /* ignore */ }

        const serverQOrder = exam.config.useBankSoal
            ? parseStoredQuestionOrder(preferredQOrderRaw)
            : null;
        if (serverQOrder) {
            const existingOptOrders = orderMap?.optOrders || {};
            orderMap = { qOrder: serverQOrder, optOrders: existingOptOrders };
            try { safeLocalStorage.setItem(STORAGE_KEY_ORDER, JSON.stringify(orderMap)); } catch { /* ignore */ }
        }

        if (!orderMap) {
            let questionsToProcess = selectBankSoalQuestions([...exam.questions], exam.config);
            if (exam.config.shuffleQuestions) {
                questionsToProcess = shuffleArray(questionsToProcess);
            }
            
            const qOrder = questionsToProcess.map(q => q.id);
            const optOrders: Record<string, string[]> = {};

            questionsToProcess.forEach(q => {
                 if (exam.config.shuffleAnswers && q.options && 
                    (q.questionType === 'MULTIPLE_CHOICE' || q.questionType === 'COMPLEX_MULTIPLE_CHOICE')) {
                     const shuffledOpts = shuffleArray([...q.options]);
                     optOrders[q.id] = shuffledOpts;
                 }
            });

            orderMap = { qOrder, optOrders };
            try { safeLocalStorage.setItem(STORAGE_KEY_ORDER, JSON.stringify(orderMap)); } catch { /* ignore */ }
        }

        const orderedQuestions = resolveOrderedQuestions(
            exam.questions,
            orderMap.qOrder,
            exam.config,
        );

        const finalQuestions = orderedQuestions.map(q => {
            const sanitizedQ = { ...q, options: q.options ? [...q.options] : undefined } as Question;
            
            if (orderMap?.optOrders[q.id] && sanitizedQ.options) {
                 const storedOpts = orderMap.optOrders[q.id];
                 const currentOptSet = new Set(sanitizedQ.options);
                 const validStoredOpts = storedOpts.filter(o => currentOptSet.has(o));
                 
                 if (validStoredOpts.length === sanitizedQ.options.length) {
                     sanitizedQ.options = validStoredOpts;
                 }
            }
            return includeAnswers ? sanitizedQ : this.stripAnswersFromQuestion(sanitizedQ);
        });

        return { ...exam, questions: finalQuestions };
    }

    private static readonly LEGACY_TEACHER_EXAMS_KEY = 'ujiancerdas_saved_teacher_exams';
    private static readonly TEACHER_EXAM_INDEX_KEY = 'ujiancerdas_teacher_exam_index';
    private static readonly TEACHER_EXAM_IDB_PREFIX = 'teacher_exam_';
    private static readonly DELETED_TOMBSTONE_TTL_MS = 60_000;
    private teacherExamsMemoryCache: Record<string, Exam> = {};
    private teacherExamPendingSyncSet = new Set<string>();
    private teacherExamSyncedKnownSet = new Set<string>();
    private deletedExamTombstones = new Map<string, number>();
    private hasHydratedLocalExams = false;
    private hydratePromise: Promise<Record<string, Exam>> | null = null;

    private normalizeExamCode(code?: string): string {
        return String(code || '').trim().toUpperCase();
    }

    private markRecentlyDeleted(code: string) {
        const cleanCode = this.normalizeExamCode(code);
        if (!cleanCode) return;
        this.deletedExamTombstones.set(cleanCode, Date.now() + ExamService.DELETED_TOMBSTONE_TTL_MS);
    }

    private unmarkRecentlyDeleted(code: string) {
        const cleanCode = this.normalizeExamCode(code);
        if (!cleanCode) return;
        this.deletedExamTombstones.delete(cleanCode);
    }

    private isRecentlyDeleted(code: string): boolean {
        const cleanCode = this.normalizeExamCode(code);
        if (!cleanCode) return false;
        const expiresAt = this.deletedExamTombstones.get(cleanCode);
        if (!expiresAt) return false;
        if (Date.now() > expiresAt) {
            this.deletedExamTombstones.delete(cleanCode);
            return false;
        }
        return true;
    }

    private readTeacherExamIndex(): Record<string, { code: string; authorId?: string; authorSchool?: string; status?: string; pendingSync?: boolean; updatedAt: number }> {
        try {
            if (typeof window === 'undefined') return {};
            const raw = safeLocalStorage.getItem(ExamService.TEACHER_EXAM_INDEX_KEY);
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
            return {};
        }
    }

    private writeTeacherExamIndex(map: Record<string, Exam>) {
        try {
            if (typeof window === 'undefined') return;
            const index: Record<string, { code: string; authorId?: string; authorSchool?: string; status?: string; pendingSync?: boolean; updatedAt: number }> = {};
            Object.values(map).forEach((ex) => {
                const cleanCode = this.normalizeExamCode(ex?.code);
                if (!cleanCode) return;
                index[cleanCode] = {
                    code: cleanCode,
                    authorId: ex.authorId,
                    authorSchool: ex.authorSchool,
                    status: ex.status,
                    pendingSync: this.teacherExamPendingSyncSet.has(cleanCode)
                        ? true
                        : this.teacherExamSyncedKnownSet.has(cleanCode)
                          ? false
                          : undefined,
                    updatedAt: Date.now()
                };
            });
            safeLocalStorage.setItem(ExamService.TEACHER_EXAM_INDEX_KEY, JSON.stringify(index));
        } catch (e) {
            console.warn("Failed to write lightweight teacher exam index:", e);
        }
    }

    private migrateLegacyLocalStorageCache(): Record<string, Exam> {
        try {
            if (typeof window === 'undefined') return {};
            const raw = safeLocalStorage.getItem(ExamService.LEGACY_TEACHER_EXAMS_KEY);
            if (!raw) return {};
            const parsed = JSON.parse(raw) as Record<string, Exam>;
            if (parsed && typeof parsed === 'object') {
                Object.values(parsed).forEach((ex) => {
                    const cleanCode = this.normalizeExamCode(ex?.code);
                    if (cleanCode && !this.isRecentlyDeleted(cleanCode)) {
                        this.teacherExamsMemoryCache[cleanCode] = { ...ex, code: cleanCode };
                        offlineService.saveLocalProgress(`${ExamService.TEACHER_EXAM_IDB_PREFIX}${cleanCode}`, this.teacherExamsMemoryCache[cleanCode]).catch(() => {});
                    }
                });
                this.writeTeacherExamIndex(this.teacherExamsMemoryCache);
                safeLocalStorage.removeItem(ExamService.LEGACY_TEACHER_EXAMS_KEY);
                return parsed;
            }
        } catch {
            /* ignore */
        }
        return {};
    }

    async getLocalTeacherExamsAsync(): Promise<Record<string, Exam>> {
        if (this.hasHydratedLocalExams) {
            return { ...this.teacherExamsMemoryCache };
        }
        if (this.hydratePromise) {
            return this.hydratePromise;
        }
        this.hydratePromise = (async () => {
            this.migrateLegacyLocalStorageCache();
            try {
                const storedIndex = this.readTeacherExamIndex();
                Object.entries(storedIndex).forEach(([rawCode, meta]) => {
                    const cleanCode = this.normalizeExamCode(rawCode);
                    if (!cleanCode) return;
                    if (meta?.pendingSync === true) {
                        this.teacherExamPendingSyncSet.add(cleanCode);
                        this.teacherExamSyncedKnownSet.delete(cleanCode);
                    } else if (meta?.pendingSync === false) {
                        this.teacherExamSyncedKnownSet.add(cleanCode);
                        this.teacherExamPendingSyncSet.delete(cleanCode);
                    }
                });

                const fromIdb = await offlineService.getLocalProgressByPrefix<Exam>(ExamService.TEACHER_EXAM_IDB_PREFIX);
                Object.entries(fromIdb).forEach(([code, exam]) => {
                    const cleanCode = this.normalizeExamCode(exam?.code || code);
                    if (!cleanCode || this.isRecentlyDeleted(cleanCode)) return;
                    if (exam && !this.teacherExamsMemoryCache[cleanCode]) {
                        this.teacherExamsMemoryCache[cleanCode] = { ...exam, code: cleanCode };
                    }
                });
                if (Object.keys(this.teacherExamsMemoryCache).length > 0) {
                    this.writeTeacherExamIndex(this.teacherExamsMemoryCache);
                }
            } catch (e) {
                console.warn("Failed to hydrate teacher exams from IndexedDB:", e);
            }
            this.hasHydratedLocalExams = true;
            this.hydratePromise = null;
            return { ...this.teacherExamsMemoryCache };
        })();
        return this.hydratePromise;
    }

    getLocalTeacherExams(): Record<string, Exam> {
        this.migrateLegacyLocalStorageCache();
        return { ...this.teacherExamsMemoryCache };
    }

    saveLocalTeacherExam(exam: Exam, options?: { pendingSync?: boolean }) {
        try {
            const cleanCode = this.normalizeExamCode(exam?.code);
            if (typeof window === 'undefined' || !cleanCode) return;
            if (this.isRecentlyDeleted(cleanCode)) return;
            this.migrateLegacyLocalStorageCache();
            if (exam.code !== cleanCode && this.teacherExamsMemoryCache[exam.code]) {
                delete this.teacherExamsMemoryCache[exam.code];
            }
            const existingLocal = this.teacherExamsMemoryCache[cleanCode];
            const incomingValid = !exam.questionsDeferred && hasValidExamQuestions(exam.questions);
            const existingValid = Boolean(existingLocal && !existingLocal.questionsDeferred && hasValidExamQuestions(existingLocal.questions));
            const shouldPreserveExistingQuestions =
                existingValid &&
                (Boolean(exam.questionsDeferred) || !hasValidExamQuestions(exam.questions)) &&
                !(exam.status === 'DRAFT' && exam.questionsDeferred === false && Array.isArray(exam.questions) && exam.questions.length === 0);

            const normalizedToSave: Exam = shouldPreserveExistingQuestions && existingLocal
                ? {
                    ...exam,
                    code: cleanCode,
                    questions: existingLocal.questions,
                    questionsDeferred: false,
                }
                : {
                    ...exam,
                    code: cleanCode,
                    questionsDeferred: incomingValid ? false : Boolean(exam.questionsDeferred || !hasValidExamQuestions(exam.questions)),
                };

            this.teacherExamsMemoryCache[cleanCode] = normalizedToSave;
            if (options?.pendingSync === true) {
                this.teacherExamPendingSyncSet.add(cleanCode);
                this.teacherExamSyncedKnownSet.delete(cleanCode);
            } else if (options?.pendingSync === false) {
                this.teacherExamPendingSyncSet.delete(cleanCode);
                this.teacherExamSyncedKnownSet.add(cleanCode);
            }
            this.writeTeacherExamIndex(this.teacherExamsMemoryCache);
            offlineService.saveLocalProgress(`${ExamService.TEACHER_EXAM_IDB_PREFIX}${cleanCode}`, this.teacherExamsMemoryCache[cleanCode]).catch((err) => {
                console.warn("Failed to persist exam to IndexedDB:", err);
            });
        } catch (e) {
            console.warn("Failed to persist exam to local cache:", e);
        }
    }

    private markLocalTeacherExamSynced(code: string) {
        const cleanCode = this.normalizeExamCode(code);
        if (!cleanCode) return;
        this.teacherExamPendingSyncSet.delete(cleanCode);
        this.teacherExamSyncedKnownSet.add(cleanCode);
        this.writeTeacherExamIndex(this.teacherExamsMemoryCache);
    }

    private async pruneStaleLocalTeacherExam(code: string): Promise<void> {
        try {
            const cleanCode = this.normalizeExamCode(code);
            if (!cleanCode) return;
            delete this.teacherExamsMemoryCache[cleanCode];
            if (code && code !== cleanCode) {
                delete this.teacherExamsMemoryCache[code];
            }
            this.teacherExamPendingSyncSet.delete(cleanCode);
            this.teacherExamSyncedKnownSet.delete(cleanCode);
            this.writeTeacherExamIndex(this.teacherExamsMemoryCache);
            const removals: Promise<unknown>[] = [
                offlineService.clearLocalProgress(`${ExamService.TEACHER_EXAM_IDB_PREFIX}${cleanCode}`),
            ];
            if (code && code !== cleanCode) {
                removals.push(offlineService.clearLocalProgress(`${ExamService.TEACHER_EXAM_IDB_PREFIX}${code}`));
            }
            await Promise.allSettled(removals);
        } catch (e) {
            console.warn("Failed to prune stale exam from local cache:", e);
        }
    }

    async removeLocalTeacherExam(code: string): Promise<void> {
        const cleanCode = this.normalizeExamCode(code);
        if (!cleanCode) return;
        this.markRecentlyDeleted(cleanCode);
        await this.pruneStaleLocalTeacherExam(cleanCode);
        if (code && code !== cleanCode) {
            await this.pruneStaleLocalTeacherExam(code);
        }
    }

    private withQuestionCountMetadata(config: ExamConfig, questions: Question[]): ExamConfig {
        const list = Array.isArray(questions) ? questions : [];
        const scorableCount = list.filter((q) => q?.questionType !== 'INFO').length;
        return {
            ...(config || ({} as ExamConfig)),
            totalQuestionCount: list.length,
            scorableQuestionCount: scorableCount,
        };
    }

    async getExams(profile?: TeacherProfile, options?: { includeQuestions?: boolean }): Promise<Record<string, Exam>> {
        if (profile && (profile.accountType === 'super_admin' || profile.accountType === 'admin_sekolah')) {
            const verified = await authService.getCurrentUser();
            if (!verified || verified.accountType !== profile.accountType) {
                console.warn("Security Alert: Profile mismatch detected in getExams. Enforcing server-side profile.");
                profile = verified || undefined;
            }
        }

        const includeQuestions = options?.includeQuestions ?? true;
        const selectColumns = includeQuestions
            ? 'code, author_id, school, config, questions, status, created_at'
            : 'code, author_id, school, config, status, created_at';

        const localExams = await this.getLocalTeacherExamsAsync();

        let query = supabase.from('exams').select(selectColumns);

        if (profile) {
            if (profile.accountType === 'super_admin') {
                // No Filter
            } else if (profile.accountType === 'admin_sekolah' && profile.school) {
                const escapedSchool = String(profile.school).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
                const safeAuthorId = String(profile.id || '').replace(/[^a-zA-Z0-9_-]/g, '');
                query = query.or(`school.eq."${escapedSchool}",author_id.eq.${safeAuthorId}`);
            } else {
                query = query.eq('author_id', profile.id);
            }
        }

        const PAGE_SIZE = 1000;
        const MAX_PAGES = 50;
        const pagedRows: unknown[] = [];
        let error: unknown = null;
        let from = 0;

        for (let page = 0; page < MAX_PAGES; page++) {
            const { data: pageData, error: pageError } = await query
                .order('created_at', { ascending: false })
                .order('code', { ascending: true })
                .range(from, from + PAGE_SIZE - 1);

            if (pageError) {
                error = pageError;
                break;
            }
            if (!Array.isArray(pageData) || pageData.length === 0) {
                break;
            }
            pagedRows.push(...pageData);
            if (pageData.length < PAGE_SIZE) {
                break;
            }
            from += PAGE_SIZE;
        }

        const data = error ? null : pagedRows;
        const serverFetchSucceeded = !error && Array.isArray(data);

        const examMap: Record<string, Exam> = {};
        const serverCodesUpper = new Set<string>();
        if (serverFetchSucceeded) {
            (data as unknown as Record<string, unknown>[]).forEach((row) => {
                const rawCode = String(row.code || '');
                const cleanCode = this.normalizeExamCode(rawCode);
                if (!cleanCode || this.isRecentlyDeleted(cleanCode)) return;
                serverCodesUpper.add(cleanCode);
                const config = row.config as ExamConfig;
                const status = row.status as 'DRAFT' | 'PUBLISHED';
                const serverVersion = typeof config?.version === 'number' ? config.version : undefined;

                if (includeQuestions) {
                    examMap[rawCode] = {
                        code: rawCode,
                        authorId: row.author_id as string,
                        authorSchool: row.school as string,
                        config,
                        questions: (row.questions as Question[]) || [],
                        questionsDeferred: false,
                        status,
                        version: serverVersion,
                        createdAt: row.created_at as string,
                    };
                } else {
                    const localMatch = localExams[cleanCode] || localExams[rawCode];
                    const localVersion = typeof localMatch?.config?.version === 'number'
                        ? localMatch.config.version
                        : localMatch?.version;
                    const canReuseLocalQuestions = Boolean(
                        localMatch &&
                        !localMatch.questionsDeferred &&
                        hasValidExamQuestions(localMatch.questions) &&
                        localMatch.status === status &&
                        (serverVersion === undefined || serverVersion === localVersion)
                    );

                    examMap[rawCode] = {
                        code: rawCode,
                        authorId: row.author_id as string,
                        authorSchool: row.school as string,
                        config,
                        questions: canReuseLocalQuestions ? localMatch.questions : [],
                        questionsDeferred: !canReuseLocalQuestions,
                        status,
                        version: serverVersion,
                        createdAt: row.created_at as string,
                    };
                }
            });
        } else if (error) {
            console.error("Error fetching exams from Supabase:", error);
        }

        // Merge local teacher exams safely:
        // - When server fetch succeeds, ONLY restore unsynced local drafts / failed saves so deleted or archived exams NEVER resurrect.
        // - Stale server-backed entries (e.g. PUBLISHED exams removed from SQL) are pruned automatically from local cache.
        // - When offline / server fetch fails, preserve all non-tombstoned local exams for resilience.
        const staleCodesToPrune: string[] = [];
        Object.values(localExams).forEach((localExam) => {
            const cleanCode = this.normalizeExamCode(localExam?.code);
            if (!cleanCode || this.isRecentlyDeleted(cleanCode)) return;

            const isMatch = !profile ||
                profile.accountType === 'super_admin' ||
                localExam.authorId === profile.id ||
                (profile.accountType === 'admin_sekolah' && localExam.authorSchool === profile.school);

            if (!isMatch) return;

            if (serverFetchSucceeded) {
                if (serverCodesUpper.has(cleanCode)) {
                    return;
                }
                const isPendingSync = this.teacherExamPendingSyncSet.has(cleanCode);
                const wasExplicitlySynced = this.teacherExamSyncedKnownSet.has(cleanCode);
                const shouldKeepUnsyncedDraft = isPendingSync || (localExam.status === 'DRAFT' && !wasExplicitlySynced);

                if (shouldKeepUnsyncedDraft) {
                    examMap[localExam.code] = localExam;
                } else {
                    staleCodesToPrune.push(cleanCode);
                }
            } else if (!examMap[localExam.code]) {
                examMap[localExam.code] = localExam;
            }
        });

        if (staleCodesToPrune.length > 0) {
            await Promise.allSettled(staleCodesToPrune.map((c) => this.pruneStaleLocalTeacherExam(c)));
        }

        return examMap;
    }

    async ensureExamQuestions(exam: Exam, options?: { refreshConfig?: boolean }): Promise<Exam> {
        if (!exam?.code) return exam;
        const refreshConfig = Boolean(options?.refreshConfig);
        if (!refreshConfig && !exam.questionsDeferred && hasValidExamQuestions(exam.questions)) {
            return exam;
        }

        const cleanCode = exam.code.trim().toUpperCase();
        const targetVersion = typeof exam.config?.version === 'number' ? exam.config.version : exam.version;
        const localExams = await this.getLocalTeacherExamsAsync();
        const localMatch = localExams[cleanCode];

        if (
            !refreshConfig &&
            localMatch &&
            !localMatch.questionsDeferred &&
            hasValidExamQuestions(localMatch.questions)
        ) {
            const localVersion = typeof localMatch.config?.version === 'number'
                ? localMatch.config.version
                : localMatch.version;
            if ((targetVersion === undefined || localVersion === targetVersion) && localMatch.status === exam.status) {
                return {
                    ...exam,
                    ...localMatch,
                    questions: localMatch.questions,
                    questionsDeferred: false,
                };
            }
        }

        try {
            const needQuestions =
                Boolean(exam.questionsDeferred) ||
                !hasValidExamQuestions(exam.questions);

            const selectColumns = needQuestions
                ? 'code, author_id, school, config, questions, status, created_at'
                : 'code, author_id, school, config, status, created_at';

            const [{ data, error }, freshMeta] = await Promise.all([
                supabase
                    .from('exams')
                    .select(selectColumns)
                    .eq('code', cleanCode)
                    .maybeSingle(),
                refreshConfig
                    ? fetch(
                          `/api/exam-content/${encodeURIComponent(cleanCode)}/meta?fresh=1&preview=${exam.status === 'DRAFT' ? 'true' : 'false'}`,
                          { cache: 'no-store' }
                      )
                          .then(async (r) => {
                              const ct = r.headers.get('content-type') || '';
                              if (!r.ok || !ct.includes('application/json')) return null;
                              return r.json();
                          })
                          .catch(() => null)
                    : Promise.resolve(null),
            ]);

            if (!error && data) {
                const dbConfig = ((data as any).config || exam.config || {}) as ExamConfig;
                let finalConfig = dbConfig;

                // If /meta?fresh=1 has supplemental school registrations (e.g. from Turso/registered_students)
                // not yet present in dbConfig, merge only genuineness new schools without resurrecting deleted classes/students.
                if (freshMeta && freshMeta.success && freshMeta.config) {
                    const metaCfg = freshMeta.config as Record<string, any>;
                    const effectiveHostSchool =
                        (data as any).school ||
                        (dbConfig as ExamConfig & { authorSchool?: string; schoolName?: string }).authorSchool ||
                        (dbConfig as ExamConfig & { authorSchool?: string; schoolName?: string }).schoolName;
                    const dbTargets = Array.isArray(dbConfig.targetClasses) ? dbConfig.targetClasses : [];
                    const removedTargets = Array.isArray(dbConfig.removedTargetClasses)
                        ? dbConfig.removedTargetClasses
                        : [];
                    const isRemovedByAuthor = (tag: string): boolean => {
                        const cleanTag = String(tag || '').trim();
                        if (!cleanTag || removedTargets.length === 0) return false;
                        return removedTargets.some((rt) =>
                            isSessionTargetTagEquivalent(String(rt || ''), cleanTag, effectiveHostSchool)
                        );
                    };

                    const metaTargets = Array.isArray(metaCfg.targetClasses) ? metaCfg.targetClasses : [];
                    const mergedTargets = [...dbTargets];
                    for (const mt of metaTargets) {
                        const cleanMt = String(mt || '').trim();
                        if (!cleanMt || isRemovedByAuthor(cleanMt)) continue;
                        if (
                            !mergedTargets.some((dt) =>
                                isSessionTargetTagEquivalent(String(dt || ''), cleanMt, effectiveHostSchool)
                            )
                        ) {
                            mergedTargets.push(cleanMt);
                        }
                    }

                    const dbStudents = Array.isArray(dbConfig.registeredStudents) ? dbConfig.registeredStudents : [];
                    const metaStudents = Array.isArray(metaCfg.registeredStudents) ? metaCfg.registeredStudents : [];
                    const dbSessions = Array.isArray(dbConfig.dailySessions) ? dbConfig.dailySessions : [];
                    const metaSessions = Array.isArray(metaCfg.dailySessions) ? metaCfg.dailySessions : [];

                    const dbKnowsSchool = (rawSchoolName?: string): boolean => {
                        const cleanSchool = String(rawSchoolName || '').trim().toLowerCase();
                        if (!cleanSchool) return false;
                        if (
                            dbTargets.some(
                                (tc) =>
                                    resolveSchoolAndClassFromTag(String(tc || ''), '').schoolName.toLowerCase() ===
                                    cleanSchool
                            )
                        ) {
                            return true;
                        }
                        if (
                            dbStudents.some(
                                (st: any) =>
                                    String(st?.schoolName || st?.school_name || '')
                                        .trim()
                                        .toLowerCase() === cleanSchool
                            )
                        ) {
                            return true;
                        }
                        return dbSessions.some((sess: any) => {
                            if (
                                Array.isArray(sess?.targetClasses) &&
                                sess.targetClasses.some(
                                    (tc: string) =>
                                        resolveSchoolAndClassFromTag(String(tc || ''), '').schoolName.toLowerCase() ===
                                        cleanSchool
                                )
                            ) {
                                return true;
                            }
                            const sessNameLower = String(sess?.name || '').trim().toLowerCase();
                            return (
                                Boolean(sessNameLower) &&
                                (sessNameLower === cleanSchool || sessNameLower.startsWith(`${cleanSchool} - `))
                            );
                        });
                    };

                    const studentKey = (st: any) =>
                        [
                            String(st?.schoolName || st?.school_name || '').trim().toLowerCase(),
                            String(st?.className || st?.class_name || '').trim().toLowerCase(),
                            String(st?.fullName || st?.student_name || '').trim().toLowerCase(),
                            String(st?.absentNumber ?? st?.absent_number ?? '').trim().replace(/^0+/, '').toLowerCase(),
                        ].join('|');

                    const mergedStudents = [...dbStudents];
                    const seenStudentKeys = new Set(dbStudents.map(studentKey));
                    for (const ms of metaStudents) {
                        const msSchool = String(ms?.schoolName || ms?.school_name || '').trim();
                        const belongsToRemoved = removedTargets.some((rt) =>
                            doesStudentBelongToTargetTag(ms, String(rt || ''), effectiveHostSchool, dbTargets)
                        );
                        if (belongsToRemoved) continue;
                        if (msSchool && dbKnowsSchool(msSchool)) continue;
                        if (!msSchool && dbStudents.length > 0) continue;
                        const k = studentKey(ms);
                        if (!seenStudentKeys.has(k)) {
                            seenStudentKeys.add(k);
                            mergedStudents.push(ms);
                        }
                    }

                    const dbSessionIds = new Set(dbSessions.map((s: any) => s?.id).filter(Boolean));
                    const extraSessions = metaSessions.filter((s: any) => {
                        if (!s?.id || dbSessionIds.has(s.id)) return false;
                        const sTargets = Array.isArray(s.targetClasses) ? s.targetClasses : [];
                        const activeSTargets = sTargets.filter((tc: string) => !isRemovedByAuthor(tc));
                        if (sTargets.length > 0 && activeSTargets.length === 0) return false;
                        const knowsAnyTargetSchool = activeSTargets.some((tc: string) => {
                            const res = resolveSchoolAndClassFromTag(String(tc || ''), '');
                            return res.schoolName ? dbKnowsSchool(res.schoolName) : false;
                        });
                        if (knowsAnyTargetSchool) return false;
                        return true;
                    });
                    const mergedSessions =
                        extraSessions.length > 0 ? [...dbSessions, ...extraSessions] : dbSessions;

                    finalConfig = {
                        ...dbConfig,
                        targetClasses: mergedTargets,
                        registeredStudents: mergedStudents,
                        dailySessions: mergedSessions,
                        enableDailyWindow:
                            mergedSessions.length > 0 ? true : dbConfig.enableDailyWindow,
                        collaborators: dbConfig.collaborators,
                    };
                }

                let resolvedQuestions: Question[] = hasValidExamQuestions((data as any).questions)
                    ? ((data as any).questions as Question[])
                    : hasValidExamQuestions(localMatch?.questions)
                      ? (localMatch?.questions as Question[])
                      : hasValidExamQuestions(exam.questions)
                        ? exam.questions
                        : [];

                if (!hasValidExamQuestions(resolvedQuestions)) {
                    try {
                        const offlineExam = (await offlineService.getLocalProgress(`offline_exam_${cleanCode}`)) as Exam | null;
                        if (offlineExam && hasValidExamQuestions(offlineExam.questions)) {
                            resolvedQuestions = offlineExam.questions;
                        }
                    } catch {
                        /* ignore */
                    }
                }

                const hasValidResolved = hasValidExamQuestions(resolvedQuestions);
                const hydrated: Exam = {
                    code: (data as any).code,
                    authorId: (data as any).author_id,
                    authorName: exam.authorName || (finalConfig as any)?.authorName,
                    authorSchool: (data as any).school,
                    config: finalConfig,
                    questions: resolvedQuestions,
                    questionsDeferred: !hasValidResolved,
                    status: (data as any).status as 'DRAFT' | 'PUBLISHED',
                    createdAt: (data as any).created_at,
                    version: typeof finalConfig?.version === 'number' ? finalConfig.version : exam.version,
                };
                if (hasValidResolved) {
                    this.saveLocalTeacherExam(hydrated, { pendingSync: false });
                }
                return hydrated;
            }
        } catch (err) {
            console.warn("ensureExamQuestions fetch failed, falling back to local cache:", err);
        }

        if (localMatch && hasValidExamQuestions(localMatch.questions)) {
            return {
                ...exam,
                questions: localMatch.questions,
                questionsDeferred: false,
            };
        }

        try {
            const offlineExam = (await offlineService.getLocalProgress(`offline_exam_${cleanCode}`)) as Exam | null;
            if (offlineExam && hasValidExamQuestions(offlineExam.questions)) {
                return {
                    ...exam,
                    questions: offlineExam.questions,
                    questionsDeferred: false,
                };
            }
        } catch {
            /* ignore */
        }

        return exam;
    }

    private toKisiKisiQuestionStubs(items: KisiKisiItem[]): Question[] {
        return items.map((item) => ({
            id: item.id,
            questionText: '',
            questionType: (item.questionType || 'MULTIPLE_CHOICE') as Question['questionType'],
            level: item.level,
            category: item.category,
            kisiKisi: item.kisiKisi,
        }));
    }

    async getExamKisiKisi(
        code: string,
        isPreview = false,
        fallbackExam?: Exam | null
    ): Promise<Question[]> {
        const cleanCode = (code || '').trim().toUpperCase();
        if (!cleanCode) return [];

        if (
            fallbackExam &&
            !fallbackExam.questionsDeferred &&
            Array.isArray(fallbackExam.questions) &&
            fallbackExam.questions.length > 0
        ) {
            return this.toKisiKisiQuestionStubs(
                extractSafeKisiKisiItems(fallbackExam.questions)
            );
        }

        // 1. Check local preview/teacher/cached bundles first
        try {
            if (isPreview && typeof window !== 'undefined') {
                const rawPreview = safeLocalStorage.getItem(`ujiancerdas_preview_exam_${cleanCode}`);
                if (rawPreview) {
                    const parsed = JSON.parse(rawPreview) as Exam;
                    if (Array.isArray(parsed?.questions) && parsed.questions.length > 0) {
                        return this.toKisiKisiQuestionStubs(
                            extractSafeKisiKisiItems(parsed.questions)
                        );
                    }
                }
            }
        } catch {
            /* ignore */
        }

        try {
            const localExams = await this.getLocalTeacherExamsAsync();
            const localMatch = localExams[cleanCode];
            if (
                localMatch &&
                !localMatch.questionsDeferred &&
                Array.isArray(localMatch.questions) &&
                localMatch.questions.length > 0
            ) {
                return this.toKisiKisiQuestionStubs(
                    extractSafeKisiKisiItems(localMatch.questions)
                );
            }
        } catch {
            /* ignore */
        }

        if (!isPreview) {
            try {
                const edgeBundle = (await offlineService.getLocalProgress(
                    `edge_bundle_${cleanCode}`
                )) as { questions?: Question[] } | null;
                if (Array.isArray(edgeBundle?.questions) && edgeBundle.questions.length > 0) {
                    return this.toKisiKisiQuestionStubs(
                        extractSafeKisiKisiItems(edgeBundle.questions)
                    );
                }

                const offlineExam = (await offlineService.getLocalProgress(
                    `offline_exam_${cleanCode}`
                )) as Exam | null;
                if (Array.isArray(offlineExam?.questions) && offlineExam.questions.length > 0) {
                    return this.toKisiKisiQuestionStubs(
                        extractSafeKisiKisiItems(offlineExam.questions)
                    );
                }
            } catch {
                /* ignore */
            }

            // 1b. Direct Read-Only Turso `turso_exam_kisi_kisi` table (unlocked, zero decryption, zero questions/options)
            try {
                if (await hydrateTursoClientConnectionConfig()) {
                    const tursoKisi = await fetchTursoPublicKisiKisi(cleanCode);
                    if (tursoKisi) {
                        return this.toKisiKisiQuestionStubs(tursoKisi.items);
                    }
                }
            } catch {
                /* fall through to Kisi-Kisi API */
            }
        }

        // 2. Primary network source: Safe public Kisi-Kisi API endpoint (reads Turso `turso_exam_kisi_kisi` first)
        try {
            const res = await fetch(
                `/api/exam-content/${encodeURIComponent(cleanCode)}/kisi-kisi?preview=${
                    isPreview ? 'true' : 'false'
                }`
            );
            const contentType = res.headers.get('content-type') || '';
            if (res.ok && contentType.includes('application/json')) {
                const json = await res.json();
                if (json?.tursoUrl) {
                    useTursoSessionStore.getState().setTursoUrl(String(json.tursoUrl));
                }
                if (json?.tursoReadToken) {
                    useTursoSessionStore.getState().setTursoReadToken(String(json.tursoReadToken));
                }
                if (json?.success && Array.isArray(json.items)) {
                    return this.toKisiKisiQuestionStubs(
                        extractSafeKisiKisiItems(json.items)
                    );
                }
            }
        } catch {
            /* fall through to RPC fallback */
        }

        // 3. Fallback: Security-definer Supabase RPC returning strictly non-sensitive Kisi-Kisi fields
        try {
            const { data: rpcData, error: rpcError } = await supabase.rpc(
                'get_exam_kisi_kisi',
                { p_exam_code: cleanCode }
            );
            if (!rpcError && rpcData && (rpcData as any).success) {
                const items = Array.isArray((rpcData as any).items)
                    ? (rpcData as any).items
                    : [];
                return this.toKisiKisiQuestionStubs(extractSafeKisiKisiItems(items));
            }
        } catch {
            /* fall through to authenticated fallback */
        }

        // 4. Fallback for signed-in exam owners / drafts when server role key & RPC are unavailable
        try {
            const { data: sessionData } = await supabase.auth.getSession();
            if (sessionData?.session?.user) {
                const { data: directRow, error: directErr } = await supabase
                    .from('exams')
                    .select('questions, status')
                    .eq('code', cleanCode)
                    .maybeSingle();
                if (!directErr && Array.isArray(directRow?.questions)) {
                    if (directRow.status !== 'DRAFT' || isPreview) {
                        return this.toKisiKisiQuestionStubs(
                            extractSafeKisiKisiItems(directRow.questions)
                        );
                    }
                }
            }
        } catch {
            /* ignore */
        }

        return [];
    }

    async checkLiveExamStatusForStudent(code: string): Promise<{ status?: string; config?: ExamConfig } | null> {
        const cleanCode = (code || '').trim().toUpperCase();
        if (!cleanCode) return null;

        // 1. Primary: Direct Read-Only Turso `turso_exam_kisi_kisi` poll (unlocked metadata only, zero decryption, zero Supabase egress)
        if (await hydrateTursoClientConnectionConfig()) {
            try {
                const pubMeta = await fetchTursoPublicExamMeta(cleanCode);
                if (pubMeta) {
                    if (pubMeta.status === 'closed') {
                        return {
                            status: 'closed',
                            config: { ...pubMeta.config, isFinished: true } as ExamConfig,
                        };
                    }
                    return {
                        status: pubMeta.status,
                        config: pubMeta.config,
                    };
                }

                // Legacy fallback: check closed state on turso_exams metadata column without downloading/decrypting payload
                const legacyMeta = await fetchTursoExamMeta(cleanCode);
                if (legacyMeta?.status === 'closed') {
                    return { status: 'closed', config: { isFinished: true } as ExamConfig };
                }
            } catch {
                /* fall through to Vercel Edge */
            }
        }

        // 2. Fallback: Vercel Edge meta
        const edgeMeta = await this.fetchEdgeMeta(cleanCode, false);
        if (edgeMeta.ok && edgeMeta.data) {
            return {
                status: edgeMeta.data.status,
                config: edgeMeta.data.config,
            };
        }

        // 3. Fallback: Sanitized metadata RPC (never reads raw collaborator tokens from anon)
        const { data: pubMetaData, error: pubMetaError } = await supabase.rpc('get_exam_public_metadata', {
            p_exam_code: cleanCode,
        });
        if (!pubMetaError) {
            const metaRow = pubMetaData as { status?: string; config?: ExamConfig } | null;
            if (!metaRow?.config) return null;
            return {
                status: metaRow.status || 'PUBLISHED',
                config: this.sanitizeConfigForStudent(metaRow.config, metaRow.status),
            };
        }

        // Legacy fallback when RPC is not yet installed on older Supabase schemas
        const { data, error } = await supabase
            .from('exams')
            .select('status, config')
            .eq('code', cleanCode)
            .maybeSingle();

        if (error || !data) return null;
        return {
            status: data.status as string,
            config: this.sanitizeConfigForStudent(data.config as ExamConfig, data.status as string),
        };
    }

    async getExamForStudent(
        code: string,
        studentId?: string,
        isPreview = false,
        preferredQOrderRaw?: string | null,
    ): Promise<Exam | null> {
        const cleanCode = (code || '').trim().toUpperCase();

        // 0. FAST PATH FOR PREVIEW MODE (0ms latency, resilient against any DB schema/network issues)
        if (isPreview) {
            try {
                if (typeof window !== 'undefined') {
                    const previewCacheKey = `ujiancerdas_preview_exam_${cleanCode}`;
                    const rawPreview = safeLocalStorage.getItem(previewCacheKey);
                    if (rawPreview) {
                        const parsed = JSON.parse(rawPreview) as Exam;
                        if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
                            return this.sanitizeExamForStudent(parsed, studentId, true, preferredQOrderRaw);
                        }
                    }
                }
            } catch (e) {
                console.warn("Preview cache check failed:", e);
            }

            const localExams = await this.getLocalTeacherExamsAsync();
            if (localExams[cleanCode] && Array.isArray(localExams[cleanCode].questions) && localExams[cleanCode].questions.length > 0) {
                return this.sanitizeExamForStudent(localExams[cleanCode], studentId, true, preferredQOrderRaw);
            }
        }

        // 1. FAST PATH: Check Schedule / Pre-login (unlocked `turso_exam_kisi_kisi` first, never downloads/decrypts questions)
        if (studentId === 'check_schedule') {
            if (await hydrateTursoClientConnectionConfig()) {
                try {
                    const pubMeta = await fetchTursoPublicExamMeta(cleanCode);
                    if (pubMeta) {
                        return {
                            code: pubMeta.code,
                            authorName: (pubMeta.config as any)?.authorName || 'Pengajar',
                            authorSchool: (pubMeta.config as any)?.authorSchool || undefined,
                            config: pubMeta.config,
                            questions: [],
                            questionsDeferred: true,
                            status: pubMeta.status as any,
                            version: pubMeta.version,
                        };
                    }
                } catch {
                    /* fall through to Edge meta */
                }
            }

            const edgeMeta = await this.fetchEdgeMeta(cleanCode, isPreview);
            if (edgeMeta.errorCode === 'EXAM_IS_DRAFT' && !isPreview) {
                throw new Error("EXAM_IS_DRAFT");
            }
            if (edgeMeta.ok && edgeMeta.data) {
                if (edgeMeta.data.status === 'DRAFT' && !isPreview) {
                    throw new Error("EXAM_IS_DRAFT");
                }
                return {
                    code: edgeMeta.data.code,
                    authorId: edgeMeta.data.authorId,
                    authorName: edgeMeta.data.authorName || 'Pengajar',
                    authorSchool: edgeMeta.data.authorSchool,
                    config: edgeMeta.data.config,
                    questions: [],
                    questionsDeferred: true,
                    status: edgeMeta.data.status as 'DRAFT' | 'PUBLISHED',
                    version: edgeMeta.data.version
                };
            }

            // Fallback to Supabase/local cache only if Edge meta was unavailable or missed
            let scheduleData: any = null;
            let scheduleError: any = null;
            try {
                const res = await supabase
                    .from('exams')
                    .select('code, author_id, school, config, status, created_at')
                    .eq('code', cleanCode)
                    .maybeSingle();
                scheduleData = res.data;
                scheduleError = res.error;
            } catch (e) {
                scheduleError = e;
            }

            if (scheduleError || !scheduleData) {
                const localExams = await this.getLocalTeacherExamsAsync();
                if (localExams[cleanCode]) {
                    const local = localExams[cleanCode];
                    return {
                        code: local.code,
                        authorId: local.authorId,
                        authorName: local.authorName || (local.config as any)?.authorName || 'Pengajar',
                        authorSchool: local.authorSchool,
                        config: local.config,
                        questions: [],
                        questionsDeferred: true,
                        status: local.status,
                        version: local.config?.version || 1
                    };
                }
                throw new Error("EXAM_NOT_FOUND");
            }
            if (scheduleData.status === 'DRAFT' && !isPreview) throw new Error("EXAM_IS_DRAFT");

            return {
                code: scheduleData.code,
                authorId: scheduleData.author_id,
                authorName: scheduleData.author_name || scheduleData.config?.authorName || 'Pengajar',
                authorSchool: scheduleData.school,
                config: this.sanitizeConfigForStudent(scheduleData.config, scheduleData.status),
                questions: [],
                questionsDeferred: true,
                status: scheduleData.status,
                version: scheduleData.config?.version || 1
            };
        }

        // 2. Fetch exam metadata & allowed config (Turso first, then Vercel Edge, then Supabase)
        let metaData: {
            code: string;
            authorId?: string;
            authorName?: string;
            authorSchool?: string;
            config: ExamConfig;
            status: 'DRAFT' | 'PUBLISHED';
            version: number;
        } | null = null;
        let preloadedTursoQuestions: Question[] | null = null;

        if (!isPreview && (await hydrateTursoClientConnectionConfig())) {
            try {
                const pubMeta = await fetchTursoPublicExamMeta(cleanCode);
                if (pubMeta && pubMeta.status !== 'closed') {
                    metaData = {
                        code: pubMeta.code,
                        authorName: (pubMeta.config as any)?.authorName || 'Pengajar',
                        authorSchool: (pubMeta.config as any)?.authorSchool || undefined,
                        config: pubMeta.config,
                        status: pubMeta.status as 'DRAFT' | 'PUBLISHED',
                        version: pubMeta.version,
                    };
                    const localCached = await offlineService.getLocalProgress(`edge_bundle_${cleanCode}`) as {
                        version?: number;
                        questions?: Question[];
                    } | null;
                    if (
                        localCached &&
                        localCached.version === pubMeta.version &&
                        Array.isArray(localCached.questions) &&
                        localCached.questions.length > 0 &&
                        !hasMissingAudioStimulusData(localCached.questions)
                    ) {
                        preloadedTursoQuestions = localCached.questions;
                    }
                }
            } catch {
                /* fall through to Edge meta */
            }
        }

        if (!metaData) {
            const edgeMeta = await this.fetchEdgeMeta(cleanCode, isPreview);
            if (edgeMeta.errorCode === 'EXAM_IS_DRAFT' && !isPreview) {
                throw new Error("EXAM_IS_DRAFT");
            }
            if (edgeMeta.ok && edgeMeta.data) {
                metaData = {
                    code: edgeMeta.data.code,
                    authorId: edgeMeta.data.authorId,
                    authorName: edgeMeta.data.authorName || 'Pengajar',
                    authorSchool: edgeMeta.data.authorSchool,
                    config: edgeMeta.data.config,
                    status: edgeMeta.data.status as 'DRAFT' | 'PUBLISHED',
                    version: edgeMeta.data.version
                };
            } else {
                // Fallback: Query safe metadata columns from Supabase if Edge meta did not succeed
                try {
                    const metaRes = await supabase
                        .from('exams')
                        .select('code, author_id, school, config, status, created_at')
                        .eq('code', cleanCode)
                        .maybeSingle();

                    if (!metaRes.error && metaRes.data) {
                        metaData = {
                            code: metaRes.data.code,
                            authorId: metaRes.data.author_id,
                            authorName: (metaRes.data.config as any)?.authorName || 'Pengajar',
                            authorSchool: metaRes.data.school,
                            config: this.sanitizeConfigForStudent(metaRes.data.config, metaRes.data.status),
                            status: metaRes.data.status,
                            version: (metaRes.data.config && typeof (metaRes.data.config as any).version === 'number')
                                ? (metaRes.data.config as any).version
                                : 1,
                        };
                    }
                } catch { /* ignore */ }
            }
        }

        if (!metaData) {
            try {
                if (typeof window !== 'undefined') {
                    const rawPreview = safeLocalStorage.getItem(`ujiancerdas_preview_exam_${cleanCode}`);
                    if (rawPreview) {
                        const parsed = JSON.parse(rawPreview) as Exam;
                        return this.sanitizeExamForStudent(parsed, studentId, isPreview, preferredQOrderRaw);
                    }
                }
            } catch { /* ignore */ }

            const offlineExam = await offlineService.getLocalProgress(`offline_exam_${cleanCode}`) as Exam | null;
            if (offlineExam) {
                return this.sanitizeExamForStudent(offlineExam, studentId, isPreview, preferredQOrderRaw);
            }
            const edgeBundle = await offlineService.getLocalProgress(`edge_bundle_${cleanCode}`) as {
                config?: ExamConfig;
                questions?: Question[];
                version?: number;
            } | null;
            if (edgeBundle && edgeBundle.config && Array.isArray(edgeBundle.questions) && edgeBundle.questions.length > 0) {
                const reconstructed: Exam = {
                    code: cleanCode,
                    config: edgeBundle.config,
                    questions: edgeBundle.questions,
                    status: edgeBundle.config.isFinished ? 'closed' : 'PUBLISHED',
                    version: edgeBundle.version || 1,
                };
                return this.sanitizeExamForStudent(reconstructed, studentId, isPreview, preferredQOrderRaw);
            }
            const localExams = await this.getLocalTeacherExamsAsync();
            if (localExams[cleanCode]) {
                return this.sanitizeExamForStudent(localExams[cleanCode], studentId, isPreview, preferredQOrderRaw);
            }
            throw new Error("EXAM_NOT_FOUND");
        }

        if (metaData.status === 'DRAFT' && !isPreview) throw new Error("EXAM_IS_DRAFT");

        const examVersion = metaData.version || 1;
        let loadedQuestions: Question[] = [];
        let resolvedConfig: ExamConfig = metaData.config;

        // 3. Check preloaded Turso questions or IndexedDB local cache matching current version
        const localCacheKey = `edge_bundle_${cleanCode}`;
        const localCached = await offlineService.getLocalProgress(localCacheKey) as {
            version: number;
            config?: ExamConfig;
            questions: Question[];
        } | null;

        const hasUsableLocalCache = Boolean(
            localCached &&
            localCached.version === examVersion &&
            Array.isArray(localCached.questions) &&
            localCached.questions.length > 0 &&
            !hasMissingAudioStimulusData(localCached.questions)
        );
        let staleAudioFallback: Question[] | null = null;
        let forceFreshOrigin = Boolean(
            localCached &&
            localCached.version === examVersion &&
            Array.isArray(localCached.questions) &&
            hasMissingAudioStimulusData(localCached.questions)
        );

        if (
            Array.isArray(preloadedTursoQuestions) &&
            preloadedTursoQuestions.length > 0 &&
            !hasMissingAudioStimulusData(preloadedTursoQuestions)
        ) {
            loadedQuestions = preloadedTursoQuestions;
        } else if (hasUsableLocalCache && localCached) {
            loadedQuestions = localCached.questions;
            if (!resolvedConfig && localCached.config) {
                resolvedConfig = localCached.config;
            }
        } else {
            // 4. Download complete student package (Turso decrypted bundle first, then Vercel Edge CDN)
            if (!isPreview && (await ensureTursoClientReady(cleanCode))) {
                try {
                    const decrypted = await fetchAndDecryptTursoExamBundle(cleanCode, { isPreview: false });
                    if (decrypted?.errorCode === 'EXAM_NOT_STARTED_YET') {
                        throw new Error('EXAM_NOT_STARTED_YET');
                    }
                    if (decrypted?.bundle && Array.isArray(decrypted.bundle.questions) && decrypted.bundle.questions.length > 0) {
                        if (decrypted.bundle.config) {
                            resolvedConfig = decrypted.bundle.config;
                        }
                        if (hasMissingAudioStimulusData(decrypted.bundle.questions)) {
                            // Stale Turso payload created before listeningScript retention fix: heal from origin /test?fresh=1
                            staleAudioFallback = decrypted.bundle.questions;
                            forceFreshOrigin = true;
                        } else {
                            loadedQuestions = decrypted.bundle.questions;
                            await offlineService.saveLocalProgress(localCacheKey, {
                                version: decrypted.bundle.version || examVersion,
                                config: resolvedConfig,
                                questions: loadedQuestions,
                                savedAt: Date.now()
                            });
                        }
                    }
                } catch (tursoErr: any) {
                    if (tursoErr?.message === 'EXAM_NOT_STARTED_YET') {
                        throw tursoErr;
                    }
                }
            }

            if (loadedQuestions.length === 0) {
                try {
                    const testHeaders: Record<string, string> = {};
                    if (isPreview) {
                        try {
                            const { data: sessionData } = await supabase.auth.getSession();
                            const bearer = sessionData?.session?.access_token;
                            if (bearer) {
                                testHeaders['Authorization'] = `Bearer ${bearer}`;
                            }
                        } catch {
                            /* ignore */
                        }
                    }
                    const freshSuffix = forceFreshOrigin ? '&fresh=1' : '';
                    const response = await fetch(
                        `/api/exam-content/${cleanCode}/test?v=${examVersion}&preview=${isPreview}${freshSuffix}`,
                        {
                            ...(Object.keys(testHeaders).length > 0 ? { headers: testHeaders } : {}),
                            ...(forceFreshOrigin ? { cache: 'no-store' as RequestCache } : {}),
                        }
                    );
                    const contentType = response.headers.get('content-type') || '';
                    if (contentType.includes('application/json')) {
                        const json = await response.json();
                        if (response.status === 403 && json?.error === 'EXAM_NOT_STARTED_YET') {
                            throw new Error('EXAM_NOT_STARTED_YET');
                        }
                        if (response.ok && json.success && Array.isArray(json.questions)) {
                            loadedQuestions = json.questions;
                            if (json.config) {
                                resolvedConfig = json.config as ExamConfig;
                            }
                            await offlineService.saveLocalProgress(localCacheKey, {
                                version: examVersion,
                                config: resolvedConfig,
                                questions: loadedQuestions,
                                savedAt: Date.now()
                            });
                        }
                    }
                } catch (edgeErr: any) {
                    if (edgeErr?.message === 'EXAM_NOT_STARTED_YET') {
                        throw edgeErr;
                    }
                    console.warn("Edge CDN fetch error, checking fallback caches:", edgeErr);
                }
            }

            // Fallback 1: Direct Supabase query ONLY if Edge failed (will gracefully no-op for restricted anon role)
            if (loadedQuestions.length === 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
                try {
                    const { data: directExam, error: directErr } = await supabase
                        .from('exams')
                        .select('questions, status')
                        .eq('code', cleanCode)
                        .maybeSingle();

                    if (!directErr && directExam && Array.isArray(directExam.questions)) {
                        if (directExam.status === 'DRAFT' && !isPreview) {
                            throw new Error("EXAM_IS_DRAFT");
                        }
                        if (!isPreview) {
                            const gate = evaluateExamContentScheduleGate(resolvedConfig, directExam.status);
                            if (!gate.allowed) {
                                throw new Error(gate.reason || "EXAM_NOT_STARTED_YET");
                            }
                        }
                        const rawQs = directExam.questions as Question[];
                        loadedQuestions = isPreview
                            ? rawQs
                            : rawQs.map(q => this.stripAnswersFromQuestion(q));

                        if (loadedQuestions.length > 0) {
                            await offlineService.saveLocalProgress(localCacheKey, {
                                version: examVersion,
                                config: resolvedConfig,
                                questions: loadedQuestions,
                                savedAt: Date.now()
                            });
                        }
                    }
                } catch (directFallbackErr: any) {
                    if (
                        directFallbackErr?.message === 'EXAM_IS_DRAFT' ||
                        directFallbackErr?.message === 'EXAM_NOT_STARTED_YET'
                    ) {
                        throw directFallbackErr;
                    }
                    console.warn("Supabase direct fallback error, checking local caches:", directFallbackErr);
                }
            }

            // Fallback 2: Check local cached/teacher questions if both Edge & direct DB failed
            if (loadedQuestions.length === 0) {
                const localExams = await this.getLocalTeacherExamsAsync();
                if (localExams[cleanCode] && Array.isArray(localExams[cleanCode].questions) && localExams[cleanCode].questions.length > 0) {
                    loadedQuestions = isPreview ? localExams[cleanCode].questions : localExams[cleanCode].questions.map(q => this.stripAnswersFromQuestion(q));
                } else if (staleAudioFallback && staleAudioFallback.length > 0) {
                    loadedQuestions = staleAudioFallback;
                } else if (localCached && Array.isArray(localCached.questions) && localCached.questions.length > 0) {
                    loadedQuestions = localCached.questions;
                } else {
                    const offlineExam = await offlineService.getLocalProgress(`offline_exam_${cleanCode}`) as Exam | null;
                    if (offlineExam && Array.isArray(offlineExam.questions) && offlineExam.questions.length > 0) {
                        loadedQuestions = isPreview ? offlineExam.questions : offlineExam.questions.map(q => this.stripAnswersFromQuestion(q));
                    }
                }
            }

            if (loadedQuestions.length === 0 && !isPreview) {
                const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
                throw new Error(isOffline ? 'OFFLINE_NO_LOCAL_EXAM' : 'EDGE_CONTENT_UNAVAILABLE');
            }
        }

        const exam: Exam = {
            code: metaData.code,
            authorId: metaData.authorId,
            authorName: metaData.authorName || (resolvedConfig as any)?.authorName || 'Pengajar',
            authorSchool: metaData.authorSchool,
            config: resolvedConfig,
            questions: loadedQuestions,
            status: metaData.status,
            version: examVersion
        };

        // Persist complete exam object locally for offline support
        await offlineService.saveLocalProgress(`offline_exam_${cleanCode}`, exam);

        const includeAnswers = false;

        return this.sanitizeExamForStudent(exam, studentId, includeAnswers, preferredQOrderRaw);
    }

    /**
     * Fetch latest sanitized question bundle for live mid-exam updates (IndexedDB -> Turso -> Edge CDN -> Supabase)
     */
    async fetchLatestQuestionsBundleForStudent(code: string, version: number): Promise<Question[] | null> {
        const cleanCode = (code || '').trim().toUpperCase();
        if (!cleanCode) return null;

        let staleAudioFallback: Question[] | null = null;
        let forceFreshOrigin = false;

        try {
            const cached = await offlineService.getLocalProgress(`edge_bundle_${cleanCode}`) as {
                version?: number;
                questions?: Question[];
            } | null;
            if (cached && cached.version === version && Array.isArray(cached.questions) && cached.questions.length > 0) {
                if (hasMissingAudioStimulusData(cached.questions)) {
                    staleAudioFallback = cached.questions;
                    forceFreshOrigin = true;
                } else {
                    return cached.questions;
                }
            }
        } catch { /* ignore */ }

        if (await ensureTursoClientReady(cleanCode)) {
            try {
                const decrypted = await fetchAndDecryptTursoExamBundle(cleanCode, { isPreview: false });
                if (decrypted?.bundle && Array.isArray(decrypted.bundle.questions) && decrypted.bundle.questions.length > 0) {
                    if (hasMissingAudioStimulusData(decrypted.bundle.questions)) {
                        staleAudioFallback = decrypted.bundle.questions;
                        forceFreshOrigin = true;
                    } else {
                        await offlineService.saveLocalProgress(`edge_bundle_${cleanCode}`, {
                            version: decrypted.bundle.version || version,
                            config: decrypted.bundle.config,
                            questions: decrypted.bundle.questions,
                            savedAt: Date.now(),
                        });
                        return decrypted.bundle.questions;
                    }
                }
            } catch {
                /* fall through to Vercel Edge */
            }
        }

        try {
            const freshSuffix = forceFreshOrigin ? '&fresh=1' : '';
            const response = await fetch(
                `/api/exam-content/${cleanCode}/test?v=${version}${freshSuffix}`,
                forceFreshOrigin ? { cache: 'no-store' } : undefined
            );
            const contentType = response.headers.get('content-type') || '';
            if (response.ok && contentType.includes('application/json')) {
                const json = await response.json();
                if (json.success && Array.isArray(json.questions)) {
                    await offlineService.saveLocalProgress(`edge_bundle_${cleanCode}`, {
                        version: json.version || version,
                        config: json.config,
                        questions: json.questions,
                        savedAt: Date.now(),
                    });
                    return json.questions as Question[];
                }
            }
        } catch {
            // Fall through to Supabase fallback
        }

        try {
            const { data, error } = await supabase
                .from('exams')
                .select('questions, status')
                .eq('code', cleanCode)
                .maybeSingle();
            if (!error && data && data.status !== 'DRAFT' && Array.isArray(data.questions)) {
                return (data.questions as Question[]).map(q => this.stripAnswersFromQuestion(q));
            }
        } catch {
            // ignore
        }

        return staleAudioFallback;
    }

    /**
     * Fetch solutions and explanations with server-side authorization and zero-login ownership proof,
     * with guarded Supabase fallback if Edge endpoint is unavailable.
     */
    async getExamSolutions(
        code: string,
        studentId: string,
        proctorToken?: string,
        proof?: { deviceId?: string; resultId?: string | number }
    ): Promise<Record<string, any> | null> {
        const cleanCode = (code || '').trim().toUpperCase();
        try {
            const params = new URLSearchParams({
                studentId: studentId || '',
                token: proctorToken || '',
            });
            if (proof?.deviceId) params.set('deviceId', String(proof.deviceId));
            if (proof?.resultId !== undefined && proof?.resultId !== null) {
                params.set('resultId', String(proof.resultId));
            }
            const url = `/api/exam-content/${cleanCode}/solutions?${params.toString()}`;
            const res = await fetch(url);
            const contentType = res.headers.get('content-type') || '';
            if (res.ok && contentType.includes('application/json')) {
                const json = await res.json();
                if (json.success && json.solutions) {
                    return json.solutions;
                }
            } else if (res.status === 403) {
                return null;
            }
        } catch (e) {
            console.warn("Failed to fetch solutions from edge endpoint, trying Supabase fallback:", e);
        }

        // Guarded Supabase fallback when edge endpoint is unreachable/404/503
        try {
            const { data: examRow, error: examErr } = await supabase
                .from('exams')
                .select('config, questions')
                .eq('code', cleanCode)
                .maybeSingle();

            if (examErr || !examRow) return null;

            const cfg = (examRow.config || {}) as ExamConfig;
            const allowCorrectAnswer = Boolean(cfg.showCorrectAnswer);
            const allowSolutionSteps = Boolean(cfg.showSolutionSteps);
            const isSolutionsAllowed = allowCorrectAnswer || allowSolutionSteps;

            const trimmedProctorToken = String(proctorToken || '').trim();
            let isEditor = false;
            let authorized = false;
            if (trimmedProctorToken && Array.isArray(cfg.collaborators)) {
                isEditor = cfg.collaborators.some(
                    c =>
                        Boolean(c?.token) &&
                        String(c.token).trim() === trimmedProctorToken &&
                        c.role === 'editor'
                );
                authorized = isEditor;
            } else if (studentId && studentId !== 'monitor' && isSolutionsAllowed) {
                const { data: resultRow } = await supabase
                    .from('results')
                    .select('id, status, device_id, answers')
                    .eq('exam_code', cleanCode)
                    .eq('student_id', studentId)
                    .order('id', { ascending: false })
                    .limit(1)
                    .maybeSingle();

                if (resultRow && resultRow.status === 'completed') {
                    const dbDeviceId = String(resultRow.device_id || (resultRow.answers as Record<string, unknown> | null)?._deviceId || '').trim();
                    const dbResultId = resultRow.id ? String(resultRow.id) : '';
                    const providedDeviceId = String(proof?.deviceId || '').trim();
                    const providedResultId = proof?.resultId !== undefined && proof?.resultId !== null ? String(proof.resultId).trim() : '';

                    authorized = dbDeviceId
                        ? Boolean(providedDeviceId) && providedDeviceId === dbDeviceId
                        : Boolean(dbResultId) && Boolean(providedResultId) && providedResultId === dbResultId;
                }
            }

            if (!authorized || !Array.isArray(examRow.questions)) {
                return null;
            }

            const solutions: Record<string, any> = {};
            (examRow.questions as Question[]).forEach(q => {
                if (isEditor) {
                    solutions[q.id] = {
                        correctAnswer: q.correctAnswer,
                        explanation: q.explanation,
                        solutionSteps: q.solutionSteps,
                        trueFalseRows: q.trueFalseRows?.map(r => ({ text: r.text, answer: r.answer })),
                        matchingPairs: q.matchingPairs?.map(m => ({ left: m.left, right: m.right })),
                    };
                    return;
                }
                const entry: Record<string, any> = {};
                if (allowCorrectAnswer) {
                    entry.correctAnswer = q.correctAnswer;
                    if (q.trueFalseRows) {
                        entry.trueFalseRows = q.trueFalseRows.map(r => ({ text: r.text, answer: r.answer }));
                    }
                    if (q.matchingPairs) {
                        entry.matchingPairs = q.matchingPairs.map(m => ({ left: m.left, right: m.right }));
                    }
                }
                if (allowSolutionSteps) {
                    entry.explanation = q.explanation;
                    entry.solutionSteps = q.solutionSteps;
                }
                solutions[q.id] = entry;
            });
            return solutions;
        } catch {
            return null;
        }
    }

    /**
     * Subscribe to live exam version updates:
     * - Primary: Supabase Realtime channel (if enabled)
     * - Fallback: Staggered lightweight version polling (~3m + random jitter, <50 bytes)
     */
    subscribeToExamVersionUpdates(
        code: string,
        currentVersion: number,
        onUpdate: (newVersion: number) => void,
        disableRealtime = true
    ): () => void {
        const cleanCode = (code || '').trim().toUpperCase();
        let active = true;
        let latestKnownVersion = currentVersion;

        const notifyIfNewer = (ver: unknown) => {
            if (typeof ver === 'number' && ver > latestKnownVersion) {
                latestKnownVersion = ver;
                onUpdate(ver);
            }
        };

        // 1. Supabase Realtime Listener (ONLY when Realtime is explicitly enabled)
        const channel = !disableRealtime
            ? supabase
                .channel(`exam_live_version_${cleanCode}`)
                .on(
                    'postgres_changes',
                    {
                        event: 'UPDATE',
                        schema: 'public',
                        table: 'exams',
                        filter: `code=eq.${cleanCode}`
                    },
                    (payload: any) => {
                        notifyIfNewer(payload.new?.config?.version);
                    }
                )
                .subscribe()
            : null;

        // 2. Normal Mode Fallback: Staggered Periodic Check (Turso first -> Vercel Edge meta -> Supabase)
        const jitterMs = Math.floor(Math.random() * 20000) + 180000;
        const timerId = setInterval(async () => {
            if (!active) return;
            try {
                if (isTursoClientConfigured()) {
                    const tursoMeta = await fetchTursoExamMeta(cleanCode);
                    if (tursoMeta) {
                        notifyIfNewer(tursoMeta.version);
                        return;
                    }
                }

                const edgeMeta = await this.fetchEdgeMeta(cleanCode, false);
                if (edgeMeta.ok && edgeMeta.data) {
                    notifyIfNewer(edgeMeta.data.version);
                    return;
                }

                const { data: pubMetaData, error: pubMetaError } = await supabase.rpc(
                    'get_exam_public_metadata',
                    { p_exam_code: cleanCode }
                );
                if (!pubMetaError) {
                    const metaRow = pubMetaData as { config?: { version?: number } } | null;
                    notifyIfNewer(metaRow?.config?.version);
                    return;
                }

                const { data } = await supabase
                    .from('exams')
                    .select('config')
                    .eq('code', cleanCode)
                    .maybeSingle();

                notifyIfNewer((data?.config as any)?.version);
            } catch {
                /* silent fallback */
            }
        }, jitterMs);

        return () => {
            active = false;
            clearInterval(timerId);
            if (channel) {
                supabase.removeChannel(channel);
            }
        };
    }

    async getExamConfig(code: string): Promise<ExamConfig | null> {
        const cleanCode = (code || '').trim().toUpperCase();
        if (await hydrateTursoClientConnectionConfig()) {
            const pubMeta = await fetchTursoPublicExamMeta(cleanCode);
            if (pubMeta) {
                return pubMeta.status === 'closed'
                    ? { ...pubMeta.config, isFinished: true }
                    : pubMeta.config;
            }
        }
        const edgeMeta = await this.fetchEdgeMeta(cleanCode, false);
        if (edgeMeta.ok && edgeMeta.data?.config) {
            return edgeMeta.data.config;
        }
        const { data: pubMetaData, error: pubMetaError } = await supabase.rpc('get_exam_public_metadata', {
            p_exam_code: cleanCode,
        });
        if (!pubMetaError) {
            const metaRow = pubMetaData as { config?: ExamConfig; status?: string } | null;
            return metaRow?.config ? this.sanitizeConfigForStudent(metaRow.config, metaRow.status) : null;
        }
        const { data, error } = await supabase.from('exams').select('config').eq('code', cleanCode).maybeSingle();
        if (error || !data) return null;
        return this.sanitizeConfigForStudent(data.config);
    }

    async getExamConfigStatus(code: string): Promise<{ config: ExamConfig | null; isNetworkError: boolean }> {
        const cleanCode = (code || '').trim().toUpperCase();
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            const offlineExam = await offlineService.getLocalProgress(`offline_exam_${cleanCode}`) as Exam | null;
            return { config: offlineExam?.config || null, isNetworkError: true };
        }
        try {
            // 1. Primary: Read-Only `turso_exam_kisi_kisi` metadata (zero /key request, zero decryption, zero questions)
            if (await hydrateTursoClientConnectionConfig()) {
                const pubMeta = await fetchTursoPublicExamMeta(cleanCode);
                if (pubMeta) {
                    const resolvedConfig: ExamConfig =
                        pubMeta.status === 'closed'
                            ? { ...pubMeta.config, isFinished: true }
                            : pubMeta.config;
                    return { config: resolvedConfig, isNetworkError: false };
                }

                const legacyMeta = await fetchTursoExamMeta(cleanCode);
                if (legacyMeta?.status === 'closed') {
                    return { config: { isFinished: true } as ExamConfig, isNetworkError: false };
                }
            }

            // 2. Fallback: Read allowed exam config from Vercel Edge
            const edgeMeta = await this.fetchEdgeMeta(cleanCode, false);
            if (edgeMeta.ok && edgeMeta.data?.config) {
                const resolvedConfig: ExamConfig = edgeMeta.data.status === 'closed'
                    ? { ...edgeMeta.data.config, isFinished: true }
                    : edgeMeta.data.config;
                return { config: resolvedConfig, isNetworkError: false };
            }
            if (edgeMeta.errorCode === 'EXAM_IS_DRAFT') {
                return { config: null, isNetworkError: false };
            }

            // Fallback: Query sanitized metadata RPC (never reads raw collaborator tokens from anon)
            const { data: pubMetaData, error: pubMetaError } = await supabase.rpc('get_exam_public_metadata', {
                p_exam_code: cleanCode,
            });
            if (!pubMetaError) {
                const metaRow = pubMetaData as { config?: ExamConfig; status?: string } | null;
                if (!metaRow?.config) {
                    return { config: null, isNetworkError: false };
                }
                const resolvedConfig = this.sanitizeConfigForStudent(metaRow.config, metaRow.status);
                return { config: resolvedConfig, isNetworkError: false };
            }

            // Legacy fallback when RPC is not yet installed on older Supabase schemas
            const { data, error } = await supabase.from('exams').select('config, status').eq('code', cleanCode).maybeSingle();
            if (error) {
                const msg = String(error.message || '').toLowerCase();
                const isNet = !error.code || msg.includes('failed to fetch') || msg.includes('network');
                if (isNet) {
                    const offlineExam = await offlineService.getLocalProgress(`offline_exam_${cleanCode}`) as Exam | null;
                    return { config: offlineExam?.config || null, isNetworkError: true };
                }
                return { config: null, isNetworkError: false };
            }
            if (!data?.config) {
                return { config: null, isNetworkError: false };
            }
            const resolvedConfig = this.sanitizeConfigForStudent(data.config, data.status);
            return { config: resolvedConfig, isNetworkError: false };
        } catch {
            const offlineExam = await offlineService.getLocalProgress(`offline_exam_${cleanCode}`) as Exam | null;
            return { config: offlineExam?.config || null, isNetworkError: true };
        }
    }

    private async prepareQuestionsForSave(questions: Question[], examCode: string): Promise<Question[]> {
        const processedQuestions: Question[] = (questions || []).map(q => {
            let qCopy = JSON.parse(JSON.stringify(q));
            if (typeof cleanupQuestionContent === 'function') {
                qCopy = cleanupQuestionContent(qCopy);
            }
            return qCopy;
        });

        const processHtmlString = async (html: string, contextId: string): Promise<string> => {
            const sanitizedHtml = this.sanitizeHtmlString(html);
            if (!sanitizedHtml || (!sanitizedHtml.includes('data:image') && !sanitizedHtml.includes('data:audio'))) return sanitizedHtml;
            const parser = new DOMParser();
            const doc = parser.parseFromString(sanitizedHtml, 'text/html');

            const images = doc.getElementsByTagName('img');
            for (let i = 0; i < images.length; i++) {
                const img = images[i];
                const src = img.getAttribute('src');
                if (src && src.startsWith('data:image')) {
                    try {
                        const res = await uploadMediaWithFallback(src, examCode, contextId, 'img', i);
                        if (res) {
                            img.setAttribute('src', res.url);
                            if (res.bucketPath) img.setAttribute('data-bucket-path', res.bucketPath);
                        }
                    } catch (e) { console.error("Gagal upload gambar", e); }
                }
            }

            const audios = doc.getElementsByTagName('audio');
            for (let i = 0; i < audios.length; i++) {
                const audio = audios[i];
                const src = audio.getAttribute('src');
                if (src && src.startsWith('data:audio')) {
                    try {
                        const res = await uploadMediaWithFallback(src, examCode, contextId, 'audio', i);
                        if (res) {
                            audio.setAttribute('src', res.url);
                            if (res.bucketPath) audio.setAttribute('data-bucket-path', res.bucketPath);
                        }
                    } catch (e) { console.error("Gagal upload audio", e); }
                }
            }

            return doc.body.innerHTML;
        };

        await runWithConcurrency(
            processedQuestions.map((q) => async () => {
                // Step 0: Auto-rehost any external third-party images to official CDN or reject safely
                const rehostSummary = await rehostQuestionExternalMedia(q, {
                    examCode,
                    allowDataUrlFallback: true,
                });
                Object.assign(q, rehostSummary.question);
                if (rehostSummary.rejectedUrls.length > 0) {
                    console.warn(
                        `[MediaWhitelist] ${rehostSummary.rejectedUrls.length} gambar di luar whitelist pada soal ${q.id} ditolak aman.`
                    );
                }

                if (q.questionText) q.questionText = this.sanitizeHtmlString(q.questionText);
                q.questionText = await processHtmlString(q.questionText, q.id);

                if (Array.isArray(q.options)) {
                    for (let i = 0; i < q.options.length; i++) {
                        if (typeof q.options[i] === 'string' && q.options[i]) {
                            q.options[i] = this.sanitizeHtmlString(q.options[i]);
                        }
                        if (typeof q.options[i] === 'string') {
                            q.options[i] = await processHtmlString(q.options[i], `${q.id}_opt_${i}`);
                        }
                    }
                }
                if (typeof q.hint === 'string' && q.hint) {
                    q.hint = await processHtmlString(this.sanitizeHtmlString(q.hint), `${q.id}_hint`);
                }
                if (typeof q.solutionSteps === 'string' && q.solutionSteps) {
                    q.solutionSteps = await processHtmlString(this.sanitizeHtmlString(q.solutionSteps), `${q.id}_steps`);
                } else if (Array.isArray(q.solutionSteps)) {
                    const joinedSteps = (q.solutionSteps as unknown[])
                        .map((s) => this.sanitizeHtmlString(String(s ?? '')))
                        .filter((s) => s.trim().length > 0)
                        .join('<br/>');
                    q.solutionSteps = joinedSteps
                        ? await processHtmlString(joinedSteps, `${q.id}_steps`)
                        : undefined;
                }
                if (Array.isArray(q.trueFalseRows)) {
                    q.trueFalseRows = q.trueFalseRows.map((r: { text: string; answer?: unknown }) => ({
                        ...r,
                        answer: parseFlexibleBool(r?.answer) ?? false,
                        text: this.sanitizeHtmlString(String(r?.text ?? '')),
                    }));
                }
                if (q.categoryLabels && Array.isArray(q.categoryLabels)) {
                    q.categoryLabels = q.categoryLabels.map((l: string) => this.sanitizeHtmlString(String(l))) as [string, string];
                }
                if (Array.isArray(q.matchingPairs)) {
                    q.matchingPairs = q.matchingPairs.map((p: { left: string; right: string; [key: string]: unknown }) => ({
                        ...p,
                        left: this.sanitizeHtmlString(String(p?.left ?? '')),
                        right: this.sanitizeHtmlString(String(p?.right ?? '')),
                    }));
                }
                if (q.correctAnswer && typeof q.correctAnswer === 'string') {
                    if (q.questionType === 'COMPLEX_MULTIPLE_CHOICE') {
                        const parsed = parseList(q.correctAnswer, q.options);
                        q.correctAnswer = JSON.stringify(
                            (parsed || []).map((opt: string) => this.sanitizeHtmlString(opt))
                        );
                    } else {
                        q.correctAnswer = this.sanitizeHtmlString(q.correctAnswer);
                    }
                }

                if (q.imageUrl && q.imageUrl.startsWith('data:image')) {
                    try {
                        const res = await uploadMediaWithFallback(q.imageUrl, examCode, q.id, 'img');
                        if (res) q.imageUrl = res.url;
                    } catch (e) { console.error("Upload image failed", e); }
                }
                q.imageUrl = getSafeImageUrl(q.imageUrl);

                if (q.audioUrl && q.audioUrl.startsWith('data:audio')) {
                    try {
                        const res = await uploadMediaWithFallback(q.audioUrl, examCode, q.id, 'audio');
                        if (res) q.audioUrl = res.url;
                    } catch (e) { console.error("Gagal upload audio", e); }
                }
                q.audioUrl = getSafeAudioUrl(q.audioUrl);
                q.videoUrl = getSafeVideoUrl(q.videoUrl);
            }),
            4
        );

        return processedQuestions;
    }

    /**
     * Public helper so ResultService (stopExamOverall / extendExamTime) can push updates or wipe Turso.
     */
    async syncExamToTurso(code: string, proctorToken?: string): Promise<void> {
        await syncExamToTursoFromClient(code, proctorToken);
    }

    /**
     * Push sanitized student-allowed exam bundle to Vercel Edge origin + encrypted Turso store
     * whenever a teacher publishes or updates a non-DRAFT exam.
     */
    private async warmExamEdgeCache(
        examOrCode: Exam | string,
        version: number,
        status?: string,
        proctorToken?: string
    ): Promise<void> {
        const cleanCode = (typeof examOrCode === 'string' ? examOrCode : examOrCode?.code || '').trim().toUpperCase();
        if (!cleanCode) {
            return;
        }
        try {
            const examBundle = typeof examOrCode === 'string' ? undefined : this.buildStudentEdgeBundle(examOrCode, version);
            const tursoSyncPromise = syncExamToTursoFromClient(cleanCode, proctorToken, examBundle, {
                syncStudents: true,
            });
            if (status === 'DRAFT') {
                await Promise.race([
                    tursoSyncPromise,
                    new Promise<void>((resolve) => setTimeout(resolve, 6000)),
                ]);
                return;
            }

            const warmTask = (async () => {
                const warmHeaders = await buildTeacherAuthHeaders(proctorToken);
                const warmPromises: Array<Promise<unknown>> = [tursoSyncPromise];
                if (!examBundle || warmHeaders['Authorization'] || warmHeaders['X-Proctor-Token']) {
                    warmPromises.push(
                        fetch(`/api/exam-content/${cleanCode}/warm?v=${version}`, {
                            method: 'POST',
                            headers: warmHeaders,
                            body: JSON.stringify(examBundle ? { code: cleanCode, examBundle } : { code: cleanCode }),
                        })
                    );
                }
                await Promise.allSettled(warmPromises);

                const warmGets: Array<Promise<Response>> = [
                    fetch(`/api/exam-content/${cleanCode}/meta?preview=false&fresh=1`, { method: 'GET', cache: 'no-store' }),
                    fetch(`/api/exam-content/${cleanCode}/kisi-kisi?preview=false&fresh=1`, { method: 'GET', cache: 'no-store' }),
                ];
                const examConfigForGate = typeof examOrCode === 'string' ? undefined : examOrCode?.config;
                if (!examConfigForGate || evaluateExamContentScheduleGate(examConfigForGate, status).allowed) {
                    warmGets.push(
                        fetch(`/api/exam-content/${cleanCode}/test?v=${version}&preview=false`, { method: 'GET' })
                    );
                }
                await Promise.allSettled(warmGets);
            })();

            await Promise.race([
                warmTask,
                new Promise<void>((resolve) => setTimeout(resolve, 6000)),
            ]);
        } catch { /* ignore */ }
    }

    async saveExam(exam: Exam, options?: { bypassConfirmation?: boolean }): Promise<void> {
        // Content Moderation Check (SARA, Pornography, Bullying, etc.)
        if (!options?.bypassConfirmation) {
            const moderation = await ContentModerator.validateExamContent(exam);
            if (!moderation.isValid) {
                throw new ModerationError(moderation.issues);
            }
        }

        const incomingHasValidQuestions = hasValidExamQuestions(exam.questions);
        const incomingHasOnlyStubs = hasOnlyStubQuestions(exam.questions);

        if (incomingHasOnlyStubs) {
            throw new Error("Data soal tidak lengkap (hanya kisi-kisi). Penyimpanan dibatalkan agar naskah soal asli tidak tertimpa.");
        }

        // Immediate local cache save only when questions are valid (or not deferred)
        this.unmarkRecentlyDeleted(exam.code);
        if (!exam.questionsDeferred && incomingHasValidQuestions) {
            this.saveLocalTeacherExam(exam, { pendingSync: true });
        }

        if (exam.config && (exam.config.examMode || '').trim().toUpperCase() === 'PR') {
            exam.config.detectBehavior = false;
            exam.config.continueWithPermission = false;
            exam.config.trackLocation = false;
        }

        const examCode = exam.code;

        const { data: existing } = await supabase.from('exams').select('code, author_id, config').eq('code', examCode).maybeSingle();
        const existingVersion = (existing?.config && typeof (existing.config as any).version === 'number') ? (existing.config as any).version : 1;
        const nextVersion = existing ? existingVersion + 1 : 1;
        if (!exam.config) exam.config = {} as any;
        (exam.config as any).version = nextVersion;
        
        let finalAuthorId = exam.authorId;
        let questionsForSave: Question[] = Array.isArray(exam.questions) ? exam.questions : [];
        let preserveExistingDbQuestions = false;

        if (existing) {
            finalAuthorId = existing.author_id;
            const resolvedStatusCheck = exam.status || 'PUBLISHED';
            if (exam.questionsDeferred || (!incomingHasValidQuestions && resolvedStatusCheck !== 'DRAFT')) {
                const { data: existingWithQuestions } = await supabase
                    .from('exams')
                    .select('questions')
                    .eq('code', examCode)
                    .maybeSingle();
                const existingQuestions = Array.isArray((existingWithQuestions as { questions?: unknown } | null)?.questions)
                    ? ((existingWithQuestions as { questions: Question[] }).questions)
                    : [];
                if (hasValidExamQuestions(existingQuestions)) {
                    questionsForSave = existingQuestions;
                    preserveExistingDbQuestions = true;
                } else {
                    const localExams = await this.getLocalTeacherExamsAsync();
                    const localMatch = localExams[this.normalizeExamCode(examCode)];
                    if (localMatch && hasValidExamQuestions(localMatch.questions)) {
                        questionsForSave = localMatch.questions;
                    } else {
                        throw new Error("Data naskah soal belum termuat penuh. Penyimpanan dibatalkan untuk melindungi soal ujian.");
                    }
                }
            }
        } else {
            if (exam.questionsDeferred) {
                throw new Error("Data soal belum termuat penuh. Muat ulang soal terlebih dahulu sebelum menyimpan ujian baru.");
            }
            const { error: initError } = await supabase.from('exams').insert({
                code: exam.code, 
                author_id: finalAuthorId, 
                school: exam.authorSchool || "",
                config: exam.config, 
                questions: [], 
                status: 'DRAFT'
            });
            if (initError) throw initError;
        }

        const processedQuestions = preserveExistingDbQuestions
            ? questionsForSave
            : await this.prepareQuestionsForSave(questionsForSave, examCode);

        // Preserve concurrent school registrations added while questions/media were being prepared
        let finalVersion = nextVersion;
        if (existing) {
            try {
                const { data: latestRow } = await supabase
                    .from('exams')
                    .select('config')
                    .eq('code', examCode)
                    .maybeSingle();
                const latestCfg = (latestRow?.config || null) as Record<string, any> | null;
                const latestVersion = typeof latestCfg?.version === 'number' ? latestCfg.version : existingVersion;
                if (latestCfg && latestVersion > existingVersion) {
                    const prevCfg = (existing.config || {}) as Record<string, any>;
                    const normTag = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
                    const prevTargets = new Set((Array.isArray(prevCfg.targetClasses) ? prevCfg.targetClasses : []).map(normTag));
                    const curTargets: string[] = Array.isArray(exam.config.targetClasses) ? [...exam.config.targetClasses] : [];
                    const curTargetSet = new Set(curTargets.map(normTag));
                    for (const t of Array.isArray(latestCfg.targetClasses) ? latestCfg.targetClasses : []) {
                        const key = normTag(t);
                        if (key && !prevTargets.has(key) && !curTargetSet.has(key)) {
                            curTargets.push(t);
                            curTargetSet.add(key);
                        }
                    }
                    if (curTargets.length > 0 || Array.isArray(exam.config.targetClasses)) {
                        exam.config.targetClasses = curTargets;
                    }

                    const studentKey = (s: any) =>
                        [normTag(s?.school_name || s?.schoolName), normTag(s?.class_name || s?.className), normTag(s?.student_name || s?.fullName), String(s?.absent_number || s?.absentNumber || '').trim().replace(/^0+/, '').toLowerCase()].join('|');
                    const prevStudents = new Set((Array.isArray(prevCfg.registeredStudents) ? prevCfg.registeredStudents : []).map(studentKey));
                    const curStudents: any[] = Array.isArray(exam.config.registeredStudents) ? [...exam.config.registeredStudents] : [];
                    const curStudentSet = new Set(curStudents.map(studentKey));
                    for (const st of Array.isArray(latestCfg.registeredStudents) ? latestCfg.registeredStudents : []) {
                        const key = studentKey(st);
                        if (key && !prevStudents.has(key) && !curStudentSet.has(key)) {
                            curStudents.push(st);
                            curStudentSet.add(key);
                        }
                    }
                    if (curStudents.length > 0 || Array.isArray(exam.config.registeredStudents)) {
                        exam.config.registeredStudents = curStudents;
                    }

                    const sessionKey = (s: any) => String(s?.id || `${normTag(s?.name)}|${s?.date || ''}|${s?.startTime || ''}|${s?.endTime || ''}`);
                    const prevSessions = new Set((Array.isArray(prevCfg.dailySessions) ? prevCfg.dailySessions : []).map(sessionKey));
                    const curSessions: any[] = Array.isArray(exam.config.dailySessions) ? [...exam.config.dailySessions] : [];
                    const curSessionSet = new Set(curSessions.map(sessionKey));
                    for (const sess of Array.isArray(latestCfg.dailySessions) ? latestCfg.dailySessions : []) {
                        const key = sessionKey(sess);
                        if (key && !prevSessions.has(key) && !curSessionSet.has(key)) {
                            curSessions.push(sess);
                            curSessionSet.add(key);
                        }
                    }
                    if (curSessions.length > 0 || Array.isArray(exam.config.dailySessions)) {
                        exam.config.dailySessions = curSessions;
                    }

                    finalVersion = Math.max(nextVersion, latestVersion + 1);
                    (exam.config as any).version = finalVersion;
                }
            } catch {
                /* non-fatal best-effort concurrent merge */
            }
        }

        exam.config = this.withQuestionCountMetadata(exam.config, processedQuestions);
        const resolvedStatus = exam.status || 'PUBLISHED';
        const publishedExamSnapshot: Exam = {
            ...exam,
            authorId: finalAuthorId,
            questions: processedQuestions,
            questionsDeferred: false,
            status: resolvedStatus,
            version: finalVersion,
        };
        this.saveLocalTeacherExam(publishedExamSnapshot, { pendingSync: true });

        const { data, error } = await supabase.from('exams').update({
            school: exam.authorSchool || "",
            config: exam.config, 
            questions: processedQuestions, 
            status: resolvedStatus
        }).eq('code', exam.code).select();

        if (error) throw error;

        if (!data || data.length === 0) {
            console.warn("Update returned 0 rows. Attempting fallback strategies...");
            
            console.log("Attempting partial update (questions & config only)...");
            const { data: partialData, error: partialError } = await supabase.from('exams').update({
                config: exam.config,
                questions: processedQuestions
            }).eq('code', exam.code).select();

            if (partialData && partialData.length > 0) {
                console.log("Partial update successful!");
                this.markLocalTeacherExamSynced(exam.code);
                await this.syncRegisteredStudents(exam);
                await this.warmExamEdgeCache(publishedExamSnapshot, finalVersion, resolvedStatus);
                return;
            }

            if (partialError) {
                 console.warn("Partial update failed:", partialError);
            }

            console.log("Attempting fallback upsert with existing author_id...");
            
            const { data: existingExam, error: fetchError } = await supabase
                .from('exams')
                .select('author_id, school')
                .eq('code', exam.code)
                .single();

            if (fetchError || !existingExam) {
                 console.error("Failed to fetch existing exam for fallback:", fetchError);
                 throw new Error("Gagal menyimpan perubahan. Ujian tidak ditemukan atau Anda tidak memiliki akses.");
            }

            const existingSchool = (existingExam as { school?: string }).school || "";
            const { error: upsertError } = await supabase.from('exams').upsert({
                code: exam.code,
                author_id: existingExam.author_id,
                school: exam.authorSchool || existingSchool,
                config: exam.config,
                questions: processedQuestions,
                status: resolvedStatus
            }, { onConflict: 'code' });

            if (upsertError) {
                console.error("Fallback upsert failed:", upsertError);
                throw new Error(`Gagal menyimpan perubahan. Izin ditolak oleh server (RLS). Pastikan Anda login atau memiliki akses edit yang valid. (Error: ${upsertError.message})`);
            }
        }

        this.markLocalTeacherExamSynced(exam.code);
        await this.syncRegisteredStudents(exam);

        // Push sanitized student bundle & warm Vercel Edge CDN cache (published/active exams only)
        await this.warmExamEdgeCache(publishedExamSnapshot, finalVersion, resolvedStatus);
    }

    private async syncRegisteredStudents(exam: Exam): Promise<void> {
        if (!exam.config) {
            return;
        }
        const registeredStudents = Array.isArray(exam.config.registeredStudents)
            ? exam.config.registeredStudents
            : [];
        try {
            const recordsToInsert = registeredStudents.map((s) => ({
                exam_code: exam.code,
                school_name: s.school_name || s.schoolName || exam.authorSchool || '',
                class_name: s.class_name || s.className || '',
                student_name: s.student_name || s.fullName || '',
                absent_number: s.absent_number || s.absentNumber || null,
                is_active: false,
            }));

            // Backup existing records with pagination so exams >1,000 students never lose rows during replace
            const BACKUP_PAGE_SIZE = 1000;
            const backupRows: Array<{
                exam_code: string;
                school_name: string;
                class_name: string;
                student_name: string;
                absent_number: string | null;
                is_active: boolean;
            }> = [];
            let backupFrom = 0;
            let backupErr: unknown = null;
            while (true) {
                const { data: pageRows, error: pageErr } = await supabase
                    .from('registered_students')
                    .select('exam_code, school_name, class_name, student_name, absent_number, is_active')
                    .eq('exam_code', exam.code)
                    .range(backupFrom, backupFrom + BACKUP_PAGE_SIZE - 1);

                if (pageErr) {
                    backupErr = pageErr;
                    break;
                }
                if (!Array.isArray(pageRows) || pageRows.length === 0) break;
                backupRows.push(
                    ...(pageRows as Array<{
                        exam_code?: string | null;
                        school_name?: string | null;
                        class_name?: string | null;
                        student_name?: string | null;
                        absent_number?: string | null;
                        is_active?: boolean | null;
                    }>).map((r) => ({
                        exam_code: r.exam_code || exam.code,
                        school_name: r.school_name || '',
                        class_name: r.class_name || '',
                        student_name: r.student_name || '',
                        absent_number: r.absent_number ?? null,
                        is_active: Boolean(r.is_active),
                    })),
                );
                if (pageRows.length < BACKUP_PAGE_SIZE) break;
                backupFrom += pageRows.length;
            }

            if (backupErr) {
                console.warn("Fetch existing registered_students failed, aborting replace:", backupErr);
                return;
            }

            const safeBackupRows = backupRows;

            const normalizeKey = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
            const buildRowKey = (row: {
                school_name?: unknown;
                class_name?: unknown;
                student_name?: unknown;
                absent_number?: unknown;
            }) => `${normalizeKey(row.school_name)}|${normalizeKey(row.class_name)}|${normalizeKey(row.student_name)}|${normalizeKey(row.absent_number)}`;

            let finalRecordsToInsert = recordsToInsert;
            if (recordsToInsert.length > 0 && safeBackupRows.length > 0) {
                const removedSchoolKeys = new Set(
                    (Array.isArray(exam.config.removedTargetClasses) ? exam.config.removedTargetClasses : [])
                        .map((s) => normalizeKey(s))
                        .filter(Boolean)
                );
                const incomingSchoolKeys = new Set(
                    recordsToInsert
                        .map((r) => normalizeKey(r.school_name))
                        .filter(Boolean)
                );
                const seenKeys = new Set(recordsToInsert.map((r) => buildRowKey(r)));
                const preservedOtherSchoolRows = safeBackupRows
                    .filter((row) => {
                        const schoolKey = normalizeKey(row.school_name);
                        if (!schoolKey) return false;
                        if (incomingSchoolKeys.has(schoolKey)) return false;
                        if (removedSchoolKeys.has(schoolKey)) return false;
                        const rowKey = buildRowKey(row);
                        if (seenKeys.has(rowKey)) return false;
                        seenKeys.add(rowKey);
                        return true;
                    })
                    .map((row) => ({
                        exam_code: row.exam_code || exam.code,
                        school_name: row.school_name || '',
                        class_name: row.class_name || '',
                        student_name: row.student_name || '',
                        absent_number: row.absent_number ?? null,
                        is_active: Boolean(row.is_active),
                    }));

                if (preservedOtherSchoolRows.length > 0) {
                    finalRecordsToInsert = [...recordsToInsert, ...preservedOtherSchoolRows];
                }
            }

            const { error: delErr } = await supabase.from('registered_students').delete().eq('exam_code', exam.code);
            if (delErr) {
                console.warn("Delete existing registered_students failed, aborting replace:", delErr);
                return;
            }

            if (recordsToInsert.length === 0) {
                console.log(`Seluruh data siswa terdaftar untuk ujian ${exam.code} telah dibersihkan.`);
                return;
            }

            const BATCH_SIZE = 200;
            let insertFailed = false;
            let firstInsertError: unknown = null;
            for (let i = 0; i < finalRecordsToInsert.length; i += BATCH_SIZE) {
                const batch = finalRecordsToInsert.slice(i, i + BATCH_SIZE);
                const { error: regErr } = await supabase.from('registered_students').insert(batch);
                if (regErr) {
                    console.warn("Sync to registered_students batch failed:", regErr);
                    insertFailed = true;
                    firstInsertError = regErr;
                    break;
                }
            }

            if (insertFailed && safeBackupRows.length > 0) {
                const { error: rollbackDelErr } = await supabase
                    .from('registered_students')
                    .delete()
                    .eq('exam_code', exam.code);
                if (rollbackDelErr) {
                    console.error("Rollback delete for registered_students failed:", rollbackDelErr);
                    throw new Error(`Gagal memulihkan daftar siswa terdaftar (hapus sementara gagal): ${rollbackDelErr.message || String(rollbackDelErr)}`);
                }
                for (let i = 0; i < safeBackupRows.length; i += BATCH_SIZE) {
                    const { error: restoreErr } = await supabase
                        .from('registered_students')
                        .insert(safeBackupRows.slice(i, i + BATCH_SIZE));
                    if (restoreErr) {
                        console.error("Rollback insert for registered_students failed:", restoreErr);
                        throw new Error(`Gagal memulihkan daftar siswa terdaftar: ${restoreErr.message || String(restoreErr)}`);
                    }
                }
                console.warn("registered_students insert failed; backup restored successfully:", firstInsertError);
            } else if (!insertFailed) {
                console.log(`Berhasil menyinkronkan ${finalRecordsToInsert.length} data siswa ke tabel registered_students.`);
            }
        } catch (syncErr) {
            if (syncErr instanceof Error && syncErr.message.startsWith("Gagal memulihkan daftar siswa terdaftar")) {
                throw syncErr;
            }
            console.warn("Gagal menyinkronkan registered_students:", syncErr);
        }
    }

    async saveCollaboratorExam(exam: Exam, token: string): Promise<void> {
        const examCode = exam.code;
        const cleanToken = (token || '').trim();
        if (!cleanToken) {
            throw new Error("Token kolaborator tidak valid.");
        }

        // Verify collaborator token via server-side RPC (avoids exposing raw collaborators list to anon)
        let config: ExamConfig | null = null;
        let existingStatus: string | undefined;
        let existingQuestionsFromRpc: Question[] | null = null;

        const { data: verifiedData, error: verifyError } = await supabase.rpc('get_exam_by_collaborator_token', {
            p_exam_code: examCode,
            p_token: cleanToken,
        });

        if (!verifyError) {
            const payload = verifiedData as { role?: string; config?: ExamConfig; status?: string; questions?: Question[] } | null;
            if (!payload || payload.role !== 'editor') {
                throw new Error("Akses ditolak. Token kolaborator tidak valid atau Anda hanya memiliki akses 'viewer'.");
            }
            config = (payload.config || {}) as ExamConfig;
            existingStatus = payload.status;
            existingQuestionsFromRpc = Array.isArray(payload.questions) ? payload.questions : null;
        } else {
            const errCode = String((verifyError as { code?: string })?.code || '');
            const errMsg = String(verifyError.message || '').toLowerCase();
            const isMissingRpc =
                errCode === 'PGRST202' ||
                errCode === '42883' ||
                errMsg.includes('does not exist') ||
                errMsg.includes('could not find the function');
            if (!isMissingRpc) {
                throw new Error("Ujian tidak ditemukan atau akses ditolak.");
            }

            const { data: existingExam, error: fetchError } = await supabase
                .from('exams')
                .select('code, config, status')
                .eq('code', examCode)
                .single();

            if (fetchError || !existingExam) {
                console.error("Collaborator save failed: Exam not found", fetchError);
                throw new Error("Ujian tidak ditemukan.");
            }

            config = existingExam.config as ExamConfig;
            existingStatus = existingExam.status;
            const collaborators = config.collaborators || [];
            const collaborator = collaborators.find(c => c.token === cleanToken);

            if (!collaborator || collaborator.role !== 'editor') {
                throw new Error("Akses ditolak. Token kolaborator tidak valid atau Anda hanya memiliki akses 'viewer'.");
            }
        }

        if (hasOnlyStubQuestions(exam.questions)) {
            throw new Error("Data soal tidak lengkap (hanya kisi-kisi). Penyimpanan kolaborator dibatalkan.");
        }
        const currentVersion = typeof (config as any)?.version === 'number' ? (config as any).version : 1;
        const nextVersion = currentVersion + 1;
        let questionsToProcess = Array.isArray(exam.questions) ? exam.questions : [];
        let skipPrepare = false;
        if (exam.questionsDeferred || !hasValidExamQuestions(questionsToProcess)) {
            let existingQuestions: Question[] = existingQuestionsFromRpc || [];
            if (!hasValidExamQuestions(existingQuestions)) {
                const { data: existingQData } = await supabase
                    .from('exams')
                    .select('questions')
                    .eq('code', examCode)
                    .maybeSingle();
                existingQuestions = Array.isArray((existingQData as { questions?: unknown } | null)?.questions)
                    ? ((existingQData as { questions: Question[] }).questions)
                    : [];
            }
            if (hasValidExamQuestions(existingQuestions)) {
                questionsToProcess = existingQuestions;
                skipPrepare = true;
            } else {
                throw new Error("Data naskah soal belum termuat penuh. Penyimpanan kolaborator dibatalkan.");
            }
        }
        const processedQuestions = skipPrepare
            ? questionsToProcess
            : await this.prepareQuestionsForSave(questionsToProcess, examCode);

        const nextConfig = this.withQuestionCountMetadata({
            ...exam.config,
            ...(Array.isArray(config?.collaborators) && config.collaborators.some(c => Boolean(c?.token))
                ? { collaborators: config.collaborators }
                : {}),
            version: nextVersion
        }, processedQuestions);
        const existingExam = { status: existingStatus };

        const { error: rpcError } = await supabase.rpc('save_collaborator_exam', {
            p_exam_code: exam.code,
            p_token: token,
            p_new_config: nextConfig,
            p_new_questions: processedQuestions
        });

        if (!rpcError) {
            console.log("Collaborator save success (RPC)");
            const resolvedStatus = (exam.status || (existingExam as { status?: string }).status || 'PUBLISHED') as 'DRAFT' | 'PUBLISHED';
            await this.warmExamEdgeCache(
                { ...exam, config: nextConfig, questions: processedQuestions, status: resolvedStatus },
                nextVersion,
                resolvedStatus,
                token
            );
            return;
        }

        console.warn("Collaborator RPC failed. Make sure the SQL function is created in Supabase.", rpcError);
        throw new Error(`Gagal menyimpan. Pastikan fungsi SQL 'save_collaborator_exam' telah dibuat di Supabase. Error: ${rpcError.message}`);
    }

    async deleteExam(code: string): Promise<void> {
        const cleanCode = this.normalizeExamCode(code);
        if (!cleanCode) return;

        this.markRecentlyDeleted(cleanCode);

        // 1. Delete via authoritative server endpoint first (handles Turso + Edge cache + Service Role SQL/Storage when configured)
        const serverDelete = await deleteExamOnServerFromClient(cleanCode);
        if (serverDelete.attempted && (serverDelete.status === 401 || serverDelete.status === 403)) {
            this.unmarkRecentlyDeleted(cleanCode);
            throw new Error("Anda tidak memiliki izin untuk menghapus ujian ini.");
        }

        // 2. Fallback to Turso delete + atomic SQL RPC or verified direct client deletes if server didn't delete SQL directly
        if (!serverDelete.sqlDeleted) {
            await deleteExamFromTursoFromClient(cleanCode);

            const { error: rpcError } = await supabase.rpc('teacher_delete_exam', {
                p_exam_code: cleanCode,
            });

            if (rpcError) {
                const isMissingRpc =
                    rpcError.code === 'PGRST202' ||
                    /could not find the function/i.test(rpcError.message || '');

                if (!isMissingRpc) {
                    this.unmarkRecentlyDeleted(cleanCode);
                    throw new Error(`Gagal menghapus ujian di server: ${rpcError.message}`);
                }

                const { error: regErr } = await supabase
                    .from('registered_students')
                    .delete()
                    .eq('exam_code', cleanCode);
                if (regErr) {
                    this.unmarkRecentlyDeleted(cleanCode);
                    throw new Error(`Gagal menghapus data peserta ujian (${cleanCode}): ${regErr.message}`);
                }

                const { error: resErr } = await supabase
                    .from('results')
                    .delete()
                    .eq('exam_code', cleanCode);
                if (resErr) {
                    this.unmarkRecentlyDeleted(cleanCode);
                    throw new Error(`Gagal menghapus hasil peserta ujian (${cleanCode}): ${resErr.message}`);
                }

                const { error: examErr } = await supabase
                    .from('exams')
                    .delete()
                    .eq('code', cleanCode);
                if (examErr) {
                    this.unmarkRecentlyDeleted(cleanCode);
                    throw new Error(`Gagal menghapus data ujian (${cleanCode}): ${examErr.message}`);
                }
            }
        }

        // 3. Authoritatively verify the exam row is actually gone from Supabase SQL
        const { data: remainingExam, error: verifyErr } = await supabase
            .from('exams')
            .select('code')
            .eq('code', cleanCode)
            .maybeSingle();

        if (verifyErr) {
            this.unmarkRecentlyDeleted(cleanCode);
            throw new Error(`Gagal memverifikasi penghapusan ujian ${cleanCode} di server: ${verifyErr.message}`);
        }
        if (remainingExam) {
            this.unmarkRecentlyDeleted(cleanCode);
            throw new Error(
                `Ujian ${cleanCode} masih tersisa di database server (kemungkinan terhalang kebijakan RLS atau relasi data). Pastikan Anda login sebagai pemilik ujian atau jalankan pembaruan SQL server.`
            );
        }

        // 4. Clean up storage assets & local caches only after server deletion is confirmed
        try {
            await this.cleanupExamAssets(cleanCode);
        } catch (storageErr) {
            console.warn("Storage cleanup warning after exam delete:", storageErr);
        }

        await this.removeLocalTeacherExam(cleanCode);
        await clearExamLocalCache(cleanCode);
    }

    async getExamForArchive(code: string): Promise<Exam | null> {
        const cleanCode = this.normalizeExamCode(code);
        const { data, error } = await supabase.from('exams').select('code, author_id, school, config, questions, status, created_at').eq('code', cleanCode).maybeSingle();
        if (error || !data) return null;

        let resolvedQuestions: Question[] = Array.isArray(data.questions)
            ? (data.questions as Question[])
            : [];

        if (!hasValidExamQuestions(resolvedQuestions)) {
            const localExams = await this.getLocalTeacherExamsAsync();
            const localMatch = localExams[cleanCode];
            if (localMatch && hasValidExamQuestions(localMatch.questions)) {
                resolvedQuestions = localMatch.questions;
            } else {
                try {
                    const offlineExam = (await offlineService.getLocalProgress(`offline_exam_${cleanCode}`)) as Exam | null;
                    if (offlineExam && hasValidExamQuestions(offlineExam.questions)) {
                        resolvedQuestions = offlineExam.questions;
                    }
                } catch {
                    /* ignore */
                }
            }
        }

        const examData: Exam = {
            code: data.code,
            authorId: data.author_id,
            authorSchool: data.school,
            config: data.config,
            questions: resolvedQuestions,
            status: data.status,
            createdAt: data.created_at
        };

        const revertHtmlImages = async (html: string): Promise<string> => {
            if (!html || !html.includes('<img')) return html;
            const parser = new DOMParser();
            const doc = parser.parseFromString(html, 'text/html');
            const images = doc.getElementsByTagName('img');
            
            for (let i = 0; i < images.length; i++) {
                const img = images[i];
                const src = img.getAttribute('src');
                const bucketPath = img.getAttribute('data-bucket-path');
                let rawBase64 = '';

                if (bucketPath) {
                    try {
                        const { data, error } = await supabase.storage.from('soal').download(bucketPath);
                        if (!error && data) {
                            rawBase64 = await new Promise<string>((resolve) => {
                                const reader = new FileReader();
                                reader.onloadend = () => resolve(reader.result as string);
                                reader.readAsDataURL(data);
                            });
                        }
                    } catch {
                        console.warn("Direct download failed for archive, falling back to fetch:", bucketPath);
                    }
                }

                if (!rawBase64 && src && src.startsWith('http')) {
                    const converted = await urlToBase64(src);
                    if (converted) rawBase64 = converted;
                }

                if (rawBase64 && rawBase64.startsWith('data:image')) {
                    try {
                        const final = await compressImage(rawBase64, 0.7, 800);
                        img.setAttribute('src', final);
                    } catch (e) {
                        console.error("Optimization error, using original", e);
                        img.setAttribute('src', rawBase64);
                    }
                    img.removeAttribute('data-bucket-path');
                }
            }
            return doc.body.innerHTML;
        };

        for (const q of examData.questions) {
            if (!q) continue;
            if (typeof q.questionText === 'string') {
                q.questionText = await revertHtmlImages(q.questionText);
            }
            if (Array.isArray(q.options)) {
                for (let i = 0; i < q.options.length; i++) {
                    if (typeof q.options[i] === 'string') {
                        q.options[i] = await revertHtmlImages(q.options[i]);
                    }
                }
            }
            if (typeof q.hint === 'string' && q.hint) {
                q.hint = await revertHtmlImages(q.hint);
            }
            if (typeof q.solutionSteps === 'string' && q.solutionSteps) {
                q.solutionSteps = await revertHtmlImages(q.solutionSteps);
            }
        }
        return examData;
    }

    async cleanupExamAssets(code: string): Promise<void> {
         const cleanCode = this.normalizeExamCode(code);
         if (!cleanCode) return;

         const PAGE_SIZE = 100;
         const bucket = supabase.storage.from('soal');
         const allPaths: string[] = [];
         const seenPaths = new Set<string>();
         let offset = 0;

         while (true) {
              const { data: files, error: listError } = await bucket.list(cleanCode, {
                   limit: PAGE_SIZE,
                   offset,
              });
              if (listError) {
                   console.warn("Storage list warning during cleanupExamAssets:", listError);
                   break;
              }
              if (!files || files.length === 0) {
                   break;
              }

              for (const f of files) {
                   if (!f || typeof f.name !== 'string' || !f.name.trim()) continue;
                   const fullPath = `${cleanCode}/${f.name}`;
                   if (!seenPaths.has(fullPath)) {
                        seenPaths.add(fullPath);
                        allPaths.push(fullPath);
                   }
              }

              if (files.length < PAGE_SIZE) {
                   break;
              }
              offset += files.length;
         }

         for (let i = 0; i < allPaths.length; i += PAGE_SIZE) {
              const batch = allPaths.slice(i, i + PAGE_SIZE);
              const { error: removeError } = await bucket.remove(batch);
              if (removeError) {
                   console.warn("Storage remove warning during cleanupExamAssets:", removeError);
              }
         }
    }

    async updateExamAnswerKey(examCode: string, questionId: string, newCorrectAnswer: string): Promise<void> {
        const cleanCode = this.normalizeExamCode(examCode);
        if (!cleanCode) throw new Error("Invalid exam code");

        // 1. Fetch Exam (including author metadata for Edge cache & local cache sync)
        const { data: examData, error: examError } = await supabase
            .from('exams')
            .select('author_id, school, questions, config, status')
            .eq('code', cleanCode)
            .single();
        
        if (examError || !examData) throw new Error("Exam not found");

        const rawQuestions = Array.isArray(examData.questions) ? (examData.questions as Question[]) : [];
        const questions = rawQuestions.map((q) => (q ? { ...q } : q));
        const qIndex = questions.findIndex(q => q?.id === questionId);
        if (qIndex === -1) throw new Error("Question not found");

        // 2. Update Question
        if (questions[qIndex].questionType === 'TRUE_FALSE') {
            try {
                questions[qIndex].trueFalseRows = JSON.parse(newCorrectAnswer);
            } catch {
                console.error("Failed to parse TRUE_FALSE rows");
                throw new Error("Invalid data format for TRUE_FALSE");
            }
        } else if (questions[qIndex].questionType === 'MATCHING') {
            try {
                questions[qIndex].matchingPairs = JSON.parse(newCorrectAnswer);
            } catch {
                console.error("Failed to parse MATCHING pairs");
                throw new Error("Invalid data format for MATCHING");
            }
        } else {
            questions[qIndex].correctAnswer = newCorrectAnswer;
        }

        // Bump version so Edge CDN & active clients pick up changes cleanly
        const existingConfig = (examData.config || {}) as ExamConfig;
        const currentVersion = typeof (existingConfig as any).version === 'number' ? (existingConfig as any).version : 1;
        const nextVersion = currentVersion + 1;
        const nextConfig: ExamConfig = { ...existingConfig, version: nextVersion };

        // 3. Save Exam
        const { error: updateError } = await supabase
            .from('exams')
            .update({ questions, config: nextConfig })
            .eq('code', cleanCode);

        if (updateError) throw updateError;

        const resolvedStatus = ((examData as { status?: string }).status || 'PUBLISHED') as 'DRAFT' | 'PUBLISHED';
        const authorId = (examData as { author_id?: string }).author_id;
        const authorSchool = (examData as { school?: string }).school;
        const updatedExamSnapshot: Exam = {
            code: cleanCode,
            authorId,
            authorSchool,
            config: nextConfig,
            questions,
            questionsDeferred: false,
            status: resolvedStatus,
            version: nextVersion,
        };

        try {
            this.saveLocalTeacherExam(updatedExamSnapshot);
        } catch (cacheErr) {
            console.warn("Local teacher exam cache update warning after answer key edit:", cacheErr);
        }

        // Push updated bundle & prime Edge CDN (published/active exams only)
        await this.warmExamEdgeCache(
            updatedExamSnapshot,
            nextVersion,
            resolvedStatus
        );

        // 4. Fetch All Results with 1000-row range pagination
        const PAGE_SIZE = 1000;
        const allResults: Record<string, unknown>[] = [];
        let from = 0;
        while (true) {
            const { data: pageRows, error: resultsError } = await supabase
                .from('results')
                .select('*')
                .eq('exam_code', cleanCode)
                .range(from, from + PAGE_SIZE - 1);

            if (resultsError) throw resultsError;
            if (!pageRows || pageRows.length === 0) break;
            allResults.push(...(pageRows as Record<string, unknown>[]));
            if (pageRows.length < PAGE_SIZE) break;
            from += PAGE_SIZE;
        }

        // 5. Recalculate Scores
        const updates = allResults.map((row) => {
            const answers = row.answers as Record<string, string>;
            const { score, correctAnswers, totalQuestions } = calculateExamScore({ questions, config: nextConfig } as Exam, answers);

            return {
                id: row.id,
                exam_code: row.exam_code,
                student_id: row.student_id,
                student_name: row.student_name,
                class_name: row.class_name,
                status: row.status,
                answers: row.answers,
                activity_log: row.activity_log,
                location: row.location,
                unlock_token: row.unlock_token,
                score: score,
                correct_answers: correctAnswers,
                total_questions: totalQuestions,
                updated_at: new Date().toISOString()
            };
        });

        // 6. Bulk Update Results in safe batches
        const BATCH_SIZE = 200;
        for (let i = 0; i < updates.length; i += BATCH_SIZE) {
            const { error: bulkError } = await supabase
                .from('results')
                .upsert(updates.slice(i, i + BATCH_SIZE));
            if (bulkError) throw bulkError;
        }
    }

    async addCollaborator(examCode: string, label: string, role: 'editor' | 'viewer' | 'public'): Promise<string> {
        const cleanCode = (examCode || '').trim().toUpperCase();
        let config: ExamConfig | null = null;
        let localExam: Exam | null = null;

        const { data } = await supabase
            .from('exams')
            .select('config')
            .eq('code', cleanCode)
            .maybeSingle();

        if (data && data.config) {
            config = data.config as ExamConfig;
        }

        const localExams = await this.getLocalTeacherExamsAsync();
        if (localExams[cleanCode]) {
            localExam = localExams[cleanCode];
            if (!config) config = localExam.config;
        }

        if (!config) {
            const detectedTz = detectUserIndonesianTimezone();
            const nowMs = Date.now();
            const today = formatDateInIndonesianTimezone(nowMs, detectedTz);
            const tomorrow = formatDateInIndonesianTimezone(nowMs + 86400000, detectedTz);
            config = {
                examMode: 'UJIAN',
                timezone: detectedTz,
                startDate: today,
                endDate: tomorrow,
                useBankSoal: false,
                bankSoalCount: 10,
                bankSoalProportions: { mudah: 30, sedang: 50, sulit: 20 },
                timeLimit: 60,
                date: today,
                startTime: '08:00',
                endTime: '10:00',
                allowRetakes: false,
                detectBehavior: true,
                autoSubmitInactive: true,
                autoSaveInterval: 60,
                shuffleQuestions: false,
                shuffleAnswers: false,
                continueWithPermission: false,
                showResultToStudent: true,
                showCorrectAnswer: false,
                showHints: false,
                showSolutionSteps: false,
                enableCertificate: false,
                enablePublicStream: false,
                disableRealtime: true,
                trackLocation: false,
                subject: 'Umum',
                classLevel: 'Lainnya',
                targetClasses: [],
                removedTargetClasses: [],
                registeredStudents: [],
                enableDailyWindow: false,
                dailySessions: [],
                dailyStartTime: '08:00',
                dailyEndTime: '16:00',
                examType: 'Ujian Baru',
                description: '',
                isOlympiadMode: false,
                olympiadScoring: {
                    correctMultiplier: 4,
                    wrongMultiplier: -1,
                    emptyMultiplier: 0,
                },
                collaborators: [],
            };
        }

        const token = (typeof crypto !== 'undefined' && crypto.randomUUID) 
            ? crypto.randomUUID() 
            : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
                const r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
                return v.toString(16);
              });
        const newCollaborator = {
            token,
            label,
            role,
            createdAt: Date.now()
        };

        const currentCollaborators = config.collaborators || [];
        const updatedCollaborators = [...currentCollaborators, newCollaborator];
        const updatedConfig = { ...config, collaborators: updatedCollaborators };

        // Save to Supabase first; only update local cache after DB write succeeds
        const { error: updateError } = await supabase
            .from('exams')
            .update({ config: updatedConfig })
            .eq('code', cleanCode);

        if (updateError) {
            throw new Error(`Gagal menambahkan kolaborator: ${updateError.message || String(updateError)}`);
        }

        if (localExam) {
            localExam.config = updatedConfig;
            this.saveLocalTeacherExam(localExam);
        }

        return token;
    }

    async removeCollaborator(examCode: string, token: string): Promise<void> {
        const cleanCode = (examCode || '').trim().toUpperCase();
        let config: ExamConfig | null = null;
        let localExam: Exam | null = null;

        const { data } = await supabase
            .from('exams')
            .select('config')
            .eq('code', cleanCode)
            .maybeSingle();

        if (data && data.config) {
            config = data.config as ExamConfig;
        }

        const localExams = await this.getLocalTeacherExamsAsync();
        if (localExams[cleanCode]) {
            localExam = localExams[cleanCode];
            if (!config) config = localExam.config;
        }

        if (!config) return;

        const currentCollaborators = config.collaborators || [];
        const updatedCollaborators = currentCollaborators.filter(c => c.token !== token);
        const updatedConfig = { ...config, collaborators: updatedCollaborators };

        const { error: updateError } = await supabase
            .from('exams')
            .update({ config: updatedConfig })
            .eq('code', cleanCode);

        if (updateError) {
            throw new Error(`Gagal menghapus kolaborator: ${updateError.message || String(updateError)}`);
        }

        if (localExam) {
            localExam.config = updatedConfig;
            this.saveLocalTeacherExam(localExam);
        }
    }

    async getExamByCollaboratorToken(code: string, token: string): Promise<{ exam: Exam, role: 'editor' | 'viewer' | 'public' } | null> {
        const cleanCode = (code || '').trim().toUpperCase();
        const cleanToken = (token || '').trim();
        if (!cleanCode || !cleanToken) return null;

        // Primary: Verify collaborator token server-side via SECURITY DEFINER RPC
        const { data: rpcData, error: rpcError } = await supabase.rpc('get_exam_by_collaborator_token', {
            p_exam_code: cleanCode,
            p_token: cleanToken,
        });

        if (!rpcError) {
            const payload = rpcData as {
                role?: 'editor' | 'viewer' | 'public';
                code?: string;
                author_id?: string;
                school?: string;
                status?: 'DRAFT' | 'PUBLISHED' | 'closed';
                config?: ExamConfig;
                questions?: Question[];
            } | null;

            if (!payload || !payload.role || !payload.code) {
                return null;
            }

            const role = payload.role;
            const cfg = (payload.config || {}) as ExamConfig;
            let fetchedQuestions: Question[] = Array.isArray(payload.questions) ? payload.questions : [];

            if (role === 'viewer' && fetchedQuestions.length === 0) {
                const version = (cfg as any)?.version || 1;
                try {
                    const edgeRes = await fetch(
                        `/api/exam-content/${cleanCode}/test?v=${version}&preview=${payload.status === 'DRAFT'}`,
                        { headers: { 'X-Proctor-Token': cleanToken } }
                    );
                    const ct = edgeRes.headers.get('content-type') || '';
                    if (edgeRes.ok && ct.includes('application/json')) {
                        const json = await edgeRes.json();
                        if (json.success && Array.isArray(json.questions)) {
                            fetchedQuestions = json.questions;
                        }
                    }
                } catch { /* ignore */ }
            }

            return {
                exam: {
                    code: payload.code,
                    authorId: payload.author_id || '',
                    authorName: (cfg as any)?.authorName || 'Pengajar Utama',
                    authorSchool: payload.school || '',
                    config: cfg,
                    questions: fetchedQuestions,
                    status: payload.status || 'PUBLISHED',
                },
                role,
            };
        }

        const errCode = String((rpcError as { code?: string })?.code || '');
        const errMsg = String(rpcError.message || '').toLowerCase();
        const isMissingRpc =
            errCode === 'PGRST202' ||
            errCode === '42883' ||
            errMsg.includes('does not exist') ||
            errMsg.includes('could not find the function');

        if (!isMissingRpc) {
            return null;
        }

        // Legacy fallback when RPC is not yet installed on older Supabase schemas
        const { data, error } = await supabase
            .from('exams')
            .select('code, author_id, school, config, questions, status')
            .eq('code', cleanCode)
            .maybeSingle();

        let exam: Exam | null = null;
        if (data && !error) {
            exam = {
                code: data.code,
                authorId: data.author_id,
                authorName: (data.config as any)?.authorName || 'Pengajar Utama',
                authorSchool: data.school,
                config: data.config,
                questions: data.questions,
                status: data.status
            };
        } else {
            const localExams = await this.getLocalTeacherExamsAsync();
            if (localExams[cleanCode]) {
                exam = localExams[cleanCode];
            }
        }

        if (!exam) return null;

        const config = exam.config as ExamConfig;
        const collaborators = config?.collaborators || [];
        const collaborator = collaborators.find(c => c.token === cleanToken);

        if (!collaborator) return null;

        return { exam, role: collaborator.role };
    }
}

export const examService = new ExamService();
