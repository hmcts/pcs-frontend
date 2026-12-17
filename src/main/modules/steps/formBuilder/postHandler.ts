import config from 'config';
import type { NextFunction, Request, Response } from 'express';
import type { TFunction } from 'i18next';

import { isLegalRepresentativeUser } from '../../../steps/utils/userRole';
import { createStepNavigation, getStepUrl } from '../flow';
import { getTranslationFunction, loadStepNamespace } from '../i18n';

import { renderWithErrors } from './errorUtils';
import { translateFields } from './fieldTranslation';
import { hydrateUploadedDocumentsFromBody, wireFileUploadOnPostError } from './fileUploadUtils';
import { type FormBuilderFlowConfig, resolveFormBuilderFlowConfig } from './flowConfig';
import { buildFormContent } from './formContent';
import {
  getAllFormData,
  getCustomErrorTranslations,
  getTranslationErrors,
  normalizeCheckboxFields,
  processFieldData,
  setFormData,
  validateForm,
} from './helpers';
import { validateConfigInDevelopment } from './schema';

import { type DocumentStorage, toDisplayDocuments } from '@modules/documents/storage';
import type {
  BuiltFormContent,
  ExtendGetContent,
  FormFieldConfig,
  TranslationKeys,
} from '@modules/steps/formBuilder/formFieldConfig.interface';
import type { JourneyFlowConfig } from '@modules/steps/stepFlow.interface';
import { caseDashboardUrl } from '@utils/caseDashboardUrl';
import { buildManageCaseDetailsRedirect } from '@utils/manageCaseRedirect';
import { safeRedirect303 } from '@utils/safeRedirect';

function shouldUseSessionFormData(flowConfig?: JourneyFlowConfig): boolean {
  return flowConfig?.useSessionFormData !== false;
}

function defaultSaveForLaterRedirect(req: Request, flowConfig: JourneyFlowConfig | undefined): string {
  const caseId = req.res?.locals.validatedCase?.id;
  if (flowConfig?.hubStepName && caseId) {
    return getStepUrl(flowConfig.hubStepName, flowConfig, caseId);
  }
  return (caseId && caseDashboardUrl(req, caseId)) || '/';
}

/** The posted form with every CRLF line break as LF, at any depth. */
export function normalizeLineBreaks<T>(value: T): T {
  if (typeof value === 'string') {
    return value.replace(/\r\n?/g, '\n') as T;
  }
  if (Array.isArray(value)) {
    return value.map(normalizeLineBreaks) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, normalizeLineBreaks(item)])) as T;
  }
  return value;
}

export function createPostHandler(
  fields: FormFieldConfig[],
  stepName: string,
  viewPath: string,
  journeyFolder: string,
  flowConfig: FormBuilderFlowConfig,
  beforeRedirect?: (req: Request) => Promise<void> | void,
  translationKeys?: TranslationKeys,
  showCancelButton?: boolean,
  extendGetContent?: ExtendGetContent,
  documentStorage?: DocumentStorage,
  resolveRedirectAfterPost?: (req: Request) => Promise<string | undefined | void>,
  resolveSaveForLaterRedirect?: (req: Request) => Promise<string | undefined | void>
): { post: (req: Request, res: Response, next: NextFunction) => Promise<void | Response> } {
  // Validate config in development mode
  if (process.env.NODE_ENV !== 'production') {
    validateConfigInDevelopment({
      stepName,
      journeyFolder,
      fields,
      beforeRedirect,
      stepDir: '',
      translationKeys,
    });
  }
  const stepNavigation = createStepNavigation(req => resolveFormBuilderFlowConfig(req, flowConfig));

  return {
    post: async (req: Request, res: Response, next: NextFunction) => {
      await loadStepNamespace(req);

      const t: TFunction = getTranslationFunction(req);
      const action = req.body.action as string | undefined;

      const nunjucksEnv = req.app.locals.nunjucksEnv;
      if (!nunjucksEnv) {
        throw new Error('Nunjucks environment not initialized');
      }

      const resolvedFlowConfig = await resolveFormBuilderFlowConfig(req, flowConfig);

      const allFormData = shouldUseSessionFormData(resolvedFlowConfig)
        ? Object.values(getAllFormData(req)).reduce((acc, stepData) => ({ ...acc, ...stepData }), {})
        : {};

      // Normalize checkbox fields BEFORE validation to ensure checkbox values are arrays
      // This is critical because validation functions (like required functions) need normalized checkbox arrays
      // Note: We only normalize checkboxes here, NOT date fields, because date validation expects individual day/month/year keys
      normalizeCheckboxFields(req, fields);

      // Browsers send a line break in a textarea as CRLF. The GOV.UK character count counts it as one character, so
      // the length checks here and in the API must too: keep line breaks as LF from here on.
      req.body = normalizeLineBreaks(req.body);

      // For file fields backed by documentStorage, the form body's `uploadedDocuments[]`
      // hidden inputs are a UI mirror only — session is the source of truth. Hydrate
      // req.body[field.name] from storage so required-validation and the error re-render
      // both see actual upload state. Empty -> undefined so the standard isMissing check
      // fires; non-empty -> display documents so the macro repopulates the file list.
      if (documentStorage) {
        for (const field of fields) {
          if (field.type === 'file') {
            const docs = await documentStorage.read(req);
            req.body[field.name] = docs.length > 0 ? toDisplayDocuments(docs) : undefined;
          }
        }
      }
      await hydrateUploadedDocumentsFromBody(req, documentStorage);

      // Get interpolation values from extendGetContent if available (for dynamic translation values)
      const emptyFormContent = { fields: [] } as BuiltFormContent;
      const interpolationValues = extendGetContent ? await extendGetContent(req, emptyFormContent) : {};

      const fieldsWithLabels = translateFields(
        fields,
        t,
        {},
        {},
        false,
        '',
        undefined,
        nunjucksEnv,
        interpolationValues
      );
      const stepSpecificErrors = getCustomErrorTranslations(t, fieldsWithLabels);
      const isSaveForLater = action === 'saveForLater';

      const fieldErrors = getTranslationErrors(t, fields, undefined, interpolationValues);
      const errors = validateForm(req, fieldsWithLabels, { ...fieldErrors, ...stepSpecificErrors }, allFormData, t);
      if (isSaveForLater && res.locals) {
        // Save for later goes ahead whatever the errors; a step can read them to keep answers its page refuses
        res.locals.saveForLaterErrors = errors;
      }

      if (!isSaveForLater && Object.keys(errors).length > 0) {
        const formContent = buildFormContent(
          fields,

          t,

          req.body,

          errors,

          translationKeys,

          nunjucksEnv,
          interpolationValues,
          showCancelButton
        );
        await wireFileUploadOnPostError(formContent, req, documentStorage);
        // Call extendGetContent to get additional translated content (buttons, labels, etc.)
        const extendedContent = extendGetContent ? await extendGetContent(req, formContent) : {};
        const fullContent = { ...formContent, ...extendedContent };
        await renderWithErrors(
          req,
          res,
          viewPath,
          errors,
          fields,
          fullContent,
          stepName,
          journeyFolder,
          stepNavigation,
          translationKeys,
          showCancelButton
        );
        return; // renderWithErrors sends the response, so we return early
      }

      // Process field data (normalize checkboxes + consolidate date fields) before saving
      processFieldData(req, fields);
      const { action: _, ...bodyWithoutAction } = req.body;
      if (shouldUseSessionFormData(resolvedFlowConfig)) {
        setFormData(req, stepName, bodyWithoutAction);
      }

      if (beforeRedirect) {
        try {
          await beforeRedirect(req);
          if (res.headersSent) {
            return;
          }
        } catch (error) {
          return next(error);
        }
      }

      if (isSaveForLater) {
        delete req.session.returnToCya;
        const caseId = req.res?.locals.validatedCase?.id;

        if (isLegalRepresentativeUser(req)) {
          const caseDetailsBaseUrl = config.has('redirects.manageCaseReturnURL')
            ? config.get<string>('redirects.manageCaseReturnURL')
            : null;
          const caseDetailsUrl = buildManageCaseDetailsRedirect(caseDetailsBaseUrl, caseId);
          if (caseDetailsUrl) {
            return res.redirect(303, caseDetailsUrl);
          }
        }
        const customSaveForLaterPath = resolveSaveForLaterRedirect ? await resolveSaveForLaterRedirect(req) : undefined;
        return safeRedirect303(
          res,
          customSaveForLaterPath || defaultSaveForLaterRedirect(req, resolvedFlowConfig),
          '/',
          ['/']
        );
      }

      if (resolveRedirectAfterPost) {
        const customRedirectPath = await resolveRedirectAfterPost(req);
        if (customRedirectPath) {
          return safeRedirect303(res, customRedirectPath, '/', ['/case']);
        }
      }

      const redirectPath = await stepNavigation.getNextStepUrl(req, stepName, bodyWithoutAction);
      if (!redirectPath) {
        return res.status(500).send('Unable to determine next step');
      }

      // Allow all internal paths since this is a generic form builder
      safeRedirect303(res, redirectPath, '/', ['/']);
    },
  };
}
