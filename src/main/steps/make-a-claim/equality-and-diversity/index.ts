import { HTTPError } from '../../../HttpError';
import { answeredClaim, readClaim } from '../claimDraft';
import { flowConfig } from '../flow.config';
import { caseReferenceOf, isRendering, saveFromPage } from '../formStep';
import { equalityQuestionsOpen, startClaimantPcq } from '../handOffs';
import { createInterstitialStep } from '../interstitialStep';
import { returnToOf } from '../returnTo';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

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
    const handOff = choice === 'continue' ? await startClaimantPcq(req) : null;
    if (choice === 'continue' && !handOff) {
      return;
    }
    // As respond to a claim does, the PCQ id is reserved before the hand-off, as PCQ files the answers under it. The
    // questions are recorded as answered only once PCQ sends the claimant back.
    await saveFromPage(
      req,
      answeredClaim(req, claim => {
        claim.otherInformation = {
          ...claim.otherInformation,
          ...(handOff
            ? { pcqId: handOff.pcqId, equalityQuestionsChoice: undefined }
            : { equalityQuestionsChoice: 'SKIP' }),
        };
      }),
      readClaim(req).confirmedSections ?? []
    );
    if (handOff && !req.res?.headersSent) {
      req.res?.redirect(303, handOff.url);
    }
  },
});
