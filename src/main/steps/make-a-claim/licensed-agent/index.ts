import { textField, yesNoQuestion } from '../fieldBuilders';
import { FIELD_LIMITS } from '../fieldLimits';
import { createMakeAClaimStep } from '../formStep';
import { prefixValidator } from '../formValues';
import { redirectWhenBlocked } from '../walesBlocks';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Asked when the claimant is not licensed by Rent Smart Wales. The design asks it inside that page; it is a page of
 * its own here because the form builder cannot check a question revealed inside another revealed question.
 * Neither licensed nor using a licensed agent stops the claim.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'licensed-agent',
  stepDir: __dirname,
  fields: [
    yesNoQuestion('licensedAgentAppointed', {
      subFields: {
        yes: {
          licensedAgentName: textField('licensedAgentName', {
            maxLength: FIELD_LIMITS.licensedAgentName,
            errorMessage: 'errors.licensedAgentName',
          }),
          licensedAgentRegistrationNumber: textField('licensedAgentRegistrationNumber', {
            maxLength: FIELD_LIMITS.rentSmartWalesNumber,
            errorMessage: 'errors.licensedAgentRegistrationNumber',
            validator: prefixValidator('LR', 'errors.licensedAgentRegistrationNumberFormat'),
          }),
        },
      },
    }),
  ],
  resolveRedirectAfterPost: redirectWhenBlocked('licensed-agent', 'NOT_LICENSED_BY_RENT_SMART_WALES'),
});
