import type { Request } from 'express';

import { readClaim } from './claimDraft';

import type { SectionConfig } from '@modules/steps/stepFlow.interface';
import {
  type CitizenPossessionClaim,
  claimsRentArrears,
  isWalesClaimData,
} from '@services/citizenPossessionClaim.interface';

export const MAKE_A_CLAIM_SECTION_GROUPS = [
  { id: 'yourClaim', titleKey: 'taskList.groups.yourClaim' },
  { id: 'provideEvidence', titleKey: 'taskList.groups.provideEvidence' },
  { id: 'reviewAndSubmit', titleKey: 'taskList.groups.reviewAndSubmit' },
] as const;

/** Whether a section applies to the claim as saved, for the sections that do not always. */
export const SECTION_APPLIES = {
  rentArrears: (claim: CitizenPossessionClaim) => claimsRentArrears(claim),
  walesDocuments: (claim: CitizenPossessionClaim) => isWalesClaimData(claim),
} as const satisfies Partial<Record<keyof typeof SECTION_CYAS, (claim: CitizenPossessionClaim) => boolean>>;

export const makeAClaimSections: readonly SectionConfig[] = [
  {
    id: 'aboutYou',
    groupId: 'yourClaim',
    titleKey: 'taskList.sections.aboutYou',
    steps: [
      'your-details',
      'individual-or-organisation',
      'claimant-name',
      'organisation-name',
      'claimant-address',
      'claimant-email',
      'claimant-phone',
      'claimant-text-message',
      'multiple-claimants',
      'additional-claimant-type',
      'additional-claimant-name',
      'additional-claimant-organisation-name',
      'additional-claimant-address',
      'additional-claimant-email',
      'additional-claimant-phone',
      'additional-claimant-text-message',
      'claimant-cya',
    ],
  },
  {
    id: 'defendants',
    groupId: 'yourClaim',
    titleKey: 'taskList.sections.defendants',
    steps: ['defendant-details', 'defendant-name', 'defendant-address', 'additional-defendants', 'defendant-cya'],
  },
  {
    id: 'tenancyAndGrounds',
    groupId: 'yourClaim',
    titleKey: 'taskList.sections.tenancyAndGrounds',
    steps: [
      'tenancy-details',
      'tenancy-type',
      'tenancy-start-date',
      'tenancy-agreement',
      'upload-tenancy-agreement',
      'occupation-contract-type',
      'occupation-contract-start-date',
      'occupation-contract-agreement',
      'upload-occupation-contract',
      'written-terms-served',
      'written-terms-method',
      'written-terms-available',
      'upload-written-terms',
      'rent-smart-wales',
      'licensed-agent',
      'excluded-grounds-claim',
      'excluded-grounds',
      'excluded-reason',
      'other-tenancy-grounds',
      'regulated-grounds',
      'rent-arrears-claim',
      'rent-arrears-grounds',
      'other-grounds-claim',
      'other-grounds',
      'wales-grounds',
      'ground-reason',
      'tenancy-cya',
    ],
  },
  {
    id: 'notice',
    groupId: 'yourClaim',
    titleKey: 'taskList.sections.notice',
    steps: [
      'notice-details',
      'notice-served',
      'notice-warning',
      'notice-type',
      'wales-notice-type',
      'notice-method',
      'arrears-at-notice',
      'notice-available',
      'upload-notice',
      'notice-cya',
    ],
  },
  {
    id: 'rentArrears',
    groupId: 'yourClaim',
    titleKey: 'taskList.sections.rentArrears',
    steps: [
      'rent-arrears',
      'rent-amount',
      'rent-frequency',
      'rent-payment-pattern',
      'current-arrears',
      'money-judgment',
      'recovery-steps',
      'rent-summary',
      'arrears-proof',
      'upload-rent-statement',
      'rent-due-day',
      'rent-due-weekday',
      'rent-interval',
      'statement-period',
      'rent-statement',
      'rent-statement-payment',
      'rent-statement-due',
      'rent-statement-remove-payment',
      'delete-rent-statement',
      'arrears-cya',
    ],
    isApplicable: async (req: Request) => SECTION_APPLIES.rentArrears(readClaim(req)),
  },
  {
    id: 'circumstances',
    groupId: 'yourClaim',
    titleKey: 'taskList.sections.circumstances',
    steps: ['circumstances', 'defendant-circumstances', 'claimant-circumstances', 'situation-cya'],
  },
  {
    // Wales only, after the circumstances as the design orders it: deposit, HMO, then the mandatory documents
    id: 'walesDocuments',
    groupId: 'yourClaim',
    titleKey: 'taskList.sections.walesDocuments',
    steps: [
      'deposit-received',
      'deposit-protected',
      'hmo',
      'hmo-licence-available',
      'upload-hmo-licence',
      'mandatory-documents',
      'epc-available',
      'upload-epc',
      'epc-served',
      'epc-method',
      'gas-safety-available',
      'upload-gas-safety',
      'gas-safety-served',
      'gas-safety-method',
      'eicr-available',
      'upload-eicr',
      'eicr-served',
      'eicr-method',
      'wales-documents-cya',
    ],
    isApplicable: async (req: Request) => SECTION_APPLIES.walesDocuments(readClaim(req)),
  },
  {
    id: 'uploadDocuments',
    groupId: 'provideEvidence',
    titleKey: 'taskList.sections.uploadDocuments',
    steps: ['upload-other-documents', 'uploaded-documents'],
  },
  {
    id: 'checkAndSubmit',
    groupId: 'reviewAndSubmit',
    titleKey: 'taskList.sections.checkAndSubmit',
    steps: [
      'other-information',
      'other-reasons',
      'general-application',
      'your-support',
      'delete-support-requests',
      'your-support-not-changed',
      'equality-and-diversity',
      'language-used',
      'check-your-answers',
    ],
    dependsOn: [
      'aboutYou',
      'defendants',
      'tenancyAndGrounds',
      'notice',
      'rentArrears',
      'circumstances',
      'walesDocuments',
      'uploadDocuments',
    ],
  },
];

/** The check your answers page the claimant must continue from before each section is done. */
export const SECTION_CYAS = {
  aboutYou: 'claimant-cya',
  defendants: 'defendant-cya',
  tenancyAndGrounds: 'tenancy-cya',
  notice: 'notice-cya',
  rentArrears: 'arrears-cya',
  circumstances: 'situation-cya',
  walesDocuments: 'wales-documents-cya',
} as const satisfies Partial<Record<string, string>>;

export type SectionCya = (typeof SECTION_CYAS)[keyof typeof SECTION_CYAS];

/** The summary pages that end a section: Save and continue on them returns to the task list. */
export const SECTION_SUMMARY_STEPS: readonly SectionCya[] = Object.values(SECTION_CYAS);
