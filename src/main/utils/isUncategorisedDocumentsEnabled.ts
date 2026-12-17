import type { Request } from 'express';

import { ENABLE_UNCATEGORISED_DOCUMENTS } from './featureFlags';
import { getLaunchDarklyFlag } from './getLaunchDarklyFlag';

/**
 * Gates the Uncategorised documents folder on the view-documents page behind
 * `uncategorised-documents-enabled`, defaulting to `false` so it fails closed if
 * LaunchDarkly is unavailable.
 */
export async function isUncategorisedDocumentsEnabled(req: Request): Promise<boolean> {
  return getLaunchDarklyFlag(req, ENABLE_UNCATEGORISED_DOCUMENTS, false);
}
