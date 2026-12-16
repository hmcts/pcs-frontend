import { HAVE_YOU_APPLIED_URL, MAKE_A_CLAIM_START_ROUTE } from '../flow.config';
import { INFO_TEMPLATE, createStartStep } from '../startStep';

import { getStepTranslations } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Where a claimant who needs help paying the fee but has not applied for it is told to apply first. There is no claim
 * yet to return to, so the button goes back to the start of the questions, whose answers the session keeps.
 */
export const step: StepDefinition = createStartStep({
  stepName: 'you-need-to-apply-for-help-with-your-claim-fee',
  stepDir: __dirname,
  fields: [],
  customTemplate: INFO_TEMPLATE,
  extendGetContent: req => {
    const { paragraphs } = getStepTranslations(req) as { paragraphs?: string[] };
    return {
      paragraphs: paragraphs?.map(paragraph => paragraph.replace('{{answerUrl}}', HAVE_YOU_APPLIED_URL)),
      exitUrl: MAKE_A_CLAIM_START_ROUTE,
    };
  },
});
