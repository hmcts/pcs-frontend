import type { Request } from 'express';

import { flowConfig, taskListPath } from '../flow.config';
import { caseReferenceOf, createMakeAClaimStep } from '../formStep';
import { returnToOf, withReturnTo } from '../returnTo';
import { makeAClaimSections } from '../sections.config';
import { WALES_BLOCKS, type WalesBlock } from '../walesBlocks';

import { getStepTranslations } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

const INFO_TEMPLATE = 'make-a-claim/templates/info.njk';

function blockOf(req: Request): WalesBlock {
  const reason = req.query?.reason;
  return WALES_BLOCKS.find(block => block === reason) ?? WALES_BLOCKS[0];
}

/**
 * A page the claimant may have come from, named in the query; anything else goes back to the task list. A claimant who
 * came through a Change link on a summary page goes back to the answer with that summary still to return to.
 */
function backUrlOf(req: Request): string {
  const from = req.query?.from;
  const caseReference = caseReferenceOf(req);
  if (typeof from !== 'string' || !makeAClaimSections.some(section => section.steps.includes(from))) {
    return taskListPath(caseReference);
  }
  const answerUrl = getStepUrl(from, flowConfig, caseReference);
  const returnTo = returnToOf(req);
  return returnTo ? withReturnTo(answerUrl, returnTo) : answerUrl;
}

/**
 * Where a claim for a property in Wales stops: the written terms not served, no Rent Smart Wales licence or licensed
 * agent, or a mandatory document missing on a section 173/178 claim. The claimant can go back and change their answer, or
 * return to the task list; the claim cannot be submitted until the answer changes.
 * CONTENT TBC: the design gives no wording for this page yet. The designer confirmed on 8 Dec 2026 that the claimant can
 * go back and change the answer.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'cannot-continue',
  stepDir: __dirname,
  fields: [],
  customTemplate: INFO_TEMPLATE,
  ownBackUrl: true,
  extendGetContent: req => {
    const content = getStepTranslations(req) as Record<string, Record<string, unknown>>;
    return {
      paragraphs: content.reasons?.[blockOf(req)],
      backUrl: backUrlOf(req),
      exitUrl: taskListPath(caseReferenceOf(req)),
    };
  },
});
