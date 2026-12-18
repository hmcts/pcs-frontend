import type { GroundOption, PaperClaimReviewOptions } from './types';

export const OTHER_GROUND_MAX_LENGTH = 500;

export interface GroundSetQuestion {
  country: string;
  tenancyType: string;
  tenancyWalesType: string;
  claimantType: string;
}

/**
 * The grounds that apply to a claim, or undefined until the country, the tenancy or contract type and the claimant
 * type are chosen and pcs-api has a set for them.
 */
export function groundsFor(
  options: Pick<PaperClaimReviewOptions, 'groundSets' | 'groundSetFor'>,
  { country, tenancyType, tenancyWalesType, claimantType }: GroundSetQuestion
): GroundOption[] | undefined {
  const tenancy = country === 'WALES' ? tenancyWalesType : tenancyType;
  if ((country !== 'ENGLAND' && country !== 'WALES') || !tenancy || !claimantType) {
    return undefined;
  }
  const claimant = claimantType === 'PRIVATE_LANDLORD' ? 'PRIVATE_LANDLORD' : 'OTHER';
  const set = options.groundSetFor[`${country}.${tenancy}.${claimant}`];
  return set ? options.groundSets[set] : undefined;
}

/** The grounds to tick: the caseworker's, where they still apply, or those the scan unambiguously ticked. */
export function groundsToTick(
  set: readonly GroundOption[],
  chosen: readonly string[],
  chosenAlready: boolean
): string[] {
  return chosenAlready
    ? set.filter(ground => chosen.includes(ground.value)).map(ground => ground.value)
    : set.filter(ground => ground.preselected).map(ground => ground.value);
}

export interface GroundGroup {
  heading: string;
  grounds: GroundOption[];
}

export function groupGrounds(set: readonly GroundOption[]): GroundGroup[] {
  const groups: GroundGroup[] = [];
  for (const ground of set) {
    const group = groups.find(candidate => candidate.heading === ground.group);
    if (group) {
      group.grounds.push(ground);
    } else {
      groups.push({ heading: ground.group, grounds: [ground] });
    }
  }
  return groups;
}
