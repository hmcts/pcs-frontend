import { answeredClaim, readClaim, saveClaimDraft } from '../claimDraft';
import { LANGUAGES } from '../claimMapping';
import { radioQuestion } from '../fieldBuilders';
import { flowConfig } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep, isRendering } from '../formStep';
import { PCQ_RETURN_QUERY, equalityQuestionsOpen } from '../handOffs';
import { draftChangedUrl, isDraftChanged } from '../submitErrors';

import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'language-used',
  stepDir: __dirname,
  fields: [radioQuestion('languageUsed', LANGUAGES)],
  // PCQ sends the claimant back here once they finish its questions: record them as answered, then show the page
  // without the marker, so a refresh saves nothing.
  redirectWhen: async req => {
    if (req.method !== 'GET' || !req.query?.[PCQ_RETURN_QUERY]) {
      return undefined;
    }
    const caseReference = caseReferenceOf(req);
    const otherInformation = readClaim(req).otherInformation;
    if (otherInformation?.pcqId && otherInformation.equalityQuestionsChoice !== 'CONTINUE') {
      try {
        await saveClaimDraft(
          req,
          answeredClaim(req, claim => {
            claim.otherInformation = { ...claim.otherInformation, equalityQuestionsChoice: 'CONTINUE' };
          })
        );
      } catch (error) {
        if (!isDraftChanged(error)) {
          throw error;
        }
        return draftChangedUrl(caseReference);
      }
    }
    return getStepUrl('language-used', flowConfig, caseReference);
  },
  // Back mirrors where Your Support goes next: the equality questions while they are open (PCQ up, and neither
  // answered nor declined, so a claimant who left PCQ part way can go back), else Your Support.
  // Only on a render, so a POST that redirects makes no PCQ health check.
  extendGetContent: async (req, formContent) => {
    if (!isRendering(formContent)) {
      return {};
    }
    const open = await equalityQuestionsOpen(req, readClaim(req));
    return {
      backUrl: getStepUrl(open ? 'equality-and-diversity' : 'your-support', flowConfig, caseReferenceOf(req)),
    };
  },
});
