import { flowConfig, taskListPath } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep } from '../formStep';
import { returnToOf, withReturnTo } from '../returnTo';

import { getStepTranslations } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

const INFO_TEMPLATE = 'make-a-claim/templates/info.njk';

/**
 * Where a claimant who needs help paying the fee but has not applied for it is told to apply first. The claim cannot be
 * submitted until they have, so the page has nothing to answer: Back returns to the answer that brought them here,
 * and the button to the task list.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'you-need-to-apply-for-help-with-your-claim-fee',
  stepDir: __dirname,
  fields: [],
  customTemplate: INFO_TEMPLATE,
  ownBackUrl: true,
  extendGetContent: req => {
    const answerUrl = getStepUrl('have-you-already-applied-for-help-with-fees', flowConfig, caseReferenceOf(req));
    const returnTo = returnToOf(req);
    const answerUrlWithReturn = returnTo ? withReturnTo(answerUrl, returnTo) : answerUrl;
    const { paragraphs } = getStepTranslations(req) as { paragraphs?: string[] };
    return {
      backUrl: answerUrlWithReturn,
      paragraphs: paragraphs?.map(paragraph => paragraph.replace('{{answerUrl}}', answerUrlWithReturn)),
      exitUrl: taskListPath(caseReferenceOf(req)),
    };
  },
});
