import type { Request } from 'express';

import { createRespondToClaimFormStep } from '../formStep';
import { getYourSupportTriageUrl } from '../yourSupportSection';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

const DUPLICATE_FLAG_ERROR = 'More than one of the same flag cannot be added';

export const step: StepDefinition = createRespondToClaimFormStep({
  stepName: 'reasonable-adjustments-error',
  stepDir: __dirname,
  fields: [],
  customTemplate: `${__dirname}/reasonableAdjustmentsError.njk`,
  translationKeys: {
    pageTitle: 'pageTitle',
    heading: 'heading',
    paragraph: 'paragraph',
    tryAgainButton: 'tryAgainButton',
  },
  // Context-aware error page shown when launching Your Support fails. "Try again" re-enters the triage
  // with the origin the citizen came from, so a retry still returns them to the right place.
  extendGetContent: (req: Request) => {
    const content: Record<string, unknown> = { triageUrl: getYourSupportTriageUrl(req) };
    if (req.query.duplicateFlag === '1') {
      content.pageTitle = DUPLICATE_FLAG_ERROR;
      content.heading = DUPLICATE_FLAG_ERROR;
      content.paragraph = '';
    }
    return content;
  },
});
