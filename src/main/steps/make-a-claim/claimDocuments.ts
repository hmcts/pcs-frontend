import type { Request } from 'express';
import { cloneDeep } from 'lodash';

import { HTTPError } from '../../HttpError';
import { getUserToken } from '../utils/userRole';

import { MAKE_A_CLAIM_EVENT_ID, normaliseClaim, readClaim, saveClaimDraftForCase } from './claimDraft';
import { confirmationsAfterSave } from './sectionConfirmation';

import type { DocumentStorage } from '@modules/documents/storage';
import type { FormFieldConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';
import type { CcdCollectionItem, CcdUploadedDocument } from '@services/ccdCase.interface';
import { ccdCaseService } from '@services/ccdCaseService';
import type { CitizenPossessionClaim, ClaimDocuments } from '@services/citizenPossessionClaim.interface';
import { toCaseReference16 } from '@utils/caseReference';
import { EXTENSION_MIME_TYPES, type UploadRestriction, bytesToMb } from '@utils/documentUploadValidation';

/**
 * The HTTP status of an upload refused because the claim no longer asks for it, such as one from an older tab after
 * "Can you upload a copy?" was answered No. The upload route reports it instead of confirming a file it can't keep.
 */
export const UPLOAD_NOT_ASKED_STATUS = 409;

async function freshClaim(req: Request): Promise<{ caseId: string; claim: CitizenPossessionClaim }> {
  const caseId = toCaseReference16(req.params.caseReference);
  if (!caseId) {
    throw new HTTPError('Invalid case reference format', 404);
  }
  const fresh = await ccdCaseService.getCaseByIdForEvent(getUserToken(req), caseId, MAKE_A_CLAIM_EVENT_ID);
  return { caseId, claim: fresh.data?.citizenPossessionClaim ?? {} };
}

type UploadedDocuments = CcdCollectionItem<CcdUploadedDocument>[];

/** The claim's documents as the upload path handles them. */
function toUploadedDocuments(documents: ClaimDocuments | undefined): UploadedDocuments {
  return (documents ?? []).map(item => ({ ...(item.id ? { id: item.id } : {}), value: { document: item.value } }));
}

/** Uploaded documents as the claim keeps them: CCD `Document` items. */
function toClaimDocuments(documents: UploadedDocuments): ClaimDocuments {
  return documents.map(item => ({ id: item.id ?? null, value: item.value.document })) as ClaimDocuments;
}

/**
 * Where an upload page keeps its documents in the claim. Uploads and deletes arrive outside the journey's
 * event start, so each save reads the claim afresh and saves it whole: saving only the documents would wipe
 * every other answer. A change to the documents withdraws the confirmation of the summary showing them.
 */
export function claimDocumentStorage(
  stepName: string,
  get: (claim: CitizenPossessionClaim) => ClaimDocuments | undefined,
  set: (claim: CitizenPossessionClaim, documents: ClaimDocuments) => void
): DocumentStorage {
  return {
    async read(req: Request): Promise<UploadedDocuments> {
      const claim = req.res?.locals.validatedCase ? readClaim(req) : (await freshClaim(req)).claim;
      return toUploadedDocuments(get(claim));
    },

    async readFresh(req: Request): Promise<UploadedDocuments> {
      return toUploadedDocuments(get((await freshClaim(req)).claim));
    },

    async save(req: Request, documents: UploadedDocuments): Promise<void> {
      const { caseId, claim: saved } = await freshClaim(req);
      const claim = cloneDeep(saved);
      set(claim, toClaimDocuments(documents));
      const added = documents.length > (get(saved)?.length ?? 0);
      if (added && (get(normaliseClaim(cloneDeep(claim)))?.length ?? 0) < documents.length) {
        throw new HTTPError('Upload not asked for by the claim', UPLOAD_NOT_ASKED_STATUS);
      }
      claim.confirmedSections = confirmationsAfterSave(saved, claim, stepName);
      await saveClaimDraftForCase(getUserToken(req), caseId, claim);
    },
  };
}

/**
 * Extensions on the document store's list that make a claim refuses:
 * - the binary Office formats (.doc, .xls, .ppt, their templates and the .xla and .ppa add-ins), which can carry
 *   macros, unlike their OOXML counterparts
 * - .xlsb, which dm-store refuses anyway: its MIME whitelist (DM_MULTIPART_WHITELIST) has no entry for its type
 */
const REFUSED_EXTENSIONS = new Set(['.doc', '.dot', '.xls', '.xlt', '.xla', '.xlsb', '.ppt', '.pot', '.pps', '.ppa']);

/**
 * What every make-a-claim upload takes: the document store's allowlist, derived from the shared extension-to-MIME
 * map so the two cannot drift, less the refused extensions, at 20MB a file.
 */
export const MAKE_A_CLAIM_UPLOAD: UploadRestriction = {
  types: Object.entries(EXTENSION_MIME_TYPES)
    .filter(([extension]) => !REFUSED_EXTENSIONS.has(extension))
    .map(([extension, mimeType]) => ({ extension, mimeType })),
  maxBytes: 20 * 1024 * 1024,
  wrongTypeKey: 'errors.documentUpload.restrictedFileType',
  tooLargeKey: 'errors.documentUpload.restrictedFileTooLarge',
};

export function documentsField(required: boolean): FormFieldConfig {
  return {
    name: 'documents',
    type: 'file',
    required,
    accept: MAKE_A_CLAIM_UPLOAD.types.map(type => type.extension).join(','),
    maxFileSize: bytesToMb(MAKE_A_CLAIM_UPLOAD.maxBytes),
    labelClasses: 'govuk-label--m',
    translationKey: { label: 'uploadLabel', hint: 'uploadHint' },
  };
}
