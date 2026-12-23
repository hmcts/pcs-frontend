import type { Request } from 'express';

import { parseDraftVersion } from '../utils/buildDraftDefendantResponse';

import { normaliseClaim, proofUsesCreatedStatement, readClaim } from './claimDraft';
import { flowConfig } from './flow.config';
import { returnToOf, withReturnTo } from './returnTo';
import { draftChangedUrl } from './submitErrors';

import { getStepUrl } from '@modules/steps/flow';
import { type CitizenPossessionClaim, claimsRentArrears } from '@services/citizenPossessionClaim.interface';

/** The page warning that a created rent statement will be deleted. */
export const DELETE_STATEMENT_STEP = 'delete-rent-statement';

/** Posted by the warning page's button to the page the answer was given on, to say the warning was accepted. */
export const CONFIRM_DELETE_FIELD = 'confirmDeleteStatement';

interface StatementDeletingAnswer {
  field: string;
  value: string;
  /** Whether saving the answer clears a created statement the claim has. */
  clears: (claim: CitizenPossessionClaim) => boolean;
}

/** The answers that clear a created rent statement, by the page they are given on. */
const STATEMENT_DELETING_ANSWERS: Record<string, StatementDeletingAnswer> = {
  'arrears-proof': { field: 'proofType', value: 'UPLOAD_STATEMENT', clears: () => true },
  // Saying no rent is owed removes every rent answer, so only a claim that still claims arrears has anything to lose.
  'rent-arrears-claim': { field: 'hasRentArrearsGrounds', value: 'no', clears: claim => claimsRentArrears(claim) },
  'rent-payment-pattern': {
    field: 'rentPaymentPattern',
    value: 'INFORMAL',
    // Only rent at some other frequency is asked, and only an informal arrangement is proved by upload alone.
    clears: claim => claim.rentDetails_Frequency === 'OTHER',
  },
};

/** A created statement with at least one period; an empty one is dropped without a warning. */
export const hasCreatedStatement = (claim: CitizenPossessionClaim): boolean =>
  (claim.rentStatement?.rentHistoryTable?.length ?? 0) > 0;

/** The page named by `?from=` that the warning is for, if it is one that can clear a statement. */
export function warnedStepOf(req: Request): string | undefined {
  const value = Array.isArray(req.query?.from) ? req.query.from[0] : req.query?.from;
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(STATEMENT_DELETING_ANSWERS, value)
    ? value
    : undefined;
}

/** The field and answer the warning page posts back to `stepName`, which it saves only once the claimant confirms. */
export const pendingAnswerOf = (stepName: string): { field: string; value: string } => {
  const { field, value } = STATEMENT_DELETING_ANSWERS[stepName];
  return { field, value };
};

/** `stepName`'s own URL, keeping the Change link it was reached from. */
export function stepUrlKeepingReturn(req: Request, stepName: string): string {
  const url = getStepUrl(stepName, flowConfig, req.res?.locals.validatedCase?.id);
  const returnTo = returnToOf(req);
  return returnTo ? withReturnTo(url, returnTo) : url;
}

/** The draft version the page was shown with: posted by a form, or carried through the warning in `?draftVersion=`. */
const shownVersionOf = (req: Request): number | undefined => {
  const value = req.method === 'POST' ? req.body?.draftVersion : req.query?.draftVersion;
  return parseDraftVersion(Array.isArray(value) ? value[0] : value);
};

/** Where to send a request made from a page that is out of date with the saved claim, as a refused save would. */
export function staleDraftRedirect(req: Request, stepName: string): string | undefined {
  const shown = shownVersionOf(req);
  return shown !== undefined && shown !== parseDraftVersion(readClaim(req).draftVersion)
    ? draftChangedUrl(req.res?.locals.validatedCase?.id ?? '', stepName, readClaim(req), returnToOf(req))
    : undefined;
}

/** The draft version the warning carries from the page the answer was given on. */
export const carriedVersionOf = (req: Request): number | undefined =>
  parseDraftVersion(Array.isArray(req.query?.draftVersion) ? req.query.draftVersion[0] : req.query?.draftVersion);

/** `saveForLater` when the answer was given with Save for later, which the confirmation then repeats. */
export const carriedActionOf = (req: Request): 'saveForLater' | 'continue' =>
  req.query?.action === 'saveForLater' ? 'saveForLater' : 'continue';

/** Whether the claim has a created statement that saving the answer on `stepName` would clear. */
export function wouldClearStatement(req: Request, stepName: string): boolean {
  const claim = readClaim(req);
  return STATEMENT_DELETING_ANSWERS[stepName].clears(claim) && hasCreatedStatement(claim);
}

/**
 * For a page whose answer can clear a created statement: where to send a Save and continue that would clear it
 * without the claimant having accepted the warning. Nothing is saved first.
 */
export function warnBeforeClearingStatement(stepName: string): (req: Request) => string | undefined {
  const { field, value } = pendingAnswerOf(stepName);
  return req => {
    if (req.method !== 'POST' || req.body?.[CONFIRM_DELETE_FIELD] === 'yes' || req.body?.[field] !== value) {
      return undefined;
    }
    if (!wouldClearStatement(req, stepName)) {
      return undefined;
    }
    // An out-of-date page is refused as its save would be, rather than shown a warning for a fresh claim.
    const stale = staleDraftRedirect(req, stepName);
    if (stale) {
      return stale;
    }
    return withQuery(getStepUrl(DELETE_STATEMENT_STEP, flowConfig, req.res?.locals.validatedCase?.id), {
      from: stepName,
      returnTo: returnToOf(req),
      draftVersion: shownVersionOf(req)?.toString(),
      action: req.body?.action === 'saveForLater' ? 'saveForLater' : undefined,
    });
  };
}

function withQuery(url: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined) as [string, string][]);
  return `${url}?${query.toString()}`;
}

/**
 * The remembered start date goes once the stored claim no longer uses a created rent statement, even if the date was
 * remembered with no rows to show for it (as Save for later allows): the claim stopped or started claiming rent arrears, is now
 * proved another way, or its created statement was deleted. An unanswered or deleted proof type alone keeps the date,
 * as the statement may still be being created. Call it after the save went through, with the claim as stored.
 */
export function forgetStatementStartWhenUnused(
  req: Request,
  saved: CitizenPossessionClaim,
  updated: CitizenPossessionClaim
): void {
  const caseId = req.res?.locals.validatedCase?.id;
  const remembered = req.session?.rentStatementPeriods;
  if (!caseId || !req.session || !remembered?.[caseId]) {
    return;
  }
  const before = normaliseClaim(saved);
  const after = normaliseClaim(updated);
  const proofType = after.rentArrears_ProofType;
  // Stopped claiming arrears (which deletes the rent answers) or started again, so a date left over from before is
  // never reused; or proof set to another way. A proof type merely deleted, as a change of rent frequency or payment
  // pattern does, is none of those.
  const arrearsClaimChanged = claimsRentArrears(before) !== claimsRentArrears(after);
  const noLongerTable = arrearsClaimChanged || (proofType !== undefined && !proofUsesCreatedStatement(proofType));
  const deleted = hasCreatedStatement(before) && !hasCreatedStatement(after);
  if (noLongerTable || deleted) {
    const { [caseId]: _forgotten, ...others } = remembered;
    req.session.rentStatementPeriods = others;
  }
}
