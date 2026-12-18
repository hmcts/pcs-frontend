import { yesNoQuestion } from '../fieldBuilders';
import { createMakeAClaimStep } from '../formStep';
import { warnBeforeClearingStatement } from '../rentStatementWarning';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'rent-arrears-claim',
  stepDir: __dirname,
  redirectWhen: warnBeforeClearingStatement('rent-arrears-claim'),
  fields: [yesNoQuestion('hasRentArrearsGrounds')],
});
