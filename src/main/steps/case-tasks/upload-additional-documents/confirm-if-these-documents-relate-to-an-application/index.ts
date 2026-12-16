import escapeHtml from 'escape-html';
import type { Request, Response } from 'express';
import type { TFunction } from 'i18next';

import { UPLOAD_ADDITIONAL_DOCUMENTS_JOURNEY_BASE } from '../../../../constants/caseRoutes';
import { MAIN_CLAIM_OPTION_VALUE, flowConfig } from '../flow.config';

import { getRequestLanguage } from '@modules/i18n';
import {
  createGetController,
  createStepNavigation,
  getFormData,
  getTranslationFunction,
  loadStepNamespace,
  setFormData,
} from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { CANCEL_UPLOAD_ADDITIONAL_DOCUMENTS_ROUTE } from '@routes/cancelUploadAdditionalDocuments';
import type { CcdCollectionItem, GenApp, RelatedApplicationOption } from '@services/ccdCase.interface';
import { ccdCaseService } from '@services/ccdCaseService';
import { getFlowConfigForJourney } from '@steps';
import { caseDashboardUrl } from '@utils/caseDashboardUrl';
import { formatLocalisedDate } from '@utils/formatLocalisedDate';

const journeyName = 'uploadAdditionalDocuments';
const stepName = 'confirm-if-these-documents-relate-to-an-application';
const templatePath =
  'case-tasks/upload-additional-documents/confirm-if-these-documents-relate-to-an-application/confirmIfTheseDocumentsRelateToAnApplication.njk';
const UPLOAD_DOCUMENTS_EVENT_ID = 'uploadDocuments';

const stepNavigation = createStepNavigation(req => getFlowConfigForJourney(journeyName, req) || flowConfig);

function labelForOption(t: TFunction, option: RelatedApplicationOption, lang: string): string {
  const formattedDate = formatLocalisedDate(option.submittedDate, lang, 'weekday') ?? '';
  switch (option.category) {
    case 'ADJOURN_HEARING_APPLICATION':
      return t('applicationOptionAdjourn', { date: formattedDate });
    case 'SUSPEND_EVICTION_APPLICATION':
      return t('applicationOptionSuspend', { date: formattedDate });
    case 'SET_ASIDE_ORDER_APPLICATION':
      return t('applicationOptionSetAside', { date: formattedDate });
    case 'GENERAL_APPLICATION':
      return t('applicationOptionGeneric', { date: formattedDate });
    case 'COUNTERCLAIM':
      return t('optionCounterclaim');
  }
}

async function loadRelatedApplicationOptions(req: Request): Promise<CcdCollectionItem<RelatedApplicationOption>[]> {
  const caseId = req.res?.locals.validatedCase?.id;
  const accessToken = req.session?.user?.accessToken;
  if (!caseId || !accessToken) {
    return [];
  }
  const startResponse = await ccdCaseService.getCaseByIdForEvent(accessToken, caseId, UPLOAD_DOCUMENTS_EVENT_ID);
  return startResponse.data?.relatedApplicationOptions ?? [];
}

function buildApplicationDocumentLink(
  caseReference: string,
  documentId: string,
  documentFilename: string,
  openInNewTabText: string
): string {
  const safeFilename = escapeHtml(documentFilename);
  const safeOpenInNewTabText = escapeHtml(openInNewTabText);

  return `<a href="/case/${caseReference}/view-documents/${documentId}" rel="noreferrer noopener" target="_blank" class="govuk-link">${safeFilename} (${safeOpenInNewTabText})</a>`;
}

function buildApplicationHint(
  caseReference: string | undefined,
  genAppsById: Map<string, GenApp>,
  genAppId: string | undefined,
  openInNewTabText: string
): { html: string } | undefined {
  if (!caseReference || !genAppId) {
    return undefined;
  }

  const genApp = genAppsById.get(genAppId);
  const submissionDocument = genApp?.submissionDocument;
  if (!submissionDocument?.id || !submissionDocument.document?.document_filename) {
    return undefined;
  }

  return {
    html: buildApplicationDocumentLink(
      caseReference,
      submissionDocument.id,
      submissionDocument.document.document_filename,
      openInNewTabText
    ),
  };
}

export const step: StepDefinition = {
  url: `${UPLOAD_ADDITIONAL_DOCUMENTS_JOURNEY_BASE}/${stepName}`,
  name: stepName,
  view: templatePath,
  stepDir: __dirname,
  getController: () =>
    createGetController(templatePath, stepName, stepNavigation, async (req: Request) => {
      const t = getTranslationFunction(req);
      const caseId = req.res?.locals.validatedCase?.id;
      const accessToken = req.session?.user?.accessToken;
      const savedFormData = getFormData(req, stepName);
      const selectedApplicationId = savedFormData?.relatedApplicationId as string | undefined;
      const openInNewTabText = t('opensInNewTab');
      const lang = getRequestLanguage(req);

      const options = await loadRelatedApplicationOptions(req);
      const ccdCase = caseId && accessToken ? await ccdCaseService.getCaseById(accessToken, caseId) : undefined;
      const genAppsById = new Map<string, GenApp>();
      for (const genApp of ccdCase?.data.genApps ?? []) {
        if (genApp.id) {
          genAppsById.set(genApp.id, genApp.value);
        }
      }

      const counterClaimOption = options.find(item => Boolean(item.value.counterClaimId));

      const applications = [
        ...options
          .filter(item => Boolean(item.value.genAppId))
          .map(item => {
            const hint = buildApplicationHint(caseId, genAppsById, item.value.genAppId, openInNewTabText);
            return {
              value: item.value.genAppId as string,
              text: labelForOption(t, item.value, lang),
              checked: selectedApplicationId === item.value.genAppId,
              ...(hint ? { hint } : {}),
            };
          }),
        ...(counterClaimOption
          ? [
              {
                value: counterClaimOption.value.counterClaimId as string,
                text: labelForOption(t, counterClaimOption.value, lang),
                checked: selectedApplicationId === counterClaimOption.value.counterClaimId,
              },
            ]
          : []),
        {
          value: MAIN_CLAIM_OPTION_VALUE,
          text: t('optionMainClaim'),
          checked: selectedApplicationId === MAIN_CLAIM_OPTION_VALUE,
        },
      ];

      return {
        dashboardUrl: caseDashboardUrl(req, caseId),
        cancelUrl: caseId ? CANCEL_UPLOAD_ADDITIONAL_DOCUMENTS_ROUTE.replace(':caseReference', String(caseId)) : '',
        url: req.originalUrl || '',
        applications,
      };
    }),
  postController: {
    post: async (req: Request, res: Response) => {
      const relatedApplicationId = req.body.relatedApplicationId as string | undefined;

      if (!relatedApplicationId) {
        await loadStepNamespace(req);
        const getController = typeof step.getController === 'function' ? step.getController() : step.getController;
        let pageContent: Record<string, unknown> = {};
        const captureRes = {
          render: (_view: string, content: Record<string, unknown>) => {
            pageContent = content;
          },
        } as Response;

        await getController.get(req, captureRes);
        const t = pageContent.t as TFunction;
        const errorMessage = t('errors.relatedApplicationId.required');

        return res.status(400).render(templatePath, {
          ...pageContent,
          errorSummary: {
            titleText: t('errors.title'),
            errorList: [{ text: errorMessage, href: '#relatedApplicationId' }],
          },
          radioErrorMessage: { text: errorMessage, visuallyHiddenText: t('common:errorPrefix') },
        });
      }

      await loadStepNamespace(req);
      const t = getTranslationFunction(req);
      const lang = getRequestLanguage(req);
      let relatedApplicationCategory: string | undefined;
      let relatedApplicationText = '';
      if (relatedApplicationId === MAIN_CLAIM_OPTION_VALUE) {
        relatedApplicationCategory = MAIN_CLAIM_OPTION_VALUE;
        relatedApplicationText = t('optionMainClaim');
      } else if (relatedApplicationId) {
        const options = await loadRelatedApplicationOptions(req);
        const match = options.find(
          item => item.value.genAppId === relatedApplicationId || item.value.counterClaimId === relatedApplicationId
        );
        if (match) {
          relatedApplicationCategory = match.value.category;
          relatedApplicationText = labelForOption(t, match.value, lang);
        }
      }

      setFormData(req, stepName, {
        relatedApplicationId,
        relatedApplicationCategory,
        relatedApplicationText,
      });

      const redirectPath = await stepNavigation.getNextStepUrl(req, stepName);
      if (!redirectPath) {
        return res.status(404).render('not-found');
      }

      return res.redirect(303, redirectPath);
    },
  },
};
