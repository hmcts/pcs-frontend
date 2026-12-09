import type { Request } from 'express';

import { readClaim } from './claimDraft';
import { flowConfig } from './flow.config';

import { getStepUrl } from '@modules/steps/flow';
import { type CitizenPossessionClaim, type YesNo, isWalesClaimData } from '@services/citizenPossessionClaim.interface';

/**
 * The three points at which a claim for a property in Wales cannot go ahead, named as pcs-api's
 * CitizenPossessionClaim.walesBlocks() names them. pcs-api refuses to submit a blocked claim; these stop the claimant
 * as soon as they give the answer.
 */
export const WALES_BLOCKS = [
  'WRITTEN_TERMS_NOT_SERVED',
  'NOT_LICENSED_BY_RENT_SMART_WALES',
  'MANDATORY_DOCUMENT_MISSING',
] as const;

export type WalesBlock = (typeof WALES_BLOCKS)[number];

type Tenancy = NonNullable<CitizenPossessionClaim['tenancy']>;

/**
 * The answers whose No stops a claim with the section 173/178 ground, as the designer's spreadsheet marks them: the upload
 * and the served question for each document. CONTENT TBC: whether only "Have you served a copy?" should block is open
 * with the designer. To block on the served questions only, drop the three upload answers here and in pcs-api's
 * BLOCKING_DOCUMENT_ANSWERS.
 */
const BLOCKING_DOCUMENT_ANSWERS: readonly (keyof Tenancy)[] = [
  'hasEnergyPerformanceCertificate',
  'energyPerformanceServed',
  'hasGasSafetyReport',
  'gasSafetyReportServed',
  'hasElectricalInstallationConditionReport',
  'electricalInstallationServed',
];

/**
 * The ground that switches the documents block on: "Landlord’s notice given in relation to periodic standard contract
 * (section 173/178)". The designer confirmed on 8 Dec 2026 that this one ground blocks completely.
 */
const SECTION_178 = 'LANDLORD_NOTICE_PERIODIC_S178';

export function claimsSection178(claim: CitizenPossessionClaim): boolean {
  return Boolean(claim.grounds?.walesMandatoryGrounds?.includes(SECTION_178));
}

export function walesBlocksOf(claim: CitizenPossessionClaim): WalesBlock[] {
  const tenancy = claim.tenancy;
  if (!isWalesClaimData(claim) || !tenancy) {
    return [];
  }
  const no = (answer: YesNo | undefined) => answer === 'NO';
  const blocks: WalesBlock[] = [];
  if (no(tenancy.writtenTermsServed)) {
    blocks.push('WRITTEN_TERMS_NOT_SERVED');
  }
  if (no(tenancy.rentSmartWalesLicensed) && no(tenancy.licensedAgentAppointed)) {
    blocks.push('NOT_LICENSED_BY_RENT_SMART_WALES');
  }
  if (claimsSection178(claim) && BLOCKING_DOCUMENT_ANSWERS.some(answer => no(tenancy[answer] as YesNo | undefined))) {
    blocks.push('MANDATORY_DOCUMENT_MISSING');
  }
  return blocks;
}

/** The "cannot continue" page for a block, with Back to the page whose answer stopped the claimant. */
export function cannotContinueUrl(req: Request, block: WalesBlock, fromStep?: string): string {
  const query = new URLSearchParams({ reason: block, ...(fromStep ? { from: fromStep } : {}) });
  return `${getStepUrl('cannot-continue', flowConfig, req.res?.locals.validatedCase?.id)}?${query.toString()}`;
}

/** The first block on the claim as it is now, if any: for summary pages and submit, which no single answer owns. */
export function firstBlockUrl(req: Request, fromStep?: string): string | undefined {
  const [block] = walesBlocksOf(readClaim(req));
  return block ? cannotContinueUrl(req, block, fromStep) : undefined;
}

/**
 * After a page's answer is saved, where to send a claimant it has stopped: the "cannot continue" page for the
 * given blocks, if the claim now has one of them.
 */
export function redirectWhenBlocked(fromStep: string, ...blocks: WalesBlock[]) {
  return async (req: Request): Promise<string | undefined> => {
    const block = walesBlocksOf(readClaim(req)).find(candidate => blocks.includes(candidate));
    return block ? cannotContinueUrl(req, block, fromStep) : undefined;
  };
}
