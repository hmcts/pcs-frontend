import { HTTPError } from '../../../HttpError';
import { answeredClaim, readClaim } from '../claimDraft';
import { flowConfig } from '../flow.config';
import { caseReferenceOf, isRendering, saveFromPage } from '../formStep';
import { equalityQuestionsOpen, startClaimantPcq } from '../handOffs';
import { createInterstitialStep } from '../interstitialStep';
import { returnToOf } from '../returnTo';

import { Logger } from '@modules/logger';
import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

const logger = Logger.getLogger('makeAClaimEqualityAndDiversity');

/** Whether the questions are open, asked once for a render: the guard stores it for the page content. */
const OPEN_KEY = 'equalityQuestionsOpen';

export const step: StepDefinition = createInterstitialStep('equality-and-diversity', __dirname, {
  customTemplate: 'make-a-claim/templates/handOff.njk',
  // A direct URL cannot show a Continue that does nothing: when PCQ cannot take the claimant, go on to the next page,
  // or back to the summary the request came from. Only on a GET, so a POST makes no health check.
  redirectWhen: async req => {
    if (req.method !== 'GET' || !req.res) {
      return undefined;
    }
    const open = await equalityQuestionsOpen(req, readClaim(req));
    req.res.locals[OPEN_KEY] = open;
    if (open) {
      return undefined;
    }
    return getStepUrl(returnToOf(req) ?? 'language-used', flowConfig, caseReferenceOf(req));
  },
  extendGetContent: async (req, formContent) => {
    const t = getTranslationFunction(req);
    // Only a render needs to know; anything else makes no PCQ health check.
    const open = isRendering(formContent)
      ? (req.res?.locals[OPEN_KEY] ?? (await equalityQuestionsOpen(req, readClaim(req))))
      : true;
    return { handOffAvailable: open, continueButton: t('continueButton'), skipButton: t('skipButton') };
  },
  beforeRedirect: async req => {
    const choice = req.body?.choice;
    if (choice !== 'continue' && choice !== 'skip') {
      throw new HTTPError('Invalid equality and diversity choice', 400);
    }
    // Once PCQ has been reserved its answers stay linked to the case, so a later skip must not undo CONTINUE.
    if (choice === 'skip' && readClaim(req).otherInformation?.pcqId) {
      return;
    }
    let handOff: Awaited<ReturnType<typeof startClaimantPcq>> = null;
    try {
      handOff = choice === 'continue' ? await startClaimantPcq(req) : null;
      if (choice === 'continue' && !handOff) {
        return;
      }
      await saveFromPage(
        req,
        answeredClaim(req, claim => {
          claim.otherInformation = {
            ...claim.otherInformation,
            equalityQuestionsChoice: handOff ? 'CONTINUE' : 'SKIP',
            ...(handOff ? { pcqId: handOff.pcqId } : {}),
          };
        }),
        readClaim(req).confirmedSections ?? []
      );
    } catch (error) {
      if (choice === 'skip') {
        throw error;
      }
      // The questionnaire is optional: when the hand-off cannot be built or recorded, carry on to the next page
      // without recording a choice, rather than failing the claimant.
      logger.error(`Failed to hand the claimant to PCQ for case ${caseReferenceOf(req)}`, error);
      return;
    }
    if (handOff && !req.res?.headersSent) {
      req.res?.redirect(303, handOff.url);
    }
  },
});
