import { additionalClaimantUrl } from '../additionalClaimantStep';
import { readClaim } from '../claimDraft';
import { nextAdditionalClaimantIndex } from '../claimMapping';
import { yesNoQuestion } from '../fieldBuilders';
import { createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'multiple-claimants',
  stepDir: __dirname,
  fields: [yesNoQuestion('multipleClaimants')],
  // Asked again once a claimant has been added, the question follows the last claimant's pages.
  extendGetContent: req => {
    const added = readClaim(req).additionalClaimants?.length ?? 0;
    return added > 0 ? { backUrl: additionalClaimantUrl(req, 'additional-claimant-text-message', added - 1) } : {};
  },
  resolveRedirectAfterPost: async req =>
    req.body?.multipleClaimants === 'yes'
      ? additionalClaimantUrl(req, 'additional-claimant-type', nextAdditionalClaimantIndex(readClaim(req)))
      : undefined,
});
