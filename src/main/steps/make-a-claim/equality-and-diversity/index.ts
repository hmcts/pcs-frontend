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
    // A claimant PCQ has sent back keeps CONTINUE: a later skip must not undo it.
    if (choice === 'skip' && readClaim(req).equalityQuestionsChoice === 'CONTINUE') {
      return;
    }
    let handOff: Awaited<ReturnType<typeof startClaimantPcq>> = null;
    if (choice === 'continue') {
      try {
        handOff = await startClaimantPcq(req);
      } catch (error) {
        // The questionnaire is optional: when the hand-off cannot be built, carry on to the next page without
        // recording a choice, rather than failing the claimant.
        logger.error(`Failed to hand the claimant to PCQ for case ${caseReferenceOf(req)}`, error);
        return;
      }
      if (!handOff) {
        return;
      }
    }
    // As respond to a claim does, the PCQ id is reserved before the hand-off, as PCQ files the answers under it. The
    // questions are recorded as answered only once PCQ sends the claimant back.
    await saveFromPage(
      req,
      answeredClaim(req, claim => {
        if (handOff) {
          claim.pcqId = handOff.pcqId;
        } else {
          claim.equalityQuestionsChoice = 'SKIP';
        }
      }),
      readClaim(req).confirmedSections ?? []
    );
    if (handOff && !req.res?.headersSent) {
      req.res?.redirect(303, handOff.url);
    }
  },
});
