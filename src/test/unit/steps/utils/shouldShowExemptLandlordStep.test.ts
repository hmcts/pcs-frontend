import type { Request } from 'express';

import { shouldShowExemptLandlordStep } from '../../../../main/steps/utils/shouldShowExemptLandlordStep';

const makeReq = (legislativeCountry: string): Request =>
  ({
    res: {
      locals: {
        validatedCase: { data: { legislativeCountry } },
      },
    },
  }) as unknown as Request;

describe('shouldShowExemptLandlordStep', () => {
  it('returns true for Wales', () => {
    expect(shouldShowExemptLandlordStep(makeReq('Wales'))).toBe(true);
  });

  it('returns false for England', () => {
    expect(shouldShowExemptLandlordStep(makeReq('England'))).toBe(false);
  });
});
