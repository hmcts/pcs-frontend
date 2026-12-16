import type { Request } from 'express';

import { readClaim } from '../claimDraft';
import { claimMappings, groundForReasonOf, reasonGroundLabelKey } from '../claimMapping';
import { pageHeadingLongText } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { flowConfig } from '../flow.config';
import { createMakeAClaimStep } from '../formStep';
import { returnToOf, withReturnTo } from '../returnTo';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import {
  type CitizenPossessionClaim,
  groundsNeedingReasons,
  isExcludedClaim,
  isOtherTenancyClaim,
  isRegulatedClaim,
  isWalesClaimData,
} from '@services/citizenPossessionClaim.interface';

export const reasonUrl = (req: Request, ground: string): string =>
  `${getStepUrl('ground-reason', flowConfig, req.res?.locals.validatedCase?.id)}?ground=${ground}`;

/** The page that asks the claim's tenancy type its grounds. */
function groundsStepOf(claim: CitizenPossessionClaim): string {
  if (isRegulatedClaim(claim)) {
    return 'regulated-grounds';
  }
  if (isExcludedClaim(claim)) {
    return 'excluded-grounds';
  }
  if (isOtherTenancyClaim(claim)) {
    return 'other-tenancy-grounds';
  }
  return isWalesClaimData(claim) ? 'wales-grounds' : 'other-grounds';
}

/** A ground that needs no reason, or was not chosen, has no reason page: go to the first that does, if any. */
function redirectForUnknownGround(req: Request): string | undefined {
  const claim = readClaim(req);
  if (groundForReasonOf(req, claim)) {
    return undefined;
  }
  const first = groundsNeedingReasons(claim)[0];
  const url = first
    ? reasonUrl(req, first)
    : getStepUrl(groundsStepOf(claim), flowConfig, req.res?.locals.validatedCase?.id);
  const returnTo = returnToOf(req);
  return returnTo ? withReturnTo(url, returnTo) : url;
}

const LISTED_GROUND_LABEL = /^(.+) \(Ground ([^)]+)\)$/;

/**
 * A listed ground as "ground 7B (no right to rent)", and a ground of an excluded or "Other" tenancy or contract as
 * "antisocial behaviour". A Wales ground keeps its full label.
 */
function groundHeadingName(req: Request, ground: string): string {
  const claim = readClaim(req);
  const label = getTranslationFunction(req, ['makeAClaim', 'common'])(reasonGroundLabelKey(claim, ground));
  if (isOtherTenancyClaim(claim) || isExcludedClaim(claim)) {
    return `${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  }
  const listed = LISTED_GROUND_LABEL.exec(label);
  if (!listed) {
    return label;
  }
  const name = `${listed[1].charAt(0).toLowerCase()}${listed[1].slice(1)}`;
  return getTranslationFunction(req)('groundNamed', { number: listed[2], name });
}

/** One page for each ground that needs a reason, in the order the claimant chose them. */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'ground-reason',
  stepDir: __dirname,
  fields: [pageHeadingLongText('groundReason', { required: true, maxLength: FIELD_LIMITS.groundReason })],
  redirectWhen: redirectForUnknownGround,
  extendGetContent: req => {
    const grounds = groundsNeedingReasons(readClaim(req));
    const ground = groundForReasonOf(req, readClaim(req));
    const position = ground ? grounds.indexOf(ground) : -1;
    return {
      ground: ground ? groundHeadingName(req, ground) : '',
      ...(position > 0 ? { backUrl: reasonUrl(req, grounds[position - 1]) } : {}),
    };
  },
  keepsOwnRedirectOnReturn: req => !claimMappings['ground-reason'].isAnswered?.(readClaim(req), req),
  resolveRedirectAfterPost: async req => {
    const grounds = groundsNeedingReasons(readClaim(req));
    const ground = groundForReasonOf(req, readClaim(req));
    const next = ground ? grounds[grounds.indexOf(ground) + 1] : undefined;
    return next ? reasonUrl(req, next) : undefined;
  },
});
