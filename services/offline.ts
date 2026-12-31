import { supabase } from '../lib/supabase';
import type { Result } from '../types';
import { safeLocalStorage } from '../utils/legacyPolyfills';
import { isSameStudentIdentity, type StudentIdentityCandidate } from '../utils/studentIdentity';
import {
    computeInitialQueueJitterMs,
    computeJitteredBackoffDelay,
} from '../utils/syncQueueUtils';

// --- INDEXED DB HELPER ---
const DB_NAME = 'UjianCerdasDB';
const DB_VERSION = 1;
const STORE_PROGRESS = 'exam_progress';
const QUEUE_LOCAL_KEY = 'exam_sync_queue';
const QUEUE_IDB_KEY = 'offline_sync_queue_backup';
const FAILED_QUEUE_LOCAL_KEY = 'exam_failed_sync_queue';
const FAILED_QUEUE_IDB_KEY = 'offline_failed_sync_queue_backup';
const MAX_RETRY_ATTEMPTS = 20;

export interface QueuedResult extends Result {
    _retryCount?: number;
    _networkFailCount?: number;
    _nextRetryAt?: number;
    _lastError?: string;
    _failedAt?: number;
}

export interface SubmissionSyncState {
    status: 'synced' | 'pending' | 'failed';
    retryCount: number;
    networkFailCount: number;
    nextRetryAt?: number;
    lastError?: string;
    failedAt?: number;
    item?: QueuedResult;
}

const initDB = (): Promise<IDBDatabase> => {
    if (typeof window === 'undefined' || !window.indexedDB) return Promise.reject("IndexedDB not supported");
    
    return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (fn: () => void) => {
            if (settled) return;
            settled = true;
            clearTimeout(openTimeout);
            fn();
        };
        const openTimeout = setTimeout(() => {
            finish(() => reject(new Error('IndexedDB open timed out')));
        }, 3500);

        try {
            const request = indexedDB.open(DB_NAME, DB_VERSION);
            request.onerror = () => finish(() => reject(request.error || new Error('IndexedDB open error')));
            request.onsuccess = () => finish(() => resolve(request.result));
            request.onupgradeneeded = (e) => {
                const db = (e.target as IDBOpenDBRequest).result;
                if (!db.objectStoreNames.contains(STORE_PROGRESS)) {
                    db.createObjectStore(STORE_PROGRESS, { keyPath: 'key' });
                }
            };
            request.onblocked = () => {
                setTimeout(() => {
                    try {
                        if (request.result) finish(() => resolve(request.result));
                    } catch {
                        /* ignore */
                    }
                }, 1000);
            };
        } catch (err) {
            finish(() => reject(err));
        }
    });
};

export class OfflineService {
    private syncQueue: QueuedResult[] = [];
    private failedQueue: QueuedResult[] = [];
    private isProcessingQueue = false;
    private activeProcessPromise: Promise<void> | null = null;
    private pendingSaveQueuePromise: Promise<void> = Promise.resolve();
    private purgedForceClosedAt = new Map<string, number>();
    private listeners = new Set<() => void>();

    constructor() {
        try {
            const savedQueue = safeLocalStorage.getItem(QUEUE_LOCAL_KEY);
            if (savedQueue) {
                this.syncQueue = JSON.parse(savedQueue);
            }
        } catch { /* ignore */ }

        try {
            const savedFailed = safeLocalStorage.getItem(FAILED_QUEUE_LOCAL_KEY);
            if (savedFailed) {
                this.failedQueue = JSON.parse(savedFailed);
            }
        } catch { /* ignore */ }
        
        if (typeof window !== 'undefined') {
            // Hydrate backup queue from IndexedDB if localStorage was empty/trimmed
            if (this.syncQueue.length === 0) {
                this.getLocalProgress(QUEUE_IDB_KEY).then((idbQueue) => {
                    if (Array.isArray(idbQueue) && idbQueue.length > 0 && this.syncQueue.length === 0) {
                        this.syncQueue = idbQueue as QueuedResult[];
                        this.notifyListeners();
                        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
                            this.processQueue();
                        }
                    }
                }).catch(() => {});
            }

            if (this.failedQueue.length === 0) {
                this.getLocalProgress(FAILED_QUEUE_IDB_KEY).then((idbFailed) => {
                    if (Array.isArray(idbFailed) && idbFailed.length > 0 && this.failedQueue.length === 0) {
                        this.failedQueue = idbFailed as QueuedResult[];
                        this.notifyListeners();
                    }
                }).catch(() => {});
            }

            window.addEventListener('online', () => this.processQueue({ forceBypassBackoff: true }));
            setInterval(() => {
                if (this.syncQueue.length > 0) this.processQueue();
            }, 5000);
        }
    }

    // --- INDEXED DB METHODS (LOCAL PROGRESS & TEACHER CACHE) ---
    async saveLocalProgress(key: string, data: unknown): Promise<void> {
        if (key.startsWith('exam_local_')) {
            try {
                safeLocalStorage.setItem(key, JSON.stringify(data));
            } catch {
                /* ignore localStorage mirror quota/availability errors */
            }
        }
        try {
            const db = await initDB();
            return await new Promise<void>((resolve, reject) => {
                try {
                    const tx = db.transaction(STORE_PROGRESS, 'readwrite');
                    const store = tx.objectStore(STORE_PROGRESS);
                    store.put({ key, data, updatedAt: Date.now() });
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error);
                    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
                } catch (txErr) {
                    reject(txErr);
                }
            });
        } catch { 
            // Fallback to LocalStorage if IDB fails
            try { safeLocalStorage.setItem(key, JSON.stringify(data)); } catch { /* ignore */ }
        }
    }

    async getLocalProgress(key: string): Promise<unknown | null> {
        try {
            const db = await initDB();
            const idbValue = await new Promise<unknown | null>((resolve, reject) => {
                try {
                    const tx = db.transaction(STORE_PROGRESS, 'readonly');
                    const store = tx.objectStore(STORE_PROGRESS);
                    const req = store.get(key);
                    req.onsuccess = () => resolve(req.result ? req.result.data : null);
                    req.onerror = () => reject(req.error || new Error('IDB get error'));
                    tx.onerror = () => reject(tx.error || new Error('IDB transaction error'));
                    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
                } catch (txErr) {
                    reject(txErr);
                }
            });
            if (idbValue !== null) return idbValue;
            try {
                const fallbackItem = safeLocalStorage.getItem(key);
                return fallbackItem ? JSON.parse(fallbackItem) : null;
            } catch {
                return null;
            }
        } catch { 
            // Fallback to LocalStorage
            try { 
                const item = safeLocalStorage.getItem(key);
                return item ? JSON.parse(item) : null;
            } catch { return null; }
        }
    }

    async getLocalProgressByPrefix<T = unknown>(prefix: string): Promise<Record<string, T>> {
        const result: Record<string, T> = {};
        try {
            const db = await initDB();
            return await new Promise((resolve, reject) => {
                try {
                    const tx = db.transaction(STORE_PROGRESS, 'readonly');
                    const store = tx.objectStore(STORE_PROGRESS);
                    const req = store.openCursor();
                    req.onsuccess = (e) => {
                        const cursor = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
                        if (cursor) {
                            const row = cursor.value as { key?: string; data?: T };
                            if (row?.key && row.key.startsWith(prefix) && row.data !== undefined) {
                                result[row.key.slice(prefix.length)] = row.data;
                            }
                            cursor.continue();
                        } else {
                            resolve(result);
                        }
                    };
                    req.onerror = () => reject(req.error || new Error('IDB cursor error'));
                    tx.onerror = () => reject(tx.error || new Error('IDB transaction error'));
                    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
                } catch (txErr) {
                    reject(txErr);
                }
            });
        } catch {
            return result;
        }
    }

    async clearLocalProgress(key: string): Promise<void> {
        try { safeLocalStorage.removeItem(key); } catch { /* ignore */ }
        try {
            const db = await initDB();
            await new Promise<void>((resolve, reject) => {
                try {
                    const tx = db.transaction(STORE_PROGRESS, 'readwrite');
                    const req = tx.objectStore(STORE_PROGRESS).delete(key);
                    req.onerror = () => reject(req.error || new Error('IDB delete error'));
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error || new Error('IDB transaction error'));
                    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
                } catch (txErr) {
                    reject(txErr);
                }
            });
        } catch {
            /* fallback removal already attempted above */
        }
    }

    async getLocalProgressEntriesByPrefix<T = unknown>(prefix: string): Promise<Array<{ key: string; data: T; updatedAt?: number }>> {
        const entries: Array<{ key: string; data: T; updatedAt?: number }> = [];
        try {
            const db = await initDB();
            return await new Promise((resolve, reject) => {
                try {
                    const tx = db.transaction(STORE_PROGRESS, 'readonly');
                    const store = tx.objectStore(STORE_PROGRESS);
                    const req = store.openCursor();
                    req.onsuccess = (e) => {
                        const cursor = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
                        if (cursor) {
                            const row = cursor.value as { key?: string; data?: T; updatedAt?: number };
                            if (row?.key && row.key.startsWith(prefix)) {
                                entries.push({ key: row.key, data: row.data as T, updatedAt: row.updatedAt });
                            }
                            cursor.continue();
                        } else {
                            resolve(entries);
                        }
                    };
                    req.onerror = () => reject(req.error || new Error('IDB cursor error'));
                    tx.onerror = () => reject(tx.error || new Error('IDB transaction error'));
                    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
                } catch (txErr) {
                    reject(txErr);
                }
            });
        } catch {
            return entries;
        }
    }

    async clearLocalProgressByPrefix(prefix: string): Promise<number> {
        let removedCount = 0;
        if (prefix.startsWith('exam_local_')) {
            try {
                if (typeof window !== 'undefined' && window.localStorage) {
                    const matchedKeys: string[] = [];
                    for (let i = 0; i < window.localStorage.length; i++) {
                        const k = window.localStorage.key(i);
                        if (k && k.startsWith(prefix)) matchedKeys.push(k);
                    }
                    matchedKeys.forEach((k) => safeLocalStorage.removeItem(k));
                }
            } catch {
                /* ignore localStorage prefix cleanup errors */
            }
        }
        try {
            const db = await initDB();
            await new Promise<void>((resolve, reject) => {
                try {
                    const tx = db.transaction(STORE_PROGRESS, 'readwrite');
                    const store = tx.objectStore(STORE_PROGRESS);
                    const req = store.openCursor();
                    req.onsuccess = (e) => {
                        const cursor = (e.target as IDBRequest<IDBCursorWithValue | null>).result;
                        if (cursor) {
                            const row = cursor.value as { key?: string };
                            if (row?.key && row.key.startsWith(prefix)) {
                                cursor.delete();
                                removedCount++;
                            }
                            cursor.continue();
                        }
                    };
                    req.onerror = () => reject(req.error || new Error('IDB cursor error'));
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error || new Error('IDB transaction error'));
                    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
                } catch (txErr) {
                    reject(txErr);
                }
            });
        } catch {
            /* ignore IndexedDB cleanup errors */
        }
        return removedCount;
    }

    private sanitizeAnswers(clientAnswers?: Record<string, string>, existingAnswers?: Record<string, string>): Record<string, string> {
        const clean: Record<string, string> = {};
        if (clientAnswers) {
            for (const [k, v] of Object.entries(clientAnswers)) {
                if (!k.startsWith('_grade_')) {
                    clean[k] = v;
                }
            }
        }
        if (existingAnswers) {
            for (const [k, v] of Object.entries(existingAnswers)) {
                if (k.startsWith('_grade_')) {
                    clean[k] = v;
                }
            }
        }
        return clean;
    }

    private computeBackoffDelay(step: number): number {
        return computeJitteredBackoffDelay(step);
    }

    private isLikelyNetworkError(err: unknown): boolean {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            return true;
        }
        if (!err) return false;
        const rec = err as { status?: number; name?: string; message?: string; details?: string };
        if (typeof rec.status === 'number' && [0, 408, 502, 503, 504].includes(rec.status)) {
            return true;
        }
        if (rec.name === 'AbortError' || rec.name === 'TimeoutError') {
            return true;
        }
        const combined = `${rec.message || ''} ${rec.details || ''} ${String(err)}`.toLowerCase();
        return /failed to fetch|networkerror|network request failed|load failed|err_internet_disconnected|err_name_not_resolved|err_network_changed|timeout|timed out|econnrefused|econnreset|etimedout|enotfound|bad gateway|service unavailable|gateway timeout|fetcherror/.test(
            combined,
        );
    }

    private extractErrorMessage(err: unknown): string {
        if (!err) return 'Gagal terhubung ke server penilaian.';
        if (typeof err === 'string') return err.slice(0, 240);
        const rec = err as { message?: string; code?: string };
        const raw = rec.message || String(err);
        return (rec.code ? `[${rec.code}] ${raw}` : raw).slice(0, 240);
    }

    private notifyListeners(): void {
        this.listeners.forEach((listener) => {
            try {
                listener();
            } catch {
                /* ignore listener error */
            }
        });
    }

    subscribeQueueChange(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    // --- QUEUE METHODS ---
    addToQueue(payload: Result, options?: { skipImmediateProcess?: boolean }): Promise<void> {
        const targetCode = String(payload.examCode || '').trim().toUpperCase();
        const targetStudentId = String(payload.student?.studentId || '').trim().toLowerCase();
        const isSameQueuedTarget = (item: QueuedResult) =>
            String(item.examCode || '').trim().toUpperCase() === targetCode &&
            String(item.student?.studentId || '').trim().toLowerCase() === targetStudentId;

        this.syncQueue = this.syncQueue.filter((item) => !isSameQueuedTarget(item));
        const hadFailed = this.failedQueue.some(isSameQueuedTarget);
        if (hadFailed) {
            this.failedQueue = this.failedQueue.filter((item) => !isSameQueuedTarget(item));
        }

        const isFinalSubmission = payload.status === 'completed' || payload.status === 'force_closed';
        const isDeviceOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
        const initialNextRetryAt =
            options?.skipImmediateProcess && isFinalSubmission && isDeviceOnline
                ? Date.now() + computeInitialQueueJitterMs()
                : undefined;

        // Zero-Trust: never persist client-calculated score/correctAnswers into sync queue
        const rawPayload: QueuedResult = {
            ...payload,
            answers: this.sanitizeAnswers(payload.answers),
            score: 0,
            correctAnswers: 0,
            totalQuestions: 0,
            isSynced: false,
            timestamp: Date.now(),
            _retryCount: 0,
            _networkFailCount: 0,
            _nextRetryAt: initialNextRetryAt,
            _lastError: undefined,
            _failedAt: undefined,
        };
        this.syncQueue.push(rawPayload);
        const savePromise = hadFailed
            ? Promise.all([this.saveQueue(), this.saveFailedQueue()]).then(() => undefined)
            : this.saveQueue();
        this.notifyListeners();
        if (!options?.skipImmediateProcess && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
            this.processQueue();
        }
        return savePromise;
    }

    private matchesQueuedIdentity(
        item: QueuedResult,
        examCode: string,
        studentOrId: string | StudentIdentityCandidate,
        studentHint?: StudentIdentityCandidate,
    ): boolean {
        const cleanCode = String(examCode || '').trim().toUpperCase();
        if (String(item.examCode || '').trim().toUpperCase() !== cleanCode) return false;

        if (typeof studentOrId === 'string') {
            if (item.student?.studentId === studentOrId) return true;
            if (studentHint) {
                return isSameStudentIdentity(item.student, { ...studentHint, studentId: studentOrId });
            }
            return false;
        }

        if (studentOrId.studentId && item.student?.studentId === studentOrId.studentId) {
            return true;
        }
        return isSameStudentIdentity(item.student, studentOrId);
    }

    findQueuedSubmission(
        examCode: string,
        studentOrId: string | StudentIdentityCandidate,
        options?: { onlyFinal?: boolean }
    ): QueuedResult | null {
        const onlyFinal = options?.onlyFinal ?? false;
        const matcher = (item: QueuedResult) =>
            this.matchesQueuedIdentity(item, examCode, studentOrId) &&
            (!onlyFinal || item.status === 'completed' || item.status === 'force_closed');

        return this.failedQueue.find(matcher) || this.syncQueue.find(matcher) || null;
    }

    hasPendingSubmission(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): boolean {
        const isFinalMatch = (item: QueuedResult) =>
            this.matchesQueuedIdentity(item, examCode, studentId, studentHint) &&
            (item.status === 'completed' || item.status === 'force_closed');
        return this.syncQueue.some(isFinalMatch) || this.failedQueue.some(isFinalMatch);
    }

    hasFailedSubmission(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): boolean {
        return this.failedQueue.some(
            item =>
                this.matchesQueuedIdentity(item, examCode, studentId, studentHint) &&
                (item.status === 'completed' || item.status === 'force_closed')
        );
    }

    getFailedSubmission(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): QueuedResult | null {
        return (
            this.failedQueue.find(
                item => this.matchesQueuedIdentity(item, examCode, studentId, studentHint)
            ) || null
        );
    }

    getSubmissionSyncState(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): SubmissionSyncState {
        const failed = this.failedQueue.find(
            item =>
                this.matchesQueuedIdentity(item, examCode, studentId, studentHint) &&
                (item.status === 'completed' || item.status === 'force_closed')
        );
        if (failed) {
            return {
                status: 'failed',
                retryCount: failed._retryCount || 0,
                networkFailCount: failed._networkFailCount || 0,
                lastError: failed._lastError,
                failedAt: failed._failedAt,
                item: failed,
            };
        }

        const pending = this.syncQueue.find(
            item =>
                this.matchesQueuedIdentity(item, examCode, studentId, studentHint) &&
                (item.status === 'completed' || item.status === 'force_closed')
        );
        if (pending) {
            return {
                status: 'pending',
                retryCount: pending._retryCount || 0,
                networkFailCount: pending._networkFailCount || 0,
                nextRetryAt: pending._nextRetryAt,
                lastError: pending._lastError,
                item: pending,
            };
        }

        return {
            status: 'synced',
            retryCount: 0,
            networkFailCount: 0,
        };
    }

    async retryQueuedSubmission(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): Promise<boolean> {
        const failedMatch = this.failedQueue.find(
            item => this.matchesQueuedIdentity(item, examCode, studentId, studentHint)
        );

        let movedFromFailed = false;
        if (failedMatch) {
            this.failedQueue = this.failedQueue.filter(
                item => !this.matchesQueuedIdentity(item, examCode, studentId, studentHint)
            );
            this.syncQueue = this.syncQueue.filter(
                item => !this.matchesQueuedIdentity(item, examCode, studentId, studentHint)
            );
            this.syncQueue.push({
                ...failedMatch,
                _retryCount: 0,
                _networkFailCount: 0,
                _nextRetryAt: undefined,
                _failedAt: undefined,
            });
            movedFromFailed = true;
        } else {
            this.syncQueue = this.syncQueue.map(item =>
                this.matchesQueuedIdentity(item, examCode, studentId, studentHint)
                    ? {
                        ...item,
                        _retryCount: 0,
                        _networkFailCount: 0,
                        _nextRetryAt: undefined,
                    }
                    : item
            );
        }

        if (movedFromFailed) {
            await Promise.all([this.saveQueue(), this.saveFailedQueue()]);
        } else {
            await this.saveQueue();
        }
        this.notifyListeners();

        await this.processQueue({ forceBypassBackoff: true });
        return !this.hasPendingSubmission(examCode, studentId, studentHint);
    }

    async discardQueuedForceClosed(
        examCode: string,
        studentOrId: string | StudentIdentityCandidate,
        studentHint?: StudentIdentityCandidate,
    ): Promise<boolean> {
        const cleanCode = String(examCode || '').trim().toUpperCase();
        const now = Date.now();
        const isTargetForceClosed = (item: QueuedResult) =>
            item.status === 'force_closed' &&
            this.matchesQueuedIdentity(item, cleanCode, studentOrId, studentHint);

        const matchedItems = [
            ...this.syncQueue.filter(isTargetForceClosed),
            ...this.failedQueue.filter(isTargetForceClosed),
        ];

        const idCandidate =
            typeof studentOrId === 'string' ? studentOrId : studentOrId.studentId;
        if (cleanCode && idCandidate) {
            this.purgedForceClosedAt.set(`${cleanCode}::${idCandidate}`, now);
        }
        matchedItems.forEach((item) => {
            if (item.student?.studentId) {
                this.purgedForceClosedAt.set(`${cleanCode}::${item.student.studentId}`, now);
            }
        });

        const nextSync = this.syncQueue.filter((item) => !isTargetForceClosed(item));
        const nextFailed = this.failedQueue.filter((item) => !isTargetForceClosed(item));
        const syncChanged = nextSync.length !== this.syncQueue.length;
        const failedChanged = nextFailed.length !== this.failedQueue.length;

        if (!syncChanged && !failedChanged) {
            return false;
        }

        this.syncQueue = nextSync;
        this.failedQueue = nextFailed;

        const saveOps: Promise<void>[] = [];
        if (syncChanged) saveOps.push(this.saveQueue());
        if (failedChanged) saveOps.push(this.saveFailedQueue());
        if (saveOps.length > 0) {
            await Promise.all(saveOps);
        }
        this.notifyListeners();
        return true;
    }

    async discardQueuedCompleted(
        examCode: string,
        studentOrId: string | StudentIdentityCandidate,
        studentHint?: StudentIdentityCandidate,
    ): Promise<boolean> {
        const cleanCode = String(examCode || '').trim().toUpperCase();
        const isTargetCompleted = (item: QueuedResult) =>
            item.status === 'completed' &&
            this.matchesQueuedIdentity(item, cleanCode, studentOrId, studentHint);

        const nextSync = this.syncQueue.filter((item) => !isTargetCompleted(item));
        const nextFailed = this.failedQueue.filter((item) => !isTargetCompleted(item));
        const syncChanged = nextSync.length !== this.syncQueue.length;
        const failedChanged = nextFailed.length !== this.failedQueue.length;

        if (!syncChanged && !failedChanged) {
            return false;
        }

        this.syncQueue = nextSync;
        this.failedQueue = nextFailed;

        const saveOps: Promise<void>[] = [];
        if (syncChanged) saveOps.push(this.saveQueue());
        if (failedChanged) saveOps.push(this.saveFailedQueue());
        if (saveOps.length > 0) {
            await Promise.all(saveOps);
        }
        this.notifyListeners();
        return true;
    }

    waitForQueueSaved(timeoutMs = 2500): Promise<void> {
        return Promise.race([
            this.pendingSaveQueuePromise,
            new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
        ]);
    }

    private saveQueue(): Promise<void> {
        try {
            safeLocalStorage.setItem(QUEUE_LOCAL_KEY, JSON.stringify(this.syncQueue));
        } catch {
            // Quota fallback handled in IndexedDB below
        }
        const writeOp = this.syncQueue.length === 0
            ? this.clearLocalProgress(QUEUE_IDB_KEY).catch(() => {})
            : this.saveLocalProgress(QUEUE_IDB_KEY, this.syncQueue).catch(() => {});
        this.pendingSaveQueuePromise = writeOp;
        return writeOp;
    }

    private saveFailedQueue(): Promise<void> {
        try {
            safeLocalStorage.setItem(FAILED_QUEUE_LOCAL_KEY, JSON.stringify(this.failedQueue));
        } catch {
            // Quota fallback handled in IndexedDB below
        }
        return this.failedQueue.length === 0
            ? this.clearLocalProgress(FAILED_QUEUE_IDB_KEY).catch(() => {})
            : this.saveLocalProgress(FAILED_QUEUE_IDB_KEY, this.failedQueue).catch(() => {});
    }

    getSyncQueue(): QueuedResult[] {
        return this.syncQueue;
    }

    getFailedQueue(): QueuedResult[] {
        return this.failedQueue;
    }

    private async persistRawAnswersBackup(payload: QueuedResult, numericResultId: number | null): Promise<boolean> {
        const student = payload.student;
        let existingAnswers: Record<string, string> = {};
        let existingStatus: string | undefined;
        let existingId: number | null = numericResultId;

        if (existingId) {
            const { data: existingResult } = await supabase
                .from('results')
                .select('id, answers, status')
                .eq('id', existingId)
                .maybeSingle();
            if (existingResult) {
                existingAnswers = (existingResult.answers as Record<string, string>) || {};
                existingStatus = existingResult.status as string | undefined;
            }
        } else {
            const { data: existingResult } = await supabase
                .from('results')
                .select('id, answers, status')
                .eq('exam_code', payload.examCode)
                .eq('student_id', student.studentId)
                .maybeSingle();
            if (existingResult) {
                existingId = Number(existingResult.id);
                existingAnswers = (existingResult.answers as Record<string, string>) || {};
                existingStatus = existingResult.status as string | undefined;
            }
        }

        if (existingStatus === 'completed' || existingStatus === 'force_closed') {
            return true;
        }

        const mergedAnswers = this.sanitizeAnswers(payload.answers, existingAnswers);
        const deviceId = payload.device_id || mergedAnswers['_deviceId'] || null;
        const hasActivityLog = Array.isArray(payload.activityLog) && payload.activityLog.length > 0;

        if (existingId) {
            // Update ONLY raw answers and metadata; never overwrite score/correct_answers/total_questions,
            // never lock status to completed/force_closed before authoritative server RPC grading succeeds,
            // and never wipe an existing server activity_log with an empty array.
            const { error } = await supabase
                .from('results')
                .update({
                    answers: mergedAnswers,
                    status: 'in_progress',
                    ...(hasActivityLog ? { activity_log: payload.activityLog } : {}),
                    location: payload.location || null,
                    ...(deviceId ? { device_id: deviceId } : {}),
                    updated_at: new Date().toISOString(),
                })
                .eq('id', existingId);
            return !error;
        }

        const classNameWithSchool = student.schoolName
            ? `${student.schoolName}::${student.class}`
            : student.class;

        const { error } = await supabase.from('results').upsert({
            exam_code: payload.examCode,
            student_id: student.studentId,
            student_name: student.fullName,
            class_name: classNameWithSchool,
            answers: mergedAnswers,
            status: 'in_progress',
            activity_log: hasActivityLog ? payload.activityLog : [],
            score: 0,
            correct_answers: 0,
            total_questions: 0,
            location: payload.location || null,
            ...(deviceId ? { device_id: deviceId } : {}),
            updated_at: new Date().toISOString(),
        }, { onConflict: 'exam_code,student_id' });

        return !error;
    }

    async processQueue(options?: { forceBypassBackoff?: boolean }): Promise<void> {
        if (this.activeProcessPromise) {
            await this.activeProcessPromise;
            if (this.syncQueue.length === 0) return;
        }
        if (this.isProcessingQueue || this.syncQueue.length === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
            return;
        }

        const now = Date.now();
        const readyItems = options?.forceBypassBackoff
            ? [...this.syncQueue]
            : this.syncQueue.filter(item => !item._nextRetryAt || item._nextRetryAt <= now);

        if (readyItems.length === 0) {
            return;
        }

        this.isProcessingQueue = true;
        const runPromise = (async () => {
            const readySnapshots = readyItems.map(item => ({
                item,
                identity: `${item.examCode}::${item.student?.studentId}::${item.timestamp}`,
            }));
            const remainingProcessed: QueuedResult[] = [];
            const newlyFailed: QueuedResult[] = [];

            for (const { item: payload } of readySnapshots) {
                const purgeKey = `${String(payload.examCode || '').trim().toUpperCase()}::${payload.student?.studentId || ''}`;
                const purgedAt = this.purgedForceClosedAt.get(purgeKey);
                if (payload.status === 'force_closed' && purgedAt && (payload.timestamp || 0) <= purgedAt) {
                    continue;
                }
                try {
                    const student = payload.student;
                    const rawResultId = student.resultId ?? payload.id;
                    const numericResultId =
                        typeof rawResultId === 'number' && !isNaN(rawResultId) && rawResultId < 1e12
                            ? rawResultId
                            : (typeof rawResultId === 'string' && /^\d+$/.test(rawResultId) && Number(rawResultId) < 1e12
                                ? Number(rawResultId)
                                : null);
                    const deviceId = payload.device_id || payload.answers?.['_deviceId'] || null;

                    // 1. Always attempt authoritative Zero-Trust server RPC grading
                    const { error: rpcError } = await supabase.rpc('calculate_and_submit_exam', {
                        p_exam_code: payload.examCode,
                        p_student_id: student.studentId,
                        p_student_name: student.fullName,
                        p_class_name: student.class,
                        p_school_name: student.schoolName || '',
                        p_answers: payload.answers || {},
                        p_status: payload.status || 'in_progress',
                        p_device_info: null,
                        p_location: payload.location || null,
                        p_activity_log: payload.activityLog || [],
                        p_result_id: numericResultId,
                        p_device_id: deviceId
                    });

                    if (!rpcError) {
                        continue;
                    }

                    // 2. RPC failed: backup raw answers ONLY (never client score!)
                    const rawSaved = await this.persistRawAnswersBackup(payload, numericResultId).catch(() => false);

                    // For in_progress heartbeats, raw-answer backup is enough; for completed/force_closed, keep retrying RPC!
                    if (payload.status === 'in_progress' && rawSaved) {
                        continue;
                    }

                    throw rpcError;
                } catch (err) {
                    const errMsg = this.extractErrorMessage(err);
                    const isNetErr = this.isLikelyNetworkError(err);

                    if (isNetErr) {
                        const nextNetFail = (payload._networkFailCount || 0) + 1;
                        remainingProcessed.push({
                            ...payload,
                            _networkFailCount: nextNetFail,
                            _nextRetryAt: Date.now() + this.computeBackoffDelay(nextNetFail),
                            _lastError: errMsg,
                        });
                    } else {
                        const nextRetry = (payload._retryCount || 0) + 1;
                        if (nextRetry < MAX_RETRY_ATTEMPTS) {
                            remainingProcessed.push({
                                ...payload,
                                _retryCount: nextRetry,
                                _nextRetryAt: Date.now() + this.computeBackoffDelay(nextRetry),
                                _lastError: errMsg,
                            });
                        } else if (payload.status === 'completed' || payload.status === 'force_closed') {
                            newlyFailed.push({
                                ...payload,
                                _retryCount: nextRetry,
                                _nextRetryAt: undefined,
                                _lastError: errMsg,
                                _failedAt: Date.now(),
                            });
                        }
                    }
                }
            }

            // Preserve deferred items and any concurrent items added while processing
            const processedIdentities = new Set(readySnapshots.map(s => s.identity));
            const untouchedItems = this.syncQueue.filter(
                item => !processedIdentities.has(`${item.examCode}::${item.student?.studentId}::${item.timestamp}`)
            );
            const activeKeys = new Set(
                untouchedItems.map(item => `${item.examCode}::${item.student?.studentId}`)
            );
            const dedupedProcessed = remainingProcessed.filter(
                item => !activeKeys.has(`${item.examCode}::${item.student?.studentId}`)
            );

            this.syncQueue = [...untouchedItems, ...dedupedProcessed];

            if (newlyFailed.length > 0) {
                const movedIds = new Set(
                    newlyFailed.map(item => `${item.examCode}::${item.student?.studentId}`)
                );
                const filteredFailed = this.failedQueue.filter(
                    item => !movedIds.has(`${item.examCode}::${item.student?.studentId}`)
                );
                // Do not overwrite if a newer concurrent submission entered active queue
                const validFailed = newlyFailed.filter(
                    item => !activeKeys.has(`${item.examCode}::${item.student?.studentId}`)
                );
                this.failedQueue = [...filteredFailed, ...validFailed];
                await Promise.all([this.saveQueue(), this.saveFailedQueue()]);
            } else {
                await this.saveQueue();
            }

            this.notifyListeners();
        })();

        this.activeProcessPromise = runPromise;
        try {
            await runPromise;
        } finally {
            this.isProcessingQueue = false;
            this.activeProcessPromise = null;
        }
    }
}

export const offlineService = new OfflineService();
