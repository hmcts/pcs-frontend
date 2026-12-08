import { CallbackRejectedError } from '../../HttpError';

import { flowConfig } from './flow.config';

import { getStepUrl } from '@modules/steps/flow';

export const DRAFT_CHANGED = 'DRAFT_CHANGED';

/**
 * Whether pcs-api refused a draft save or submit with DRAFT_CHANGED, meaning the draft version sent is no longer
 * the stored one. A repeat of a save that already went through never gets here: saveClaimDraft takes that as done.
 */
export function isDraftChanged(error: unknown): boolean {
  return error instanceof CallbackRejectedError && error.reasons.includes(DRAFT_CHANGED);
}

/** Check your answers, reloaded with the claim as it is now, explaining it was changed elsewhere. */
export function draftChangedUrl(caseId: string): string {
  return `${getStepUrl('check-your-answers', flowConfig, caseId)}?submitError=${DRAFT_CHANGED}`;
}
