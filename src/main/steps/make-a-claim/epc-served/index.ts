import { yesNoWithReason } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { createMakeAClaimStep } from '../formStep';
import { redirectWhenBlocked } from '../walesBlocks';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'epc-served',
  stepDir: __dirname,
  fields: [
    yesNoWithReason(
      'energyPerformanceServed',
      'noEnergyPerformanceServedReason',
      FIELD_LIMITS.noCertificateOrReportReason
    ),
  ],
  resolveRedirectAfterPost: redirectWhenBlocked('epc-served', 'MANDATORY_DOCUMENT_MISSING'),
});
