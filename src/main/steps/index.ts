import type { Request, RequestHandler } from 'express';

import { caseTaskFeatureMiddleware, claimantOfCaseMiddleware } from '../middleware/claimantOfCase';
import { makeAClaimFeatureMiddleware } from '../middleware/makeAClaimFeature';

import { flowConfig as addBailiffNoteFlowConfig } from './add-bailiff-note/flow.config';
import { stepRegistry as addBailiffNoteStepRegistry } from './add-bailiff-note/stepRegistry';
import { flowConfig as uploadAdditionalDocumentsFlowConfig } from './case-tasks/upload-additional-documents/flow.config';
import { stepRegistry as uploadAdditionalDocumentsStepRegistry } from './case-tasks/upload-additional-documents/stepRegistry';
import { MAKE_A_CLAIM_DRAFT_EVENT } from './make-a-claim/claimDraft';
import { flowConfig as makeAClaimFlowConfig } from './make-a-claim/flow.config';
import { stepRegistry as makeAClaimStepRegistry } from './make-a-claim/stepRegistry';
import { flowConfig as makeAnApplicationFlowConfig } from './make-an-application/flow.config';
import { stepRegistry as makeAnApplicationStepRegistry } from './make-an-application/stepRegistry';
import { respondToClaimAccessGuard } from './respond-to-claim/accessGuard';
import { RESPOND_TO_CLAIM_DRAFT_EVENT } from './respond-to-claim/draftEvent';
import { flowConfig as respondToClaimFlowConfig } from './respond-to-claim/flow.config';
import { legalrepFlowConfig as respondToClaimLegalrepFlowConfig } from './respond-to-claim/legalrep.flow.config';
import { legalRepStepRegistry as respondToClaimLegalRepStepRegistry } from './respond-to-claim/legalrep.stepRegistry';
import { stepRegistry as respondToClaimStepRegistry } from './respond-to-claim/stepRegistry';
import { getUserType } from './utils';

import type { CcdDraftEvent } from '@modules/documents/storage';
import { Logger } from '@modules/logger';
import { getStepOrder } from '@modules/steps/flow';
import type { JourneyFlowConfig } from '@modules/steps/stepFlow.interface';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { validateSectionConfig } from '@services/sectionStatus';

const logger = Logger.getLogger('steps');

export interface ResolvedJourneyConfig {
  flowConfig: JourneyFlowConfig;
  stepRegistry: Record<string, StepDefinition>;
}

export interface JourneyConfig {
  name: string;
  slug: string;
  draftEvent?: CcdDraftEvent;
  default: ResolvedJourneyConfig;
  legalrep?: ResolvedJourneyConfig;
  // Mounted on the journey basePath after requireEventAccess, so validatedCase is loaded (see registerAllJourneys).
  routeMiddleware?: RequestHandler[];
  // Gates each step in place of respondToClaimFeatureMiddleware, for journeys that are not part of responding.
  featureMiddleware?: RequestHandler;
}

// JourneyVariant intentionally diverges from UserType ('citizen' | 'legalrep').
// 'citizen' maps to 'default' — the registry key chosen so journeys without a
// legalrep variant don't have to declare a 'citizen' key. Callers map at the
// call site (see uploadCtx in documentProxy.ts).
export type JourneyVariant = 'default' | 'legalrep';

// Journey registry - add new journeys here
export const journeyRegistry: Record<string, JourneyConfig> = {
  respondToClaim: {
    name: 'respondToClaim',
    slug: 'respond-to-claim',
    draftEvent: RESPOND_TO_CLAIM_DRAFT_EVENT,
    default: {
      flowConfig: respondToClaimFlowConfig,
      stepRegistry: respondToClaimStepRegistry,
    },
    legalrep: {
      flowConfig: respondToClaimLegalrepFlowConfig,
      stepRegistry: respondToClaimLegalRepStepRegistry,
    },
    routeMiddleware: [respondToClaimAccessGuard()],
  },
  makeAnApplication: {
    name: 'makeAnApplication',
    slug: 'make-an-application',
    // draftEvent omitted until BE confirms gen-app draft event/page id.
    // Activating gen-app uploads also requires teaching caseReferenceParamMiddleware
    // about journey-specific load events — see JOURNEY-AGNOSTIC-UPLOADS-PLAN-V3.md.
    default: {
      flowConfig: makeAnApplicationFlowConfig,
      stepRegistry: makeAnApplicationStepRegistry,
    },
    routeMiddleware: [claimantOfCaseMiddleware],
    featureMiddleware: caseTaskFeatureMiddleware,
  },
  makeAClaim: {
    name: 'makeAClaim',
    slug: 'make-a-claim',
    draftEvent: MAKE_A_CLAIM_DRAFT_EVENT,
    default: {
      flowConfig: makeAClaimFlowConfig,
      stepRegistry: makeAClaimStepRegistry,
    },
    featureMiddleware: makeAClaimFeatureMiddleware,
  },
  uploadAdditionalDocuments: {
    name: 'uploadAdditionalDocuments',
    slug: 'upload-additional-documents',
    default: {
      flowConfig: uploadAdditionalDocumentsFlowConfig,
      stepRegistry: uploadAdditionalDocumentsStepRegistry,
    },
    routeMiddleware: [claimantOfCaseMiddleware],
    featureMiddleware: caseTaskFeatureMiddleware,
  },
  addBailiffNote: {
    name: 'addBailiffNote',
    slug: 'add-bailiff-note',
    default: {
      flowConfig: addBailiffNoteFlowConfig,
      stepRegistry: addBailiffNoteStepRegistry,
    },
  },
};

// Startup invariants — fail loud at module load, not at request time.
// Exported for unit testing without re-importing the whole registry.
export function validateJourneyRegistry(registry: Record<string, JourneyConfig>): void {
  const seenSlugs = new Set<string>();
  for (const journey of Object.values(registry)) {
    if (seenSlugs.has(journey.slug)) {
      throw new Error(`Duplicate journey slug "${journey.slug}" in journeyRegistry`);
    }
    seenSlugs.add(journey.slug);

    // Sectionalised flows must have an acyclic dependsOn graph with valid refs.
    // No-op for flows without sections (legalrep, gen-app).
    validateSectionConfig(journey.default.flowConfig);
    if (journey.legalrep) {
      validateSectionConfig(journey.legalrep.flowConfig);
    }
  }
}

validateJourneyRegistry(journeyRegistry);

export function getUserVariant(req: Request): JourneyVariant {
  return getUserType(req) === 'legalrep' ? 'legalrep' : 'default';
}

export function journeyForSlug(slug: string): JourneyConfig | undefined {
  return Object.values(journeyRegistry).find(journey => journey.slug === slug);
}

// Variant-scoped step lookup. Resolves the step definition for the specified variant,
// falling back to journey.default if a variant-specific stepRegistry is not defined for the journey.
export function findStep(slug: string, stepName: string, variant: JourneyVariant): StepDefinition | undefined {
  const journey = journeyForSlug(slug);
  if (!journey) {
    return undefined;
  }
  const resolved = journey[variant] ?? journey.default;
  return resolved?.stepRegistry[stepName];
}

function getJourneyConfigForRequest(journeyName: string, req?: Request): ResolvedJourneyConfig | undefined {
  const journey = journeyRegistry[journeyName];
  if (!journey) {
    logger.warn(`Failed to load JourneyConfig for journey name [${journeyName}]`);
    return undefined;
  }

  const variant = req ? getUserVariant(req) : 'default';
  return journey[variant] ?? journey.default;
}

function getRegistrationStepNames(journey: JourneyConfig): string[] {
  const stepNames = new Set<string>([
    ...getStepOrder(journey.default.flowConfig),
    ...Object.keys(journey.default.stepRegistry),
    ...(journey.legalrep ? getStepOrder(journey.legalrep.flowConfig) : []),
    ...Object.keys(journey.legalrep?.stepRegistry ?? {}),
  ]);

  return Array.from(stepNames);
}

export function getFlowConfigForJourney(journeyName: string, req?: Request): JourneyFlowConfig | undefined {
  return getJourneyConfigForRequest(journeyName, req)?.flowConfig;
}

export function getStepForJourney(journeyName: string, stepName: string, req?: Request): StepDefinition | undefined {
  return getJourneyConfigForRequest(journeyName, req)?.stepRegistry[stepName];
}

// Helper function to get steps for a specific journey
export function getStepsForJourney(journeyName: string, req?: Request): StepDefinition[] {
  const journey = journeyRegistry[journeyName];
  if (!journey) {
    return [];
  }

  const activeJourney = getJourneyConfigForRequest(journeyName, req);
  const stepNames = req && activeJourney ? getStepOrder(activeJourney.flowConfig) : getRegistrationStepNames(journey);

  return stepNames
    .map(stepName => {
      if (req && activeJourney) {
        return activeJourney.stepRegistry[stepName];
      }

      return journey.default.stepRegistry[stepName] ?? journey.legalrep?.stepRegistry[stepName];
    })
    .filter((step: StepDefinition | undefined): step is StepDefinition => step !== undefined);
}

export function shouldShowStep(req: Request, stepName: string, flowConfig: JourneyFlowConfig): boolean {
  const stepConfig = flowConfig.steps[stepName];
  if (!stepConfig || !stepConfig.showCondition) {
    return true;
  }

  return stepConfig.showCondition(req);
}
