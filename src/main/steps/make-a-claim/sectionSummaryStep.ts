import type { Request } from 'express';

import { createMakeAClaimStep, isRendering } from './formStep';
import { sectionDraftChangedItems } from './submitErrors';
import type { SummaryCard } from './summary';

import { getTranslationFunction } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';

interface SectionSummaryConfig {
  stepName: string;
  stepDir: string;
  cards: (req: Request) => SummaryCard[];
  /** Content for the page besides its cards, which are only built when the page is rendered. */
  extendGetContent?: (req: Request) => Record<string, unknown>;
}

/** The check your answers page that ends a section of the task list: its cards and a Save and continue. */
export function createSectionSummaryStep({
  stepName,
  stepDir,
  cards,
  extendGetContent,
}: SectionSummaryConfig): StepDefinition {
  return createMakeAClaimStep({
    stepName,
    stepDir,
    customTemplate: 'make-a-claim/templates/summary.njk',
    fields: [],
    extendGetContent: (req, formContent) => {
      const draftChanged = isRendering(formContent) && !formContent.errorSummary ? sectionDraftChangedItems(req) : [];
      return {
        ...(isRendering(formContent) ? { cards: cards(req) } : {}),
        ...(draftChanged.length > 0
          ? {
              errorSummary: {
                titleText: getTranslationFunction(req, ['makeAClaim'])('makeAClaim:summary.problem'),
                errorList: draftChanged,
              },
            }
          : {}),
        ...extendGetContent?.(req),
      };
    },
  });
}
