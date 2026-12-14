import type { Question } from '../types.ts';
import {
  EXAM_CONTENT_CORS_HEADERS,
  type CachedMetaBundle,
  type CachedQuestionBundle,
  type CachedSolutionsBundle,
  type ExamContentHttpResult,
  type SolutionEntry,
  type SolutionOwnershipProof,
  extractSafeKisiKisiItems,
  getAuthorizedExamSolutions,
  getExamKisiKisiBundle,
  getExamMetaBundle,
  getServerSupabase,
  getStudentQuestionBundle,
  handleExamKisiKisiRequest,
  handleExamMetaRequest,
  handleExamSolutionsRequest,
  handleExamTestRequest,
  handleExamWarmRequest,
  invalidateExamCache,
  sanitizeConfigForStudent,
  sendExamContentResponse,
  storeWarmBundleInMemory,
  stripAnswersFromQuestion as stripAnswersFromQuestionCore,
} from '../shared/examContentCore.ts';
import {
  getTursoServerDiagnostics,
  handleExamDeleteRequest,
  handleExamKeyRequest,
  handleExamTursoDeleteRequest,
  handleExamTursoSyncRequest,
} from '../shared/tursoServerCore.ts';
import { handleRegisterSchoolRequest } from '../shared/schoolRegistrationServer.ts';

export function stripAnswersFromQuestion(q: Question): Question {
  return stripAnswersFromQuestionCore(q);
}

export {
  EXAM_CONTENT_CORS_HEADERS,
  extractSafeKisiKisiItems,
  getAuthorizedExamSolutions,
  getExamKisiKisiBundle,
  getExamMetaBundle,
  getServerSupabase,
  getStudentQuestionBundle,
  getTursoServerDiagnostics,
  handleExamDeleteRequest,
  handleExamKeyRequest,
  handleExamKisiKisiRequest,
  handleExamMetaRequest,
  handleExamSolutionsRequest,
  handleExamTestRequest,
  handleExamTursoDeleteRequest,
  handleExamTursoSyncRequest,
  handleExamWarmRequest,
  handleRegisterSchoolRequest,
  invalidateExamCache,
  sanitizeConfigForStudent,
  sendExamContentResponse,
  storeWarmBundleInMemory,
};

export type {
  CachedMetaBundle,
  CachedQuestionBundle,
  CachedSolutionsBundle,
  ExamContentHttpResult,
  SolutionEntry,
  SolutionOwnershipProof,
};
