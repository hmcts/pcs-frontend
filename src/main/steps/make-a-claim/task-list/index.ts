import type { Request } from 'express';
import type { TFunction } from 'i18next';

import { CLAIMANT_ACCOUNT_URL } from '../../../constants/makeAClaimRoutes';
import { formatCcdAddress } from '../../utils/ccdAddress';
import { propertyAddressOf } from '../claimMapping';
import { isWalesClaim } from '../conditions';
import { MAKE_A_CLAIM_JOURNEY, MAKE_A_CLAIM_ROUTE, flowConfig } from '../flow.config';
import { sharedPageContent } from '../formStep';
import { makeAClaimSectionConfirmation } from '../sectionConfirmation';
import { MAKE_A_CLAIM_SECTION_GROUPS, makeAClaimSections } from '../sections.config';
import { stepRegistry } from '../stepRegistry';

import { createGetController, createStepNavigation, getTranslationFunction } from '@modules/steps';
import { getStepUrl } from '@modules/steps/flow';
import type { SectionStatus } from '@modules/steps/stepFlow.interface';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { getAllSectionStatuses, getFirstVisibleStep, getStatusTagClasses } from '@services/sectionStatus';
import { formatCaseReferenceForDisplay } from '@utils/caseReference';

const stepName = 'task-list';
const VIEW = 'make-a-claim/templates/taskList.njk';

const HELP_LINKS = [
  { key: 'fees', href: 'https://www.gov.uk/get-help-with-court-fees' },
  { key: 'mediation', href: 'https://www.gov.uk/guidance/a-guide-to-civil-mediation' },
  { key: 'hearing', href: 'https://www.gov.uk/guidance/what-to-expect-coming-to-a-court-or-tribunal' },
  { key: 'representYourself', href: 'https://www.gov.uk/represent-yourself-in-court' },
  { key: 'findLegalAdvice', href: 'https://www.gov.uk/find-legal-advice' },
  { key: 'findCourt', href: 'https://www.gov.uk/find-court-tribunal' },
] as const;

const stepNavigation = createStepNavigation(() => flowConfig);

/**
 * Upload documents has no check your answers page, so only its page decides its status. Until that page is built it
 * counts as a question not yet answered, which shows the task as Available.
 */
const uploadOtherDocuments: Partial<StepDefinition> = { name: 'upload-other-documents', isAnswered: () => false };
const PAGES_NOT_YET_BUILT: Record<string, StepDefinition> = {
  'upload-other-documents': uploadOtherDocuments as StepDefinition,
};

/** Sections whose pages for a property in Wales are not built, so a Wales claim cannot start them yet. */
const NOT_YET_AVAILABLE_IN_WALES: readonly string[] = ['tenancyAndGrounds'];

interface TaskListItem {
  title: { text: string };
  href?: string;
  status: { tag: { text: string; classes: string } };
}

async function buildGroups(req: Request, t: TFunction) {
  const statuses = await getAllSectionStatuses(
    flowConfig,
    { ...PAGES_NOT_YET_BUILT, ...stepRegistry },
    req,
    makeAClaimSectionConfirmation
  );
  const caseId = req.res?.locals.validatedCase?.id;
  return MAKE_A_CLAIM_SECTION_GROUPS.map((group, index) => ({
    id: group.id,
    number: index + 1,
    title: t(group.titleKey),
    items: makeAClaimSections
      .filter(section => section.groupId === group.id)
      .filter(section => statuses.get(section.id) !== 'NOT_APPLICABLE')
      .map((section): TaskListItem => {
        const status: SectionStatus =
          NOT_YET_AVAILABLE_IN_WALES.includes(section.id) && isWalesClaim(req)
            ? 'NOT_AVAILABLE_YET'
            : (statuses.get(section.id) ?? 'AVAILABLE');
        const firstStep = status === 'NOT_AVAILABLE_YET' ? undefined : getFirstVisibleStep(section, flowConfig, req);
        return {
          title: { text: t(section.titleKey) },
          href: firstStep ? getStepUrl(firstStep, flowConfig, caseId) : undefined,
          status: { tag: { text: t(`taskList.status.${status}`), classes: getStatusTagClasses(status) ?? '' } },
        };
      }),
  }));
}

export const step: StepDefinition = {
  url: `${MAKE_A_CLAIM_ROUTE}/${stepName}`,
  name: stepName,
  view: VIEW,
  stepDir: __dirname,
  getController: () =>
    createGetController(VIEW, stepName, stepNavigation, async (req: Request) => {
      const t = getTranslationFunction(req, [MAKE_A_CLAIM_JOURNEY, 'common']);
      const validatedCase = req.res?.locals.validatedCase;
      return {
        ...sharedPageContent(req),
        backUrl: CLAIMANT_ACCOUNT_URL,
        propertyAddress: formatCcdAddress({ ...propertyAddressOf(req), Country: undefined }),
        caseNumber: formatCaseReferenceForDisplay(validatedCase?.id ?? ''),
        groups: await buildGroups(req, t),
        helpAndSupportHeading: t('taskList.helpAndSupport.heading'),
        helpLinks: HELP_LINKS.map(({ key, href }) => ({ text: t(`taskList.helpAndSupport.${key}`), href })),
      };
    }),
};
