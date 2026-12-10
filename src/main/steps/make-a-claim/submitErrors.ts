import type { Request } from 'express';

import { CallbackRejectedError } from '../../HttpError';

import { flowConfig } from './flow.config';
import { SECTION_CYAS } from './sections.config';

import { getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';

export const DRAFT_CHANGED = 'DRAFT_CHANGED';

/**
 * Whether pcs-api refused a draft save or submit with DRAFT_CHANGED, meaning the draft version sent is no longer
 * the stored one. A repeat of a save that already went through never gets here: saveClaimDraft takes that as done.
 */
export function isDraftChanged(error: unknown): boolean {
  return error instanceof CallbackRejectedError && error.reasons.includes(DRAFT_CHANGED);
}

/** Pages that remove an item from a summary, which are in no section themselves: they belong to that summary's. */
const REMOVE_PAGE_SUMMARIES: Record<string, string> = {
  'remove-claimant': SECTION_CYAS.aboutYou,
  'remove-defendant': SECTION_CYAS.defendants,
};

/**
 * Where a save refused because another tab changed the claim goes: the check your answers page of the section the
 * refused page is in, reloaded with the claim as it is now and explaining it was changed elsewhere. A page in no
 * section with one of its own, such as those before submitting, goes to the final check your answers page.
 */
export function draftChangedUrl(caseId: string, stepName?: string): string {
  const section = stepName ? flowConfig.sections?.find(candidate => candidate.steps.includes(stepName)) : undefined;
  const sectionCya =
    (stepName ? REMOVE_PAGE_SUMMARIES[stepName] : undefined) ??
    (section ? SECTION_CYAS[section.id as keyof typeof SECTION_CYAS] : undefined);
  return `${getStepUrl(sectionCya ?? 'check-your-answers', flowConfig, caseId)}?submitError=${DRAFT_CHANGED}`;
}

/** The error summary a section's check your answers page shows when a save from it, or from its pages, was refused. */
export function sectionDraftChangedItems(req: Request): { text: string }[] {
  const raw = req.query?.submitError;
  const codes = (Array.isArray(raw) ? raw.join(',') : typeof raw === 'string' ? raw : '').split(',');
  if (!codes.includes(DRAFT_CHANGED)) {
    return [];
  }
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  return [{ text: t('makeAClaim:submitErrors.sectionDraftChanged') }];
}
