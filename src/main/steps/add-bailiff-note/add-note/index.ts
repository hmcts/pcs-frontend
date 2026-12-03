import { Request } from 'express';

import { flowConfig } from '../flow.config';

import { clearFormData, createFormStep } from '@modules/steps';
import type { StepDefinition } from '@modules/steps/stepFormData.interface';
import { ccdCaseService } from '@services/ccdCaseService';
import { formatCaseReferenceForDisplay } from '@utils/caseReference';
import { formatAddress } from '@utils/ccdDashboardUtils';
import { toPartyDisplayNames } from '@utils/partyNameUtils';
import { getStepCancelUrl } from '@utils/xuiUtils';

const STEP_NAME = 'add-note';
const JOURNEY_NAME = 'addBailiffNote';
const ADD_BAILIFF_NOTE_EVENT_ID = 'ext:addBailiffNote';

export interface AddBailiffNoteRequest {
  noteContent?: string;
}

export const step: StepDefinition = createFormStep({
  stepName: STEP_NAME,
  journeyFolder: JOURNEY_NAME,
  stepDir: __dirname,
  flowConfig,
  customTemplate: `${__dirname}/addNote.njk`,
  fields: [
    {
      name: 'noteContent',
      type: 'character-count',
      required: true,
      maxLength: 6800,
      errorMessage: 'Enter a note',
      label: 'Add note',
      labelClasses: 'govuk-label--s',
    },
  ],
  translationKeys: {},
  extendGetContent: async (req: Request) => {
    const caseReference = req.params.caseReference as string;
    const caseData = req.res?.locals.validatedCase?.data;

    return {
      pageHeading: 'Add bailiff note',
      caseReferenceDisplay: formatCaseReferenceForDisplay(caseReference),
      propertyAddressDisplay: formatAddress(caseData?.propertyAddress),
      caseName: caseData?.caseNameHmctsInternal,
      claimantType: caseData?.claimantType?.value.label,
      claimantNames: toPartyDisplayNames(caseData?.allClaimants || []),
      defendantNames: toPartyDisplayNames(caseData?.allDefendants || []),
      cancelUrl: getStepCancelUrl(req),
    };
  },
  beforeRedirect: async (req: Request) => {
    const accessToken = req.session.user!.accessToken;
    const caseReference = req.params.caseReference as string;

    const noteContent = req.body['noteContent'];

    const request: AddBailiffNoteRequest = {
      noteContent,
    };

    await ccdCaseService.startAndSubmitEvent(accessToken, caseReference, ADD_BAILIFF_NOTE_EVENT_ID, {
      sdkEventPayload: JSON.stringify(request),
    });

    clearFormData(req);
  },
});
