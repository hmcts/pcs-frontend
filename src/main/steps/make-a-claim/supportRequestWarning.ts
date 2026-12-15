import type { Request } from 'express';

import { readClaim } from './claimDraft';
import { flowConfig } from './flow.config';
import { staleDraftRedirect } from './rentStatementWarning';
import { returnToOf } from './returnTo';

import { getStepUrl } from '@modules/steps/flow';
import type { CitizenPossessionClaim } from '@services/citizenPossessionClaim.interface';

/** The page warning that support requests already made will be deleted. */
export const DELETE_SUPPORT_STEP = 'delete-support-requests';

/** The page the warning is for, and the one its confirmation is posted back to. */
export const YOUR_SUPPORT_STEP = 'your-support';

/** Posted by the warning page's button to Your Support, to say the warning was accepted. */
export const CONFIRM_CLEAR_FIELD = 'confirmClearSupport';

/** The choice on Your Support that says no support is needed. */
export const NO_SUPPORT_CHOICE = 'skip';

/** Whether the claim holds a support request still wanted: one that is not marked inactive, as check your answers lists them. */
export const hasSupportRequests = (claim: CitizenPossessionClaim): boolean =>
  (claim.otherInformation?.supportFlags?.details ?? []).some(
    detail => detail.value?.status?.toLowerCase() !== 'inactive'
  );

/** Drops the support requests from a copy of the claim, so none is sent to the court. */
export function clearSupportRequests(claim: CitizenPossessionClaim): void {
  if (claim.otherInformation) {
    delete claim.otherInformation.supportFlags;
  }
}

/** Whether the request says no support is needed, without the warning having been accepted. */
export const isUnconfirmedNoSupport = (req: Request): boolean =>
  req.method === 'POST' && req.body?.choice === NO_SUPPORT_CHOICE && req.body?.[CONFIRM_CLEAR_FIELD] !== 'yes';

/**
 * For Your Support: where to send "I do not need any support at this time" when it would clear support requests the
 * claimant has already made, before they have accepted the warning. Nothing is saved first.
 */
export function warnBeforeClearingSupport(req: Request): string | undefined {
  if (!isUnconfirmedNoSupport(req) || !hasSupportRequests(readClaim(req))) {
    return undefined;
  }
  // An out-of-date page is refused as its save would be, rather than shown a warning for a fresh claim.
  const stale = staleDraftRedirect(req);
  if (stale) {
    return stale;
  }
  const url = getStepUrl(DELETE_SUPPORT_STEP, flowConfig, req.res?.locals.validatedCase?.id);
  const query = new URLSearchParams();
  const returnTo = returnToOf(req);
  if (returnTo) {
    query.set('returnTo', returnTo);
  }
  const version = req.body?.draftVersion;
  if (typeof version === 'string' && version) {
    query.set('draftVersion', version);
  }
  return query.size ? `${url}?${query.toString()}` : url;
}
