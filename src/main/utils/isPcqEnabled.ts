import type { Request } from 'express';

import { getUserType } from '../steps/utils';

import { ENABLE_CUI_PCQ } from './featureFlags';
import { getLaunchDarklyFlag } from './getLaunchDarklyFlag';

/**
 * Gates the PCQ (Equality and Diversity questionnaire) hand-off.
 *
 * Legal representatives are never sent. Citizens are sent when `cui-pcq-enabled` is on, a kill
 * switch for a hand-off that depends on an external service. It defaults to `false`, so the
 * feature fails closed if LaunchDarkly is unavailable and the citizen carries on with their response.
 */
export async function isPcqEnabled(req: Request): Promise<boolean> {
  if (getUserType(req) === 'legalrep') {
    return false;
  }

  return getLaunchDarklyFlag(req, ENABLE_CUI_PCQ, false);
}
