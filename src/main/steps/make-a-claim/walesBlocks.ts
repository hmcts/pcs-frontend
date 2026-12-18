import type { Request } from 'express';

import { readClaim } from './claimDraft';
import { flowConfig } from './flow.config';

import { getStepUrl } from '@modules/steps/flow';
import {
  type CitizenPossessionClaim,
  type YesNo,
  groundsOf,
  isWalesClaimData,
} from '@services/citizenPossessionClaim.interface';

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

/**
 * The answers whose No stops a claim with the section 173/178 ground, as the designer's spreadsheet marks them: the upload
 * and the served question for each document. CONTENT TBC: whether only "Have you served a copy?" should block is open
 * with the designer. To block on the served questions only, drop the three upload answers here and in pcs-api's
 * BLOCKING_DOCUMENT_ANSWERS.
 */
const BLOCKING_DOCUMENT_ANSWERS: readonly (readonly [(claim: CitizenPossessionClaim) => YesNo | undefined, string])[] =
  [
    [claim => claim.walesDocs_HasEnergyPerformanceCertificate, 'epc-available'],
    [claim => claim.welshCompliance?.energyPerformanceServed, 'epc-served'],
    [claim => claim.walesDocs_HasGasSafetyReport, 'gas-safety-available'],
    [claim => claim.welshCompliance?.gasSafetyReportServed, 'gas-safety-served'],
    [claim => claim.walesDocs_HasElectricalInstallationConditionReport, 'eicr-available'],
    [claim => claim.welshCompliance?.electricalInstallationServed, 'eicr-served'],
  ];

/**
 * The ground that switches the documents block on: "Landlord’s notice given in relation to periodic standard contract
 * (section 173/178)". The designer confirmed on 8 Dec 2026 that this one ground blocks completely.
 */
const SECTION_178 = 'LANDLORD_NOTICE_PERIODIC_S178';

export function claimsSection178(claim: CitizenPossessionClaim): boolean {
  return Boolean(groundsOf(claim).walesMandatoryGrounds?.includes(SECTION_178));
}

const no = (answer: unknown) => answer === 'NO';

/** The pages whose answers stop the claim with each block it has, in the order the claimant meets them. */
function walesBlockCauses(claim: CitizenPossessionClaim): Map<WalesBlock, string[]> {
  const compliance = claim.welshCompliance ?? {};
  const causes = new Map<WalesBlock, string[]>();
  if (!isWalesClaimData(claim)) {
    return causes;
  }
  if (no(compliance.writtenTermsServed)) {
    causes.set('WRITTEN_TERMS_NOT_SERVED', ['written-terms-served']);
  }
  if (no(compliance.rentSmartWalesLicensed) && no(compliance.licensedAgentAppointed)) {
    causes.set('NOT_LICENSED_BY_RENT_SMART_WALES', ['licensed-agent', 'rent-smart-wales']);
  }
  const missing = BLOCKING_DOCUMENT_ANSWERS.filter(([answer]) => no(answer(claim)));
  if (claimsSection178(claim) && missing.length > 0) {
    causes.set('MANDATORY_DOCUMENT_MISSING', [...missing.map(([, step]) => step), 'wales-grounds']);
  }
  return causes;
}

export function walesBlocksOf(claim: CitizenPossessionClaim): WalesBlock[] {
  return [...walesBlockCauses(claim).keys()];
}

/**
 * The page Back should return to for a block: the page just saved, if its answer is one that stopped the claim, or
 * else the first page whose answer did. A claimant who keeps a Yes on a document page, while another document's No
 * still stops the claim, is sent back to that No.
 */
function causeOf(claim: CitizenPossessionClaim, block: WalesBlock, savedStep?: string): string | undefined {
  const causes = walesBlockCauses(claim).get(block) ?? [];
  return savedStep && causes.includes(savedStep) && !isDocumentPageAnsweredYes(claim, savedStep)
    ? savedStep
    : causes[0];
}

function isDocumentPageAnsweredYes(claim: CitizenPossessionClaim, step: string): boolean {
  const answer = BLOCKING_DOCUMENT_ANSWERS.find(([, page]) => page === step)?.[0];
  return answer !== undefined && !no(answer(claim));
}

/**
 * The "cannot continue" page for a block, with Back to the page whose answer stopped the claimant: `fromStep`, or else
 * the first page whose answer did, as for a claim pcs-api refused at submit.
 */
export function cannotContinueUrl(req: Request, block: WalesBlock, fromStep?: string): string {
  const from = fromStep ?? causeOf(readClaim(req), block);
  const query = new URLSearchParams({ reason: block, ...(from ? { from } : {}) });
  return `${getStepUrl('cannot-continue', flowConfig, req.res?.locals.validatedCase?.id)}?${query.toString()}`;
}

/**
 * The first block on the claim as it is now, if any, for summary pages and submit, which no single answer owns. Back
 * goes to the first page whose answer stopped the claim.
 */
export function firstBlockUrl(req: Request): string | undefined {
  const [block] = walesBlocksOf(readClaim(req));
  return block ? cannotContinueUrl(req, block) : undefined;
}

/**
 * After a page's answer is saved, where to send a claimant it has stopped: the "cannot continue" page for the
 * given blocks, if the claim now has one of them, with Back to the answer that stopped it.
 */
export function redirectWhenBlocked(savedStep: string, ...blocks: WalesBlock[]) {
  return async (req: Request): Promise<string | undefined> => {
    const claim = readClaim(req);
    const block = walesBlocksOf(claim).find(candidate => blocks.includes(candidate));
    return block ? cannotContinueUrl(req, block, causeOf(claim, block, savedStep)) : undefined;
  };
}
