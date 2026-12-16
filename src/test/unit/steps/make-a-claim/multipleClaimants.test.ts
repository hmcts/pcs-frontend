import type { Request } from 'express';

import type { FormBuilderConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';
import type { CitizenPossessionClaim } from '@services/citizenPossessionClaim.interface';

let built: FormBuilderConfig | undefined;

jest.mock('@modules/steps', () => ({
  ...jest.requireActual('@modules/steps'),
  createFormStep: (config: FormBuilderConfig) => {
    built = config;
    return { name: config.stepName };
  },
  getTranslationFunction: () => (key: string) => key,
  getStepTranslations: () => ({}),
}));

import '../../../../main/steps/make-a-claim/multiple-claimants';

const backUrlOf = async (citizenPossessionClaim: CitizenPossessionClaim, query: Record<string, string> = {}) => {
  const req = {
    method: 'GET',
    query,
    originalUrl: '/case/1/make-a-claim/multiple-claimants',
    res: { locals: { validatedCase: { id: '1', data: { citizenPossessionClaim } } } },
  } as unknown as Request;
  const content = (await built!.extendGetContent!(req, { fields: [] } as never)) as Record<string, unknown>;
  return content.backUrl;
};

describe('the Back link of the other claimants question', () => {
  it('is left to the journey the first time the question is asked', async () => {
    expect(await backUrlOf({ claimant: {}, hasAdditionalClaimants: 'YES' })).toBeUndefined();
  });

  it("goes to the last additional claimant's text message page once a claimant has been added", async () => {
    const claimant = { value: { firstName: 'Jo' } };
    expect(await backUrlOf({ additionalClaimants: [claimant] })).toBe(
      '/case/1/make-a-claim/additional-claimant-text-message?index=0'
    );
    expect(await backUrlOf({ additionalClaimants: [claimant, claimant, claimant] })).toBe(
      '/case/1/make-a-claim/additional-claimant-text-message?index=2'
    );
  });

  it('goes to the summary when the page was opened from a Change link', async () => {
    expect(await backUrlOf({ additionalClaimants: [{ value: {} }] }, { returnTo: 'claimant-cya' })).toBe(
      '/case/1/make-a-claim/claimant-cya'
    );
  });
});
