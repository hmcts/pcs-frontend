import type { Request } from 'express';
import { cloneDeep } from 'lodash';

import { HTTPError, UploadNotAskedError } from '../../HttpError';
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

/** A stand-in document, used only to ask whether the claim would keep documents where an upload page puts them. */
const PROBE_DOCUMENTS: ClaimDocuments = [
  { value: { document_url: 'probe', document_binary_url: 'probe', document_filename: 'probe' } },
];

/**
 * Whether an upload page still applies to the claim: whether a document put where the page keeps them would survive
 * the clean-up every save goes through. It does not once an earlier answer makes the page unreachable, for example
 * "No" to "Can you upload a copy of the notice?", which the save would then drop.
 */
export function uploadPageApplies(
  claim: CitizenPossessionClaim,
  get: (claim: CitizenPossessionClaim) => ClaimDocuments | undefined,
  set: (claim: CitizenPossessionClaim, documents: ClaimDocuments) => void
): boolean {
  const probe = cloneDeep(claim);
  set(probe, PROBE_DOCUMENTS);
  return (get(normaliseClaim(probe))?.length ?? 0) > 0;
}

/** Whether saving these documents would add one the claim doesn't already hold, as an upload does and a delete doesn't. */
function addsDocument(documents: UploadedDocuments, saved: ClaimDocuments | undefined): boolean {
  const savedUrls = new Set((saved ?? []).map(item => item.value.document_url));
  return documents.some(item => !savedUrls.has(item.value.document.document_url));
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
      if (addsDocument(documents, get(saved)) && !uploadPageApplies(saved, get, set)) {
        // Saving would report the upload as done and then drop it: the page no longer applies to the claim.
        // A delete adds nothing, so it always goes through, even when other files remain.
        throw new UploadNotAskedError();
      }
      const claim = cloneDeep(saved);
      set(claim, toClaimDocuments(documents));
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
