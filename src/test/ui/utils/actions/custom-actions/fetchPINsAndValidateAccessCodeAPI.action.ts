import { Page } from '@playwright/test';
// eslint-disable-next-line import/no-named-as-default
import Axios from 'axios';

import { SHORT_TIMEOUT, VERY_SHORT_TIMEOUT, actionRetries } from '../../../../../../playwright.config';
import {
  createCaseEventTokenApiData,
  fetchPINsApiData,
  submitCaseApiData,
  validateAccessCodeApiData,
} from '../../../data/api-data';
import { getCaseApiData } from '../../../data/api-data/getCase.api.data';
import { IAction } from '../../interfaces';

export type PinUser = {
  pin: string;
  nameKnown?: boolean;
  firstName: string;
  lastName: string;
  address: string;
  [k: string]: any;
};

export let pins: string[] = [];
export let firstName: string = '';
export let lastName: string = '';
export let address: string = '';
export let pinUsers: PinUser[] = [];
export let selectedPinUser: PinUser | undefined;

function hasKnownDefendantDetails(pinUser: PinUser): boolean {
  return pinUser.nameKnown ?? Boolean(pinUser.firstName || pinUser.lastName);
}

function setSelectedPinUser(pinUser: PinUser | undefined): PinUser | undefined {
  selectedPinUser = pinUser;
  firstName = pinUser?.firstName ?? '';
  lastName = pinUser?.lastName ?? '';
  address = pinUser?.address ?? '';
  return selectedPinUser;
}

export function getSelectedPinUser(): PinUser | undefined {
  return selectedPinUser;
}

export function getPinUsersInClaimOrder(): PinUser[] {
  const payload = submitCaseApiData.submitCasePayload;
  const defendants = [payload.defendant1, ...(payload.additionalDefendants ?? []).map(defendant => defendant.value)];

  return defendants.map(defendant => {
    const pinUser = pinUsers.find(
      user => user.firstName === defendant.firstName && user.lastName === defendant.lastName
    );
    if (!pinUser) {
      throw new Error(`Could not find PIN user for defendant ${defendant.firstName} ${defendant.lastName}`);
    }
    return pinUser;
  });
}

export const getSelectedDefendantNumber = (): number => {
  const selectedUser = getSelectedPinUser();
  if (!selectedUser) {
    throw new Error('No selected PIN user available');
  }
  const defendantIndex = getPinUsersInClaimOrder().findIndex(
    defendant => defendant.firstName === selectedUser.firstName && defendant.lastName === selectedUser.lastName
  );
  if (defendantIndex === -1) {
    throw new Error(
      `Could not find selected defendant ${selectedUser.firstName} ${selectedUser.lastName} in submitCasePayload`
    );
  }
  return defendantIndex + 1;
};

export function selectPinUserByDefendantDetails(detailsKnown: boolean): PinUser | undefined {
  const matchingPinUser = pinUsers.find(pinUser => hasKnownDefendantDetails(pinUser) === detailsKnown) ?? pinUsers[0];
  return setSelectedPinUser(matchingPinUser);
}

export function selectPinUserByIndex(index: number): PinUser | undefined {
  return setSelectedPinUser(pinUsers[index]);
}

export function selectPinUserByName(firstNameValue: string, lastNameValue: string): PinUser | undefined {
  const matchingPinUser = pinUsers.find(
    pinUser =>
      pinUser.firstName?.trim().toLowerCase() === firstNameValue.trim().toLowerCase() &&
      pinUser.lastName?.trim().toLowerCase() === lastNameValue.trim().toLowerCase()
  );
  return setSelectedPinUser(matchingPinUser);
}

function getDefaultPinUser(): PinUser | undefined {
  const hasUnknownDefendant = pinUsers.some(pinUser => !hasKnownDefendantDetails(pinUser));
  return hasUnknownDefendant ? selectPinUserByDefendantDetails(false) : setSelectedPinUser(pinUsers[0]);
}

function updatePinUsers(responseData: Record<string, any>): void {
  pins = Object.keys(responseData);
  pinUsers = pins.map(pin => {
    const pinData = responseData[pin];
    const addressObj = pinData.address;
    let formattedAddress = '';
    if (addressObj) {
      const { AddressLine1, AddressLine2, AddressLine3, PostTown, County, PostCode } = addressObj;
      formattedAddress = [AddressLine1, AddressLine2, AddressLine3, PostTown, County, PostCode]
        .filter(value => value && typeof value === 'string' && value.trim() !== '')
        .join(', ');
    }
    return {
      pin,
      nameKnown:
        typeof pinData.nameKnown === 'string'
          ? pinData.nameKnown === 'YES'
          : Boolean(pinData.firstName || pinData.lastName),
      firstName: pinData.firstName,
      lastName: pinData.lastName,
      address: formattedAddress,
    };
  });
  getDefaultPinUser();
}

export async function getPinUserAt(index: number, timeoutMs = SHORT_TIMEOUT * actionRetries): Promise<PinUser> {
  const fetchPinsApi = Axios.create(fetchPINsApiData.fetchPINSApiInstance());
  const pollInterval = SHORT_TIMEOUT;
  const start = Date.now();
  while (pinUsers.length <= index && Date.now() - start < timeoutMs) {
    const response = await fetchPinsApi.get(fetchPINsApiData.fetchPINsApiEndPoint());
    updatePinUsers(response.data);
    if (pinUsers.length > index) {
      break;
    }
    await new Promise(res => setTimeout(res, pollInterval));
  }
  if (pinUsers.length <= index) {
    throw new Error(`Expected pinUsers[${index}] to be populated within ${timeoutMs}ms but found ${pinUsers.length}`);
  }
  return pinUsers[index] as PinUser;
}

// Resolves with the number of defendants on the issued case: pcs-api generates one PIN per defendant.
async function waitUntilCaseIssued(): Promise<number> {
  const getCaseApi = Axios.create(createCaseEventTokenApiData.createCaseApiInstance());
  const maxRetries = actionRetries;
  const delayMs = SHORT_TIMEOUT;
  let caseStatus = '';

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const response = await getCaseApi.get(getCaseApiData.getCaseApiEndPoint());
    caseStatus = String(response?.data?.state).trim().toUpperCase();

    if (caseStatus === 'CASE_ISSUED') {
      const allDefendants = response?.data?.data?.allDefendants;
      return Array.isArray(allDefendants) && allDefendants.length > 0 ? allDefendants.length : 1;
    }

    if (attempt < maxRetries) {
      await new Promise(res => setTimeout(res, delayMs));
    }
  }
  throw new Error(`Case is not ISSUED. Last observed status: ${caseStatus || 'UNKNOWN'}`);
}

export class FetchPINsAndValidateAccessCodeAPIAction implements IAction {
  async execute(page: Page, action: string): Promise<void> {
    const actionsMap = new Map<string, () => Promise<void>>([
      ['fetchPINsAPI', () => this.fetchPINsAPI()],
      ['validateAccessCodeAPI', () => this.validateAccessCodeAPI()],
    ]);
    const actionToPerform = actionsMap.get(action);
    if (!actionToPerform) {
      throw new Error(`No action found for '${action}'`);
    }
    await actionToPerform();
  }

  private async fetchPINsAPI(): Promise<void> {
    const fetchPinsApi = Axios.create(fetchPINsApiData.fetchPINSApiInstance());
    const expectedPins = await waitUntilCaseIssued();

    // pcs-api generates PINs in one background task per defendant, so they appear one at a time.
    // Wait for every defendant's PIN, not just the first, or later name lookups miss a defendant.
    const maxRetries = actionRetries * 2 + 4;
    const delayMs = SHORT_TIMEOUT;
    let pinCount = 0;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const response = await fetchPinsApi.get(fetchPINsApiData.fetchPINsApiEndPoint());
      pinCount = Object.keys(response.data).length;
      if (pinCount >= expectedPins) {
        updatePinUsers(response.data);
        return;
      }
      await new Promise(res => setTimeout(res, delayMs));
    }
    throw new Error(
      `Expected ${expectedPins} PINs (one per defendant) once case reached CASE_ISSUED but found ${pinCount}`
    );
  }

  private async validateAccessCodeAPI(): Promise<void> {
    const validateApi = Axios.create(validateAccessCodeApiData.validateAccessCodeApiInstance());
    const unknownPinUser = pinUsers.find((u: PinUser) => {
      const missingName = !u.firstName || !u.lastName;
      const missingAddress = !u.address || (typeof u.address === 'string' && u.address.trim() === '');
      return missingName || missingAddress;
    });

    if (unknownPinUser && unknownPinUser.pin) {
      process.env.VALIDATE_ACCESS_CODE = unknownPinUser.pin;
      console.info(`Using unknown defendant PIN: ${unknownPinUser.pin}`);
    }

    const accessCode =
      process.env.VALIDATE_ACCESS_CODE && process.env.VALIDATE_ACCESS_CODE !== ''
        ? process.env.VALIDATE_ACCESS_CODE
        : pins?.[0];

    if (!accessCode) {
      throw new Error('No access code available for validation');
    }
    const maxRetries = actionRetries;
    const delayMs = VERY_SHORT_TIMEOUT;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const response = await validateApi.post(validateAccessCodeApiData.validateAccessCodeApiEndPoint(), {
          accessCode,
        });
        if (response.status === 200) {
          return;
        }
      } catch (error: unknown) {
        if (attempt === maxRetries) {
          if (Axios.isAxiosError(error)) {
            throw error;
          }
          throw new Error('Validate access code failed unexpectedly after retries.');
        }
      }
      await new Promise(res => setTimeout(res, delayMs));
    }
    throw new Error('Validate access code API failed after multiple retries');
  }
}
