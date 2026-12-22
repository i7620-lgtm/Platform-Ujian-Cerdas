
import { supabase } from '../lib/supabase';
import { authService } from './auth';
import { examService } from './exam';
import { resultService } from './result';
import { archiveService } from './archive';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type { Exam, Result, Question, TeacherProfile, AccountType, UserProfile, ExamSummary, ExamConfig, ResultStatus } from '../types';
import type { StudentIdentityCandidate } from '../utils/studentIdentity';

// --- INDEXED DB HELPER ---
import { offlineService, type QueuedResult } from './offline';

class StorageService {

    constructor() {
        // Offline handling and background queue synchronization is fully delegated to OfflineService
    }

    /**
     * Specialized method for saving exams by collaborators.
     * Includes token verification and specific fallback strategies.
     */
    async saveCollaboratorExam(exam: Exam, token: string): Promise<void> {
        return examService.saveCollaboratorExam(exam, token);
    }

  async updateExamAnswerKey(examCode: string, questionId: string, newCorrectAnswer: string): Promise<void> {
      return examService.updateExamAnswerKey(examCode, questionId, newCorrectAnswer);
  }

  // --- INDEXED DB METHODS (LOCAL PROGRESS) ---
  
  async saveLocalProgress(key: string, data: unknown): Promise<void> {
      return offlineService.saveLocalProgress(key, data);
  }

  async getLocalProgress(key: string): Promise<unknown | null> {
      return offlineService.getLocalProgress(key);
  }

  async clearLocalProgress(key: string): Promise<void> {
      return offlineService.clearLocalProgress(key);
  }
  
  // --- AUTH METHODS (Delegated to AuthService) ---
  async getCurrentUser(): Promise<TeacherProfile | null> {
      return authService.getCurrentUser();
  }

  private async _verifyRole(allowedRoles: AccountType[]): Promise<TeacherProfile> {
      return authService._verifyRole(allowedRoles);
  }

  async signUpWithEmail(email: string, password: string, fullName: string, school: string, regency: string): Promise<TeacherProfile> {
      return authService.signUpWithEmail(email, password, fullName, school, regency);
  }

  async signInWithEmail(email: string, password: string): Promise<TeacherProfile> {
      return authService.signInWithEmail(email, password);
  }

  async signOut() {
      await authService.signOut();
  }

  async updateTeacherProfile(id: string, updates: Partial<TeacherProfile> & { password?: string }): Promise<void> {
      await authService.updateTeacherProfile(id, updates);
  }

  // --- USER MANAGEMENT (SUPER ADMIN) ---
  
  async getAllUsers(): Promise<UserProfile[]> {
      return authService.getAllUsers();
  }

  async updateUserRole(userId: string, newRole: AccountType, newSchool: string, isPremium?: boolean): Promise<void> {
      await authService.updateUserRole(userId, newRole, newSchool, isPremium);
  }

  // --- EXAM METHODS ---

  async getExams(profile?: TeacherProfile, options?: { includeQuestions?: boolean }): Promise<Record<string, Exam>> {
      return examService.getExams(profile, options);
  }

  async ensureExamQuestions(exam: Exam, options?: { refreshConfig?: boolean }): Promise<Exam> {
      return examService.ensureExamQuestions(exam, options);
  }

  async getExamKisiKisi(code: string, isPreview = false, fallbackExam?: Exam | null): Promise<Question[]> {
      return examService.getExamKisiKisi(code, isPreview, fallbackExam);
  }

  async checkLiveExamStatusForStudent(code: string): Promise<{ status?: string; config?: ExamConfig } | null> {
      return examService.checkLiveExamStatusForStudent(code);
  }

  async getExamForStudent(code: string, studentId?: string, isPreview = false, preferredQOrderRaw?: string | null): Promise<Exam | null> {
      return examService.getExamForStudent(code, studentId, isPreview, preferredQOrderRaw);
  }

  async getExamConfig(code: string): Promise<ExamConfig | null> {
      return examService.getExamConfig(code);
  }

  async getExamConfigStatus(code: string): Promise<{ config: ExamConfig | null; isNetworkError: boolean }> {
      return examService.getExamConfigStatus(code);
  }

  async saveExam(exam: Exam, options?: { bypassConfirmation?: boolean }): Promise<void> {
      return examService.saveExam(exam, options);
  }

  async updateStudentData(resultId: number, oldStudentId: string, newData: { fullName: string, schoolName?: string, class: string, absentNumber: string }): Promise<void> {
      return resultService.updateStudentData(resultId, oldStudentId, newData);
  }

  async deleteExam(code: string): Promise<void> {
      return examService.deleteExam(code);
  }

  // --- ARCHIVE & ANALYTICS METHODS ---

  async performFullArchive(exam: Exam): Promise<{ backupUrl?: string; sqlDeleted: boolean }> {
      return archiveService.performFullArchive(exam);
  }

  async registerLegacyArchive(exam: Exam, results: Result[]): Promise<void> {
      return archiveService.registerLegacyArchive(exam, results);
  }

  async getAnalyticsData(filters?: { region?: string, subject?: string, school?: string, classLevel?: string, examType?: string, date?: string }): Promise<ExamSummary[]> {
      return archiveService.getAnalyticsData(filters);
  }

  async deleteAnalyticsData(id: string): Promise<void> {
      return archiveService.deleteAnalyticsData(id);
  }

  generateAnalysisPrompt(summaries: ExamSummary[], customPrompt?: string): string {
      return archiveService.generateAnalysisPrompt(summaries, customPrompt);
  }

  async getExamForArchive(code: string): Promise<Exam | null> {
      return examService.getExamForArchive(code);
  }

  async cleanupExamAssets(code: string): Promise<void> {
      return examService.cleanupExamAssets(code);
  }

  mapRowToResult(row: Record<string, unknown>): Result {
      return resultService.mapRowToResult(row);
  }

  async getResults(examCodeOrCodes?: string | string[], className?: string, schoolName?: string): Promise<Result[]> {
      return resultService.getResults(examCodeOrCodes, className, schoolName);
  }

  async findDuplicateAbsentStudent(
      examCode: string,
      className: string,
      schoolName: string,
      absentNumber: string,
      fullName: string,
  ): Promise<{ fullName: string } | null> {
      return resultService.findDuplicateAbsentStudent(examCode, className, schoolName, absentNumber, fullName);
  }

  async getExamParticipantCounts(examCodes: string[]): Promise<Record<string, number>> {
      return resultService.getExamParticipantCounts(examCodes);
  }

  async getOngoingExamResults(
      examCode: string,
      options?: { includeAnswers?: boolean; updatedAfterIso?: string },
  ): Promise<Result[]> {
      return resultService.getOngoingExamResults(examCode, options);
  }

  async autoSaveStudentAnswers(params: {
      resultId?: number;
      examCode: string;
      studentId: string;
      studentName?: string;
      className?: string;
      schoolName?: string;
      answers: Record<string, string>;
  }): Promise<{ ok: boolean; resultId?: number; lockedStatus?: ResultStatus }> {
      return resultService.autoSaveStudentAnswers(params);
  }

  async submitExamResult(resultPayload: Result): Promise<Result> {
      return resultService.submitExamResult(resultPayload);
  }

  async processQueue() {
      return offlineService.processQueue();
  }

  async waitForQueueSaved(): Promise<void> {
      return offlineService.waitForQueueSaved();
  }

  findQueuedSubmission(examCode: string, studentOrId: string | StudentIdentityCandidate, options?: { onlyFinal?: boolean }): QueuedResult | null {
      return offlineService.findQueuedSubmission(examCode, studentOrId, options);
  }

  hasPendingSubmission(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): boolean {
      return offlineService.hasPendingSubmission(examCode, studentId, studentHint);
  }

  hasFailedSubmission(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): boolean {
      return offlineService.hasFailedSubmission(examCode, studentId, studentHint);
  }

  getFailedSubmission(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate) {
      return offlineService.getFailedSubmission(examCode, studentId, studentHint);
  }

  getSubmissionSyncState(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate) {
      return offlineService.getSubmissionSyncState(examCode, studentId, studentHint);
  }

  subscribeQueueChange(listener: () => void): () => void {
      return offlineService.subscribeQueueChange(listener);
  }

  async retryQueuedSubmission(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): Promise<boolean> {
      return offlineService.retryQueuedSubmission(examCode, studentId, studentHint);
  }

  async discardQueuedForceClosed(examCode: string, studentOrId: string | StudentIdentityCandidate, studentHint?: StudentIdentityCandidate): Promise<boolean> {
      return offlineService.discardQueuedForceClosed(examCode, studentOrId, studentHint);
  }

  async getStudentResult(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): Promise<Result | null> {
      return resultService.getStudentResult(examCode, studentId, studentHint);
  }

  async getStudentResultStatus(examCode: string, studentId: string, studentHint?: StudentIdentityCandidate): Promise<{ result: Result | null; isNetworkError: boolean }> {
      return resultService.getStudentResultStatus(examCode, studentId, studentHint);
  }

  async unlockStudentExam(examCode: string, studentId: string, proctorToken?: string): Promise<void> {
      return resultService.unlockStudentExam(examCode, studentId, proctorToken);
  }

  async finishStudentExam(examCode: string, studentId: string, proctorToken?: string): Promise<void> {
      return resultService.finishStudentExam(examCode, studentId, proctorToken);
  }

  async finishAllExams(examCode: string): Promise<void> {
      return resultService.finishAllExams(examCode);
  }

  async stopExamOverall(examCode: string, providedExam?: Exam): Promise<Exam | null> {
      return resultService.stopExamOverall(examCode, providedExam);
  }

  async extendExamTime(examCode: string, additionalMinutes: number): Promise<void> {
      return resultService.extendExamTime(examCode, additionalMinutes);
  }

  async sendProgressUpdate(examCode: string, studentId: string, answeredCount: number, totalQuestions: number, existingChannel?: RealtimeChannel | null) {
      return resultService.sendProgressUpdate(examCode, studentId, answeredCount, totalQuestions, existingChannel);
  }
  
  async syncData() { this.processQueue(); }

  async generateUnlockToken(examCode: string, studentId: string, proctorToken?: string): Promise<string> {
      return resultService.generateUnlockToken(examCode, studentId, proctorToken);
  }

  async verifyUnlockToken(examCode: string, studentId: string, token: string, newDeviceId?: string): Promise<boolean> {
      return resultService.verifyUnlockToken(examCode, studentId, token, newDeviceId);
  }

  async gradeManualQuestion(params: {
      examCode: string;
      studentId: string;
      resultId?: number;
      questionId: string;
      isCorrect: boolean;
      nextAnswers: Record<string, string>;
      nextScore: number;
      nextCorrectAnswers: number;
      totalQuestions?: number;
  }) {
      return resultService.gradeManualQuestion(params);
  }

  async deleteStudentResult(examCode: string, studentId: string): Promise<void> {
      return resultService.deleteStudentResult(examCode, studentId);
  }

  async uploadArchive(examCode: string, jsonString: string, metadata?: Record<string, unknown>): Promise<string> {
      return archiveService.uploadArchive(examCode, jsonString, metadata);
  }

  async getArchivedList(): Promise<{name: string, created_at: string, size: number, metadata?: Record<string, unknown>}[]> {
      return archiveService.getArchivedList();
  }

  async getArchivedExamCodes(force = false): Promise<Set<string> | null> {
      return archiveService.getArchivedExamCodes(force);
  }

  async downloadArchive(path: string): Promise<Record<string, unknown>> {
      return archiveService.downloadArchive(path);
  }

  async deleteArchive(filename: string): Promise<void> {
      return archiveService.deleteArchive(filename);
  }

  async addCollaborator(examCode: string, label: string, role: 'editor' | 'viewer' | 'public'): Promise<string> {
      return examService.addCollaborator(examCode, label, role);
  }

  async removeCollaborator(examCode: string, token: string): Promise<void> {
      return examService.removeCollaborator(examCode, token);
  }

  async getExamByCollaboratorToken(code: string, token: string): Promise<{ exam: Exam, role: 'editor' | 'viewer' | 'public' } | null> {
      return examService.getExamByCollaboratorToken(code, token);
  }

  async updateAnalyticsData(examCode: string, updates: Partial<ExamSummary>): Promise<void> {
      return archiveService.updateAnalyticsData(examCode, updates);
  }
}

export const storageService = new StorageService();