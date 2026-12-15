import type { Request } from 'express';

import { AWAITING_SUBMISSION } from '../steps/make-a-claim/submittedClaim';
import { isLegalRepresentativeUser, isStaffUser } from '../steps/utils/userRole';

import { Logger } from '@modules/logger';
import type { CcdCase, CcdCaseAddress, ClaimantClaimSummary } from '@services/ccdCase.interface';
import { ccdCaseService } from '@services/ccdCaseService';
import { sanitiseCaseReference } from '@utils/caseReference';
import { isMakeAClaimEnabled } from '@utils/makeAClaimFlags';

const logger = Logger.getLogger('claimantClaims');

/** The signed-in user's IDAM id, which the case roles CCD holds for them are keyed by. */
export function sessionUserId(req: Request): string {
  const uid = req.session?.user?.uid;
  return typeof uid === 'string' ? uid : '';
}

export function isDraftClaim(claim: ClaimantClaimSummary): boolean {
  return claim.state === AWAITING_SUBMISSION;
}

export function formatClaimantPropertyAddress(address: ClaimantClaimSummary['propertyAddress']): string | undefined {
  if (!address) {
    return undefined;
  }
  return [
    address.addressLine1,
    address.addressLine2,
    address.addressLine3,
    address.postTown,
    address.county,
    address.postcode,
  ]
    .filter(Boolean)
    .join(', ');
}

/**
 * A case read gives a citizen only pcs-api's read views of the property address, not the claim's own answers, so
 * the address comes from the case details tab, or failing that from the case list postcode.
 */
function propertyAddressOf(ccdCase: CcdCase): CcdCaseAddress | undefined {
  const { data } = ccdCase;
  return (
    data.citizenPossessionClaim?.propertyAddress ??
    data.detailsTab_PropertyAddress ??
    (data.postCode ? { PostCode: data.postCode } : undefined)
  );
}

function toClaimantClaim(ccdCase: CcdCase): ClaimantClaimSummary {
  const claim = ccdCase.data.citizenPossessionClaim;
  const address = propertyAddressOf(ccdCase);
  return {
    caseReference: ccdCase.id,
    state: ccdCase.state,
    paymentStatus: claim?.submission?.paymentStatus ?? null,
    helpWithFeesReference: claim?.submission?.helpWithFeesReference ?? null,
    propertyAddress: address && {
      addressLine1: address.AddressLine1,
      addressLine2: address.AddressLine2,
      addressLine3: address.AddressLine3,
      postTown: address.PostTown,
      county: address.County,
      postcode: address.PostCode,
    },
  };
}

/**
 * The claims the citizen created as claimant, newest first. CCD's case search returns every case the citizen holds
 * a role on, including those they defend, so the ones they hold [CREATOR] on are picked out. The search result is
 * not relied on for the row's fields: a decentralised case's data lives in pcs-api, so each created case is read
 * singly, which a claimant has few of. A case that cannot be read is logged and left out, so it does not hide the rest.
 */
export async function getClaimantClaims(accessToken: string, userId: string): Promise<ClaimantClaimSummary[]> {
  const ownCases = await ccdCaseService.searchOwnCases(accessToken);
  const created = await ccdCaseService.filterCasesCreatedBy(accessToken, userId, ownCases);
  const results = await Promise.allSettled(created.map(caseId => ccdCaseService.getCaseById(accessToken, caseId)));
  const firstFailure = results.find(result => result.status === 'rejected');
  // None readable is an outage, not "no claims": fail so the page says the claims cannot be shown.
  if (firstFailure && results.every(result => result.status === 'rejected')) {
    throw firstFailure.reason;
  }
  return results.flatMap((result, index) => {
    if (result.status === 'fulfilled') {
      return [toClaimantClaim(result.value)];
    }
    logger.error(`Failed to read claimant case ${created[index]}`, result.reason);
    return [];
  });
}

/**
 * The case of the claim the citizen created as claimant, or undefined when the case is not one of theirs. This is
 * the claimant gate: it asks CCD for the citizen's role on this one case rather than going through the search, whose
 * index can lag a newly created case.
 */
export async function findClaimantCase(
  accessToken: string,
  userId: string,
  caseReference: string
): Promise<CcdCase | undefined> {
  const safeCaseReference = sanitiseCaseReference(caseReference);
  if (!safeCaseReference) {
    return undefined;
  }
  const [created] = await ccdCaseService.filterCasesCreatedBy(accessToken, userId, [safeCaseReference]);
  if (created !== safeCaseReference) {
    return undefined;
  }
  return ccdCaseService.getCaseById(accessToken, safeCaseReference);
}

/** The claim the citizen created as claimant, as the account page and dashboard show it, or undefined. */
export async function findClaimantClaim(
  accessToken: string,
  userId: string,
  caseReference: string
): Promise<ClaimantClaimSummary | undefined> {
  const ccdCase = await findClaimantCase(accessToken, userId, caseReference);
  return ccdCase && toClaimantClaim(ccdCase);
}

/**
 * Whether the signed-in user is the claimant of this case, for pages the claimant and the defendant share. It
 * answers false rather than failing, so such a page falls back to its defendant behaviour.
 */
export async function isClaimantOfCase(req: Request, caseReference: string): Promise<boolean> {
  const accessToken = req.session?.user?.accessToken;
  const userId = sessionUserId(req);
  if (!accessToken || !userId || isLegalRepresentativeUser(req) || isStaffUser(req)) {
    return false;
  }
  try {
    return (await isMakeAClaimEnabled(req)) && Boolean(await findClaimantClaim(accessToken, userId, caseReference));
  } catch (error) {
    logger.warn('Could not tell whether the user is the claimant of the case', error);
    return false;
  }
}
