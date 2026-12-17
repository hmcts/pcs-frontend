import type { Request } from 'express';

import { isWalesProperty } from './isWalesProperty';

export function shouldShowExemptLandlordStep(req: Request): boolean {
  return isWalesProperty(req);
}
