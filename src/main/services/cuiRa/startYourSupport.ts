import config from 'config';
import type { Request } from 'express';

import { HTTPError } from '../../HttpError';

import type { CuiRaFlagDetailInCollection, CuiRaFlags, CuiRaInvocationRequest } from './cuiRa.interface';
import { cuiRaService } from './cuiRaService';
import { toCuiRaFlags } from './flagMapping';

import { http } from '@modules/http';
import { Logger } from '@modules/logger';
import { getValidatedLanguage } from '@modules/steps';
import { isDefendantResponseSubmitted } from '@services/ccdCaseData.model';
import type { CcdCaseModel } from '@services/ccdCaseData.model';
import { ccdCaseService } from '@services/ccdCaseService';

const logger = Logger.getLogger('startYourSupport');

// cui-ra requires a non-empty roleOnCase.
const DEFENDANT_ROLE_ON_CASE = 'Defendant';

function resolveDefendantPartyName(validatedCase: CcdCaseModel): string {
  return (
    validatedCase.defendantContactDetailsPartyName ||
    validatedCase.claimantEnteredDefendantDetailsName ||
    validatedCase.defendantName ||
    ''
  );
}

// Builds the cui-ra invocation payload from the current request/case and invokes the
// microsite, returning the URL the browser should be redirected to (the YS questions).
export async function startYourSupport(req: Request): Promise<string> {
  const accessToken = req.session.user?.accessToken;
  if (!accessToken) {
    throw new HTTPError('Authentication required to start Your Support', 401);
  }

  const validatedCase = req.res?.locals.validatedCase;
  if (!validatedCase) {
    throw new HTTPError('Case not available to start Your Support', 400);
  }

  // Source the S2S token because cui-ya want's it set in a custom service-token header
  let serviceToken: string;
  try {
    serviceToken = await http.getValidS2SToken();
  } catch (error) {
    logger.error('No S2S service token available to start Your Support', error);
    throw new HTTPError('Service token unavailable', 500);
  }

  const caseReference = validatedCase.id;

  const existingFlags = await resolveExistingFlags(accessToken, validatedCase);
  if (!existingFlags.partyName) {
    logger.warn(`Starting Your Support for case ${caseReference} with an empty defendant party name`);
  }

  // Derive the callback/logout URLs from the request host (like startPcq's returnUrl), NOT a static
  // config value.
  const baseUrl = `${req.protocol}://${req.get('host')}`;

  const body: CuiRaInvocationRequest = {
    callbackUrl: `${baseUrl}/case/${caseReference}/respond-to-claim/reasonable-adjustments/callback/:id`,
    logoutUrl: `${baseUrl}/logout`,
    language: getValidatedLanguage(req),
    existingFlags,
    hmctsServiceId: config.get<string>('cuiRa.hmctsServiceId'),
    masterFlagCode: config.get<string>('cuiRa.masterFlagCode'),
    correlationId: caseReference,
  };

  return cuiRaService.invokePayload({ accessToken, serviceToken, body });
}

// Adjustments already captured for this defendant, used to pre-populate the microsite.
async function resolveExistingFlags(accessToken: string, validatedCase: CcdCaseModel): Promise<CuiRaFlags> {
  const partyName = resolveDefendantPartyName(validatedCase);
  const { supportFlags } = await ccdCaseService.getDefendantSupport(accessToken, validatedCase.id);
  const partyDetails = supportFlags ? toCuiRaFlags(supportFlags).details : [];

  if (isDefendantResponseSubmitted(validatedCase.data)) {
    return {
      partyName: supportFlags?.partyName || partyName,
      roleOnCase: DEFENDANT_ROLE_ON_CASE,
      details: partyDetails,
    };
  }

  const storedFlags = validatedCase.data?.possessionClaimResponse?.defendantFlags;
  const draftDetails = storedFlags ? toCuiRaFlags(storedFlags).details : [];
  return {
    partyName,
    roleOnCase: DEFENDANT_ROLE_ON_CASE,
    details: mergeWithDraft(partyDetails, draftDetails),
  };
}

function mergeWithDraft(
  partyDetails: CuiRaFlagDetailInCollection[],
  draftDetails: CuiRaFlagDetailInCollection[]
): CuiRaFlagDetailInCollection[] {
  const draftIds = new Set(draftDetails.map(detail => detail.id).filter((id): id is string => Boolean(id)));
  return [...partyDetails.filter(detail => !detail.id || !draftIds.has(detail.id)), ...draftDetails];
}
