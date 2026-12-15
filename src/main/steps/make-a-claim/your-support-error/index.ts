import { flowConfig } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep } from '../formStep';

import { getStepTranslations } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

/**
 * Where the claimant lands when what they answered in Your Support could not be fetched or saved, as the defendant's
 * Your Support error page does. "Try again" starts Your Support again from "Tell us if you need support".
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'your-support-error',
  stepDir: __dirname,
  fields: [],
  customTemplate: 'make-a-claim/templates/info.njk',
  ownBackUrl: true,
  extendGetContent: req => {
    const content = getStepTranslations(req) as Record<string, unknown>;
    const yourSupport = getStepUrl('your-support', flowConfig, caseReferenceOf(req));
    return {
      paragraphs: content.paragraphs,
      exitUrl: yourSupport,
      exitText: content.tryAgainButton,
      backUrl: yourSupport,
    };
  },
});
