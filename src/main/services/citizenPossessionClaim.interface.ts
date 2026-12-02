import type { CcdCaseAddress } from './ccdCase.interface';

/** The private landlord's possession claim as pcs-api's `citizenPossessionClaim` field holds it. */
export type YesNo = 'YES' | 'NO';

export type CitizenClaimantType = 'PRIVATE_LANDLORD';

export type WhoIsClaiming = 'MYSELF' | 'SOLICITOR' | 'LITIGATION_FRIEND' | 'AGENT';

export type LegislativeCountry = 'England' | 'Wales';

export interface CitizenPossessionClaim {
  propertyAddress?: CcdCaseAddress;
  eligibility?: {
    claimantType?: CitizenClaimantType;
    isTrespass?: YesNo;
    whoIsClaiming?: WhoIsClaiming;
    legislativeCountry?: LegislativeCountry;
  };
}
