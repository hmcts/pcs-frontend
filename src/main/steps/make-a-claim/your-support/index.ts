import { answeredClaim, readClaim } from '../claimDraft';
import { flowConfig } from '../flow.config';
import { caseReferenceOf, saveFromPage } from '../formStep';
import { pageAfterSupport, startClaimantYourSupport } from '../handOffs';
import { createInterstitialStep } from '../interstitialStep';
import {
  CONFIRM_CLEAR_FIELD,
  NO_SUPPORT_CHOICE,
  clearSupportRequests,
  hasSupportRequests,
  warnBeforeClearingSupport,
} from '../supportRequestWarning';

import { Logger } from '@modules/logger';
import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { isCuiYourSupportEnabled } from '@utils/isCuiYourSupportEnabled';

const logger = Logger.getLogger('makeAClaimYourSupport');

export const step: StepDefinition = createInterstitialStep('your-support', __dirname, {
  customTemplate: 'make-a-claim/templates/handOff.njk',
  // Saying no support is needed deletes the requests already made, so the claimant is asked to accept that first.
  redirectWhen: warnBeforeClearingSupport,
  extendGetContent: async req => {
    const t = getTranslationFunction(req);
    return {
      handOffAvailable: await isCuiYourSupportEnabled(req),
      continueButton: t('continueButton'),
      skipButton: t('skipButton'),
      cancelUrl: getStepUrl('your-support-not-changed', flowConfig, caseReferenceOf(req)),
    };
  },
  beforeRedirect: async req => {
    // The warning was accepted: the requests already made are cleared, so none is sent to the court.
    if (req.body?.choice === NO_SUPPORT_CHOICE && req.body?.[CONFIRM_CLEAR_FIELD] === 'yes') {
      if (hasSupportRequests(readClaim(req))) {
        await saveFromPage(req, answeredClaim(req, clearSupportRequests), readClaim(req).confirmedSections ?? []);
      }
      return;
    }
    if (req.body?.choice !== 'continue' || !(await isCuiYourSupportEnabled(req))) {
      return;
    }
    try {
      req.res?.redirect(303, await startClaimantYourSupport(req));
    } catch (error) {
      // Support is optional, so a failure to reach Your Support must not stop the claim
      logger.error(`Failed to launch Your Support for case ${caseReferenceOf(req)}`, error);
    }
  },
  resolveRedirectAfterPost: async req => pageAfterSupport(req, readClaim(req), caseReferenceOf(req)),
});
