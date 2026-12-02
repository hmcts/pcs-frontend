import type { Request } from 'express';

import { taskListPath } from './flow.config';

import { getTranslationFunction } from '@modules/steps';
import type { BuiltFormContent } from '@modules/steps/formBuilder/formFieldConfig.interface';

export const caseReferenceOf = (req: Request): string => req.res?.locals.validatedCase?.id ?? '';

/** Labels and links every make a claim page uses, so templates need no knowledge of the journey's routes. */
export function sharedPageContent(req: Request, interstitial = false): Record<string, unknown> {
  const t = getTranslationFunction(req, ['makeAClaim', 'common']);
  return {
    saveAndContinue: interstitial ? t('makeAClaim:buttons.continue') : t('makeAClaim:buttons.saveAndContinue'),
    saveForLater: interstitial ? undefined : t('makeAClaim:buttons.saveForLater'),
    cancel: t('makeAClaim:buttons.cancel'),
    dashboardUrl: req.res?.locals.validatedCase?.id ? taskListPath(req.res.locals.validatedCase.id) : '/',
    signedIn: Boolean(req.session?.user),
    contactUsForHelp: t('contactUsForHelp'),
  };
}

/**
 * Whether the page is being rendered. The form builder first asks a step's extendGetContent for interpolation
 * values with a bare `{ fields: [] }`, including on a POST that goes on to redirect, so content only a rendered
 * page shows is built when the built form is passed.
 */
export function isRendering(formContent: BuiltFormContent): boolean {
  return 'allFieldsHaveOwnFieldset' in formContent;
}
