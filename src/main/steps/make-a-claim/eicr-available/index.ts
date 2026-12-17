import { yesNoWithReason } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { createMakeAClaimStep } from '../formStep';
import { redirectWhenBlocked } from '../walesBlocks';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'eicr-available',
  stepDir: __dirname,
  fields: [
    yesNoWithReason(
      'hasElectricalInstallationConditionReport',
      'noElectricalInstallationConditionReason',
      FIELD_LIMITS.noCertificateOrReportReason
    ),
  ],
  resolveRedirectAfterPost: redirectWhenBlocked('eicr-available', 'MANDATORY_DOCUMENT_MISSING'),
});
