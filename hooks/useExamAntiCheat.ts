import { useState, useEffect, useRef, useCallback } from 'react';
import type { Exam, Student, Result, ResultStatus } from '../types';
import { storageService } from '../services/storage';
import { computeStudentExamDeadline } from '../utils/scheduleUtils';
import {
    getAntiCheatBlurThresholds,
    isIOSWebKit,
    isTouchCapableDevice,
} from '../utils/platformUtils';
import {
    getServerClockOffsetMs,
    getServerNowMs,
    syncServerClockOffset,
} from '../utils/serverClock';
import {
    AI_EXTENSION_PATTERN,
    BENIGN_EXTENSION_PATTERN,
    captureViewportBaseline,
    detectViewportShrinkAnomaly,
    enterExamKioskMode,
    inspectAndNeutralizeForeignNode,
    isDocumentInFullscreen,
    isTouchOrientationFlip,
    releaseExamKioskMode,
    requestExamWakeLock,
    sweepForeignRootOverlays,
    type KioskScreenBaseline,
} from '../utils/kioskSecurity';
import type {
    KioskStatusNoticeState,
    KioskViolationOverlayState,
} from '../components/student/exam/StudentExamKioskOverlay';
import {
    resolveSessionStartTimeMs,
    shouldHoldImmediateExpiredEmptyExam,
} from '../utils/examSessionGuard';

const VISIBILITY_LOCK_GRACE_MS = 5000;
const MOBILE_TYPING_GRACE_MS = 10000;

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
    onHoldEmptyExpiredSession?: (info: { deadlineMs: number; startTimeMs: number | null }) => void;
    onBeforeFlush?: () => void;
    isSubmitting: boolean;
    isIntroOpen?: boolean;
    permissionGraceUntilRef?: React.MutableRefObject<number>;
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
    onHoldEmptyExpiredSession,
    onBeforeFlush,
    isSubmitting,
    isIntroOpen = false,
    permissionGraceUntilRef,
}: UseExamAntiCheatProps) => {
    const isSubmittingRef = useRef(isSubmitting);
    const [deadline, setDeadline] = useState<number>(0);
    const [serverClockVersion, setServerClockVersion] = useState<number>(0);
    const [kioskViolationOverlay, setKioskViolationOverlay] =
        useState<KioskViolationOverlayState | null>(null);
    const [kioskStatusNotice, setKioskStatusNotice] =
        useState<KioskStatusNoticeState | null>(null);

    const examConfigRef = useRef(exam.config);
    const onForceSubmitRef = useRef(onForceSubmit);
    const onHoldEmptyExpiredSessionRef = useRef(onHoldEmptyExpiredSession);
    const onBeforeFlushRef = useRef(onBeforeFlush);
    const deadlineCalculatedAtRef = useRef<number>(0);
    const deadlineStartTimeRef = useRef<number | null>(null);
    const hasHeldEmptyExpiredRef = useRef(false);

    useEffect(() => {
        examConfigRef.current = exam.config;
        onForceSubmitRef.current = onForceSubmit;
        onHoldEmptyExpiredSessionRef.current = onHoldEmptyExpiredSession;
        onBeforeFlushRef.current = onBeforeFlush;
    }, [exam.config, onForceSubmit, onHoldEmptyExpiredSession, onBeforeFlush]);

    // Sync local clock against server so skewed student device clocks do not end exams prematurely
    useEffect(() => {
        if (student.class === 'PREVIEW') return;
        let cancelled = false;
        const prevOffset = getServerClockOffsetMs();
        syncServerClockOffset().then((nextOffset) => {
            if (!cancelled && nextOffset !== prevOffset) {
                setServerClockVersion((v) => v + 1);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [student.class, exam.code]);

    const timeListenersRef = useRef<Set<(seconds: number) => void>>(new Set());

    const wakeLockRef = useRef<WakeLockSentinel | null>(null);
    const enteredFullscreenRef = useRef(false);
    const baselineViewportRef = useRef<KioskScreenBaseline | null>(null);
    const kioskGraceUntilRef = useRef(0);
    const lastKioskLogAtRef = useRef<Record<string, number>>({});
    const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const baselineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const kioskEscalationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const visibilityLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const activeOverlayReasonRef = useRef<KioskViolationOverlayState['reason'] | null>(null);
    const lastInputFocusAtRef = useRef(0);

    const getTimeLeft = useCallback(() => timeLeftRef.current, [timeLeftRef]);

    const subscribeTimeLeft = useCallback((listener: (seconds: number) => void) => {
        timeListenersRef.current.add(listener);
        return () => {
            timeListenersRef.current.delete(listener);
        };
    }, []);

    const clearKioskEscalationTimer = useCallback(() => {
        if (kioskEscalationTimerRef.current) {
            clearTimeout(kioskEscalationTimerRef.current);
            kioskEscalationTimerRef.current = null;
        }
    }, []);

    const clearVisibilityLockTimer = useCallback(() => {
        if (visibilityLockTimerRef.current) {
            clearTimeout(visibilityLockTimerRef.current);
            visibilityLockTimerRef.current = null;
        }
    }, []);

    // Keep dynamic isSubmitting status synchronized in real-time ref
    useEffect(() => {
        isSubmittingRef.current = isSubmitting;
        if (isSubmitting) {
            clearKioskEscalationTimer();
            clearVisibilityLockTimer();
        }
    }, [isSubmitting, clearKioskEscalationTimer, clearVisibilityLockTimer]);

    const flushAntiCheatLocalProgress = useCallback(() => {
        if (onBeforeFlushRef.current) {
            onBeforeFlushRef.current();
            return;
        }
        const resolvedResultId = student.resultId ?? initialData?.id;
        storageService.saveLocalProgress(storageKey, {
            answers: answersRef.current,
            logs: logRef.current,
            ...(typeof resolvedResultId === 'number' && resolvedResultId > 0
                ? { resultId: resolvedResultId }
                : {}),
            ...(student.fullName ? { studentName: student.fullName } : {}),
            lastUpdated: Date.now(),
        });
    }, [storageKey, answersRef, logRef, student.resultId, student.fullName, initialData?.id]);

    // Helper to log violation events
    const addViolationLog = useCallback((reason: string) => {
        const timestamp = new Date().toLocaleTimeString();
        logRef.current.push(`[${timestamp}] Pelanggaran: ${reason}`);
        flushAntiCheatLocalProgress();
    }, [logRef, flushAntiCheatLocalProgress]);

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
        const nowAtCalc = getServerNowMs();
        let resolvedStartTime: number | null = null;

        if (student.class === 'PREVIEW') {
            const timeLimitMs = isPR ? 0 : (timeLimit || 0) * 60 * 1000;
            calculatedDeadline = timeLimitMs > 0 ? nowAtCalc + timeLimitMs : Infinity;
        } else {
            resolvedStartTime =
                resolveSessionStartTimeMs(answersRef.current, null) ??
                resolveSessionStartTimeMs(initialData?.answers, initialData?.timestamp);
            const actualStartTime = resolvedStartTime || nowAtCalc;
            calculatedDeadline = computeStudentExamDeadline(
                cfg,
                student.class,
                actualStartTime,
                student.schoolName,
            );
        }

        hasHeldEmptyExpiredRef.current = false;
        deadlineCalculatedAtRef.current = nowAtCalc;
        deadlineStartTimeRef.current = resolvedStartTime;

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
        initialData?.answers,
        answersRef,
        timeLeftRef,
        serverClockVersion,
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
            const now = getServerNowMs();
            const diff = Math.max(0, Math.floor((deadline - now) / 1000));
            if (timeLeftRef.current !== diff) {
                timeLeftRef.current = diff;
                notifyListeners(diff);
            }

            if (diff <= 0 && student.class !== 'PREVIEW' && !isSubmittingRef.current) {
                const mode = (examMode || 'UJIAN').trim().toUpperCase();
                const isPR = mode === 'PR';
                if (
                    shouldHoldImmediateExpiredEmptyExam({
                        isPreview: false,
                        isPR,
                        deadlineMs: deadline,
                        calculatedAtMs: deadlineCalculatedAtRef.current || now,
                        answers: answersRef.current,
                    })
                ) {
                    if (!hasHeldEmptyExpiredRef.current) {
                        hasHeldEmptyExpiredRef.current = true;
                        onHoldEmptyExpiredSessionRef.current?.({
                            deadlineMs: deadline,
                            startTimeMs: deadlineStartTimeRef.current,
                        });
                    }
                    return;
                }
                if (mode !== 'PR' && !hasHeldEmptyExpiredRef.current) {
                    onForceSubmitRef.current(true, 'completed');
                }
            }
        };

        tick();
        const timer = setInterval(tick, 1000);
        return () => clearInterval(timer);
    }, [deadline, student.class, timeLeftRef, examMode, answersRef]);

    const detectBehavior = Boolean(exam.config.detectBehavior);
    const continueWithPermission = Boolean(exam.config.continueWithPermission);
    const isPRMode = (examMode || '').trim().toUpperCase() === 'PR';
    const isKioskMonitoringActive =
        student.class !== 'PREVIEW' && !isPRMode && detectBehavior;

    const isWithinAntiCheatGrace = useCallback(() => {
        const now = Date.now();
        const permGrace = permissionGraceUntilRef?.current || 0;
        return now < kioskGraceUntilRef.current || now < permGrace;
    }, [permissionGraceUntilRef]);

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

    const clearRecoveryOverlayForReason = useCallback(
        (reason: KioskViolationOverlayState['reason']) => {
            if (activeOverlayReasonRef.current === reason) {
                activeOverlayReasonRef.current = null;
                clearKioskEscalationTimer();
                setKioskViolationOverlay(null);
            }
        },
        [clearKioskEscalationTimer],
    );

    const triggerKioskSecurityEvent = useCallback(
        (
            category: 'fullscreen' | 'viewport' | 'extension' | 'translate',
            logReason: string,
            options?: {
                overlayPayload?: KioskViolationOverlayState;
                noticeMessage?: string;
                enforceLock?: boolean;
            },
        ) => {
            if (isSubmittingRef.current || !isKioskMonitoringActive) return;

            const { overlayPayload, noticeMessage, enforceLock = false } = options || {};

            const now = Date.now();
            const lastAt = lastKioskLogAtRef.current[category] || 0;
            if (now - lastAt >= 2500) {
                lastKioskLogAtRef.current[category] = now;
                addViolationLog(logReason);
            }

            if (overlayPayload) {
                activeOverlayReasonRef.current = overlayPayload.reason;
                setKioskViolationOverlay(overlayPayload);

                // Show recovery overlay first; only lock if still unrecovered after 8 seconds
                if (continueWithPermission && !kioskEscalationTimerRef.current) {
                    kioskEscalationTimerRef.current = setTimeout(() => {
                        kioskEscalationTimerRef.current = null;
                        if (isSubmittingRef.current || !isKioskMonitoringActive) return;
                        onForceSubmitRef.current(true, 'force_closed');
                    }, 8000);
                }
                return;
            }

            if (noticeMessage) {
                showStatusNotice(noticeMessage);
            }

            if (enforceLock && continueWithPermission) {
                onForceSubmitRef.current(true, 'force_closed');
            }
        },
        [
            addViolationLog,
            continueWithPermission,
            isKioskMonitoringActive,
            showStatusNotice,
        ],
    );

    const activateKioskSession = useCallback(async () => {
        if (!isKioskMonitoringActive) return;

        kioskGraceUntilRef.current = Math.max(
            kioskGraceUntilRef.current,
            Date.now() + 3500,
        );
        clearKioskEscalationTimer();
        activeOverlayReasonRef.current = null;
        setKioskViolationOverlay(null);

        const result = await enterExamKioskMode();
        if (result.wakeLockSentinel) {
            wakeLockRef.current = result.wakeLockSentinel;
        }
        if (result.fullscreenActive) {
            enteredFullscreenRef.current = true;
        }

        if (baselineTimerRef.current) {
            clearTimeout(baselineTimerRef.current);
        }
        baselineTimerRef.current = setTimeout(() => {
            baselineTimerRef.current = null;
            baselineViewportRef.current = captureViewportBaseline();
        }, 700);
    }, [clearKioskEscalationTimer, isKioskMonitoringActive]);

    const reenterKioskFullscreen = useCallback(async () => {
        if (activeOverlayReasonRef.current === 'tab_hidden') {
            clearVisibilityLockTimer();
            activeOverlayReasonRef.current = null;
            setKioskViolationOverlay(null);
            kioskGraceUntilRef.current = Math.max(
                kioskGraceUntilRef.current,
                Date.now() + 2000,
            );
            return;
        }
        await activateKioskSession();
        if (baselineViewportRef.current) {
            const recentTyping = Date.now() - lastInputFocusAtRef.current < MOBILE_TYPING_GRACE_MS;
            const anomaly = detectViewportShrinkAnomaly(
                baselineViewportRef.current,
                enteredFullscreenRef.current,
                recentTyping,
            );
            if (!anomaly.isSuspicious) {
                activeOverlayReasonRef.current = null;
                clearKioskEscalationTimer();
                setKioskViolationOverlay(null);
            }
        }
    }, [activateKioskSession, clearKioskEscalationTimer, clearVisibilityLockTimer]);

    // Startup / Post-Unlock Resume Stabilization Grace
    // Runs even when showConfigIntro === false (e.g. student just resumed after entering 4-digit unlock token)
    useEffect(() => {
        if (!isKioskMonitoringActive || isIntroOpen || isSubmitting) {
            clearKioskEscalationTimer();
            activeOverlayReasonRef.current = null;
            return;
        }

        kioskGraceUntilRef.current = Math.max(
            kioskGraceUntilRef.current,
            Date.now() + 3500,
        );

        let cancelled = false;
        if (!wakeLockRef.current || wakeLockRef.current.released) {
            requestExamWakeLock().then((sentinel) => {
                if (!cancelled && sentinel) {
                    wakeLockRef.current = sentinel;
                }
            });
        }

        if (baselineTimerRef.current) {
            clearTimeout(baselineTimerRef.current);
        }
        baselineTimerRef.current = setTimeout(() => {
            baselineTimerRef.current = null;
            if (!cancelled && !isSubmittingRef.current) {
                baselineViewportRef.current = captureViewportBaseline();
            }
        }, 900);

        return () => {
            cancelled = true;
        };
    }, [
        isKioskMonitoringActive,
        isIntroOpen,
        isSubmitting,
        clearKioskEscalationTimer,
    ]);

    // Release Kiosk locks cleanly when submitting or leaving exam page
    useEffect(() => {
        if (!isSubmitting && isKioskMonitoringActive) return;

        clearKioskEscalationTimer();
        const sentinel = wakeLockRef.current;
        wakeLockRef.current = null;
        enteredFullscreenRef.current = false;
        releaseExamKioskMode(sentinel);
    }, [isSubmitting, isKioskMonitoringActive, clearKioskEscalationTimer]);

    useEffect(() => {
        return () => {
            if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
            if (baselineTimerRef.current) clearTimeout(baselineTimerRef.current);
            clearKioskEscalationTimer();
            clearVisibilityLockTimer();
            const sentinel = wakeLockRef.current;
            wakeLockRef.current = null;
            enteredFullscreenRef.current = false;
            releaseExamKioskMode(sentinel);
        };
    }, [clearKioskEscalationTimer, clearVisibilityLockTimer]);

    // Track recent input activity for mobile soft-keyboard resize heuristics
    useEffect(() => {
        if (!isKioskMonitoringActive || isIntroOpen || isSubmitting) return;
        const markInputActivity = (e: Event) => {
            const target = e.target as HTMLElement | null;
            if (!target) return;
            const tag = target.tagName;
            if (
                tag === 'INPUT' ||
                tag === 'TEXTAREA' ||
                tag === 'SELECT' ||
                target.isContentEditable
            ) {
                lastInputFocusAtRef.current = Date.now();
            }
        };
        document.addEventListener('focusin', markInputActivity, true);
        document.addEventListener('input', markInputActivity, true);
        document.addEventListener('keydown', markInputActivity, true);
        return () => {
            document.removeEventListener('focusin', markInputActivity, true);
            document.removeEventListener('input', markInputActivity, true);
            document.removeEventListener('keydown', markInputActivity, true);
        };
    }, [isKioskMonitoringActive, isIntroOpen, isSubmitting]);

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

            if (isDocumentInFullscreen()) {
                enteredFullscreenRef.current = true;
                baselineViewportRef.current = captureViewportBaseline();
                clearRecoveryOverlayForReason('fullscreen_exit');
                return;
            }

            if (isWithinAntiCheatGrace() || !enteredFullscreenRef.current) return;

            if (fsDebounce) clearTimeout(fsDebounce);
            fsDebounce = setTimeout(() => {
                if (
                    isSubmittingRef.current ||
                    isDocumentInFullscreen() ||
                    isWithinAntiCheatGrace()
                ) {
                    return;
                }
                triggerKioskSecurityEvent(
                    'fullscreen',
                    'Keluar dari mode layar penuh (Kiosk)',
                    {
                        overlayPayload: {
                            active: true,
                            reason: 'fullscreen_exit',
                            message: continueWithPermission
                                ? 'Ujian ini mewajibkan mode layar penuh (Kiosk). Ketuk "Kembali ke Layar Penuh" dalam 8 detik agar sesi tidak terkunci otomatis.'
                                : 'Ujian ini mewajibkan mode layar penuh (Kiosk) selama pengerjaan berlangsung.',
                        },
                    },
                );
            }, 350);
        };

        const evaluateViewportSize = () => {
            if (isSubmittingRef.current || isWithinAntiCheatGrace()) {
                return;
            }
            const base = baselineViewportRef.current || captureViewportBaseline();
            const curW = window.innerWidth || document.documentElement.clientWidth || 0;
            const curH = window.innerHeight || document.documentElement.clientHeight || 0;
            const isTouch = isTouchCapableDevice() || isIOSWebKit();

            // Refresh baseline on genuine phone/tablet rotation instead of flagging split-screen
            if (
                isTouchOrientationFlip({
                    baseW: base.width,
                    baseH: base.height,
                    curW,
                    curH,
                    isTouch,
                })
            ) {
                baselineViewportRef.current = captureViewportBaseline();
                clearRecoveryOverlayForReason('window_resized');
                return;
            }

            const recentTyping = Date.now() - lastInputFocusAtRef.current < MOBILE_TYPING_GRACE_MS;
            const anomaly = detectViewportShrinkAnomaly(
                base,
                enteredFullscreenRef.current,
                recentTyping,
            );

            if (anomaly.isSuspicious) {
                triggerKioskSecurityEvent(
                    'viewport',
                    anomaly.detail ||
                        'Terdeteksi layar terbelah (split-screen) atau jendela melayang',
                    {
                        overlayPayload: {
                            active: true,
                            reason: 'window_resized',
                            message: continueWithPermission
                                ? 'Ukuran layar menyusut (split-screen atau jendela melayang). Kembalikan ke layar penuh dalam 8 detik agar sesi tidak terkunci otomatis.'
                                : 'Ukuran layar menyusut secara tidak wajar (split-screen atau jendela melayang). Kembalikan jendela ke tampilan penuh.',
                        },
                    },
                );
            } else {
                clearRecoveryOverlayForReason('window_resized');
            }
        };

        const handleResize = () => {
            if (resizeDebounce) clearTimeout(resizeDebounce);
            resizeDebounce = setTimeout(evaluateViewportSize, 450);
        };

        const handleOrientationChange = () => {
            if (resizeDebounce) clearTimeout(resizeDebounce);
            kioskGraceUntilRef.current = Math.max(
                kioskGraceUntilRef.current,
                Date.now() + 1500,
            );
            resizeDebounce = setTimeout(() => {
                if (isSubmittingRef.current) return;
                baselineViewportRef.current = captureViewportBaseline();
                clearRecoveryOverlayForReason('window_resized');
            }, 450);
        };

        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
        window.addEventListener('resize', handleResize);
        window.addEventListener('orientationchange', handleOrientationChange);
        window.visualViewport?.addEventListener('resize', handleResize);

        return () => {
            if (fsDebounce) clearTimeout(fsDebounce);
            if (resizeDebounce) clearTimeout(resizeDebounce);
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
            document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
            window.removeEventListener('resize', handleResize);
            window.removeEventListener('orientationchange', handleOrientationChange);
            window.visualViewport?.removeEventListener('resize', handleResize);
        };
    }, [
        isKioskMonitoringActive,
        isIntroOpen,
        isSubmitting,
        continueWithPermission,
        isWithinAntiCheatGrace,
        clearRecoveryOverlayForReason,
        triggerKioskSecurityEvent,
    ]);

    // MutationObserver Anti Floating AI Extension & Anti-Translate Guard
    useEffect(() => {
        if (!isKioskMonitoringActive || isIntroOpen || isSubmitting) return;

        // Wait until page stabilization before sweeping DOM outside #root
        const initialSweepTimer = setTimeout(() => {
            if (isSubmittingRef.current) return;
            const initialSweep = sweepForeignRootOverlays();
            if (initialSweep.detected) {
                triggerKioskSecurityEvent(
                    initialSweep.kind === 'translate_extension' ? 'translate' : 'extension',
                    initialSweep.label || 'Terdeteksi ekstensi / elemen asing pada halaman ujian',
                    {
                        noticeMessage: initialSweep.enforceLock
                            ? 'Ekstensi AI terdeteksi dan diblokir oleh sistem ujian.'
                            : 'Elemen tambahan terdeteksi dan dinetralkan dari layar ujian.',
                        enforceLock: initialSweep.enforceLock,
                    },
                );
            }
        }, 1200);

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
                            {
                                noticeMessage:
                                    'Fitur terjemahan otomatis dinonaktifkan selama ujian berlangsung.',
                                enforceLock: false,
                            },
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
                        // Never inspect rendered exam content/questions inside #root for AI brand keywords
                        if (
                            node.closest?.(
                                '.student-question-text, .prose, [data-question-focus], article',
                            )
                        ) {
                            continue;
                        }
                        const cls = typeof node.className === 'string' ? node.className : '';
                        const insideDescriptor = `${node.id || ''} ${cls} ${node.tagName}`;
                        if (BENIGN_EXTENSION_PATTERN.test(insideDescriptor)) {
                            continue;
                        }
                        if (
                            node.tagName === 'FONT' ||
                            /goog-te|skiptranslate|translated-(ltr|rtl)/i.test(cls)
                        ) {
                            triggerKioskSecurityEvent(
                                'translate',
                                'Terdeteksi upaya terjemahan teks soal otomatis',
                                {
                                    noticeMessage: 'Terjemahan otomatis dilarang selama ujian.',
                                    enforceLock: false,
                                },
                            );
                        } else if (AI_EXTENSION_PATTERN.test(insideDescriptor)) {
                            let isInjectedOverlay =
                                Boolean(node.shadowRoot) ||
                                node.tagName.includes('-') ||
                                node.tagName === 'IFRAME';
                            if (!isInjectedOverlay) {
                                try {
                                    const pos = window.getComputedStyle(node).position;
                                    isInjectedOverlay = pos === 'fixed' || pos === 'absolute';
                                } catch {
                                    // ignore style inspection failure
                                }
                            }
                            if (!isInjectedOverlay) {
                                continue;
                            }
                            try {
                                node.style.setProperty('display', 'none', 'important');
                                node.remove();
                            } catch {
                                // ignore
                            }
                            triggerKioskSecurityEvent(
                                'extension',
                                'Terdeteksi ekstensi AI disuntikkan ke halaman ujian',
                                {
                                    noticeMessage: 'Ekstensi AI terdeteksi dan dinetralkan oleh sistem.',
                                    enforceLock: true,
                                },
                            );
                        }
                        continue;
                    }

                    const scan = inspectAndNeutralizeForeignNode(node);
                    if (scan.detected) {
                        triggerKioskSecurityEvent(
                            scan.kind === 'translate_extension' ? 'translate' : 'extension',
                            scan.label || 'Terdeteksi ekstensi AI / elemen asing pada halaman ujian',
                            {
                                noticeMessage:
                                    scan.kind === 'translate_extension'
                                        ? 'Pengaya penerjemah dinetralkan selama ujian.'
                                        : scan.enforceLock
                                          ? 'Ekstensi AI terdeteksi dan ditutup oleh sistem.'
                                          : 'Elemen melayang eksternal dinetralkan dari layar ujian.',
                                enforceLock: scan.enforceLock,
                            },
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
            if (isSubmittingRef.current || currentIsPR || isWithinAntiCheatGrace()) return;

            const timestamp = new Date().toLocaleTimeString();
            logRef.current.push(`[${timestamp}] Pelanggaran: ${reason}`);
            flushAntiCheatLocalProgress();

            if (type === 'hard' && continueWithPermission) {
                onForceSubmitRef.current(true, 'force_closed');
            }
        };

        const handleVisibilityChange = () => {
            if (isSubmittingRef.current) return;

            if (!document.hidden) {
                if (visibilityLockTimerRef.current) {
                    clearVisibilityLockTimer();
                }
                if (activeOverlayReasonRef.current === 'tab_hidden') {
                    // Keep warning visible briefly so the student knows the event was logged, or let them dismiss immediately
                    setKioskViolationOverlay({
                        active: true,
                        reason: 'tab_hidden',
                        message:
                            'Anda sempat meninggalkan halaman ujian. Kejadian ini telah dicatat. Ketuk "Lanjutkan Ujian" dan tetap di halaman ujian.',
                    });
                }
                return;
            }

            if (isWithinAntiCheatGrace()) return;

            const timestamp = new Date().toLocaleTimeString();
            logRef.current.push(
                `[${timestamp}] Pelanggaran: Meninggalkan halaman / beralih aplikasi`,
            );
            flushAntiCheatLocalProgress();

            if (!continueWithPermission) return;

            activeOverlayReasonRef.current = 'tab_hidden';
            setKioskViolationOverlay({
                active: true,
                reason: 'tab_hidden',
                message: `Anda terdeteksi meninggalkan halaman ujian atau beralih aplikasi. Kembali dalam ${Math.round(VISIBILITY_LOCK_GRACE_MS / 1000)} detik agar sesi tidak terkunci otomatis.`,
            });

            if (!visibilityLockTimerRef.current) {
                visibilityLockTimerRef.current = setTimeout(() => {
                    visibilityLockTimerRef.current = null;
                    if (
                        document.hidden &&
                        !isSubmittingRef.current &&
                        !isWithinAntiCheatGrace()
                    ) {
                        onForceSubmitRef.current(true, 'force_closed');
                    }
                }, VISIBILITY_LOCK_GRACE_MS);
            }
        };

        const handlePageHide = () => {
            if (isSubmittingRef.current) return;
            flushAntiCheatLocalProgress();
        };

        const handleBlur = () => {
            if (isSubmittingRef.current || isWithinAntiCheatGrace()) return;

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
                if (isSubmittingRef.current || isWithinAntiCheatGrace()) return;
                if (document.hidden) {
                    handleViolation('hard', 'Meninggalkan halaman ujian');
                } else if (!document.hasFocus()) {
                    handleViolation('soft', 'Kehilangan fokus sementara / notifikasi');
                }
            }, softLogDelayMs);

            if (notifLockTimeout) clearTimeout(notifLockTimeout);
            notifLockTimeout = setTimeout(() => {
                if (isSubmittingRef.current || isWithinAntiCheatGrace()) return;
                if (!document.hasFocus() || document.hidden) {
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
            clearVisibilityLockTimer();
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('pagehide', handlePageHide);
            window.removeEventListener('blur', handleBlur);
            window.removeEventListener('focus', handleFocus);
        };
    }, [
        examMode,
        detectBehavior,
        continueWithPermission,
        student.class,
        storageKey,
        answersRef,
        logRef,
        isIntroOpen,
        isWithinAntiCheatGrace,
        flushAntiCheatLocalProgress,
        clearVisibilityLockTimer,
    ]);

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
