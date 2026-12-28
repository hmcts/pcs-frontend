import { type ChosenGround, groundNumber } from './groundReasons';
import type { GroundOption, PaperClaimReviewOptions, PaperClaimReviewRequest } from './types';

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
export function groundSetNameFor(
  options: Pick<PaperClaimReviewOptions, 'groundSetFor'>,
  { country, tenancyType, tenancyWalesType, claimantType }: GroundSetQuestion
): string | undefined {
  const tenancy = country === 'WALES' ? tenancyWalesType : tenancyType;
  if ((country !== 'ENGLAND' && country !== 'WALES') || !tenancy || !claimantType) {
    return undefined;
  }
  const claimant = claimantType === 'PRIVATE_LANDLORD' ? 'PRIVATE_LANDLORD' : 'OTHER';
  return options.groundSetFor[`${country}.${tenancy}.${claimant}`];
}

export function groundsFor(
  options: Pick<PaperClaimReviewOptions, 'groundSets' | 'groundSetFor'>,
  question: GroundSetQuestion
): GroundOption[] | undefined {
  const name = groundSetNameFor(options, question);
  return name ? options.groundSets[name] : undefined;
}

/** Whether the answers that decide the set are all given, so that no set means there are no grounds. */
export function groundsQuestionAnswered({
  country,
  tenancyType,
  tenancyWalesType,
  claimantType,
}: GroundSetQuestion): boolean {
  return (
    (country === 'ENGLAND' || country === 'WALES') &&
    Boolean(country === 'WALES' ? tenancyWalesType : tenancyType) &&
    Boolean(claimantType)
  );
}

/**
 * The grounds to tick: the caseworker's, where they still apply, or those the scan ticked; and when the scan ticked none,
 * those whose number the reasons name.
 */
export function groundsToTick(
  set: readonly GroundOption[],
  chosen: readonly string[],
  chosenAlready: boolean,
  namedGrounds: readonly string[] = []
): string[] {
  if (chosenAlready) {
    return set.filter(ground => chosen.includes(ground.value)).map(ground => ground.value);
  }
  const preselected = set.filter(ground => ground.preselected);
  if (preselected.length > 0) {
    return preselected.map(ground => ground.value);
  }
  const named = new Set(namedGrounds.map(number => number.toUpperCase()));
  return set.filter(ground => named.has(groundNumber(ground.label) ?? '')).map(ground => ground.value);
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

/** The grounds a request is choosing from, or none while the set is not known. */
export function groundSetOf(request: PaperClaimReviewRequest, options: PaperClaimReviewOptions): GroundOption[] {
  const wales = request.legislativeCountry === 'WALES';
  return (
    groundsFor(options, {
      country: request.legislativeCountry ?? '',
      tenancyType: request.tenancy?.type ?? '',
      tenancyWalesType: wales ? (request.tenancy?.walesType ?? '') : '',
      claimantType: request.claimantType ?? '',
    }) ?? []
  );
}

/** The grounds a request chooses, with their labels, in the order they were sent. */
export function chosenGroundsOf(request: PaperClaimReviewRequest, options: PaperClaimReviewOptions): ChosenGround[] {
  const set = groundSetOf(request, options);
  return (request.grounds ?? []).map(value => ({
    value,
    label: set.find(ground => ground.value === value)?.label ?? value,
  }));
}
