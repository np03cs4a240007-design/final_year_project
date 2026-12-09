// Text fields of the multipart condition-report forms. Strict: the client cannot send a
// booking id, submitter, status or timestamp; those come from the URL, the session and the
// server clock. Photos arrive as files and are checked in services/condition.service.js.
import { z } from 'zod';

export const CONDITION_STAGES = ['pickup', 'return'];
export const CONDITION_GRADES = ['excellent', 'good', 'fair', 'damaged', 'unusable'];

export const conditionReportSchema = z
  .object({
    stage: z.enum(CONDITION_STAGES, { errorMap: () => ({ message: 'Say whether this is the before-pickup or after-return report.' }) }),
    conditionGrade: z.enum(CONDITION_GRADES, { errorMap: () => ({ message: 'Choose the overall condition.' }) }),
    notes: z
      .string({ required_error: 'Describe the condition in a few words.', invalid_type_error: 'Describe the condition in a few words.' })
      .trim()
      .min(10, 'Describe the condition in at least 10 characters: visible marks, missing parts, whether it works.')
      .max(2000, 'Use at most 2000 characters.'),
  })
  .strict();

export const conditionAmendmentSchema = z
  .object({
    note: z
      .string({ required_error: 'Explain the correction.', invalid_type_error: 'Explain the correction.' })
      .trim()
      .min(5, 'Explain the correction in at least 5 characters.')
      .max(1000, 'Use at most 1000 characters.'),
  })
  .strict();
