import { Page } from '@playwright/test';
// eslint-disable-next-line import/no-named-as-default
import Axios from 'axios';

import { respondPossessionClaimApiData } from '../../../data/api-data/respondPossessionClaim.api.data';
import { respondPossessionClaimEventTokenApiData } from '../../../data/api-data/respondPossessionClaimEventToken.api.data';
import { respondPossessionClaimMidEventApiData } from '../../../data/api-data/respondPossessionClaimMidEvent.api.data';
import { withUploadedTestDocuments } from '../../common/uploadDocument.utils';
import { IAction, actionData, actionRecord } from '../../interfaces';

export class respondPossessionClaimAPIAction implements IAction {
  async execute(page: Page, action: string, fieldName: actionData | actionRecord): Promise<void> {
    const actionsMap = new Map<string, () => Promise<void>>([
      ['respondPossessionClaimAPI', () => this.respondPossessionClaimAPI(fieldName)],
    ]);

    const actionToPerform = actionsMap.get(action);
    if (!actionToPerform) {
      throw new Error(`No action found for '${action}'`);
    }
    await actionToPerform();
  }

  private async respondPossessionClaimAPI(caseData: actionData): Promise<void> {
    const respondPossessionClaimApi = Axios.create(
      respondPossessionClaimEventTokenApiData.respondPossessionClaimApiInstance()
    );

    // Starting the event creates the draft that the mid-event save writes to.
    await respondPossessionClaimApi.get(respondPossessionClaimEventTokenApiData.respondPossessionClaimApiEndPoint());

    const type = typeof caseData === 'object' && caseData !== null && 'type' in caseData ? caseData.type : 'both';

    switch (type) {
      case 'midEvent':
        await this.respondPossessionClaimMidEvent(respondPossessionClaimApi);
        break;

      case 'submit':
        await this.submitRespondPossessionClaim(respondPossessionClaimApi);
        break;

      case 'both':
      default:
        await this.respondPossessionClaimMidEvent(respondPossessionClaimApi);

        await this.submitRespondPossessionClaim(respondPossessionClaimApi);
    }
  }

  private async respondPossessionClaimMidEvent(
    respondPossessionClaimMidEventApi: ReturnType<typeof Axios.create>
  ): Promise<void> {
    const midEventRequest = await withUploadedTestDocuments({
      event: {
        id: 'respondPossessionClaim',
        summary: 'Citizen respondPossessionClaim draft save summary',
        description: 'Citizen respondPossessionClaim draft save description',
      },
      case_reference: process.env.CASE_NUMBER,
      event_data: {
        possessionClaimResponse:
          respondPossessionClaimMidEventApiData.respondPossessionClaimPayload.event_data.possessionClaimResponse,
      },
      ignore_warning: false,
    });
    try {
      console.log('RESPONDTOCLAIM MID EVENT REQUEST:\n', JSON.stringify(midEventRequest, null, 2));
      console.log('MID EVENT ENDPOINT:', respondPossessionClaimMidEventApiData.respondPossessionClaimApiEndPoint());
      console.log(respondPossessionClaimMidEventApi.defaults.headers);

      const midEventResponse = await respondPossessionClaimMidEventApi.post(
        respondPossessionClaimMidEventApiData.respondPossessionClaimApiEndPoint(),
        midEventRequest
      );

      console.log('MID EVENT RESPONSE:\n', JSON.stringify(midEventResponse.data, null, 2));
    } catch (error: unknown) {
      if (Axios.isAxiosError(error)) {
        throw error;
      }

      throw new Error('respondPossessionClaimMidEvent failed due to an unexpected error.');
    }
  }

  private async submitRespondPossessionClaim(
    respondPossessionClaimApi: ReturnType<typeof Axios.create>
  ): Promise<void> {
    // Start the event after any draft save: pcs-api rejects a submit whose draftVersion isn't the stored one.
    const startEvent = (
      await respondPossessionClaimApi.get(respondPossessionClaimEventTokenApiData.respondPossessionClaimApiEndPoint())
    ).data;
    const eventToken = startEvent.token;
    const draftVersion = startEvent.case_details?.case_data?.possessionClaimResponse?.draftVersion;

    const { possessionClaimResponse } = respondPossessionClaimApiData.respondPossessionClaimPayload;
    const submitRequest = await withUploadedTestDocuments({
      data: {
        possessionClaimResponse: {
          ...possessionClaimResponse,
          ...(draftVersion !== undefined && draftVersion !== null && { draftVersion }),
        },
      },

      event: {
        id: respondPossessionClaimApiData.respondPossessionClaimEventName,
        summary: 'Save draft',
        description: 'Defendant Responses - Multiple',
      },

      event_token: eventToken,
      ignore_warning: false,
    });

    try {
      console.log('RESPONDTOCLAIM SUBMIT REQUEST:\n', JSON.stringify(submitRequest, null, 2));

      await respondPossessionClaimApi.post(
        respondPossessionClaimApiData.respondPossessionClaimApiEndPoint(),
        submitRequest
      );
    } catch (error: unknown) {
      if (Axios.isAxiosError(error)) {
        throw error;
      }

      throw new Error('RESPONDTOCLAIM submission failed due to an unexpected error.');
    }
  }
}
