import { createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { UPLOADED_DOCUMENT_CHECKLIST } from '@services/citizenPossessionClaim.interface';

/**
 * Wales only: which documents the claimant has uploaded. The list is the design's: the designer confirmed on 8 Dec 2026
 * that it has no HMO licence entry. The legal-rep version of the deposit entry still mentions community landlords.
 */
export const step: StepDefinition = createMakeAClaimStep({
  stepName: 'uploaded-documents',
  stepDir: __dirname,
  fields: [
    {
      name: 'uploadedDocumentChecklist',
      type: 'checkbox',
      required: false,
      isPageHeading: true,
      legendClasses: 'govuk-fieldset__legend--l',
      translationKey: { label: 'question', hint: 'hint' },
      options: UPLOADED_DOCUMENT_CHECKLIST.map(value => ({ value, translationKey: `options.${value}` })),
    },
  ],
});
