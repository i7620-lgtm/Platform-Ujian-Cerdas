import { useState, useEffect, useRef, useCallback } from 'react';
import type { Exam, Student, Result, ResultStatus } from '../types';
import { storageService } from '../services/storage';
import { computeStudentExamDeadline } from '../utils/scheduleUtils';
import { getAntiCheatBlurThresholds } from '../utils/platformUtils';
import {
    captureViewportBaseline,
    detectViewportShrinkAnomaly,
    enterExamKioskMode,
    inspectAndNeutralizeForeignNode,
    isDocumentInFullscreen,
    releaseExamKioskMode,
    requestExamWakeLock,
    sweepForeignRootOverlays,
    type KioskScreenBaseline,
} from '../utils/kioskSecurity';
import type {
    KioskStatusNoticeState,
    KioskViolationOverlayState,
} from '../components/student/exam/StudentExamKioskOverlay';

interface UseExamAntiCheatProps {
    student: Student;
    exam: Exam;
    initialData?: Result | null;
    storageKey: string;
    answersRef: React.MutableRefObject<Record<string, string>>;
    logRef: React.MutableRefObject<string[]>;
    timeLeftRef: React.MutableRefObject<number>;
    onForceSubmit: (isAuto: boolean, status: ResultStatus) => void;
    onTeacherForceStop?: (message: string, status: ResultStatus) => void;
    onBeforeFlush?: () => void;
    isSubmitting: boolean;
    isIntroOpen?: boolean;
}

export const useExamAntiCheat = ({
    student,
    exam,
    initialData,
    storageKey,
    answersRef,
    logRef,
    timeLeftRef,
    onForceSubmit,
    onTeacherForceStop,
    onBeforeFlush,
    isSubmitting,
    isIntroOpen = false,
}: UseExamAntiCheatProps) => {
    const isSubmittingRef = useRef(isSubmitting);
    const [deadline, setDeadline] = useState<number>(0);
    const [kioskViolationOverlay, setKioskViolationOverlay] =
        useState<KioskViolationOverlayState | null>(null);
    const [kioskStatusNotice, setKioskStatusNotice] =
        useState<KioskStatusNoticeState | null>(null);

    const examConfigRef = useRef(exam.config);
    const onForceSubmitRef = useRef(onForceSubmit);
    const onBeforeFlushRef = useRef(onBeforeFlush);

    useEffect(() => {
        examConfigRef.current = exam.config;
        onForceSubmitRef.current = onForceSubmit;
        onBeforeFlushRef.current = onBeforeFlush;
    }, [exam.config, onForceSubmit, onBeforeFlush]);

    const timeListenersRef = useRef<Set<(seconds: number) => void>>(new Set());

    const wakeLockRef = useRef<WakeLockSentinel | null>(null);
    const enteredFullscreenRef = useRef(false);
    const baselineViewportRef = useRef<KioskScreenBaseline | null>(null);
    const kioskGraceUntilRef = useRef(0);
    const lastKioskLogAtRef = useRef<Record<string, number>>({});
    const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const baselineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const getTimeLeft = useCallback(() => timeLeftRef.current, [timeLeftRef]);

    const subscribeTimeLeft = useCallback((listener: (seconds: number) => void) => {
        timeListenersRef.current.add(listener);
        return () => {
            timeListenersRef.current.delete(listener);
        };
    }, []);

    // Keep dynamic isSubmitting status synchronized in real-time ref
    useEffect(() => {
        isSubmittingRef.current = isSubmitting;
    }, [isSubmitting]);

    // Helper to log violation events
    const addViolationLog = useCallback((reason: string) => {
        const timestamp = new Date().toLocaleTimeString();
        logRef.current.push(`[${timestamp}] Pelanggaran: ${reason}`);
        onBeforeFlushRef.current?.();
        storageService.saveLocalProgress(storageKey, {
            answers: answersRef.current,
            logs: logRef.current,
        });
    }, [storageKey, answersRef, logRef]);

    const examMode = exam.config.examMode;
    const timeLimit = exam.config.timeLimit;
    const startDate = exam.config.startDate;
    const endDate = exam.config.endDate;
    const startTime = exam.config.startTime;
    const endTime = exam.config.endTime;
    const timezone = exam.config.timezone;
    const allowOvertime = exam.config.allowOvertime;
    const enableDailyWindow = exam.config.enableDailyWindow;
    const dailyStartTime = exam.config.dailyStartTime;
    const dailyEndTime = exam.config.dailyEndTime;
    const dailySessionsJson = JSON.stringify(exam.config.dailySessions || null);

    // Calculate dynamic deadline (respecting allowOvertime, personal timeLimit, daily session end, and global exam end)
    useEffect(() => {
        const mode = (examMode || 'UJIAN').trim().toUpperCase();
        const isPR = mode === 'PR';

        // Jika aturan ujian masih terbuka dan belum menekan "Mulai Mengerjakan", tahan timer pada durasi penuh
        if (isIntroOpen) {
            const fullSec = isPR ? Infinity : (timeLimit || 0) * 60;
            timeLeftRef.current = fullSec;
            const timeoutId = setTimeout(() => {
                setDeadline(0);
            }, 0);
            return () => clearTimeout(timeoutId);
        }

        const cfg = examConfigRef.current;
        let calculatedDeadline: number;

        if (student.class === 'PREVIEW') {
            const timeLimitMs = isPR ? 0 : (timeLimit || 0) * 60 * 1000;
            calculatedDeadline = timeLimitMs > 0 ? Date.now() + timeLimitMs : Infinity;
        } else {
            const storedStartTime = answersRef.current?.['_startTime']
                ? parseInt(answersRef.current['_startTime'])
                : initialData?.answers?._startTime
                    ? parseInt(initialData.answers._startTime)
                    : null;
            const actualStartTime = storedStartTime || initialData?.timestamp || Date.now();
            calculatedDeadline = computeStudentExamDeadline(
                cfg,
                student.class,
                actualStartTime,
                student.schoolName,
            );
        }

        const timeoutId = setTimeout(() => {
            setDeadline(calculatedDeadline);
        }, 0);

        return () => clearTimeout(timeoutId);
    }, [
        isIntroOpen,
        examMode,
        timeLimit,
        startDate,
        endDate,
        startTime,
        endTime,
        timezone,
        allowOvertime,
        enableDailyWindow,
        dailyStartTime,
        dailyEndTime,
        dailySessionsJson,
        student.class,
        student.schoolName,
        initialData?.timestamp,
        initialData?.answers?._startTime,
    ]);

    // Setup active timers/clocks without causing parent page re-renders every second
    useEffect(() => {
        if (deadline === 0) return;

        const notifyListeners = (nextValue: number) => {
            timeListenersRef.current.forEach((cb) => {
                try {
                    cb(nextValue);
                } catch {
                    // ignore listener error
                }
            });
        };

        const tick = () => {
            if (deadline === Infinity) {
                if (timeLeftRef.current !== Infinity) {
                    timeLeftRef.current = Infinity;
                    notifyListeners(Infinity);
                }
                return;
            }
            const now = Date.now();
            const diff = Math.max(0, Math.floor((deadline - now) / 1000));
            if (timeLeftRef.current !== diff) {
                timeLeftRef.current = diff;
                notifyListeners(diff);
            }

            if (diff <= 0 && student.class !== 'PREVIEW' && !isSubmittingRef.current) {
                const mode = (examMode || 'UJIAN').trim().toUpperCase();
                if (mode !== 'PR') {
                    onForceSubmitRef.current(true, 'completed');
                }
            }
        };

        tick();
        const timer = setInterval(tick, 1000);
        return () => clearInterval(timer);
    }, [deadline, student.class, timeLeftRef, examMode]);

    const detectBehavior = Boolean(exam.config.detectBehavior);
    const continueWithPermission = Boolean(exam.config.continueWithPermission);
    const isPRMode = (examMode || '').trim().toUpperCase() === 'PR';
    const isKioskMonitoringActive =
        student.class !== 'PREVIEW' && !isPRMode && detectBehavior;

    const showStatusNotice = useCallback((message: string) => {
        if (noticeTimerRef.current) {
            clearTimeout(noticeTimerRef.current);
        }
        setKioskStatusNotice({ id: Date.now(), message });
        noticeTimerRef.current = setTimeout(() => {
            noticeTimerRef.current = null;
            setKioskStatusNotice(null);
        }, 6500);
    }, []);

    const dismissKioskStatusNotice = useCallback(() => {
        if (noticeTimerRef.current) {
            clearTimeout(noticeTimerRef.current);
            noticeTimerRef.current = null;
        }
        setKioskStatusNotice(null);
    }, []);

    const triggerKioskSecurityEvent = useCallback(
        (
            category: 'fullscreen' | 'viewport' | 'extension' | 'translate',
            logReason: string,
            overlayPayload?: KioskViolationOverlayState,
            noticeMessage?: string,
        ) => {
            if (isSubmittingRef.current || !isKioskMonitoringActive) return;

            const now = Date.now();
            const lastAt = lastKioskLogAtRef.current[category] || 0;
            if (now - lastAt >= 2500) {
                lastKioskLogAtRef.current[category] = now;
                addViolationLog(logReason);
            }

            if (continueWithPermission) {
                onForceSubmitRef.current(true, 'force_closed');
                return;
            }

            if (overlayPayload) {
                setKioskViolationOverlay(overlayPayload);
            }
            if (noticeMessage) {
                showStatusNotice(noticeMessage);
            }
        },
        [addViolationLog, continueWithPermission, isKioskMonitoringActive, showStatusNotice],
    );

    const activateKioskSession = useCallback(async () => {
        if (!isKioskMonitoringActive) return;

        kioskGraceUntilRef.current = Date.now() + 1800;
        const result = await enterExamKioskMode();
        if (result.wakeLockSentinel) {
            wakeLockRef.current = result.wakeLockSentinel;
        }
        if (result.fullscreenActive) {
            enteredFullscreenRef.current = true;
        }
        setKioskViolationOverlay(null);

        if (baselineTimerRef.current) {
            clearTimeout(baselineTimerRef.current);
        }
        baselineTimerRef.current = setTimeout(() => {
            baselineTimerRef.current = null;
            baselineViewportRef.current = captureViewportBaseline();
        }, 450);
    }, [isKioskMonitoringActive]);

    const reenterKioskFullscreen = useCallback(async () => {
        await activateKioskSession();
        if (baselineViewportRef.current) {
            const anomaly = detectViewportShrinkAnomaly(
                baselineViewportRef.current,
                enteredFullscreenRef.current,
            );
            if (!anomaly.isSuspicious) {
                setKioskViolationOverlay(null);
            }
        }
    }, [activateKioskSession]);

    // Release Kiosk locks cleanly when submitting or leaving exam page
    useEffect(() => {
        if (!isSubmitting && isKioskMonitoringActive) return;

        const sentinel = wakeLockRef.current;
        wakeLockRef.current = null;
        enteredFullscreenRef.current = false;
        releaseExamKioskMode(sentinel);
    }, [isSubmitting, isKioskMonitoringActive]);

    useEffect(() => {
        return () => {
            if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
            if (baselineTimerRef.current) clearTimeout(baselineTimerRef.current);
            const sentinel = wakeLockRef.current;
            wakeLockRef.current = null;
            enteredFullscreenRef.current = false;
            releaseExamKioskMode(sentinel);
        };
    }, []);

    // Re-acquire Screen Wake Lock when tab becomes visible again
    useEffect(() => {
        if (!isKioskMonitoringActive || isIntroOpen || isSubmitting) return;

        const handleWakeVisibility = async () => {
            if (document.hidden || isSubmittingRef.current) return;
            const currentSentinel = wakeLockRef.current;
            if (!currentSentinel || currentSentinel.released) {
                const nextSentinel = await requestExamWakeLock();
                if (nextSentinel) {
                    wakeLockRef.current = nextSentinel;
                }
            }
        };

        document.addEventListener('visibilitychange', handleWakeVisibility);
        return () => {
            document.removeEventListener('visibilitychange', handleWakeVisibility);
        };
    }, [isKioskMonitoringActive, isIntroOpen, isSubmitting]);

    // Fullscreen Exit & Split-Screen / Floating Window Guard
    useEffect(() => {
        if (!isKioskMonitoringActive || isIntroOpen || isSubmitting) return;

        if (!baselineViewportRef.current) {
            baselineViewportRef.current = captureViewportBaseline();
        }

        let fsDebounce: ReturnType<typeof setTimeout> | null = null;
        let resizeDebounce: ReturnType<typeof setTimeout> | null = null;

        const handleFullscreenChange = () => {
            if (isSubmittingRef.current) return;
            if (Date.now() < kioskGraceUntilRef.current) return;

            if (isDocumentInFullscreen()) {
                enteredFullscreenRef.current = true;
                baselineViewportRef.current = captureViewportBaseline();
                setKioskViolationOverlay((prev) =>
                    prev?.reason === 'fullscreen_exit' ? null : prev,
                );
                return;
            }

            if (!enteredFullscreenRef.current) return;

            if (fsDebounce) clearTimeout(fsDebounce);
            fsDebounce = setTimeout(() => {
                if (
                    isSubmittingRef.current ||
                    isDocumentInFullscreen() ||
                    Date.now() < kioskGraceUntilRef.current
                ) {
                    return;
                }
                triggerKioskSecurityEvent(
                    'fullscreen',
                    'Keluar dari mode layar penuh (Kiosk)',
                    {
                        active: true,
                        reason: 'fullscreen_exit',
                        message:
                            'Ujian ini mewajibkan mode layar penuh (Kiosk) selama pengerjaan berlangsung.',
                    },
                );
            }, 250);
        };

        const evaluateViewportSize = () => {
            if (isSubmittingRef.current || Date.now() < kioskGraceUntilRef.current) {
                return;
            }
            const base = baselineViewportRef.current || captureViewportBaseline();
            const anomaly = detectViewportShrinkAnomaly(base, enteredFullscreenRef.current);

            if (anomaly.isSuspicious) {
                triggerKioskSecurityEvent(
                    'viewport',
                    anomaly.detail ||
                        'Terdeteksi layar terbelah (split-screen) atau jendela melayang',
                    {
                        active: true,
                        reason: 'window_resized',
                        message:
                            'Ukuran layar menyusut secara tidak wajar (split-screen atau jendela melayang). Kembalikan jendela ke tampilan penuh.',
                    },
                );
            } else {
                setKioskViolationOverlay((prev) =>
                    prev?.reason === 'window_resized' ? null : prev,
                );
            }
        };

        const handleResize = () => {
            if (resizeDebounce) clearTimeout(resizeDebounce);
            resizeDebounce = setTimeout(evaluateViewportSize, 350);
        };

        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
        window.addEventListener('resize', handleResize);
        window.visualViewport?.addEventListener('resize', handleResize);

        return () => {
            if (fsDebounce) clearTimeout(fsDebounce);
            if (resizeDebounce) clearTimeout(resizeDebounce);
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
            document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
            window.removeEventListener('resize', handleResize);
            window.visualViewport?.removeEventListener('resize', handleResize);
        };
    }, [isKioskMonitoringActive, isIntroOpen, isSubmitting, triggerKioskSecurityEvent]);

    // MutationObserver Anti Floating AI Extension & Anti-Translate Guard
    useEffect(() => {
        if (!isKioskMonitoringActive || isIntroOpen || isSubmitting) return;

        // Sweep any extension widgets already present before exam started
        const initialSweepTimer = setTimeout(() => {
            if (isSubmittingRef.current) return;
            const initialSweep = sweepForeignRootOverlays();
            if (initialSweep.detected) {
                triggerKioskSecurityEvent(
                    initialSweep.kind === 'translate_extension' ? 'translate' : 'extension',
                    initialSweep.label || 'Terdeteksi ekstensi / elemen asing pada halaman ujian',
                    undefined,
                    'Ekstensi atau elemen melayang terdeteksi dan diblokir oleh sistem ujian.',
                );
            }
        }, 0);

        const handleMutations = (mutations: MutationRecord[]) => {
            if (isSubmittingRef.current) return;

            for (const mutation of mutations) {
                if (
                    mutation.type === 'attributes' &&
                    mutation.target === document.documentElement
                ) {
                    const cls = document.documentElement.classList;
                    if (cls.contains('translated-ltr') || cls.contains('translated-rtl')) {
                        cls.remove('translated-ltr', 'translated-rtl');
                        triggerKioskSecurityEvent(
                            'translate',
                            'Terdeteksi upaya terjemahan halaman otomatis',
                            undefined,
                            'Fitur terjemahan otomatis diblokir selama ujian berlangsung.',
                        );
                    }
                    continue;
                }

                if (mutation.type !== 'childList' || mutation.addedNodes.length === 0) {
                    continue;
                }

                const rootEl = document.getElementById('root');
                const isInsideReactRoot = Boolean(rootEl && rootEl.contains(mutation.target));

                for (const node of Array.from(mutation.addedNodes)) {
                    if (!(node instanceof HTMLElement)) continue;

                    if (isInsideReactRoot) {
                        // Only check for Google Translate <font> wrappers or explicit extension widgets injected inside #root
                        const cls = typeof node.className === 'string' ? node.className : '';
                        if (
                            node.tagName === 'FONT' ||
                            /goog-te|skiptranslate|translated-(ltr|rtl)/i.test(cls)
                        ) {
                            triggerKioskSecurityEvent(
                                'translate',
                                'Terdeteksi upaya terjemahan teks soal otomatis',
                                undefined,
                                'Terjemahan otomatis dilarang selama ujian.',
                            );
                        } else if (
                            /monica|sider|liner|harpa|chatgpt|perplexity|merlin|maxai|questionai|gauth/i.test(
                                `${node.id || ''} ${cls}`,
                            )
                        ) {
                            try {
                                node.style.setProperty('display', 'none', 'important');
                                node.remove();
                            } catch {
                                // ignore
                            }
                            triggerKioskSecurityEvent(
                                'extension',
                                'Terdeteksi ekstensi AI disuntikkan ke halaman ujian',
                                undefined,
                                'Ekstensi AI terdeteksi dan dinetralkan oleh sistem.',
                            );
                        }
                        continue;
                    }

                    const scan = inspectAndNeutralizeForeignNode(node);
                    if (scan.detected) {
                        triggerKioskSecurityEvent(
                            scan.kind === 'translate_extension' ? 'translate' : 'extension',
                            scan.label || 'Terdeteksi ekstensi AI / elemen asing pada halaman ujian',
                            undefined,
                            scan.kind === 'translate_extension'
                                ? 'Pengaya penerjemah diblokir selama ujian.'
                                : 'Ekstensi AI atau jendela asing terdeteksi dan ditutup oleh sistem.',
                        );
                    }
                }
            }
        };

        const observer = new MutationObserver(handleMutations);
        if (document.body) {
            observer.observe(document.body, { childList: true, subtree: false });
        }
        observer.observe(document.documentElement, {
            childList: true,
            attributes: true,
            attributeFilter: ['class'],
        });
        const rootEl = document.getElementById('root');
        if (rootEl) {
            observer.observe(rootEl, { childList: true, subtree: true });
        }

        return () => {
            clearTimeout(initialSweepTimer);
            observer.disconnect();
        };
    }, [isKioskMonitoringActive, isIntroOpen, isSubmitting, triggerKioskSecurityEvent]);

    // Handle Active Anti-Cheat (Meninggalkan Halaman / Buka Tab Baru / Keluar Halaman)
    useEffect(() => {
        const isPR = (examMode || '').trim().toUpperCase() === 'PR';
        if (student.class === 'PREVIEW' || !detectBehavior || isPR || isIntroOpen) return;

        const { softLogDelayMs, hardLockDelayMs } = getAntiCheatBlurThresholds();
        let blurTimeout: ReturnType<typeof setTimeout> | null = null;
        let notifLockTimeout: ReturnType<typeof setTimeout> | null = null;

        const handleViolation = (type: 'soft' | 'hard', reason: string) => {
            const currentIsPR = (examMode || '').trim().toUpperCase() === 'PR';
            if (isSubmittingRef.current || currentIsPR) return;

            const timestamp = new Date().toLocaleTimeString();
            logRef.current.push(`[${timestamp}] Pelanggaran: ${reason}`);
            onBeforeFlushRef.current?.();
            storageService.saveLocalProgress(storageKey, {
                answers: answersRef.current,
                logs: logRef.current,
            });

            if (type === 'hard' && continueWithPermission) {
                onForceSubmitRef.current(true, 'force_closed');
            }
        };

        const handleVisibilityChange = () => {
            if (document.hidden && !isSubmittingRef.current) {
                handleViolation('hard', 'Meninggalkan halaman / beralih aplikasi');
            }
        };

        const handlePageHide = () => {
            onBeforeFlushRef.current?.();
            storageService.saveLocalProgress(storageKey, {
                answers: answersRef.current,
                logs: logRef.current,
            });
        };

        const handleBlur = () => {
            if (isSubmittingRef.current) return;

            const activeEl = document.activeElement;
            const isTypingField =
                activeEl &&
                (activeEl.tagName === 'INPUT' ||
                 activeEl.tagName === 'TEXTAREA' ||
                 activeEl.tagName === 'SELECT' ||
                 (activeEl as HTMLElement).isContentEditable);

            if (isTypingField) {
                return;
            }

            if (blurTimeout) clearTimeout(blurTimeout);
            blurTimeout = setTimeout(() => {
                if (document.hidden && !isSubmittingRef.current) {
                    handleViolation('hard', 'Meninggalkan halaman ujian');
                } else if (!document.hasFocus() && !isSubmittingRef.current) {
                    handleViolation('soft', 'Kehilangan fokus sementara / notifikasi');
                }
            }, softLogDelayMs);

            if (notifLockTimeout) clearTimeout(notifLockTimeout);
            notifLockTimeout = setTimeout(() => {
                if (!isSubmittingRef.current && (!document.hasFocus() || document.hidden)) {
                    handleViolation(
                        'hard',
                        `Melihat notifikasi / kehilangan fokus lebih dari ${Math.round(hardLockDelayMs / 1000)} detik`,
                    );
                }
            }, hardLockDelayMs);
        };

        const handleFocus = () => {
            if (blurTimeout) {
                clearTimeout(blurTimeout);
                blurTimeout = null;
            }
            if (notifLockTimeout) {
                clearTimeout(notifLockTimeout);
                notifLockTimeout = null;
            }
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('pagehide', handlePageHide);
        window.addEventListener('blur', handleBlur);
        window.addEventListener('focus', handleFocus);

        return () => {
            if (blurTimeout) clearTimeout(blurTimeout);
            if (notifLockTimeout) clearTimeout(notifLockTimeout);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('pagehide', handlePageHide);
            window.removeEventListener('blur', handleBlur);
            window.removeEventListener('focus', handleFocus);
        };
    }, [examMode, detectBehavior, continueWithPermission, student.class, storageKey, answersRef, logRef, isIntroOpen]);

    // Handle Exam Force Stopped by Teacher
    useEffect(() => {
        if (exam.config.isFinished && student.class !== 'PREVIEW' && !isSubmittingRef.current) {
            const msg = "Ujian telah dihentikan oleh Guru. Jawaban Anda akan dikumpulkan otomatis.";
            if (onTeacherForceStop) {
                onTeacherForceStop(msg, 'completed');
            } else {
                onForceSubmitRef.current(true, 'completed');
            }
        }
    }, [exam.config.isFinished, onTeacherForceStop, student.class]);

    const activeOverlay =
        isKioskMonitoringActive && !isIntroOpen && !isSubmitting
            ? kioskViolationOverlay
            : null;
    const activeNotice =
        isKioskMonitoringActive && !isIntroOpen && !isSubmitting
            ? kioskStatusNotice
            : null;

    return {
        getTimeLeft,
        subscribeTimeLeft,
        addViolationLog,
        activateKioskSession,
        reenterKioskFullscreen,
        kioskViolationOverlay: activeOverlay,
        kioskStatusNotice: activeNotice,
        dismissKioskStatusNotice,
    };
};
