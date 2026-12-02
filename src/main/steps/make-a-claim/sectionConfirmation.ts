import type { Request } from 'express';

import { readClaim } from './claimDraft';
import { SECTION_CYAS, SECTION_SUMMARY_STEPS, type SectionCya } from './sections.config';

import type { SectionConfig } from '@modules/steps/stepFlow.interface';
import type { CitizenPossessionClaim } from '@services/citizenPossessionClaim.interface';
import type { SectionConfirmation } from '@services/sectionStatus';

export function isSectionCya(stepName: string): stepName is SectionCya {
  return (SECTION_SUMMARY_STEPS as readonly string[]).includes(stepName);
}

function sectionCya(section: SectionConfig): SectionCya | undefined {
  return (SECTION_CYAS as Partial<Record<string, SectionCya>>)[section.id];
}

export function confirmedCyas(claim: CitizenPossessionClaim): string[] {
  return claim.confirmedSections ?? [];
}

/** A section's check your answers page, if the claimant has not continued from it. */
export function unconfirmedCya(section: SectionConfig, req: Request): SectionCya | undefined {
  const cya = sectionCya(section);
  return cya && !confirmedCyas(readClaim(req)).includes(cya) ? cya : undefined;
}

/** A make a claim section is done once every question is answered and every one of its summaries confirmed. */
export const makeAClaimSectionConfirmation: SectionConfirmation = {
  hasCya: section => sectionCya(section) !== undefined,
  isConfirmed: (section, req) => unconfirmedCya(section, req) === undefined,
  confirmationCompletes: false,
};
