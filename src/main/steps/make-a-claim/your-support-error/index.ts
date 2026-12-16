import { readClaim } from '../claimDraft';
import { flowConfig, taskListPath } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep } from '../formStep';
import { pageAfterSupport } from '../handOffs';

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
  extendGetContent: async req => {
    const content = getStepTranslations(req) as Record<string, unknown>;
    const caseReference = caseReferenceOf(req);
    // Your Support is optional, so the claimant can always carry on: if the next page cannot be worked out, it is
    // the language used page
    const carryOnUrl = await pageAfterSupport(req, readClaim(req), caseReference).catch(() =>
      getStepUrl('language-used', flowConfig, caseReference)
    );
    // A function replacer, so the URL is taken literally and not read for $-patterns
    const carryOn = String(content.carryOn ?? '').replace('{{href}}', () => carryOnUrl);
    return {
      paragraphs: [...(content.paragraphs as string[]), carryOn],
      exitUrl: getStepUrl('your-support', flowConfig, caseReference),
      exitText: content.tryAgainButton,
      backUrl: taskListPath(caseReference),
    };
  },
});
