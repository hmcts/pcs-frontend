import type { Request } from 'express';

import type { CcdCaseAddress } from '@services/ccdCase.interface';

export function propertyAddressOf(req: Request): CcdCaseAddress | undefined {
  const data = req.res?.locals.validatedCase?.data;
  return data?.citizenPossessionClaim?.propertyAddress ?? data?.propertyAddress;
}
