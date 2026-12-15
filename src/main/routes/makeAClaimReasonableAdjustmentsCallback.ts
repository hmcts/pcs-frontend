import type { Application, Request, Response } from 'express';
import { cloneDeep } from 'lodash';

import { oidcMiddleware } from '../middleware/oidc';
import { MAKE_A_CLAIM_EVENT_ID, saveClaimDraftForCase } from '../steps/make-a-claim/claimDraft';
import { REASONABLE_ADJUSTMENTS_CALLBACK_PATH, pageAfterSupport } from '../steps/make-a-claim/handOffs';
import { isDraftChanged } from '../steps/make-a-claim/submitErrors';

import { http } from '@modules/http';
import { Logger } from '@modules/logger';
import { ccdCaseService } from '@services/ccdCaseService';
import type { CcdFlags } from '@services/cuiRa/cuiRa.interface';
import { cuiRaService } from '@services/cuiRa/cuiRaService';
import { toCcdFlags } from '@services/cuiRa/flagMapping';
import { sanitiseCaseReference } from '@utils/caseReference';
import { isCuiYourSupportEnabled } from '@utils/isCuiYourSupportEnabled';
import { safeRedirect303 } from '@utils/safeRedirect';

const logger = Logger.getLogger('makeAClaimReasonableAdjustmentsCallback');

/**
 * The return leg from Your Support (cui-ra) for a claimant making a claim. A submit saves the flags it returns to
 * the claim draft, where pcs-api takes them onto the claimant at submit; a save refused because the draft changed
 * is retried once on the draft as it now is. A cancel saves nothing and carries the claimant on to the next page,
 * as Your Support is optional. A failure to fetch or save what was answered goes to the Your Support error page,
 * as for a defendant, so the support the claimant asked for is not silently lost. Any other failure (no access to the
 * case, say) falls back to the task list.
 */
export default function makeAClaimReasonableAdjustmentsCallbackRoutes(app: Application): void {
  app.get(
    `/case/:caseReference/${REASONABLE_ADJUSTMENTS_CALLBACK_PATH}/:id`,
    oidcMiddleware,
    async (req: Request, res: Response) => {
      const caseReference = sanitiseCaseReference(String(req.params.caseReference ?? ''));
      if (!caseReference) {
        return safeRedirect303(res, '/', '/');
      }
      const payloadId = String(req.params.id ?? '');
      const fallback = `/case/${caseReference}/make-a-claim/task-list`;
      const errorUrl = `/case/${caseReference}/make-a-claim/your-support-error`;
      const accessToken = req.session.user?.accessToken ?? '';

      try {
        // Reading the draft through the claim's event also confirms the claimant may open this case
        let existing = await ccdCaseService.getCaseByIdForEvent(accessToken, caseReference, MAKE_A_CLAIM_EVENT_ID);
        let claim = cloneDeep(existing.data?.citizenPossessionClaim ?? {});

        if (await isCuiYourSupportEnabled(req)) {
          let flags: CcdFlags | undefined;
          try {
            flags = await returnedFlags(caseReference, payloadId);
          } catch (error) {
            logger.error(`Failed to fetch the Your Support answers for case ${caseReference}`, error);
            return safeRedirect303(res, errorUrl, fallback, ['/case']);
          }
          if (flags) {
            try {
              await saveFlags(accessToken, caseReference, claim, flags);
            } catch (error) {
              if (!isDraftChanged(error)) {
                logger.error(`Failed to save the Your Support answers for case ${caseReference}`, error);
                return safeRedirect303(res, errorUrl, fallback, ['/case']);
              }
              // Another tab saved first: take the answers on the draft as it now is, and save the same flags once more
              try {
                existing = await ccdCaseService.getCaseByIdForEvent(accessToken, caseReference, MAKE_A_CLAIM_EVENT_ID);
                claim = cloneDeep(existing.data?.citizenPossessionClaim ?? {});
                await saveFlags(accessToken, caseReference, claim, flags);
              } catch (retryError) {
                logger.error(`Failed to save the Your Support answers for case ${caseReference} again`, retryError);
                return safeRedirect303(res, errorUrl, fallback, ['/case']);
              }
            }
          }
        }
        return safeRedirect303(res, await pageAfterSupport(req, claim, caseReference), fallback, ['/case']);
      } catch (error) {
        logger.error(`Failed to handle the Your Support return for case ${caseReference}`, error);
        return safeRedirect303(res, fallback, '/', ['/case']);
      }
    }
  );
}

/** The flags Your Support returned for this case, or undefined when there is nothing to save. Fetched once. */
async function returnedFlags(caseReference: string, payloadId: string): Promise<CcdFlags | undefined> {
  const serviceToken = await http.getValidS2SToken();
  const payload = await cuiRaService.getPayload(payloadId, serviceToken);
  // The id comes from the URL, so the payload must be the one started for this case
  if (payload.correlationId !== caseReference) {
    logger.error(`Your Support payload ${payloadId} is for case '${payload.correlationId}', not ${caseReference}`);
    return undefined;
  }
  if (payload.action !== 'submit') {
    return undefined;
  }
  // cui-ra returns the full flag set in replacementFlags when flags were added, and in flagsAsSupplied (with the
  // cancelled ones marked) when flags were removed; a removal also sends an empty replacementFlags
  const flags = payload.replacementFlags?.details?.length ? payload.replacementFlags : payload.flagsAsSupplied;
  return flags?.details?.length ? toCcdFlags(flags) : undefined;
}

async function saveFlags(
  accessToken: string,
  caseReference: string,
  claim: Parameters<typeof saveClaimDraftForCase>[2],
  flags: CcdFlags
): Promise<void> {
  claim.otherInformation = { ...claim.otherInformation, supportFlags: flags };
  await saveClaimDraftForCase(accessToken, caseReference, claim);
}
