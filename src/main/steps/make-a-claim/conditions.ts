import type { Request } from 'express';

import { readClaim } from './claimDraft';

export const isIndividual = (req: Request): boolean =>
  readClaim(req).claimant?.individualOrOrganisation === 'INDIVIDUAL';

export const isOrganisation = (req: Request): boolean =>
  readClaim(req).claimant?.individualOrOrganisation === 'ORGANISATION';
