import type { Application, Request, Response } from 'express';

import { UPLOAD_ADDITIONAL_DOCUMENTS_JOURNEY_BASE } from '../constants/caseRoutes';
import { CLAIMANT_DASHBOARD_ROUTE, makeAClaimPath } from '../constants/makeAClaimRoutes';
import { oidcMiddleware } from '../middleware/oidc';
import { toCaseReference16 } from '../utils/caseReference';

import { getDashboardUrl } from './dashboard';

import { clearFormData } from '@modules/steps';
import { isClaimantOfCase } from '@utils/claimantClaims';

export const CANCEL_UPLOAD_ADDITIONAL_DOCUMENTS_ROUTE = `${UPLOAD_ADDITIONAL_DOCUMENTS_JOURNEY_BASE}/cancel`;

export async function cancelUploadJourney(req: Request, res: Response): Promise<void> {
  const caseRef = toCaseReference16(req.params.caseReference);
  if (caseRef && req.session.uploadedDocs?.[caseRef]) {
    delete req.session.uploadedDocs[caseRef];
  }
  if (caseRef) {
    clearFormData(req, { journey: 'uploadAdditionalDocuments', caseReference: caseRef });
  }
  const caseReferenceParam = Array.isArray(req.params.caseReference)
    ? req.params.caseReference[0]
    : req.params.caseReference;
  if (caseRef && (await isClaimantOfCase(req, caseRef))) {
    return res.redirect(302, makeAClaimPath(CLAIMANT_DASHBOARD_ROUTE, caseRef));
  }
  res.redirect(302, getDashboardUrl(caseReferenceParam) ?? '/dashboard');
}

export default function (app: Application): void {
  app.get(CANCEL_UPLOAD_ADDITIONAL_DOCUMENTS_ROUTE, oidcMiddleware, cancelUploadJourney);
}
