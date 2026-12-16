import type { Request } from 'express';

import { readClaim } from './claimDraft';
import { TABLE_FREQUENCIES } from './rentHistory';

import {
  type ProofType,
  claimsRentArrears,
  groundsNeedingReasons,
  groundsOf,
  hasRegulatedRentArrearsGround,
  isExcludedClaim,
  isOtherTenancyClaim,
  isRegulatedClaim,
  noticeServedOf,
  rentTermsOf,
} from '@services/citizenPossessionClaim.interface';

export const isIndividual = (req: Request): boolean => readClaim(req).claimant?.clientClaimantType === 'INDIVIDUAL';

export const isOrganisation = (req: Request): boolean => readClaim(req).claimant?.clientClaimantType === 'ORGANISATION';

/** Whether the claim is for a property in Wales, which asks about the occupation contract instead of the tenancy. */
export const isWalesClaim = (req: Request): boolean => readClaim(req).eligibility?.legislativeCountry === 'Wales';

export const isEnglandClaim = (req: Request): boolean => !isWalesClaim(req);

/** Whether the claimant can upload the tenancy or licence agreement in England, or the occupation contract in Wales. */
export const hasTenancyAgreement = (req: Request): boolean => {
  const claim = readClaim(req);
  return (
    (isWalesClaim(req)
      ? claim.occupationLicenceDetailsWales?.hasCopyOfLicence
      : claim.tenancy_HasCopyOfTenancyLicence) === 'YES'
  );
};

export const isExcludedTenancy = (req: Request): boolean => isExcludedClaim(readClaim(req));

export const hasExcludedGrounds = (req: Request): boolean =>
  isExcludedTenancy(req) && groundsOf(readClaim(req)).hasExcludedGrounds === 'YES';

export const isRegulatedTenancy = (req: Request): boolean => isRegulatedClaim(readClaim(req));

/** An "Other" tenancy in England, or occupation contract in Wales, asks the short list of grounds. */
export const isOtherTenancy = (req: Request): boolean => isOtherTenancyClaim(readClaim(req));

export const asksAssuredGrounds = (req: Request): boolean =>
  !isExcludedTenancy(req) && !isRegulatedTenancy(req) && !isOtherTenancy(req);

export const asksWalesGrounds = (req: Request): boolean => isWalesClaim(req) && !isOtherTenancy(req);

/** A regulated tenancy is asked whether rent is owed after its grounds, and only when it chose Ground 1. */
const asksRegulatedOwedRent = (req: Request): boolean => hasRegulatedRentArrearsGround(readClaim(req));

/** Whether rent is owed is asked before the assured grounds, or after a regulated tenancy's Ground 1. */
export const asksOwedRent = (req: Request): boolean =>
  isEnglandClaim(req) && (asksAssuredGrounds(req) || asksRegulatedOwedRent(req));

export const hasRentArrearsGrounds = (req: Request): boolean =>
  asksAssuredGrounds(req) && groundsOf(readClaim(req)).hasRentArrearsGrounds === 'YES';

/** The England grounds page is asked when no rent arrears grounds were claimed, or other grounds were. A Wales claim answers all its grounds on one page. */
const asksOtherGrounds = (req: Request): boolean => {
  const grounds = groundsOf(readClaim(req));
  return (
    asksWalesGrounds(req) ||
    (asksAssuredGrounds(req) && (grounds?.hasRentArrearsGrounds === 'NO' || grounds?.hasOtherGrounds === 'YES'))
  );
};

export const asksEnglandRentArrearsGrounds = (req: Request): boolean =>
  isEnglandClaim(req) && hasRentArrearsGrounds(req);

export const asksEnglandOtherGrounds = (req: Request): boolean => isEnglandClaim(req) && asksOtherGrounds(req);

export const hasWalesDocument =
  (
    answer:
      | 'walesDocs_HasEnergyPerformanceCertificate'
      | 'walesDocs_HasGasSafetyReport'
      | 'walesDocs_HasElectricalInstallationConditionReport'
  ) =>
  (req: Request): boolean =>
    isWalesClaim(req) && readClaim(req)[answer] === 'YES';

export const noticeServed = (req: Request): boolean => noticeServedOf(readClaim(req)) === 'YES';

/** England chooses the type of notice served; Wales types it in, for example Form RHW20. */
export const asksEnglandNoticeType = (req: Request): boolean => isEnglandClaim(req) && noticeServed(req);

export const asksWalesNoticeType = (req: Request): boolean => isWalesClaim(req) && noticeServed(req);

/** England warns the claimant that notice should be served when it has not been. */
export const asksNoticeWarning = (req: Request): boolean =>
  isEnglandClaim(req) && noticeServedOf(readClaim(req)) === 'NO';

/** The rent arrears at the time notice was served are asked when notice was served and rent arrears are claimed. */
export const asksArrearsAtNotice = (req: Request): boolean => noticeServed(req) && claimsRentArrears(readClaim(req));

type WalesTenancyAnswer =
  | 'writtenTermsServed'
  | 'writtenTermsAvailable'
  | 'depositReceived'
  | 'houseInMultipleOccupation'
  | 'hmoLicenceAvailable'
  | 'energyPerformanceServed'
  | 'gasSafetyReportServed'
  | 'electricalInstallationServed';

/** Whether a claim for a property in Wales answered Yes to a question about the occupation contract or property. */
export const walesAnswered =
  (answer: WalesTenancyAnswer, value: 'YES' | 'NO' = 'YES') =>
  (req: Request): boolean =>
    isWalesClaim(req) && readClaim(req).welshCompliance?.[answer] === value;

/** The written terms were served, so how, and whether a copy can be uploaded, are asked. */
export const servedWrittenTerms = walesAnswered('writtenTermsServed');

export const hasWrittenTermsCopy = (req: Request): boolean =>
  servedWrittenTerms(req) && readClaim(req).welshCompliance?.writtenTermsAvailable === 'YES';

/** Not licensed by Rent Smart Wales, so whether a licensed agent acts for them is asked. */
export const asksLicensedAgent = (req: Request): boolean =>
  isWalesClaim(req) && readClaim(req).welshCompliance?.rentSmartWalesLicensed === 'NO';

export const isHouseInMultipleOccupation = walesAnswered('houseInMultipleOccupation');

export const hasHmoLicenceCopy = (req: Request): boolean =>
  isHouseInMultipleOccupation(req) && readClaim(req).welshCompliance?.hmoLicenceAvailable === 'YES';

export const hasNoticeCopy = (req: Request): boolean =>
  noticeServed(req) && readClaim(req).notice_PrivateLandlordAbleToUploadDocument === 'YES';

const rentArrearsOf = (req: Request) => rentTermsOf(readClaim(req));

const proofTypeOf = (req: Request) => readClaim(req).rentArrears_ProofType;

/** Rent paid at some other frequency is asked whether it falls at fixed intervals, which a created statement can follow. */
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

/** Upload a rent statement, or create one when rent is paid weekly, monthly or at fixed intervals. */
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
  (asksOtherGrounds(req) || isRegulatedTenancy(req) || isOtherTenancy(req) || hasExcludedGrounds(req)) &&
  groundsNeedingReasons(readClaim(req)).length > 0;

/** Whether the claimant needs help paying the claim fee, which asks whether they have already applied for it. */
export const needsHelpWithFees = (req: Request): boolean => readClaim(req).helpWithFees?.needHwf === 'YES';

/** Whether the claimant needs help with the fee and has not applied for it, which stops the claim until they have. */
export const mustApplyForHelpWithFees = (req: Request): boolean =>
  needsHelpWithFees(req) && readClaim(req).helpWithFees?.appliedForHwf === 'NO';
