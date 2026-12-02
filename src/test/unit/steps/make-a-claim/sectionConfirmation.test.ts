import type { Request } from 'express';

import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import {
  isSectionCya,
  makeAClaimSectionConfirmation,
  unconfirmedCya,
} from '../../../../main/steps/make-a-claim/sectionConfirmation';
import { makeAClaimSections } from '../../../../main/steps/make-a-claim/sections.config';

const section = (id: string) => makeAClaimSections.find(candidate => candidate.id === id)!;

const requestFor = (claim: CitizenPossessionClaim): Request =>
  ({ res: { locals: { validatedCase: { data: { citizenPossessionClaim: claim } } } } }) as unknown as Request;

describe('isSectionCya', () => {
  it('knows the section summaries, but not the final check your answers', () => {
    expect(isSectionCya('notice-cya')).toBe(true);
    expect(isSectionCya('check-your-answers')).toBe(false);
  });
});

describe('makeAClaimSectionConfirmation', () => {
  it('has summaries for every section but upload documents and check and submit', () => {
    expect(makeAClaimSections.filter(makeAClaimSectionConfirmation.hasCya).map(({ id }) => id)).toEqual([
      'aboutYou',
      'defendants',
      'tenancyAndGrounds',
      'notice',
      'rentArrears',
      'circumstances',
    ]);
    expect(makeAClaimSectionConfirmation.confirmationCompletes).toBe(false);
  });

  it('confirms the tenancy and the notice separately, each on its own summary', () => {
    const tenancyOnly = requestFor({ confirmedSections: ['tenancy-cya'] });
    expect(makeAClaimSectionConfirmation.isConfirmed(section('tenancyAndGrounds'), tenancyOnly)).toBe(true);
    expect(makeAClaimSectionConfirmation.isConfirmed(section('notice'), tenancyOnly)).toBe(false);
    expect(unconfirmedCya(section('notice'), tenancyOnly)).toBe('notice-cya');
  });

  it('confirms nothing for a claim without confirmations', () => {
    expect(unconfirmedCya(section('aboutYou'), requestFor({}))).toBe('claimant-cya');
  });
});
