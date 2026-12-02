import type { Request } from 'express';

import { CallbackRejectedError } from '../../../HttpError';
import {
  CHECK_YOUR_ANSWERS_URL,
  PROPERTY_INELIGIBLE_URL,
  PROPERTY_NO_COURT_URL,
} from '../../../constants/makeAClaimRoutes';
import { getUserToken } from '../../utils/userRole';
import { flowConfig, taskListPath } from '../flow.config';
import { addressFromBody } from '../formValues';
import { AWAITING_SUBMISSION } from '../submittedClaim';

import { MAKE_A_CLAIM_START_ROUTE } from './flow.config';
import { isWelshProperty } from './propertyCountry';

import { Logger } from '@modules/logger';
import { getAllFormData } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import { OWN_CASES_SEARCH_SIZE, ccdCaseService } from '@services/ccdCaseService';
import type { LegislativeCountry } from '@services/citizenPossessionClaim.interface';
import { sessionUserId } from '@utils/claimantClaims';

export { CHECK_YOUR_ANSWERS_URL, PROPERTY_INELIGIBLE_URL, PROPERTY_NO_COURT_URL };
export const PROPERTY_COUNTRY_URL = `${MAKE_A_CLAIM_START_ROUTE}/property-country`;
export const WALES_CLAIMANT_TYPE_URL = `${MAKE_A_CLAIM_START_ROUTE}/wales-claimant-type`;
export const WHO_IS_CLAIMING_URL = `${MAKE_A_CLAIM_START_ROUTE}/who-is-claiming`;

const logger = Logger.getLogger('makeAClaimCreateClaim');

const eligibleUrl = (caseReference: string) => getStepUrl('eligible', flowConfig, caseReference);

/**
 * The claimant's own claim not yet submitted, to carry on with instead of starting another. CCD's search returns
 * other citizens' drafts too, so only the ones the claimant holds [CREATOR] on count.
 */
async function existingDraftClaim(req: Request): Promise<string | undefined> {
  try {
    const accessToken = getUserToken(req);
    const drafts = await ccdCaseService.searchOwnCasesInState(accessToken, AWAITING_SUBMISSION, OWN_CASES_SEARCH_SIZE);
    const [caseReference] = await ccdCaseService.filterCasesCreatedBy(accessToken, sessionUserId(req), drafts);
    return caseReference;
  } catch (error) {
    logger.warn('Could not search for an existing draft claim; creating a new one', {
      error: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}

/** Where pcs-api's reasons for refusing to create the claim send the claimant. */
const REFUSAL_REDIRECTS: [reason: string, redirect: string][] = [
  ['PROPERTY_NOT_IN_ENGLAND_OR_WALES', PROPERTY_INELIGIBLE_URL],
  ['LEGISLATIVE_COUNTRY_REQUIRED', PROPERTY_COUNTRY_URL],
  ['POSTCODE_NOT_ASSIGNED_TO_COURT', PROPERTY_NO_COURT_URL],
];

/** Where to send a claimant whose claim pcs-api refused to create, or undefined when the refusal is unexpected. */
export function refusedClaimRedirect(error: unknown): string | undefined {
  if (!(error instanceof CallbackRejectedError)) {
    return undefined;
  }
  return REFUSAL_REDIRECTS.find(([reason]) => error.reasons.includes(reason))?.[1];
}

/**
 * Where to send a claimant whose answers do not make them eligible to make a claim: back to the start, or to the
 * Wales claimant type when that is the one answer missing. Undefined when the claim can be created.
 */
export function startAnswersRedirect(req: Request): string | undefined {
  const answers = getAllFormData(req);
  if (
    answers['claimant-type']?.claimantType !== 'PRIVATE_LANDLORD' ||
    answers.trespass?.isTrespass !== 'no' ||
    answers['who-is-claiming']?.whoIsClaiming !== 'MYSELF' ||
    !addressFromBody(answers['property-address'] ?? {}, 'property')?.AddressLine1
  ) {
    return MAKE_A_CLAIM_START_ROUTE;
  }
  if (isWelshProperty(req) && answers['wales-claimant-type']?.walesClaimantType !== 'PRIVATE_LANDLORD') {
    return WALES_CLAIMANT_TYPE_URL;
  }
  return undefined;
}

/**
 * Creates the claim from the answers given before it existed, which pcs-api keeps as the claim's first draft,
 * and gives the page to continue on. Answers that do not make the claimant eligible start them again.
 */
export async function createClaimFromStartAnswers(req: Request): Promise<string> {
  const answers = getAllFormData(req);
  const propertyAddress = addressFromBody(answers['property-address'] ?? {}, 'property');
  const legislativeCountry = answers['property-country']?.legislativeCountry as LegislativeCountry | undefined;
  const ineligible = startAnswersRedirect(req);
  if (ineligible || !propertyAddress) {
    return ineligible ?? MAKE_A_CLAIM_START_ROUTE;
  }

  const existing = await existingDraftClaim(req);
  if (existing) {
    return taskListPath(existing);
  }

  try {
    const created = await ccdCaseService.createPossessionClaim(getUserToken(req), {
      citizenPossessionClaim: {
        propertyAddress,
        eligibility: {
          claimantType: 'PRIVATE_LANDLORD',
          isTrespass: 'NO',
          whoIsClaiming: 'MYSELF',
          ...(legislativeCountry === 'England' || legislativeCountry === 'Wales' ? { legislativeCountry } : {}),
        },
      },
    });
    return eligibleUrl(String(created.id));
  } catch (error) {
    const redirect = refusedClaimRedirect(error);
    if (redirect) {
      return redirect;
    }
    throw error;
  }
}
