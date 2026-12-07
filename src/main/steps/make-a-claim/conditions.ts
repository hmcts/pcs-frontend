import type { Request } from 'express';

import { readClaim } from './claimDraft';
import { TABLE_FREQUENCIES } from './rentHistory';

import {
  type ProofType,
  groundsNeedingReasons,
  hasRegulatedRentArrearsGround,
  isExcludedClaim,
  isOtherTenancyClaim,
  isRegulatedClaim,
  otherTenancyGroundsNeedingReasons,
} from '@services/citizenPossessionClaim.interface';

export const isIndividual = (req: Request): boolean =>
  readClaim(req).claimant?.individualOrOrganisation === 'INDIVIDUAL';

export const isOrganisation = (req: Request): boolean =>
  readClaim(req).claimant?.individualOrOrganisation === 'ORGANISATION';

/** Whether the claim is for a property in Wales, which asks about the occupation contract instead of the tenancy. */
export const isWalesClaim = (req: Request): boolean => readClaim(req).eligibility?.legislativeCountry === 'Wales';

export const isEnglandClaim = (req: Request): boolean => !isWalesClaim(req);

export const hasTenancyAgreement = (req: Request): boolean =>
  readClaim(req).tenancy?.tenancyAgreementAvailable === 'YES';

export const isExcludedTenancy = (req: Request): boolean => isExcludedClaim(readClaim(req));

export const hasExcludedGrounds = (req: Request): boolean =>
  isExcludedTenancy(req) && readClaim(req).grounds?.hasExcludedGrounds === 'YES';

export const isRegulatedTenancy = (req: Request): boolean => isRegulatedClaim(readClaim(req));

/** An "Other" tenancy in England, or occupation contract in Wales, asks the short list of grounds and their reasons on one page. */
export const isOtherTenancy = (req: Request): boolean => isOtherTenancyClaim(readClaim(req));

export const asksOtherTenancyReasons = (req: Request): boolean =>
  isOtherTenancy(req) && otherTenancyGroundsNeedingReasons(readClaim(req)).length > 0;

export const asksAssuredGrounds = (req: Request): boolean =>
  !isExcludedTenancy(req) && !isRegulatedTenancy(req) && !isOtherTenancy(req);

export const asksWalesGrounds = (req: Request): boolean => isWalesClaim(req) && !isOtherTenancy(req);

/** A regulated tenancy is asked whether rent is owed after its grounds, and only when it chose Ground 1. */
const asksRegulatedOwedRent = (req: Request): boolean => hasRegulatedRentArrearsGround(readClaim(req));

/** Whether rent is owed is asked before the assured grounds, or after a regulated tenancy's Ground 1. */
export const asksOwedRent = (req: Request): boolean =>
  isEnglandClaim(req) && (asksAssuredGrounds(req) || asksRegulatedOwedRent(req));

export const hasRentArrearsGrounds = (req: Request): boolean =>
  asksAssuredGrounds(req) && readClaim(req).grounds?.hasRentArrearsGrounds === 'YES';

/** The England grounds page is asked when no rent arrears grounds were claimed, or other grounds were. A Wales claim answers all its grounds on one page. */
const asksOtherGrounds = (req: Request): boolean => {
  const grounds = readClaim(req).grounds;
  return (
    asksWalesGrounds(req) ||
    (asksAssuredGrounds(req) && (grounds?.hasRentArrearsGrounds === 'NO' || grounds?.hasOtherGrounds === 'YES'))
  );
};

export const asksEnglandRentArrearsGrounds = (req: Request): boolean =>
  isEnglandClaim(req) && hasRentArrearsGrounds(req);

export const asksEnglandOtherGrounds = (req: Request): boolean => isEnglandClaim(req) && asksOtherGrounds(req);

export const hasWalesDocument =
  (answer: 'hasEnergyPerformanceCertificate' | 'hasGasSafetyReport' | 'hasElectricalInstallationConditionReport') =>
  (req: Request): boolean =>
    isWalesClaim(req) && readClaim(req).tenancy?.[answer] === 'YES';

export const noticeServed = (req: Request): boolean => readClaim(req).notice?.noticeServed === 'YES';

export const hasNoticeCopy = (req: Request): boolean =>
  noticeServed(req) && readClaim(req).notice?.noticeAvailable === 'YES';

const rentArrearsOf = (req: Request) => readClaim(req).rentArrears;

const proofTypeOf = (req: Request) => rentArrearsOf(req)?.proofType;

/** Rent paid at some other frequency is proved by an uploaded statement only. */
export const asksRentPaymentPattern = (req: Request): boolean => rentArrearsOf(req)?.rentFrequency === 'OTHER';

/** Whether a rent statement can be created in rent periods: not for an informal arrangement, which is upload only. */
const canUseTable = (req: Request): boolean => {
  const { rentFrequency, rentPaymentPattern } = rentArrearsOf(req) ?? {};
  return (
    rentFrequency !== undefined &&
    (TABLE_FREQUENCIES.includes(rentFrequency) ||
      (rentFrequency === 'OTHER' && rentPaymentPattern === 'FIXED_INTERVALS'))
  );
};

/** Rent paid at some other frequency without fixed intervals, whose statement can only be uploaded. */
const isUploadOnly = (req: Request): boolean => asksRentPaymentPattern(req) && !canUseTable(req);

/** The upload or create page is only asked when the claimant has a choice. */
export const asksProofType = canUseTable;

export const uploadsRentStatement = (req: Request): boolean =>
  isUploadOnly(req) || (proofTypeOf(req) === 'UPLOAD_STATEMENT' && canUseTable(req));

/** Whether the upload page has to give the guidelines itself, as the upload or create page that does is skipped. */
export const uploadShowsGuidelines = isUploadOnly;

export const usesTable = (req: Request): boolean => proofTypeOf(req) === 'TABLE' && canUseTable(req);

/** Upload a rent statement, or create one, which needs rent paid weekly or monthly. */
export function offeredProofTypes(req: Request): ProofType[] {
  return canUseTable(req) ? ['UPLOAD_STATEMENT', 'TABLE'] : ['UPLOAD_STATEMENT'];
}

/** The rent due day is asked only to lay a created rent statement out in months. */
export const asksRentDueDay = (req: Request): boolean =>
  usesTable(req) && rentArrearsOf(req)?.rentFrequency === 'MONTHLY';

/** The rent due weekday is asked only to lay a created rent statement out in weeks. */
export const asksRentDueWeekday = (req: Request): boolean =>
  usesTable(req) && rentArrearsOf(req)?.rentFrequency === 'WEEKLY';

/** The interval rent is due every is asked only to lay a created rent statement out for rent paid at fixed intervals. */
export const asksRentInterval = (req: Request): boolean =>
  usesTable(req) && rentArrearsOf(req)?.rentFrequency === 'OTHER';

export const needsGroundReasons = (req: Request): boolean =>
  (asksOtherGrounds(req) || isRegulatedTenancy(req)) && groundsNeedingReasons(readClaim(req)).length > 0;
