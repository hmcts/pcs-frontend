import config from 'config';
import { Request } from 'express';

import { createFormStep } from '../../../modules/steps';
import { flowConfig } from '../flow.config';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { formatCaseReferenceForDisplay } from '@utils/caseReference';
import { buildManageCaseDetailsRedirect } from '@utils/manageCaseRedirect';
import { formatConfirmationPanelAddress } from '@utils/xuiUtils';

const STEP_NAME = 'confirmation';
const JOURNEY_NAME = 'addBailiffNote';

export const step: StepDefinition = createFormStep({
  stepName: STEP_NAME,
  journeyFolder: JOURNEY_NAME,
  stepDir: __dirname,
  flowConfig,
  customTemplate: `${__dirname}/confirmation.njk`,
  fields: [],
  translationKeys: {},
  extendGetContent: async (req: Request) => {
    const confirmationPanelTitle = 'Bailiff note added';
    const caseReference = req.params.caseReference as string;
    const caseData = req.res?.locals.validatedCase?.data;

    const caseOverviewUrl = buildManageCaseDetailsRedirect(config.get('redirects.manageCaseReturnURL'), caseReference);

    return {
      pageHeading: 'Bailiff note added',
      hideCaseTitle: true,
      confirmationPanelTitle,
      caseReferenceDisplay: `Case number #${formatCaseReferenceForDisplay(caseReference)}`,
      confirmationPanelAddressDisplay: formatConfirmationPanelAddress(caseData?.propertyAddress),
      caseName: caseData?.caseNameHmctsInternal,
      caseOverviewUrl,
    };
  },
});
