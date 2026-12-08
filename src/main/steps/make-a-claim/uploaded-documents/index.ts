import { createMakeAClaimStep } from '../formStep';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { UPLOADED_DOCUMENT_CHECKLIST } from '@services/citizenPossessionClaim.interface';

/**
 * Wales only: which documents the claimant has uploaded. CONTENT TBC: the design's list has no HMO licence or Rent
 * Smart Wales entry, and its deposit entry mentions community landlords, who cannot use this service.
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
