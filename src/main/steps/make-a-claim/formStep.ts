import type { NextFunction, Request, RequestHandler, Response } from 'express';

import type { CallbackRejectedError } from '../../HttpError';
import { parseDraftVersion } from '../utils/buildDraftDefendantResponse';

import { answeredClaim, readClaim, saveClaimDraft } from './claimDraft';
import { claimMappings } from './claimMapping';
import { MAKE_A_CLAIM_JOURNEY, MAKE_A_CLAIM_ROUTE, flowConfig, taskListPath } from './flow.config';
import { ADDRESS_PARTS, addressFieldName } from './formValues';
import { languageToggleFor } from './languageToggle';
import { forgetStatementStartWhenUnused } from './rentStatementWarning';
import {
  type ReturnToStep,
  cardsReturningTo,
  isReturnToStep,
  returnToOf,
  stepNameOfUrl,
  withReturnTo,
} from './returnTo';
import { confirmationsAfterSave, confirmedCyas, confirmingCya, isSectionCya } from './sectionConfirmation';
import type { SectionCya } from './sections.config';
import { draftChangedUrl, isDraftChanged } from './submitErrors';
import type { SummaryCard } from './summary';

import { createFormStep, getStepTranslations, getTranslationFunction } from '@modules/steps';
import { getNextStep, getStepUrl } from '@modules/steps/flow';
import type { BuiltFormContent, FormBuilderConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import type { CitizenPossessionClaim } from '@services/citizenPossessionClaim.interface';

export const caseReferenceOf = (req: Request): string => req.res?.locals.validatedCase?.id ?? '';

export const QUESTION_TEMPLATE = 'make-a-claim/templates/question.njk';

export type MakeAClaimStepConfig = Omit<FormBuilderConfig, 'journeyFolder' | 'flowConfig' | 'basePath' | 'stepDir'> & {
  stepDir?: string;
  /** A page with nothing to answer: one Continue button and no Save for later. */
  interstitial?: boolean;
  /** Where to send a request the page cannot be shown for, such as one naming an item that does not exist. */
  redirectWhen?: (req: Request) => string | undefined | Promise<string | undefined>;
  /**
   * After a change from a summary page, whether the page's own next page is still asked before returning, as for a
   * new defendant's address. By default it is.
   */
  keepsOwnRedirectOnReturn?: (req: Request) => boolean;
  /**
   * The page sets its own Back link even when reached from a summary page, as "cannot continue" does: Back goes to
   * the answer that stopped the claim, not to the summary.
   */
  ownBackUrl?: boolean;
  /**
   * After a change from a summary page, the walk to the next unanswered page carries on past the Rent arrears
   * summary, as for a change to how often rent is paid, which opens the due day, weekday or interval asked after it.
   */
  walksPastRentSummary?: boolean;
};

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
    pageLanguageToggle: languageToggleFor(req, t),
    draftVersion:
      req.method === 'POST'
        ? parseDraftVersion(req.body?.draftVersion)
        : req.res?.locals.validatedCase?.data?.citizenPossessionClaim?.draftVersion,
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

/** The form builder only lets radio and date questions be the page heading; text inputs and checkboxes need it set here. */
function labelTextQuestionsAsPageHeading(formContent: BuiltFormContent): void {
  for (const field of formContent.fields ?? []) {
    const label = field.component?.label as Record<string, unknown> | undefined;
    if (field.isPageHeading && field.componentType === 'input' && label) {
      label.isPageHeading = true;
      label.classes = 'govuk-label--l';
    }
    const legend = (field.component?.fieldset as { legend?: Record<string, unknown> } | undefined)?.legend;
    if (field.isPageHeading && legend) {
      legend.isPageHeading = true;
    }
  }
}

/** Sends the request elsewhere when `redirectWhen` says the page cannot be shown for it. */
function redirectGuard(redirectWhen: NonNullable<MakeAClaimStepConfig['redirectWhen']>): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const redirect = await redirectWhen(req);
      if (redirect) {
        return res.redirect(303, redirect);
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

const NOT_PAGE_TEXT = ['errors', 'error', 'fields', 'backUrl'];

/**
 * The step's own text, such as its page title and heading. A page shown again with errors is rendered from the
 * form alone, so it is added back for that render, under the form's own content as on a first render.
 */
function pageTextForErrors(req: Request, formContent: BuiltFormContent): Record<string, unknown> {
  if (req.method !== 'POST' || !isRendering(formContent)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(getStepTranslations(req)).filter(([key]) => !NOT_PAGE_TEXT.includes(key) && !(key in formContent))
  );
}

/** Pages with nothing to answer that a change must still show when it leads to them. */
const SHOWN_AFTER_CHANGE = new Set(['notice-warning', 'you-need-to-apply-for-help-with-your-claim-fee']);

/**
 * Whether a page counts as answered for a return from a change: pages with nothing to answer always do, except a
 * warning the change leads to.
 */
function stepIsAnswered(req: Request, stepName: string): boolean {
  if (SHOWN_AFTER_CHANGE.has(stepName)) {
    return false;
  }
  const mapping = claimMappings[stepName];
  if (mapping?.isAnswered) {
    return mapping.isAnswered(readClaim(req), req);
  }
  return !mapping?.fromForm;
}

/** A page still to answer, at the item on it that is not yet answered when it asks about several. */
export function unansweredStepUrl(req: Request, stepName: string): string {
  const query = claimMappings[stepName]?.unansweredQuery?.(readClaim(req)) ?? '';
  return `${getStepUrl(stepName, flowConfig, caseReferenceOf(req))}${query}`;
}

/**
 * Where Save and continue goes on a page opened from a summary page's Change link: back to that summary, unless
 * the change opened a question that still needs answering, which is asked first. The step's own next page, as
 * when adding a defendant, is kept, and it keeps returning to the summary too.
 */
async function returnAfterChange(
  req: Request,
  stepName: string,
  returnTo: ReturnToStep,
  ownRedirect: string | undefined,
  walksPastRentSummary = false
): Promise<string> {
  const caseReference = caseReferenceOf(req);
  const summaryUrl = getStepUrl(returnTo, flowConfig, caseReference);
  if (ownRedirect) {
    return isReturnToStep(stepNameOfUrl(ownRedirect)) ? summaryUrl : withReturnTo(ownRedirect, returnTo);
  }
  if (isReturnToStep(stepName)) {
    return summaryUrl;
  }
  let next = await getNextStep(req, stepName, flowConfig, {});
  const stopsAt = (candidate: string) =>
    isReturnToStep(candidate) && !(walksPastRentSummary && candidate === 'rent-summary');
  while (next && !stopsAt(next) && flowConfig.sections?.some(section => section.steps.includes(next!))) {
    if (!stepIsAnswered(req, next)) {
      return withReturnTo(unansweredStepUrl(req, next), returnTo);
    }
    next = await getNextStep(req, next, flowConfig, {});
  }
  return summaryUrl;
}

/**
 * Saves the claim, sending the claimant to the draft changed page when another tab saved first. Whether it was saved.
 * `onRefused` runs before that redirect, because ending the response saves the session.
 */
export async function saveFromPage(
  req: Request,
  claim: CitizenPossessionClaim,
  confirmedSections: readonly string[],
  onRefused?: () => void
): Promise<boolean> {
  try {
    await saveClaimDraft(req, claim, confirmedSections);
    return true;
  } catch (error) {
    if (!isDraftChanged(error)) {
      throw error;
    }
    onRefused?.();
    req.res?.redirect(
      303,
      draftChangedUrl(
        caseReferenceOf(req),
        stepNameOfUrl(req.originalUrl ?? req.path ?? ''),
        // The claim as the other tab left it, when the refusal found it, else as this request loaded it
        ((error as CallbackRejectedError).storedClaim as CitizenPossessionClaim | undefined) ?? readClaim(req),
        returnToOf(req)
      )
    );
    return false;
  }
}

/**
 * Saves the claim as it is, keeping the sections confirmed. A page with no answers of its own does this on Save for
 * later, since that save is what emails the claimant that their claim is saved.
 */
async function saveUnchanged(req: Request): Promise<void> {
  await saveFromPage(
    req,
    answeredClaim(req, () => undefined),
    readClaim(req).confirmedSections ?? []
  );
}

/** Continuing from a section's check your answers page confirms it. */
async function confirmSection(req: Request, cya: SectionCya): Promise<void> {
  const saved = readClaim(req);
  if (confirmedCyas(saved).includes(cya)) {
    return;
  }
  await saveFromPage(
    req,
    answeredClaim(req, () => undefined),
    confirmingCya(saved, cya)
  );
}

/** Whether a form value gives an answer: non-blank text, a choice, or a date with any of its parts filled in. */
function isGiven(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(isGiven);
  }
  if (value && typeof value === 'object') {
    return Object.values(value).some(isGiven);
  }
  return String(value ?? '').trim() !== '';
}

/** The form's keys for a field: its own, and its parts or conditional details, such as a date's day. */
function keysOf(form: Record<string, unknown>, fieldName: string): string[] {
  return Object.keys(form).filter(
    key => key === fieldName || key.startsWith(`${fieldName}-`) || key.startsWith(`${fieldName}.`)
  );
}

/**
 * The fields Save for later is saving an answer for that the page would refuse, such as a name with an emoji or one
 * that is too long. Unanswered questions aren't among them: Save for later is for leaving a page part done.
 */
function refusedFields(req: Request): string[] {
  if (req.body?.action !== 'saveForLater') {
    return [];
  }
  const errors = (req.res?.locals.saveForLaterErrors ?? {}) as Record<string, unknown>;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const htmlOnly = (req.res?.locals.saveForLaterHtmlFields ?? []) as string[];
  const refused = Object.keys(errors).filter(
    name => htmlOnly.includes(name) || keysOf(body, name).some(key => isGiven(body[key]))
  );
  // An address is one answer in several fields: refuse one part and the saved address is kept whole.
  const addressPrefixes = new Set(refused.flatMap(name => addressPrefixOf(name) ?? []));
  const parts = [...addressPrefixes].flatMap(prefix => ADDRESS_PARTS.map(part => addressFieldName(prefix, part)));
  return [...new Set([...refused, ...parts])];
}

/** The prefix of an address part's field name, such as `claimant` for `claimant-postcode`. */
function addressPrefixOf(name: string): string | undefined {
  const dash = name.lastIndexOf('-');
  return dash > 0 && (ADDRESS_PARTS as readonly string[]).includes(name.slice(dash + 1))
    ? name.slice(0, dash)
    : undefined;
}

/** The answer that decides whether an address page's address is asked, by page. */
const ADDRESS_CONTROLLERS: Record<string, string[]> = { 'defendant-address': ['sameAsProperty'] };

/** Puts the saved answers back in the form for the refused fields, so the page's other answers are still saved. */
function keepSavedAnswers(req: Request, stepName: string, refused: string[], saved: Record<string, unknown>): void {
  const body = req.body as Record<string, unknown>;
  for (const name of refused) {
    keysOf(body, name).forEach(key => delete body[key]);
    keysOf(saved, name).forEach(key => (body[key] = saved[key]));
  }
  // An address with nothing saved to put back in its parts may hang on a choice the page saved instead, such as a
  // defendant's address being the property's: put that saved choice back, not a new one with no address.
  const prefixes = new Set(refused.flatMap(name => addressPrefixOf(name) ?? []));
  const unrestorable = [...prefixes].some(prefix => keysOf(saved, prefix).length === 0);
  // A choice that needs no address (the address is the property's) stands: the refused parts were hidden by it.
  const needsNoAddress = ADDRESS_CONTROLLERS[stepName]?.some(key => body[key] === 'yes');
  if (unrestorable && !needsNoAddress) {
    // Nor may a new choice stay when none was saved, as on a first visit
    ADDRESS_CONTROLLERS[stepName]?.forEach(key => delete body[key]);
    Object.assign(body, saved);
  }
}

/**
 * Saves a page's answers, withdrawing the confirmation of the summary showing them when they changed. Save for later
 * keeps the saved answer of any field the page would refuse, so nothing the claimant could not continue with is
 * stored and the section can't be confirmed with it; the page's other answers are saved. A page whose mapping
 * `refusesItself` decides this in its `fromForm` instead.
 */
async function saveAnswers(req: Request, stepName: string, apply: (claim: CitizenPossessionClaim) => void) {
  // The rent statement start date lives in the session, set as the answers are applied; a refused save undoes it.
  const remembered = req.session?.rentStatementPeriods;
  const mapping = claimMappings[stepName];
  const refused = mapping?.refusesItself ? [] : refusedFields(req);
  if (refused.length > 0 && mapping?.toForm) {
    keepSavedAnswers(req, stepName, refused, mapping.toForm(readClaim(req), req) as Record<string, unknown>);
  }
  const claim = answeredClaim(req, refused.length > 0 && !mapping?.toForm ? () => undefined : apply);
  const saved = readClaim(req);
  const done = await saveFromPage(req, claim, confirmationsAfterSave(saved, claim, stepName), () => {
    if (req.session) {
      req.session.rentStatementPeriods = remembered;
    }
  });
  // Only once the save went through: a failed one leaves the statement, and so its start date, as it was.
  if (done) {
    forgetStatementStartWhenUnused(req, saved, readClaim(req));
  }
}

/**
 * A page of the make a claim journey. Its form carries the draft version it was shown with, which its save sends,
 * so a save after another tab's is refused. Its answers are read from and saved to the claim draft through the
 * page's entry in {@link claimMappings}, unless the page supplies its own.
 */
export function createMakeAClaimStep(config: MakeAClaimStepConfig): StepDefinition {
  const mapping = claimMappings[config.stepName];
  const sectionCya = isSectionCya(config.stepName) ? config.stepName : undefined;
  const {
    redirectWhen,
    keepsOwnRedirectOnReturn: keepsOwnRedirect,
    ownBackUrl,
    walksPastRentSummary,
    ...stepConfig
  } = config;
  const keepsOwnRedirectOnReturn = keepsOwnRedirect ?? (sectionCya ? () => false : undefined);
  const ownRedirectAfterPost =
    config.resolveRedirectAfterPost ??
    (sectionCya ? async (req: Request) => taskListPath(caseReferenceOf(req)) : undefined);

  const step = createFormStep({
    customTemplate: QUESTION_TEMPLATE,
    stepDir: __dirname,
    getInitialFormData: mapping?.toForm ? req => mapping.toForm!(readClaim(req), req) : undefined,
    beforeRedirect: mapping?.fromForm
      ? req => saveAnswers(req, config.stepName, claim => mapping.fromForm!(claim, req.body ?? {}, req))
      : req =>
          req.body?.action === 'saveForLater'
            ? saveUnchanged(req)
            : sectionCya
              ? confirmSection(req, sectionCya)
              : undefined,
    isAnswered: mapping?.isAnswered ? req => mapping.isAnswered!(readClaim(req), req) : undefined,
    ...stepConfig,
    resolveRedirectAfterPost: async (req: Request) => {
      const ownRedirect = (await ownRedirectAfterPost?.(req)) || undefined;
      const returnTo = returnToOf(req);
      if (!returnTo || returnTo === config.stepName) {
        return ownRedirect;
      }
      const keepOwn = ownRedirect && (keepsOwnRedirectOnReturn?.(req) ?? true);
      return returnAfterChange(req, config.stepName, returnTo, keepOwn ? ownRedirect : undefined, walksPastRentSummary);
    },
    extendGetContent: async (req: Request, formContent: BuiltFormContent) => {
      labelTextQuestionsAsPageHeading(formContent);
      const content: Record<string, unknown> = {
        ...pageTextForErrors(req, formContent),
        ...sharedPageContent(req, config.interstitial),
        ...(config.extendGetContent ? await config.extendGetContent(req, formContent) : {}),
      };
      const returnTo = returnToOf(req);
      if (returnTo && returnTo !== config.stepName && !ownBackUrl) {
        content.backUrl = getStepUrl(returnTo, flowConfig, caseReferenceOf(req));
      }
      if (isReturnToStep(config.stepName) && Array.isArray(content.cards)) {
        content.cards = cardsReturningTo(content.cards as SummaryCard[], config.stepName);
      }
      return content;
    },
    journeyFolder: MAKE_A_CLAIM_JOURNEY,
    basePath: MAKE_A_CLAIM_ROUTE,
    flowConfig,
  });

  if (!redirectWhen) {
    return step;
  }
  const guard = redirectGuard(redirectWhen);
  const post = step.postController?.post;
  return {
    ...step,
    middleware: [...(step.middleware ?? []), guard],
    postController: post
      ? {
          post: (req: Request, res: Response, next: NextFunction) =>
            guard(req, res, () => Promise.resolve(post(req, res, next)).catch(next)),
        }
      : undefined,
  };
}
