import { createFormStep } from '../../../modules/steps';
import { alreadyAppliedForHwfField } from '../../utils/helpWithFeesFields';
import { flowConfig } from '../flow.config';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createFormStep({
  stepName: 'have-you-already-applied-for-help-with-fees',
  journeyFolder: 'makeAnApplication',
  stepDir: __dirname,
  flowConfig,
  customTemplate: `${__dirname}/haveYouAlreadyAppliedForHelp.njk`,
  fields: [alreadyAppliedForHwfField()],
  translationKeys: {
    pageTitle: 'pageTitle',
    heading: 'heading',
  },
});
