import { Page } from '@playwright/test';
// eslint-disable-next-line import/no-named-as-default
import Axios from 'axios';

import { VERY_SHORT_TIMEOUT, actionRetries } from '../../../../../../playwright.config';
import { respondPossessionClaimSolicitorEventTokenApiData } from '../../../data/api-data';
import { submitPossessionClaimResponseApiDataForLR } from '../../../data/api-data/respondPossessionClaimSubmitLR.api.data';
import { withUploadedTestDocuments } from '../../common/uploadDocument.utils';
import { IAction } from '../../interfaces';

export class SubmitPossessionClaimResponseAPIAction implements IAction {
  async execute(page: Page, action: string): Promise<void> {
    const actionsMap = new Map<string, () => Promise<void>>([
      ['submitPossessionClaimResponseLRAPI', () => this.submitPossessionClaimResponseLRAPI()],
    ]);

    const actionToPerform = actionsMap.get(action);

    if (!actionToPerform) {
      throw new Error(`No action found for '${action}'`);
    }

    await actionToPerform();
  }

  private async submitPossessionClaimResponseLRAPI(): Promise<void> {
    const submitPossessionClaimResponseApi = Axios.create(
      submitPossessionClaimResponseApiDataForLR.submitPossessionClaimResponseApiInstance()
    );

    const startEvent = (
      await submitPossessionClaimResponseApi.get(
        respondPossessionClaimSolicitorEventTokenApiData.respondPossessionClaimSolicitorApiEndPoint()
      )
    ).data;
    const RESPONDCLAIM_EVENT_TOKEN = startEvent.token;
    // pcs-api rejects a submit whose draftVersion isn't the stored one.
    const draftVersion = startEvent.case_details?.case_data?.possessionClaimResponse?.draftVersion;

    const maxRetries = actionRetries;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const submitResponseLR = await submitPossessionClaimResponseApi.post(
          submitPossessionClaimResponseApiDataForLR.submitPossessionClaimResponseApiEndPoint(),
          await withUploadedTestDocuments(
            submitPossessionClaimResponseApiDataForLR.submitPossessionClaimResponsePayload(
              RESPONDCLAIM_EVENT_TOKEN,
              draftVersion
            )
          )
        );

        console.log('\n✅ SUBMIT LEGAL REPRESENTATIVE RESPONSE SUCCESSFUL:');
        console.log(`Status Code: ${submitResponseLR.status}`);
        console.log(`Successfully submitted legal representative response for Case number ${process.env.CASE_NUMBER}`);

        break;
      } catch (error: unknown) {
        if (Axios.isAxiosError(error)) {
          const status = error.response?.status;
          const responseBody = error.response?.data;

          console.error('=== ERROR RESPONSE ===');
          console.error('HTTP Status:', status);
          console.error('Exception:', responseBody?.exception);
          console.error('Error:', responseBody?.error);
          console.error('Message:', responseBody?.message);
          console.error('Path:', responseBody?.path);
          console.error('Timestamp:', responseBody?.timestamp);
          console.error('Callback errors:', responseBody?.callbackErrors);
          console.error('Draft version sent:', draftVersion);

          if (status === 404) {
            throw error;
          }

          if (attempt === maxRetries) {
            throw error;
          }

          console.warn(`⚠️ Retry attempt ${attempt} failed. Retrying...`);

          await new Promise(resolve => setTimeout(resolve, VERY_SHORT_TIMEOUT));

          continue;
        }

        if (attempt === maxRetries) {
          throw new Error('Submitting possession claim response failed due to an unexpected error.');
        }

        console.warn(`⚠️ Retry attempt ${attempt} failed. Retrying...`);

        await new Promise(resolve => setTimeout(resolve, VERY_SHORT_TIMEOUT));
      }
    }
  }
}
