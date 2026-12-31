import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { Question, QuestionType, ExamConfig, ChartData, RegisteredStudentConfig, DailyExamSession } from '../types';
import { parseList, isAnswerMatch, repairGeometrySvgInHtml } from '../components/teacher/examUtils';
import {
    removeTargetClassFromExamConfig,
    unmarkRemovedTargetClasses,
} from '../components/teacher/dailySessionClassUtils';
import { useExamEditorUIStore, type ChartTarget } from './examEditorUIStore';
import { detectUserIndonesianTimezone } from '../utils/timezoneUtils';

const createNewQuestion = (type: QuestionType): Question => {
    const base = { id: `q-${Date.now()}-${Math.random()}`, questionText: '', questionType: type, imageUrl: undefined, optionImages: undefined, category: '', level: '', kisiKisi: '', scoreWeight: 1, hint: '', solutionSteps: '' };
    switch (type) {
        case 'INFO': return { ...base }; 
        case 'MULTIPLE_CHOICE': return { ...base, options: ['Opsi A', 'Opsi B', 'Opsi C', 'Opsi D'], correctAnswer: 'Opsi A' }; 
        case 'COMPLEX_MULTIPLE_CHOICE': return { ...base, options: ['Opsi A', 'Opsi B', 'Opsi C', 'Opsi D'], correctAnswer: '' }; 
        case 'TRUE_FALSE': return { ...base, trueFalseRows: [{ text: 'Pernyataan 1', answer: true }, { text: 'Pernyataan 2', answer: false }], options: undefined, correctAnswer: undefined }; 
        case 'MATCHING': return { ...base, matchingPairs: [{ left: 'Item A', right: 'Pasangan A' }, { left: 'Item B', right: 'Pasangan B' }] }; 
        case 'QUESTIONNAIRE': return {
            ...base,
            scoreWeight: 0,
            questionnaireFormat: 'scale',
            scaleMin: 1,
            scaleMax: 5,
            scaleLabels: ['Sangat Tidak Setuju', 'Sangat Setuju'],
            options: ['Sangat Tidak Setuju', 'Tidak Setuju', 'Netral', 'Setuju', 'Sangat Setuju'],
        };
        case 'ESSAY': 
        default: return { ...base };
    }
};

interface ExamEditorState {
    // Source of truth state (no cascading props)
    questions: Question[];
    config: ExamConfig;

    // Methods
    setQuestions: (questions: Question[]) => void;
    setConfig: (config: ExamConfig) => void;
    reset: () => void;

    // Mutator actions
    handleAddClassTag: (newTag: string) => void;
    handleAddClassTags: (newTags: string[]) => void;
    removeClassTag: (tag: string, hostSchool?: string) => void;
    setRegisteredStudents: (students: RegisteredStudentConfig[]) => void;
    addRegisteredStudents: (newStudents: RegisteredStudentConfig[]) => void;
    addDailySession: (session?: Partial<DailyExamSession>) => void;
    updateDailySession: (id: string, updates: Partial<DailyExamSession>) => void;
    removeDailySession: (id: string) => void;
    setDailySessions: (sessions: DailyExamSession[]) => void;
    handleConfigChangeManual: (updater: (prev: ExamConfig) => ExamConfig) => void;
    handleSubjectSelect: (subject: string) => void;
    handleSaveChart: (data: ChartData) => void;
    handleQuestionTextChange: (id: string, text: string) => void;
    handleCategoryChange: (id: string, category: string) => void;
    handleLevelChange: (id: string, level: string) => void;
    handleKisiKisiChange: (id: string, kisiKisi: string) => void;
    handleHintChange: (id: string, hint: string) => void;
    handleSolutionStepsChange: (id: string, solutionSteps: string) => void;
    handleScoreWeightChange: (id: string, weight: number) => void;
    handleUpdateQuestion: (qId: string, updates: Partial<Question>) => void;
    handleTypeChange: (qId: string, newType: QuestionType) => void;
    handleOptionTextChange: (qId: string, optIndex: number, text: string) => void;
    handleCorrectAnswerChange: (questionId: string, answer: string) => void;
    handleComplexCorrectAnswerChange: (questionId: string, option: string, isChecked: boolean) => void;
    handleDeleteQuestion: (id: string) => void;
    handleSelectQuestionType: (type: QuestionType) => void;
    handleAddOption: (questionId: string) => void;
    handleDeleteOption: (questionId: string, indexToRemove: number) => void;
    
    handleTrueFalseRowTextChange: (qId: string, idx: number, val: string) => void;
    handleTrueFalseRowAnswerChange: (qId: string, idx: number, val: boolean) => void;
    handleAddTrueFalseRow: (qId: string) => void;
    handleDeleteTrueFalseRow: (qId: string, idx: number) => void;
    handleCategoryLabelsChange: (qId: string, labels: [string, string]) => void;

    handleMatchingPairChange: (qId: string, idx: number, field: 'left' | 'right', value: string) => void;
    handleAddMatchingPair: (qId: string) => void;
    handleDeleteMatchingPair: (qId: string, idx: number) => void;
    handleDeleteChart: () => void;

    // Custom Weights Actions
    handleOptionWeightChange: (qId: string, idx: number, weight: number) => void;
    handleTrueFalseWeightChange: (qId: string, idx: number, field: 'trueWeight' | 'falseWeight', weight: number) => void;
    handleMatchingWeightChange: (qId: string, idx: number, weight: number) => void;
}

const checkAndCascade = (state: any) => {
    const hasManualGrading = state.questions.some(
        (q: any) => q.questionType === 'ESSAY' || q.questionType === 'FILL_IN_THE_BLANK'
    );
    if (hasManualGrading && state.config.showResultToStudent) {
        state.config.showResultToStudent = false;
    }
};

export const DEFAULT_EXAM_CONFIG: ExamConfig = {
    examMode: 'UJIAN',
    timezone: detectUserIndonesianTimezone(),
    startDate: new Date().toLocaleDateString('en-CA'),
    endDate: new Date(Date.now() + 86400000).toLocaleDateString('en-CA'),
    useBankSoal: false,
    bankSoalCount: 10,
    bankSoalProportions: { mudah: 30, sedang: 50, sulit: 20 },
    timeLimit: 60,
    date: new Date().toLocaleDateString('en-CA'),
    startTime: '08:00',
    endTime: '10:00',
    allowRetakes: false,
    detectBehavior: true,
    autoSubmitInactive: true,
    autoSaveInterval: 60,
    shuffleQuestions: false,
    shuffleAnswers: false,
    continueWithPermission: false,
    unlockMode: 'WITH_CODE',
    showResultToStudent: true,
    showCorrectAnswer: false,
    showHints: false,
    showSolutionSteps: false,
    enableCertificate: false,
    enablePublicStream: false,
    disableRealtime: true,
    trackLocation: false,
    subject: 'Lainnya',
    classLevel: 'Lainnya',
    targetClasses: [],
    removedTargetClasses: [],
    registeredStudents: [],
    enableDailyWindow: false,
    dailySessions: [],
    dailyStartTime: '08:00',
    dailyEndTime: '16:00',
    examType: 'Lainnya',
    description: '',
    isOlympiadMode: false,
    olympiadScoring: {
        correctMultiplier: 4,
        wrongMultiplier: -1,
        emptyMultiplier: 0,
    },
};

export const useExamEditorStore = create<ExamEditorState>()(
    immer((set) => ({
        questions: [],
        config: { ...DEFAULT_EXAM_CONFIG },

        setQuestions: (questions) => set((state) => {
            state.questions = (questions || []).map((q) => {
                const updated = { ...q };
                if (updated.questionText) {
                    updated.questionText = repairGeometrySvgInHtml(updated.questionText);
                }
                if (Array.isArray(updated.options)) {
                    updated.options = updated.options.map(opt => repairGeometrySvgInHtml(opt));
                }
                if (updated.explanation) {
                    updated.explanation = repairGeometrySvgInHtml(updated.explanation);
                }
                if (updated.hint) {
                    updated.hint = repairGeometrySvgInHtml(updated.hint);
                }
                if (updated.solutionSteps) {
                    updated.solutionSteps = repairGeometrySvgInHtml(updated.solutionSteps);
                }
                if (updated.questionType === 'COMPLEX_MULTIPLE_CHOICE' && updated.correctAnswer) {
                    const parsed = parseList(updated.correctAnswer, updated.options);
                    updated.correctAnswer = JSON.stringify(parsed);
                }
                return updated;
            });
        }),

        setConfig: (config) => set((state) => {
            state.config = { ...DEFAULT_EXAM_CONFIG, ...config };
            if (!state.config.timezone) {
                state.config.timezone = detectUserIndonesianTimezone();
            }
            if (state.config.examMode === 'PR') {
                state.config.detectBehavior = false;
                state.config.continueWithPermission = false;
                state.config.trackLocation = false;
                if (!state.config.endTime || state.config.endTime === '10:00') {
                    state.config.endTime = '23:59';
                }
            }
        }),

        reset: () => set((state) => {
            state.questions = [];
            state.config = { ...DEFAULT_EXAM_CONFIG };
            useExamEditorUIStore.getState().resetUI();
        }),

        handleAddClassTag: (newTag) => set((state) => {
            if (!state.config.targetClasses?.includes(newTag)) {
                state.config.targetClasses = [...(state.config.targetClasses || []), newTag];
            }
            if (Array.isArray(state.config.removedTargetClasses) && state.config.removedTargetClasses.length > 0) {
                state.config.removedTargetClasses = unmarkRemovedTargetClasses(
                    state.config.removedTargetClasses,
                    [newTag],
                    (state.config as any).authorSchool || (state.config as any).schoolName,
                );
            }
            useExamEditorUIStore.getState().setClassTagInput('');
        }),

        handleAddClassTags: (newTags) => set((state) => {
            const current = state.config.targetClasses || [];
            const merged = Array.from(new Set([...current, ...newTags]));
            state.config.targetClasses = merged;
            if (Array.isArray(state.config.removedTargetClasses) && state.config.removedTargetClasses.length > 0) {
                state.config.removedTargetClasses = unmarkRemovedTargetClasses(
                    state.config.removedTargetClasses,
                    newTags,
                    (state.config as any).authorSchool || (state.config as any).schoolName,
                );
            }
        }),

        removeClassTag: (tag, hostSchool) => set((state) => {
            state.config = removeTargetClassFromExamConfig(state.config, tag, hostSchool);
        }),

        setRegisteredStudents: (students) => set((state) => {
            state.config.registeredStudents = students;
        }),

        addRegisteredStudents: (newStudents) => set((state) => {
            const current = state.config.registeredStudents || [];
            const map = new Map<string, RegisteredStudentConfig>();
            current.forEach(s => {
                const sName = s.student_name || s.fullName || '';
                const cName = s.class_name || s.className || '';
                const aNum = s.absent_number || s.absentNumber || '';
                const key = `${cName}_${aNum}_${sName}`.toLowerCase();
                map.set(key, s);
            });
            newStudents.forEach(s => {
                const sName = s.student_name || s.fullName || '';
                const cName = s.class_name || s.className || '';
                const aNum = s.absent_number || s.absentNumber || '';
                const key = `${cName}_${aNum}_${sName}`.toLowerCase();
                map.set(key, s);
            });
            state.config.registeredStudents = Array.from(map.values());
        }),

        addDailySession: (session) => set((state) => {
            if (!state.config.dailySessions) {
                state.config.dailySessions = [];
            }
            const count = state.config.dailySessions.length + 1;
            const newSession: DailyExamSession = {
                id: `session-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
                name: session?.name || `Sesi ${count}`,
                dateMode: session?.dateMode || 'ALL_DAYS',
                date: session?.date,
                startTime: session?.startTime || '08:00',
                endTime: session?.endTime || '10:00',
                targetClasses: session?.targetClasses || [],
                isGeneral: session?.isGeneral ?? (session?.targetClasses && session.targetClasses.length > 0 ? false : true),
            };
            state.config.dailySessions.push(newSession);
        }),

        updateDailySession: (id, updates) => set((state) => {
            if (!state.config.dailySessions) return;
            const idx = state.config.dailySessions.findIndex(s => s.id === id);
            if (idx !== -1) {
                state.config.dailySessions[idx] = {
                    ...state.config.dailySessions[idx],
                    ...updates,
                };
            }
        }),

        removeDailySession: (id) => set((state) => {
            if (!state.config.dailySessions) return;
            state.config.dailySessions = state.config.dailySessions.filter(s => s.id !== id);
        }),

        setDailySessions: (sessions) => set((state) => {
            state.config.dailySessions = [...sessions];
        }),

        handleConfigChangeManual: (updater) => set((state) => {
            state.config = updater(state.config);
            if (state.config.examMode === 'PR') {
                state.config.detectBehavior = false;
                state.config.continueWithPermission = false;
                state.config.trackLocation = false;
                if (!state.config.endTime || state.config.endTime === '10:00') {
                    state.config.endTime = '23:59';
                }
            }
        }),

        handleSubjectSelect: (subject) => set((state) => {
            state.config.subject = subject;
        }),

        handleSaveChart: (data) => set((state) => {
            const target = useExamEditorUIStore.getState().editingChartTarget;
            if (target) {
                const { qId, type, index, subIndex } = target;
                state.questions = state.questions.map((q) => {
                    if (q.id === qId) {
                        const updated = { ...q };
                        if (type === 'question') {
                            updated.chartData = data;
                        } else if (type === 'option' && index !== undefined) {
                            const optionCharts = [...(q.optionCharts || [])];
                            while (optionCharts.length <= index) optionCharts.push(null);
                            optionCharts[index] = data;
                            updated.optionCharts = optionCharts;
                        } else if (type === 'tf' && index !== undefined) {
                            const trueFalseRows = [...(q.trueFalseRows || [])];
                            trueFalseRows[index] = { ...trueFalseRows[index], chartData: data };
                            updated.trueFalseRows = trueFalseRows;
                        } else if (type === 'matching' && index !== undefined && subIndex) {
                            const matchingPairs = [...(q.matchingPairs || [])];
                            if (subIndex === 'left') {
                                matchingPairs[index] = { ...matchingPairs[index], leftChart: data };
                            } else {
                                matchingPairs[index] = { ...matchingPairs[index], rightChart: data };
                            }
                            updated.matchingPairs = matchingPairs;
                        } else if (type === 'correctAnswer') {
                            updated.correctAnswerChart = data;
                        }
                        return updated;
                    }
                    return q;
                });
                checkAndCascade(state);
            }
        }),

        handleQuestionTextChange: (id, text) => set((state) => {
            const index = state.questions.findIndex(q => q.id === id);
            if (index !== -1) {
                state.questions[index].questionText = text;
            }
        }),

        handleCategoryChange: (id, category) => set((state) => {
            const index = state.questions.findIndex(q => q.id === id);
            if (index !== -1) {
                state.questions[index].category = category;
            }
        }),

        handleLevelChange: (id, level) => set((state) => {
            const index = state.questions.findIndex(q => q.id === id);
            if (index !== -1) {
                state.questions[index].level = level;
            }
        }),

        handleKisiKisiChange: (id, kisiKisi) => set((state) => {
            const index = state.questions.findIndex(q => q.id === id);
            if (index !== -1) {
                state.questions[index].kisiKisi = kisiKisi;
            }
        }),

        handleHintChange: (id, hint) => set((state) => {
            const index = state.questions.findIndex(q => q.id === id);
            if (index !== -1) {
                state.questions[index].hint = hint;
            }
        }),

        handleSolutionStepsChange: (id, solutionSteps) => set((state) => {
            const index = state.questions.findIndex(q => q.id === id);
            if (index !== -1) {
                state.questions[index].solutionSteps = solutionSteps;
            }
        }),

        handleScoreWeightChange: (id, weight) => set((state) => {
            const index = state.questions.findIndex(q => q.id === id);
            if (index !== -1) {
                state.questions[index].scoreWeight = weight;
            }
        }),

        handleUpdateQuestion: (qId, updates) => set((state) => {
            const index = state.questions.findIndex(q => q.id === qId);
            if (index !== -1) {
                state.questions[index] = { ...state.questions[index], ...updates };
            }
        }),

        handleTypeChange: (qId, newType) => set((state) => {
            state.questions = state.questions.map((q) => {
                if (q.id === qId) {
                    const updated = { ...q, questionType: newType };
                    if (['MULTIPLE_CHOICE', 'COMPLEX_MULTIPLE_CHOICE'].includes(newType) && (!updated.options || updated.options.length === 0)) {
                        updated.options = ['Opsi A', 'Opsi B', 'Opsi C', 'Opsi D'];
                        updated.correctAnswer = newType === 'MULTIPLE_CHOICE' ? 'Opsi A' : '';
                    }
                    if (newType === 'TRUE_FALSE' && (!updated.trueFalseRows || updated.trueFalseRows.length === 0)) {
                        updated.trueFalseRows = [{ text: 'Pernyataan 1', answer: true }, { text: 'Pernyataan 2', answer: false }];
                    }
                    if (newType === 'MATCHING' && (!updated.matchingPairs || updated.matchingPairs.length === 0)) {
                        updated.matchingPairs = [{ left: 'Item A', right: 'Pasangan A' }, { left: 'Item B', right: 'Pasangan B' }];
                    }
                    if (newType === 'QUESTIONNAIRE') {
                        updated.scoreWeight = 0;
                        updated.questionnaireFormat = updated.questionnaireFormat || 'scale';
                        updated.scaleMin = updated.scaleMin ?? 1;
                        updated.scaleMax = updated.scaleMax ?? 5;
                        updated.scaleLabels = updated.scaleLabels || ['Sangat Tidak Setuju', 'Sangat Setuju'];
                        updated.options = updated.options && updated.options.length > 0
                            ? updated.options
                            : ['Sangat Tidak Setuju', 'Tidak Setuju', 'Netral', 'Setuju', 'Sangat Setuju'];
                    }
                    return updated;
                }
                return q;
            });
            checkAndCascade(state);
        }),

        handleOptionTextChange: (qId, optIndex, text) => set((state) => {
            state.questions = state.questions.map((q) => {
                if (q.id === qId && q.options) {
                    const oldOption = q.options[optIndex]; 
                    const newOptions = [...q.options]; 
                    newOptions[optIndex] = text; 
                    let newCorrectAnswer = q.correctAnswer;
                    
                    if (q.questionType === 'MULTIPLE_CHOICE') { 
                        if (isAnswerMatch(q.correctAnswer, oldOption, q.questionType)) newCorrectAnswer = text; 
                    } 
                    else if (q.questionType === 'COMPLEX_MULTIPLE_CHOICE') { 
                        let answers = parseList(q.correctAnswer, q.options);
                        if (answers.some(a => a === oldOption || isAnswerMatch(a, oldOption, q.questionType))) { 
                            answers = answers.map(a => (a === oldOption || isAnswerMatch(a, oldOption, q.questionType)) ? text : a); 
                            newCorrectAnswer = JSON.stringify(answers); 
                        } 
                    }
                    return { ...q, options: newOptions, correctAnswer: newCorrectAnswer };
                }
                return q;
            });
        }),

        handleCorrectAnswerChange: (questionId, answer) => set((state) => {
            const index = state.questions.findIndex(q => q.id === questionId);
            if (index !== -1) {
                state.questions[index].correctAnswer = answer;
            }
        }),

        handleComplexCorrectAnswerChange: (questionId, option, isChecked) => set((state) => {
            state.questions = state.questions.map((q) => {
                if (q.id === questionId) {
                    const currentAnswers = parseList(q.correctAnswer, q.options);
                    const currentlyCheckedOptions = (q.options || []).filter((o, idx) => {
                        const letter = String.fromCharCode(65 + idx);
                        return currentAnswers.some(a => 
                            a === letter ||
                            a === o ||
                            isAnswerMatch(a, o, q.questionType) ||
                            (typeof a === 'string' && a.trim().toUpperCase() === letter)
                        );
                    });
                    
                    let newKeys: string[];
                    const optionExists = currentlyCheckedOptions.some(o => o === option || isAnswerMatch(o, option, q.questionType));
                    if (isChecked) { 
                        newKeys = optionExists ? currentlyCheckedOptions : [...currentlyCheckedOptions, option];
                    } else { 
                        newKeys = currentlyCheckedOptions.filter(o => o !== option && !isAnswerMatch(o, option, q.questionType));
                    } 
                    newKeys.sort((a, b) => (q.options || []).indexOf(a) - (q.options || []).indexOf(b));
                    return { ...q, correctAnswer: JSON.stringify(newKeys) };
                }
                return q;
            });
        }),

        handleDeleteQuestion: (id) => set((state) => {
            state.questions = state.questions.filter((q) => q.id !== id);
            checkAndCascade(state);
        }),

        handleSelectQuestionType: (type) => set((state) => {
            const newQuestion = createNewQuestion(type);
            const insertIndex = useExamEditorUIStore.getState().insertIndex;
            if (insertIndex === null) {
                state.questions.push(newQuestion);
            } else {
                state.questions.splice(insertIndex + 1, 0, newQuestion);
            }
            useExamEditorUIStore.getState().setTypeSelectionModalOpen(false);
            useExamEditorUIStore.getState().setInsertIndex(null);
            checkAndCascade(state);

            setTimeout(() => {
                const el = document.getElementById(newQuestion.id);
                if (el) {
                    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            }, 120);
        }),

        handleAddOption: (questionId) => set((state) => {
            state.questions = state.questions.map((q) => {
                if (q.id === questionId && q.options) {
                    const nextChar = String.fromCharCode(65 + q.options.length);
                    const newOptions = [...q.options, `Opsi ${nextChar}`];
                    const newOptionImages = q.optionImages ? [...q.optionImages, null] : undefined;
                    const newOptionCharts = q.optionCharts ? [...q.optionCharts, null] : undefined;
                    const newOptionWeights = q.optionWeights
                        ? [...Array.from({ length: q.options.length }, (_, i) => q.optionWeights![i] ?? 0), 0]
                        : undefined;
                    return {
                        ...q,
                        options: newOptions,
                        optionImages: newOptionImages,
                        optionCharts: newOptionCharts,
                        optionWeights: newOptionWeights,
                    };
                }
                return q;
            });
        }),

        handleDeleteOption: (questionId, indexToRemove) => set((state) => {
            state.questions = state.questions.map((q) => {
                if (q.id === questionId && q.options && q.options.length > 1) {
                    const optionToRemove = q.options[indexToRemove];
                    const newOptions = q.options.filter((_, i) => i !== indexToRemove);
                    const newOptionImages = q.optionImages ? q.optionImages.filter((_, i) => i !== indexToRemove) : undefined;
                    const newOptionCharts = q.optionCharts ? q.optionCharts.filter((_, i) => i !== indexToRemove) : undefined;
                    const newOptionWeights = q.optionWeights
                        ? Array.from({ length: q.options.length }, (_, i) => q.optionWeights![i] ?? 0).filter((_, i) => i !== indexToRemove)
                        : undefined;
                    let newCorrectAnswer = q.correctAnswer;

                    if (q.questionType === 'MULTIPLE_CHOICE') {
                        if (isAnswerMatch(q.correctAnswer, optionToRemove, q.questionType)) newCorrectAnswer = newOptions[0] || '';
                    } else if (q.questionType === 'COMPLEX_MULTIPLE_CHOICE') {
                        let answers = parseList(q.correctAnswer, q.options);
                        answers = answers.filter(a => a !== optionToRemove && !isAnswerMatch(a, optionToRemove, q.questionType));
                        newCorrectAnswer = JSON.stringify(answers);
                    }
                    return {
                        ...q,
                        options: newOptions,
                        optionImages: newOptionImages,
                        optionCharts: newOptionCharts,
                        optionWeights: newOptionWeights,
                        correctAnswer: newCorrectAnswer,
                    };
                }
                return q;
            });
        }),

        handleTrueFalseRowTextChange: (qId, idx, val) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q && q.trueFalseRows && q.trueFalseRows[idx]) {
                q.trueFalseRows[idx].text = val;
            }
        }),

        handleTrueFalseRowAnswerChange: (qId, idx, val) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q && q.trueFalseRows && q.trueFalseRows[idx]) {
                q.trueFalseRows[idx].answer = val;
            }
        }),

        handleAddTrueFalseRow: (qId) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q && q.trueFalseRows) {
                const nextNum = q.trueFalseRows.length + 1;
                q.trueFalseRows.push({ text: `Pernyataan ${nextNum}`, answer: true });
            }
        }),

        handleDeleteTrueFalseRow: (qId, idx) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q && q.trueFalseRows && q.trueFalseRows.length > 1) {
                q.trueFalseRows = q.trueFalseRows.filter((_, i) => i !== idx);
            }
        }),

        handleCategoryLabelsChange: (qId, labels) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q) {
                q.categoryLabels = labels;
            }
        }),

        handleMatchingPairChange: (qId, idx, field, value) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q && q.matchingPairs && q.matchingPairs[idx]) {
                q.matchingPairs[idx][field] = value;
            }
        }),

        handleAddMatchingPair: (qId) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q && q.matchingPairs) {
                q.matchingPairs.push({ left: '', right: '' });
            }
        }),

        handleDeleteMatchingPair: (qId, idx) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q && q.matchingPairs && q.matchingPairs.length > 1) {
                q.matchingPairs = q.matchingPairs.filter((_, i) => i !== idx);
            }
        }),

        handleDeleteChart: () => set((state) => {
            const target = useExamEditorUIStore.getState().editingChartTarget;
            if (target) {
                const { qId, type, index, subIndex } = target;
                state.questions = state.questions.map((q) => {
                    if (q.id === qId) {
                        const updated = { ...q };
                        let fieldToUpdate = '';
                        if (type === 'question') fieldToUpdate = q.questionText;
                        else if (type === 'option' && index !== undefined && q.options) fieldToUpdate = q.options[index];
                        else if (type === 'tf' && index !== undefined && q.trueFalseRows) fieldToUpdate = q.trueFalseRows[index].text;
                        else if (type === 'matching' && index !== undefined && q.matchingPairs) {
                            fieldToUpdate = subIndex === 'left' ? q.matchingPairs[index].left : q.matchingPairs[index].right;
                        } else if (type === 'correctAnswer') fieldToUpdate = q.correctAnswer || '';

                        const parser = new DOMParser();
                        const doc = parser.parseFromString(fieldToUpdate, 'text/html');
                        const chartNode = doc.querySelector('[data-chart="true"]');
                        if (chartNode) {
                            chartNode.remove();
                        }
                        const newHtml = doc.body.innerHTML;

                        if (type === 'question') {
                            updated.questionText = newHtml;
                            updated.chartData = undefined;
                        } else if (type === 'option' && index !== undefined && q.options) {
                            const newOptions = [...q.options];
                            newOptions[index] = newHtml;
                            updated.options = newOptions;
                            const newOptionCharts = [...(q.optionCharts || [])];
                            if (newOptionCharts[index]) newOptionCharts[index] = null;
                            updated.optionCharts = newOptionCharts;
                        } else if (type === 'tf' && index !== undefined && q.trueFalseRows) {
                            const newRows = [...q.trueFalseRows];
                            newRows[index] = { ...newRows[index], text: newHtml, chartData: undefined };
                            updated.trueFalseRows = newRows;
                        } else if (type === 'matching' && index !== undefined && q.matchingPairs) {
                            const newPairs = [...q.matchingPairs];
                            if (subIndex === 'left') {
                                newPairs[index] = { ...newPairs[index], left: newHtml, leftChart: undefined };
                            } else {
                                newPairs[index] = { ...newPairs[index], right: newHtml, rightChart: undefined };
                            }
                            updated.matchingPairs = newPairs;
                        } else if (type === 'correctAnswer') {
                            updated.correctAnswer = newHtml;
                            updated.correctAnswerChart = undefined;
                        }
                        return updated;
                    }
                    return q;
                });
                checkAndCascade(state);
            }
        }),

        handleOptionWeightChange: (qId, idx, weight) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q) {
                if (!q.optionWeights) {
                    q.optionWeights = (q.options || []).map(() => 0);
                } else if (q.options && q.optionWeights.length < q.options.length) {
                    q.optionWeights = q.options.map((_, i) => q.optionWeights![i] ?? 0);
                }
                q.optionWeights[idx] = weight;
            }
        }),

        handleTrueFalseWeightChange: (qId, idx, field, weight) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q && q.trueFalseRows && q.trueFalseRows[idx]) {
                q.trueFalseRows[idx][field] = weight;
            }
        }),

        handleMatchingWeightChange: (qId, idx, weight) => set((state) => {
            const q = state.questions.find(item => item.id === qId);
            if (q && q.matchingPairs && q.matchingPairs[idx]) {
                q.matchingPairs[idx].weight = weight;
            }
        })
    }))
);
