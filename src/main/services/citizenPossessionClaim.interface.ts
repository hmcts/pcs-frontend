import type { CcdCaseAddress, CcdCollectionItem } from './ccdCase.interface';

/** The private landlord's possession claim as pcs-api's `citizenPossessionClaim` field holds it. */
export type YesNo = 'YES' | 'NO';

export type CitizenClaimantType = 'PRIVATE_LANDLORD';

export type WhoIsClaiming = 'MYSELF' | 'SOLICITOR' | 'LITIGATION_FRIEND' | 'AGENT';

export type CitizenTenancyType = 'ASSURED' | 'EXCLUDED' | 'REGULATED' | 'OTHER';

export const RENT_ARREARS_GROUNDS = ['GROUND_8', 'GROUND_10', 'GROUND_11'] as const;

export type RentArrearsGround = (typeof RENT_ARREARS_GROUNDS)[number];

export const MANDATORY_OTHER_GROUNDS = [
  'GROUND_1',
  'GROUND_1A',
  'GROUND_1B',
  'GROUND_2',
  'GROUND_2ZA',
  'GROUND_2ZB',
  'GROUND_2ZC',
  'GROUND_2ZD',
  'GROUND_4',
  'GROUND_4A',
  'GROUND_5',
  'GROUND_5A',
  'GROUND_5B',
  'GROUND_5C',
  'GROUND_5D',
  'GROUND_5E',
  'GROUND_5F',
  'GROUND_5G',
  'GROUND_5H',
  'GROUND_6',
  'GROUND_6A',
  'GROUND_6B',
  'GROUND_7',
  'GROUND_7A',
  'GROUND_7B',
] as const;

/** Grounds the claimant describes themselves, filed in their own category. */
export const OTHER_GROUND = 'OTHER';

export const DISCRETIONARY_OTHER_GROUNDS = [
  'GROUND_9',
  'GROUND_12',
  'GROUND_13',
  'GROUND_14',
  'GROUND_14A',
  'GROUND_14ZA',
  'GROUND_15',
  'GROUND_17',
  'GROUND_18',
] as const;

export type OtherGround =
  | (typeof MANDATORY_OTHER_GROUNDS)[number]
  | (typeof DISCRETIONARY_OTHER_GROUNDS)[number]
  | RentArrearsGround
  | typeof OTHER_GROUND;

export const isRentArrearsGround = (ground: string | undefined): boolean =>
  (RENT_ARREARS_GROUNDS as readonly string[]).includes(ground ?? '');

/** The grounds on an excluded tenancy or licence, as pcs-api's IntroductoryDemotedOrOtherGrounds names them. */
export const EXCLUDED_GROUNDS = [
  'RENT_ARREARS',
  'ANTI_SOCIAL',
  'BREACH_OF_THE_TENANCY',
  'ABSOLUTE_GROUNDS',
  'OTHER',
] as const;

export type ExcludedGround = (typeof EXCLUDED_GROUNDS)[number];

export type LegislativeCountry = 'England' | 'Wales';

export type ClaimantKind = 'INDIVIDUAL' | 'ORGANISATION';

export interface CitizenDefendant {
  nameKnown?: YesNo;
  firstName?: string;
  lastName?: string;
  addressKnown?: YesNo;
  addressSameAsProperty?: YesNo;
  address?: CcdCaseAddress;
}

export interface CitizenAdditionalClaimant {
  individualOrOrganisation?: ClaimantKind;
  firstName?: string;
  lastName?: string;
  organisationName?: string;
  address?: CcdCaseAddress;
  emailAddress?: string;
  contactByPhone?: YesNo;
  phoneNumber?: string;
  contactByText?: YesNo;
  textMessageNumber?: string;
}

export interface CitizenPossessionClaim {
  /** The section check your answers pages the claimant has continued from since last changing those answers. */
  confirmedSections?: string[];
  /** The version of the stored draft these answers were read from, which a save sends back. */
  draftVersion?: number;
  /** Sent only with a save the claimant made with Save for later, which pcs-api emails them about. Never stored. */
  saveForLater?: YesNo;
  propertyAddress?: CcdCaseAddress;
  eligibility?: {
    claimantType?: CitizenClaimantType;
    isTrespass?: YesNo;
    whoIsClaiming?: WhoIsClaiming;
    legislativeCountry?: LegislativeCountry;
  };
  claimant?: {
    individualOrOrganisation?: ClaimantKind;
    firstName?: string;
    lastName?: string;
    organisationName?: string;
    address?: CcdCaseAddress;
    emailAddress?: string;
    contactByEmail?: YesNo;
    contactByPhone?: YesNo;
    phoneNumber?: string;
    contactByText?: YesNo;
    textMessageNumber?: string;
    multipleClaimants?: YesNo;
  };
  additionalClaimants?: CcdCollectionItem<CitizenAdditionalClaimant>[];
  /** Draft only: YES once the claimant has said there are no more additional claimants to add. */
  additionalClaimantsConfirmed?: YesNo;
  defendants?: CcdCollectionItem<CitizenDefendant>[];
  additionalDefendants?: YesNo;
  /** Draft only: YES once the claimant has said there are no more defendants to add. */
  defendantsConfirmed?: YesNo;
  tenancy?: {
    tenancyType?: CitizenTenancyType;
  };
  grounds?: {
    hasRentArrearsGrounds?: YesNo;
    rentArrearsGrounds?: RentArrearsGround[];
    hasOtherGrounds?: YesNo;
    otherGrounds?: OtherGround[];
    hasExcludedGrounds?: YesNo;
    excludedGrounds?: ExcludedGround[];
  };
}

/** Whether the tenancy is an excluded tenancy or licence in England, whose grounds are asked separately from an assured tenancy's. */
export function isExcludedClaim(claim: CitizenPossessionClaim): boolean {
  return claim.tenancy?.tenancyType === 'EXCLUDED' && claim.eligibility?.legislativeCountry !== 'Wales';
}

/**
 * Whether the claim is for rent arrears, which asks for the rent arrears details and proof: an excluded tenancy's
 * rent arrears ground, or a rent arrears ground chosen on the rent arrears question or on the grounds list.
 */
export function claimsRentArrears(claim: CitizenPossessionClaim): boolean {
  if (isExcludedClaim(claim)) {
    return (
      claim.grounds?.hasExcludedGrounds === 'YES' && Boolean(claim.grounds.excludedGrounds?.includes('RENT_ARREARS'))
    );
  }
  return (
    claim.grounds?.hasRentArrearsGrounds === 'YES' ||
    (claim.grounds?.otherGrounds ?? []).some(ground => isRentArrearsGround(ground))
  );
}
