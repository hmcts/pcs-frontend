/**
 * CCD Case Service
 *
 * This service manages interactions with the CCD (Case and Case Data) backend.
 *
 * CCD Event Lifecycle Pattern: START → SUBMIT
 * ============================================
 *
 * All CCD case modifications follow a two-phase pattern:
 *
 * 1. START Phase: Request permission to modify the case
 *    - Endpoint: GET /cases/{id}/event-triggers/{eventId}
 *    - Returns: Event token (required for security) + current case data
 *    - Purpose: CCD validates user permissions and generates a one-time token
 *
 * 2. SUBMIT Phase: Submit changes to the case
 *    - Endpoint: POST /cases/{id}/events
 *    - Requires: Event token from START phase
 *    - Sends: Incremental changes only (e.g., just firstName/lastName)
 *    - Returns: Merged case data (CCD deep-merges our changes with existing data)
 *
 * Why Both Calls Are Necessary:
 * - START is mandatory for CCD security/validation (cannot be skipped)
 * - SUBMIT response contains authoritative merged data from backend
 * - Backend performs deep merge: existing data + our changes = merged result
 * - Cannot predict merge result client-side (backend may add timestamps, IDs, etc.)
 *
 * Example Flow:
 * 1. START returns: { token: "abc123", case_data: { firstName: "John", lastName: "Doe" } }
 * 2. We submit: { firstName: "Jane" }
 * 3. SUBMIT returns: { firstName: "Jane", lastName: "Doe" } ← Backend merged
 */
import { AxiosError } from 'axios';
import config from 'config';

import { ClientContextHeaders } from '../../types/global';
import { CallbackRejectedError, HTTPError } from '../HttpError';

import { http } from '@modules/http';
import { Logger } from '@modules/logger';
import { GenAppType, MakeAnApplicationResponse } from '@services/ccdCase.interface';
import type { CcdCase, CcdCaseData, CcdPartySupportEntry, StartCallbackData } from '@services/ccdCase.interface';
import type { CitizenPossessionClaim } from '@services/citizenPossessionClaim.interface';
import type { CcdFlags } from '@services/cuiRa/cuiRa.interface';
import type {
  DashboardNotification,
  DashboardRelatedApplication,
  DashboardTaskGroup,
} from '@services/dashboard.interface';
import { sanitiseCaseReference } from '@utils/caseReference';
import {
  formatAddress,
  unwrapNotifications,
  unwrapRelatedApplications,
  unwrapTaskGroups,
} from '@utils/ccdDashboardUtils';

const logger = Logger.getLogger('ccdCaseService');

interface EventTokenResponse {
  token: string;
}

export interface RelatedApplication {
  id: string;
  type?: GenAppType;
  applicationSubmittedDate?: string;
}

export interface TransformedDashboardData {
  notifications: DashboardNotification[];
  taskGroups: DashboardTaskGroup[];
  propertyAddress: string | undefined;
  relatedApplications: DashboardRelatedApplication[];
}

function getBaseUrl(): string {
  return config.get('ccd.url');
}

function getCaseTypeId(): string {
  return config.get('ccd.caseTypeId');
}

export type CaseHeaders = {
  headers: {
    Authorization: string;
    experimental: boolean;
    Accept: string;
    'Content-Type': string;
    'Client-Context'?: string;
  };
};

function getCaseHeaders(token: string): CaseHeaders {
  return {
    headers: {
      Authorization: `Bearer ${token}`,
      experimental: true,
      Accept: '*/*',
      'Content-Type': 'application/json',
    },
  };
}

interface CcdErrorResponseData {
  callbackErrors?: string[];
  callbackWarnings?: string[];
  exception?: string;
  message?: string;
}

function isAccessDeniedCallbackFailure(
  status: number | undefined,
  responseData: CcdErrorResponseData | undefined
): boolean {
  if (status !== 502 || !responseData) {
    return false;
  }

  const exception = responseData.exception ?? '';
  const message = responseData.message ?? '';

  return (
    exception.includes('CallbackException') &&
    message.includes('Callback to service has been unsuccessful') &&
    message.includes('about-to-start')
  );
}

function convertAxiosErrorToHttpError(error: unknown, context: string): HTTPError {
  // HttpService throws HTTPError(401) directly for user-token 401s - propagate as-is
  if (error instanceof HTTPError) {
    return error;
  }

  const axiosError = error as AxiosError;
  const status = axiosError.response?.status;
  const rawBody: unknown = axiosError.response?.data;
  const responseData = rawBody as CcdErrorResponseData | undefined;
  // Every CCD URL carries the case reference, so take it from the request that failed rather
  // than threading it through each call site. Logged as a field: the span exception picks it up.
  const caseReference = /\/cases\/(\d{16})/.exec(axiosError.config?.url ?? '')?.[1];

  logger.error(`Error in ${context}: ${axiosError.message}`, { caseReference });
  if (rawBody) {
    // CCD error bodies can carry case data - log only what identifies the failure. `details` is
    // left out deliberately: it echoes the submitted field values.
    const summary =
      typeof rawBody === 'string'
        ? `body=${rawBody.slice(0, 200)}`
        : `message=${responseData?.message ?? 'none'} exception=${responseData?.exception ?? 'none'}`;
    logger.error(`Error response from CCD in ${context}: status=${status ?? 'unknown'} ${summary}`, {
      caseReference,
    });
  }

  if (status === 403) {
    return new HTTPError('Not authorised to access CCD case service', 403);
  }

  if (isAccessDeniedCallbackFailure(status, responseData)) {
    return new HTTPError('Access denied', 403);
  }

  const callbackMessages = [...(responseData?.callbackErrors ?? []), ...(responseData?.callbackWarnings ?? [])];
  if (callbackMessages.length > 0) {
    return new CallbackRejectedError(callbackMessages, status || 422);
  }

  const retryAfterHeader = axiosError.response?.headers?.['retry-after'];
  const retryAfter =
    status && [502, 503, 504, 429].includes(status) && typeof retryAfterHeader === 'string'
      ? retryAfterHeader
      : undefined;

  return new HTTPError(`CCD case service error: ${axiosError.message || 'Unknown error'}`, status || 500, retryAfter);
}

// Read endpoints coerce 400/404 to a 403 so the client sees an access-denied page
// rather than leaking case existence (404 -> pageNotFound) or a bad-request.
function convertReadErrorToHttpError(error: unknown, context: string): HTTPError {
  const httpError = convertAxiosErrorToHttpError(error, context);
  if (httpError.status === 400 || httpError.status === 404) {
    return new HTTPError('Access denied', 403);
  }
  return httpError;
}

/**
 * START Phase: Get event token from CCD
 *
 * This is the first phase of the CCD event lifecycle.
 * CCD validates permissions and returns a one-time event token.
 *
 * Note: The response also includes current case data, but we don't use it
 * because the SUBMIT phase returns the authoritative merged data.
 *
 * @param userToken - User's OIDC access token
 * @param url - CCD event trigger URL
 * @returns Event token for SUBMIT phase
 */
async function getEventToken(userToken: string, url: string, timeout?: number): Promise<string> {
  try {
    logger.info(`Calling getEventToken with URL: ${url}`);
    const response = await http.get<EventTokenResponse>(url, { ...getCaseHeaders(userToken), timeout });
    return response.data.token;
  } catch (error) {
    throw convertAxiosErrorToHttpError(error, 'getEventToken');
  }
}

/**
 * SUBMIT Phase: Submit changes to CCD
 *
 * This is the second phase of the CCD event lifecycle.
 * Submits incremental changes (only modified fields) and receives merged result.
 *
 * CCD performs deep merge server-side:
 * - Existing case data + our incremental changes = merged result
 * - Only send changed fields (e.g., just firstName/lastName, not entire case)
 * - Backend preserves all other fields unchanged
 *
 * @param userToken - User's OIDC access token
 * @param url - CCD events URL
 * @param eventId - CCD event identifier (e.g., 'respondPossessionClaim')
 * @param eventToken - One-time token from START phase
 * @param data - Incremental changes only (not full case data)
 * @returns Merged case data from CCD (authoritative source of truth)
 */
async function submitEvent(
  userToken: string,
  url: string,
  eventId: string,
  eventToken: string,
  data: CcdCaseData | Record<string, unknown>,
  timeout?: number
): Promise<CcdCase> {
  const payload = {
    data: data as Record<string, unknown>,
    event: {
      id: eventId,
      summary: `Citizen ${eventId} summary`,
      description: `Citizen ${eventId} description`,
    },
    event_token: eventToken,
    ignore_warning: false,
  };

  try {
    logger.info(`Calling submitEvent with URL: ${url}, eventId: ${eventId}`);
    const response = await http.post<CcdCase>(url, payload, { ...getCaseHeaders(userToken), timeout });
    return response.data;
  } catch (error) {
    throw convertAxiosErrorToHttpError(error, 'submitEvent');
  }
}

export const DEFENDANT_SUPPORT_EVENT_ID = 'requestSupport';

export const CITIZEN_CREATE_POSSESSION_CLAIM_EVENT_ID = 'citizenCreatePossessionClaim';

/** The longest each of the create event's two CCD calls may take, so a stuck creation fails rather than hangs. */
const CREATE_POSSESSION_CLAIM_TIMEOUT_MS = 30_000;

/** What the citizen create event takes: the property and eligibility answers, inside the claim pcs-api starts. */
export interface CitizenCreatePossessionClaimData {
  citizenPossessionClaim: Required<Pick<CitizenPossessionClaim, 'propertyAddress' | 'eligibility'>>;
}

export interface DefendantSupport {
  partyId: string;
  supportFlags?: CcdFlags;
}

interface DefendantSupportStart extends DefendantSupport {
  eventToken: string;
}

/**
 * START the citizen `requestSupport` event. pcs-api's about-to-start narrows `partySupport` to the
 * defendant parties the logged-in user owns, so for a citizen defendant it holds their own party id
 * and that party's current external flags
 */
async function startDefendantSupport(userToken: string, caseId: string): Promise<DefendantSupportStart> {
  const eventUrl = `${getBaseUrl()}/cases/${caseId}/event-triggers/${DEFENDANT_SUPPORT_EVENT_ID}?ignore-warning=false`;

  try {
    const response = await http.get<StartCallbackData>(eventUrl, getCaseHeaders(userToken));

    const partySupport = (response.data.case_details?.case_data?.partySupport ?? []).filter(entry => entry?.id);
    const [party] = partySupport;
    if (!party) {
      throw new HTTPError('No defendant party eligible for support on this case', 403);
    }
    // Your Support is citizen-only: citizenOnlyStepsAccessMiddleware keeps legal representatives off every
    // route that reaches here, and a citizen defendant owns exactly one party. More than one entry can
    // therefore only mean malformed data or a bypassed guard, and choosing one could attach flags to the
    // wrong defendant, so refuse rather than guess.
    if (partySupport.length > 1) {
      logger.error(`Case ${caseId}: user owns ${partySupport.length} support parties; refusing to choose one`);
      throw new HTTPError('More than one defendant party eligible for support on this case', 403);
    }

    return { eventToken: response.data.token, partyId: party.id, supportFlags: party.value?.supportFlags };
  } catch (error) {
    throw convertReadErrorToHttpError(error, 'startDefendantSupport');
  }
}

interface CaseSearchResponse {
  total?: number;
  cases?: { id?: number | string; state?: string }[];
}

interface CaseUserRolesResponse {
  case_users?: { case_id?: string; user_id?: string; case_role?: string }[];
}

/** The case role CCD grants the citizen who creates a case. */
export const CASE_CREATOR_ROLE = '[CREATOR]';

/** The most cases the user's own case search returns. */
export const OWN_CASES_SEARCH_SIZE = 100;

export const ccdCaseService = {
  /**
   * The references of the signed-in user's own PCS cases in `state`, newest first, from CCD's case search. CCD only
   * returns cases the user can read, which for a citizen are those they hold a case role on.
   */
  async searchOwnCasesInState(accessToken: string, state: string, size = 1): Promise<string[]> {
    const url = `${getBaseUrl()}/searchCases?ctid=${encodeURIComponent(getCaseTypeId())}`;
    const query = {
      query: { bool: { filter: [{ match: { state } }] } },
      sort: [{ created_date: { order: 'desc' } }],
      size,
    };
    try {
      const response = await http.post<CaseSearchResponse>(url, query, getCaseHeaders(accessToken));
      return (response.data.cases ?? [])
        .filter(found => found.id !== undefined && (found.state === undefined || found.state === state))
        .map(found => String(found.id));
    } catch (error) {
      throw convertAxiosErrorToHttpError(error, 'searchOwnCasesInState');
    }
  },

  /**
   * The references of every PCS case the signed-in user holds any case role on, in any state, newest first. For a
   * citizen that includes the cases they are a defendant in.
   */
  async searchOwnCases(accessToken: string, size = OWN_CASES_SEARCH_SIZE): Promise<string[]> {
    const url = `${getBaseUrl()}/searchCases?ctid=${encodeURIComponent(getCaseTypeId())}`;
    const query = {
      query: { match_all: {} },
      sort: [{ created_date: { order: 'desc' } }],
      size,
    };
    try {
      const response = await http.post<CaseSearchResponse>(url, query, getCaseHeaders(accessToken));
      return (response.data.cases ?? []).filter(found => found.id !== undefined).map(found => String(found.id));
    } catch (error) {
      throw convertAxiosErrorToHttpError(error, 'searchOwnCases');
    }
  },

  /**
   * The cases among `caseIds` on which `userId` holds the [CREATOR] role, in the order given. CCD answers a citizen
   * only when `userId` is their own.
   */
  async filterCasesCreatedBy(accessToken: string, userId: string, caseIds: string[]): Promise<string[]> {
    if (!userId || caseIds.length === 0) {
      return [];
    }
    const url = `${getBaseUrl()}/case-users/search`;
    try {
      const response = await http.post<CaseUserRolesResponse>(
        url,
        { case_ids: caseIds, user_ids: [userId] },
        getCaseHeaders(accessToken)
      );
      const created = new Set(
        (response.data.case_users ?? [])
          .filter(assignment => assignment.case_role === CASE_CREATOR_ROLE && assignment.user_id === userId)
          .map(assignment => String(assignment.case_id))
      );
      return caseIds.filter(caseId => created.has(caseId));
    } catch (error) {
      throw convertAxiosErrorToHttpError(error, 'filterCasesCreatedBy');
    }
  },

  async getCaseByIdForEvent(
    accessToken: string,
    caseId: string,
    eventId: string = 'respondPossessionClaim',
    clientContextHeaders?: ClientContextHeaders
  ): Promise<CcdCase> {
    const safeCaseId = sanitiseCaseReference(caseId);
    if (!safeCaseId) {
      throw new HTTPError('Invalid case reference format', 404);
    }

    const eventUrl = `${getBaseUrl()}/cases/${safeCaseId}/event-triggers/${eventId}?ignore-warning=false`;

    try {
      logger.info(`Validating case access for caseId: ${safeCaseId}, eventId: ${eventId}`);
      const caseHeaders: CaseHeaders = getCaseHeaders(accessToken);

      if (clientContextHeaders) {
        caseHeaders.headers['Client-Context'] = JSON.stringify(clientContextHeaders);
      }

      const response = await http.get<StartCallbackData>(eventUrl, caseHeaders);
      logger.info(`Case access validated successfully for caseId: ${safeCaseId}`);

      const caseData: CcdCaseData = response.data.case_details?.case_data ?? {};

      return {
        id: safeCaseId,
        data: caseData,
      };
    } catch (error) {
      throw convertReadErrorToHttpError(error, 'getCaseByIdForEvent');
    }
  },

  /**
   * Starts an event, for a later `submitCaseEvent` with the token it returns. CCD passes the client
   * context on to the event's start, as it passes no parameters.
   */
  async startCaseEvent(
    accessToken: string,
    caseId: string,
    eventId: string,
    clientContext?: ClientContextHeaders
  ): Promise<CcdCase & { eventToken: string }> {
    const safeCaseId = sanitiseCaseReference(caseId);
    if (!safeCaseId) {
      throw new HTTPError('Invalid case reference format', 404);
    }

    try {
      const caseHeaders = getCaseHeaders(accessToken);
      if (clientContext) {
        caseHeaders.headers['Client-Context'] = JSON.stringify(clientContext);
      }
      const response = await http.get<StartCallbackData>(
        `${getBaseUrl()}/cases/${safeCaseId}/event-triggers/${eventId}?ignore-warning=false`,
        caseHeaders
      );
      return { id: safeCaseId, data: response.data.case_details?.case_data ?? {}, eventToken: response.data.token };
    } catch (error) {
      throw convertReadErrorToHttpError(error, 'startCaseEvent');
    }
  },

  async getCaseById(accessToken: string, caseId: string): Promise<CcdCase> {
    const safeCaseId = sanitiseCaseReference(caseId);
    if (!safeCaseId) {
      throw new HTTPError('Invalid case reference format', 404);
    }

    const caseUrl = `${getBaseUrl()}/cases/${safeCaseId}`;

    try {
      logger.debug(`Fetching case by id for read view: ${safeCaseId}`);
      const response = await http.get<CcdCase>(caseUrl, getCaseHeaders(accessToken));
      const caseData = response.data.data ?? {};

      return {
        id: String(response.data.id ?? safeCaseId),
        data: caseData,
        ...(response.data.state ? { state: response.data.state } : {}),
      };
    } catch (error) {
      throw convertReadErrorToHttpError(error, 'getCaseById');
    }
  },

  /**
   * Creates a private landlord's possession claim through the case-type-level citizen create event. The
   * creating citizen holds the case's [CREATOR] role as soon as CCD answers.
   */
  async createPossessionClaim(accessToken: string, data: CitizenCreatePossessionClaimData): Promise<CcdCase> {
    const eventUrl = `${getBaseUrl()}/case-types/${getCaseTypeId()}/event-triggers/${CITIZEN_CREATE_POSSESSION_CLAIM_EVENT_ID}`;
    const eventToken = await getEventToken(accessToken, eventUrl, CREATE_POSSESSION_CLAIM_TIMEOUT_MS);

    const url = `${getBaseUrl()}/case-types/${getCaseTypeId()}/cases`;
    return submitEvent(
      accessToken,
      url,
      CITIZEN_CREATE_POSSESSION_CLAIM_EVENT_ID,
      eventToken,
      { ...data },
      CREATE_POSSESSION_CLAIM_TIMEOUT_MS
    );
  },

  /**
   * Submit a case to CCD (finalize draft)
   *
   * Follows CCD's two-phase START → SUBMIT pattern.
   * Transitions case from DRAFT to SUBMITTED state.
   *
   * @param accessToken - User's OIDC access token
   * @param ccdCase - Case to submit
   * @returns Submitted case data from CCD
   */
  async submitCase(accessToken: string | undefined, ccdCase: CcdCase): Promise<CcdCase> {
    if (!ccdCase.id) {
      throw new HTTPError('Cannot SUBMIT Case, CCD Case Not found', 500);
    }

    // Phase 1: START - Get event token
    const eventUrl = `${getBaseUrl()}/cases/${ccdCase.id}/event-triggers/citizenSubmitApplication`;
    const eventToken = await getEventToken(accessToken || '', eventUrl);

    // Phase 2: SUBMIT - Finalize case submission
    const url = `${getBaseUrl()}/cases/${ccdCase.id}/events`;
    return submitEvent(accessToken || '', url, 'citizenSubmitApplication', eventToken, ccdCase.data);
  },

  async submitResponseToClaim(accessToken: string | undefined, ccdCase: CcdCase): Promise<CcdCase> {
    if (!ccdCase.id) {
      throw new HTTPError('Cannot Submit Response to Case, CCD Case Not found', 500);
    }
    const eventUrl = `${getBaseUrl()}/cases/${ccdCase.id}/event-triggers/respondPossessionClaim`;
    const eventToken = await getEventToken(accessToken || '', eventUrl);
    const url = `${getBaseUrl()}/cases/${ccdCase.id}/events`;

    return submitEvent(accessToken || '', url, 'respondPossessionClaim', eventToken, ccdCase.data);
  },

  async submitGeneralApplication(
    accessToken: string | undefined,
    ccdCase: CcdCase
  ): Promise<MakeAnApplicationResponse> {
    if (!ccdCase.id) {
      throw new HTTPError('Cannot submit general application, case ID not specified', 500);
    }

    const eventId = 'makeAnApplication';
    const eventUrl = `${getBaseUrl()}/cases/${ccdCase.id}/event-triggers/${eventId}`;
    const eventToken = await getEventToken(accessToken || '', eventUrl);
    const url = `${getBaseUrl()}/cases/${ccdCase.id}/events`;

    return submitEvent(accessToken || '', url, eventId, eventToken, ccdCase.data).then(responseData => {
      const confirmationBodyJson = responseData.after_submit_callback_response?.confirmation_body;
      if (confirmationBodyJson) {
        return JSON.parse(confirmationBodyJson) as MakeAnApplicationResponse;
      } else {
        throw new HTTPError('No confirmation body found in response data', 500);
      }
    });
  },

  async submitUploadDocuments(accessToken: string | undefined, ccdCase: CcdCase): Promise<CcdCase> {
    if (!ccdCase.id) {
      throw new HTTPError('Cannot upload documents, case ID not specified', 500);
    }

    const eventId = 'uploadDocuments';
    const eventUrl = `${getBaseUrl()}/cases/${ccdCase.id}/event-triggers/${eventId}`;
    const eventToken = await getEventToken(accessToken || '', eventUrl);
    const url = `${getBaseUrl()}/cases/${ccdCase.id}/events`;

    return submitEvent(accessToken || '', url, eventId, eventToken, ccdCase.data);
  },

  /**
   * The logged-in defendant's party id and current external ("support") flags, read through the
   * requestSupport START callback.
   */
  async getDefendantSupport(accessToken: string | undefined, caseId: string): Promise<DefendantSupport> {
    const safeCaseId = sanitiseCaseReference(caseId);
    if (!safeCaseId) {
      throw new HTTPError('Invalid case reference format', 404);
    }

    const { partyId, supportFlags } = await startDefendantSupport(accessToken || '', safeCaseId);
    return { partyId, supportFlags };
  },

  /**
   * Write a defendant's support flags straight to their party via the citizen requestSupport event
   */
  async submitDefendantSupportFlags(
    accessToken: string | undefined,
    caseId: string,
    supportFlags: CcdFlags
  ): Promise<CcdCase> {
    const safeCaseId = sanitiseCaseReference(caseId);
    if (!safeCaseId) {
      throw new HTTPError('Invalid case reference format', 404);
    }

    const { eventToken, partyId } = await startDefendantSupport(accessToken || '', safeCaseId);
    const url = `${getBaseUrl()}/cases/${safeCaseId}/events`;
    const partySupport: CcdPartySupportEntry[] = [{ id: partyId, value: { supportFlags } }];

    return submitEvent(accessToken || '', url, DEFENDANT_SUPPORT_EVENT_ID, eventToken, { partySupport });
  },

  /** Submits an event with the token from the `startCaseEvent` the change was based on. */
  async submitCaseEvent(
    accessToken: string,
    caseId: string,
    eventId: string,
    eventToken: string,
    data: Record<string, unknown>
  ): Promise<CcdCase> {
    const safeCaseId = sanitiseCaseReference(caseId);
    if (!safeCaseId) {
      throw new HTTPError('Invalid case reference format', 404);
    }
    return submitEvent(accessToken, `${getBaseUrl()}/cases/${safeCaseId}/events`, eventId, eventToken, data);
  },

  async getExistingCaseData(
    accessToken: string | undefined,
    ccdCaseId: string,
    clientContextHeaders?: ClientContextHeaders
  ): Promise<StartCallbackData> {
    const eventUrl = `${getBaseUrl()}/cases/${ccdCaseId}/event-triggers/respondPossessionClaim?ignore-warning=false`;
    logger.info('getExistingCaseData event URL', { eventUrl });

    const caseHeaders: CaseHeaders = getCaseHeaders(accessToken || '');
    if (clientContextHeaders) {
      caseHeaders.headers['Client-Context'] = JSON.stringify(clientContextHeaders);
    }

    try {
      const response = await http.get<StartCallbackData>(eventUrl, caseHeaders);
      return response.data;
    } catch (error) {
      throw convertReadErrorToHttpError(error, 'getExistingCaseDataError');
    }
  },

  async updateDraft(
    draftEvent: { id: string; pageId: string },
    accessToken: string | undefined,
    caseId: string,
    data: Record<string, unknown>,
    clientContextHeaders?: ClientContextHeaders
  ): Promise<CcdCase> {
    if (!caseId) {
      throw new HTTPError('Cannot UPDATE draft, Case Id not specified', 500);
    }

    const ccdPageId = `${draftEvent.id}${draftEvent.pageId}`;
    const url = `${getBaseUrl()}/case-types/${getCaseTypeId()}/validate?pageId=${ccdPageId}`;

    const payload = {
      event: {
        id: draftEvent.id,
        summary: `Citizen ${draftEvent.id} draft save summary`,
        description: `Citizen ${draftEvent.id} draft save description`,
      },
      case_reference: caseId,
      event_data: data,
      ignore_warning: false,
    };

    const caseHeaders: CaseHeaders = getCaseHeaders(accessToken || '');

    if (clientContextHeaders) {
      caseHeaders.headers['Client-Context'] = JSON.stringify(clientContextHeaders);
    }

    try {
      const response = await http.post<{ data: CcdCaseData }>(url, payload, caseHeaders);
      return {
        id: caseId,
        data: response.data?.data ?? {},
      };
    } catch (error) {
      throw convertAxiosErrorToHttpError(error, `save draft ${draftEvent.id}`);
    }
  },

  async getDashboardView(accessToken: string, caseId: string): Promise<TransformedDashboardData> {
    const eventUrl = `${getBaseUrl()}/cases/${caseId}/event-triggers/dashboardView?ignore-warning=false`;
    try {
      const response = await http.get<StartCallbackData>(eventUrl, getCaseHeaders(accessToken));
      const raw = response.data.case_details?.case_data?.dashboardData ?? {};

      const notifications = unwrapNotifications(raw.notifications);
      const taskGroups = unwrapTaskGroups(raw.taskGroups);
      const relatedApplications = unwrapRelatedApplications(raw.relatedApplications);

      return { notifications, taskGroups, propertyAddress: formatAddress(raw.propertyAddress), relatedApplications };
    } catch (error) {
      throw convertReadErrorToHttpError(error, 'getDashboardView');
    }
  },
};
