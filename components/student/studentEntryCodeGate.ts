export type ExamCodeDetectionStatus =
  | "idle"
  | "checking"
  | "found"
  | "not_found"
  | "network_error";

export interface ExamCodeGateState {
  normalizedCode: string;
  isCompleteLength: boolean;
  isExamDetected: boolean;
  areIdentityFieldsLocked: boolean;
}

export const getExamCodeGateState = (
  rawExamCode: string,
  status: ExamCodeDetectionStatus,
  detectedExamCode: string,
): ExamCodeGateState => {
  const normalizedCode = String(rawExamCode || "").trim().toUpperCase();
  const isCompleteLength = normalizedCode.length === 6;
  const normalizedDetected = String(detectedExamCode || "").trim().toUpperCase();
  const isExamDetected =
    isCompleteLength &&
    status === "found" &&
    normalizedDetected === normalizedCode;

  return {
    normalizedCode,
    isCompleteLength,
    isExamDetected,
    areIdentityFieldsLocked: !isExamDetected,
  };
};
