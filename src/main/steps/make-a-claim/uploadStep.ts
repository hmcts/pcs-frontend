import type { Request } from 'express';

import { MAKE_A_CLAIM_UPLOAD, claimDocumentStorage, documentsField, uploadPageApplies } from './claimDocuments';
import { readClaim } from './claimDraft';
import { flowConfig, taskListPath } from './flow.config';
import { caseReferenceOf, createMakeAClaimStep } from './formStep';
import { returnToOf, withReturnTo } from './returnTo';

import { toDisplayDocuments } from '@modules/documents/storage';
import { getPreviousStep, getStepUrl, isStepVisible } from '@modules/steps/flow';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import type { CitizenPossessionClaim, ClaimDocuments } from '@services/citizenPossessionClaim.interface';

const UPLOAD_TEMPLATE = 'make-a-claim/templates/upload.njk';

/**
 * Where an upload page the claim no longer asks for sends the claimant: back to the question before it, such as
 * "Can you upload a copy?" answered No, when the page was opened by its address or from an older tab.
 */
async function questionUrlWhenNotAsked(
  req: Request,
  stepName: string,
  get: (claim: CitizenPossessionClaim) => ClaimDocuments | undefined,
  set: (claim: CitizenPossessionClaim, documents: ClaimDocuments) => void
): Promise<string | undefined> {
  if (isStepVisible(flowConfig, stepName, req) && uploadPageApplies(readClaim(req), get, set)) {
    return undefined;
  }
  const caseReference = caseReferenceOf(req);
  const previous = await getPreviousStep(req, stepName, flowConfig);
  if (!previous) {
    return taskListPath(caseReference);
  }
  const questionUrl = getStepUrl(previous, flowConfig, caseReference);
  const returnTo = returnToOf(req);
  return returnTo ? withReturnTo(questionUrl, returnTo) : questionUrl;
}

/**
 * An upload page whose documents live where `get` and `set` say in the claim. Every one takes only
 * MAKE_A_CLAIM_UPLOAD's types and size; the upload route reads that from this step, not from the request.
 */
export function createUploadStep(
  stepName: string,
  stepDir: string,
  get: (claim: CitizenPossessionClaim) => ClaimDocuments | undefined,
  set: (claim: CitizenPossessionClaim, documents: ClaimDocuments) => void,
  required: boolean,
  resolveRedirectAfterPost?: (req: Request) => Promise<string | undefined>,
  extendGetContent?: (req: Request) => Record<string, unknown>
): StepDefinition {
  const documentStorage = claimDocumentStorage(stepName, get, set);
  return createMakeAClaimStep({
    stepName,
    stepDir,
    customTemplate: UPLOAD_TEMPLATE,
    documentStorage,
    fields: [documentsField(required)],
    uploadValidation: { restriction: MAKE_A_CLAIM_UPLOAD },
    redirectWhen: req => questionUrlWhenNotAsked(req, stepName, get, set),
    getInitialFormData: async req => ({ documents: toDisplayDocuments(await documentStorage.read(req)) }),
    ...(resolveRedirectAfterPost ? { resolveRedirectAfterPost } : {}),
    ...(extendGetContent ? { extendGetContent } : {}),
  });
}
