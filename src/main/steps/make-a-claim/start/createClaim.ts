import type { Request } from 'express';

import { CallbackRejectedError } from '../../../HttpError';
import {
  CHECK_YOUR_ANSWERS_URL,
  PROPERTY_INELIGIBLE_URL,
  PROPERTY_NO_COURT_URL,
} from '../../../constants/makeAClaimRoutes';
import { isHwfReferenceFormat, normaliseHwfReference } from '../../utils/helpWithFeesFields';
import { getUserToken } from '../../utils/userRole';
import { flowConfig } from '../flow.config';
import { addressFromBody } from '../formValues';

import { HAVE_YOU_APPLIED_URL, MAKE_A_CLAIM_START_ROUTE } from './flow.config';

import { clearFormData, getAllFormData } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import { ccdCaseService } from '@services/ccdCaseService';
import type { CitizenPossessionClaim, LegislativeCountry } from '@services/citizenPossessionClaim.interface';

export { CHECK_YOUR_ANSWERS_URL, PROPERTY_INELIGIBLE_URL, PROPERTY_NO_COURT_URL };
export const PROPERTY_COUNTRY_URL = `${MAKE_A_CLAIM_START_ROUTE}/property-country`;
export const CLAIMANT_TYPE_URL = `${MAKE_A_CLAIM_START_ROUTE}/claimant-type`;
export const NEED_HELP_WITH_FEES_URL = `${MAKE_A_CLAIM_START_ROUTE}/do-you-need-help-paying-the-fee`;

const eligibleUrl = (caseReference: string) => getStepUrl('eligible', flowConfig, caseReference);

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
 * The Help with Fees answers given before the claim exists, as the claim keeps them, or undefined until they let the
 * claim go ahead: not needing help, or having applied with a reference in the Help with Fees format.
 */
export function helpWithFeesFromStartAnswers(req: Request): CitizenPossessionClaim['helpWithFees'] {
  const answers = getAllFormData(req);
  const needed = answers['do-you-need-help-paying-the-fee']?.helpWithFeesNeeded;
  if (needed === 'no') {
    return { needHwf: 'NO' };
  }
  const applied = answers['have-you-already-applied-for-help-with-fees'] ?? {};
  const reference = String(applied['alreadyAppliedForHwf.hwfReference'] ?? '');
  if (needed !== 'yes' || applied.alreadyAppliedForHwf !== 'yes' || !isHwfReferenceFormat(reference)) {
    return undefined;
  }
  return { needHwf: 'YES', appliedForHwf: 'YES', hwfReference: normaliseHwfReference(reference) };
}

/**
 * Where to send a claimant whose answers do not let the claim be created: back to the start when they are not
 * eligible, or to the Help with Fees question still to answer. Undefined when the claim can be created.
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
  if (!helpWithFeesFromStartAnswers(req)) {
    return answers['do-you-need-help-paying-the-fee']?.helpWithFeesNeeded === 'yes'
      ? HAVE_YOU_APPLIED_URL
      : NEED_HELP_WITH_FEES_URL;
  }
  return undefined;
}

/**
 * Creates the claim from the answers given before it existed, which pcs-api keeps as the claim's first draft,
 * and gives the page to continue on. Answers that do not let the claim be created go back to where they are put right.
 */
export async function createClaimFromStartAnswers(req: Request): Promise<string> {
  const answers = getAllFormData(req);
  const propertyAddress = addressFromBody(answers['property-address'] ?? {}, 'property');
  const legislativeCountry = answers['property-country']?.legislativeCountry as LegislativeCountry | undefined;
  const helpWithFees = helpWithFeesFromStartAnswers(req);
  const unanswered = startAnswersRedirect(req);
  if (unanswered || !propertyAddress || !helpWithFees) {
    return unanswered ?? MAKE_A_CLAIM_START_ROUTE;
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
        helpWithFees,
      },
    });
    // The answers now belong to the claim, so going back to check them can't create a second one.
    clearFormData(req);
    return eligibleUrl(String(created.id));
  } catch (error) {
    const redirect = refusedClaimRedirect(error);
    if (redirect) {
      return redirect;
    }
    throw error;
  }
}
