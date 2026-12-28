import config from 'config';

import { HTTPError } from '../../../main/HttpError';
import { ClientContextHeaders } from '../../../types/global';

import { http } from '@modules/http';
import { CcdCase, CitizenGenAppRequest, GenAppState, GenAppType } from '@services/ccdCase.interface';
import { ccdCaseService } from '@services/ccdCaseService';
import type { CcdFlags } from '@services/cuiRa/cuiRa.interface';

jest.mock('config');
jest.mock('@modules/http');
jest.mock('@modules/logger', () => {
  const logger = { error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() };
  return { Logger: { getLogger: () => logger } };
});

const mockPost = http.post as jest.Mock;
const mockGet = http.get as jest.Mock;
const mockLoggerError = (
  jest.requireMock('@modules/logger') as { Logger: { getLogger: () => { error: jest.Mock } } }
).Logger.getLogger().error;

const accessToken = 'token';
const mockUrl = 'http://ccd.example.com';
const caseId = '1234567890123456';
const eventId = 'respondPossessionClaim';

(config.get as jest.Mock).mockImplementation(key => {
  if (key === 'ccd.url') {
    return mockUrl;
  }
  if (key === 'ccd.caseTypeId') {
    return 'PCS';
  }
});

describe('ccdCaseService', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getCaseByIdForEvent', () => {
    it('should retrieve case by ID for the given eventId', async () => {
      const mockCaseData = { applicantForename: 'John', applicantSurname: 'Doe' };

      mockGet.mockResolvedValue({
        data: {
          case_details: {
            case_data: mockCaseData,
          },
        },
      });

      const result = await ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId);

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}/event-triggers/${eventId}?ignore-warning=false`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
          }),
        })
      );
      expect(result).toEqual({
        id: caseId,
        data: mockCaseData,
      });
    });

    it('should retrieve case by ID with a custom eventId', async () => {
      const customEventId = 'customEvent';
      const mockCaseData = { applicantForename: 'Jane' };

      mockGet.mockResolvedValue({
        data: {
          case_details: {
            case_data: mockCaseData,
          },
        },
      });

      const result = await ccdCaseService.getCaseByIdForEvent(accessToken, caseId, customEventId);

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}/event-triggers/${customEventId}?ignore-warning=false`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
          }),
        })
      );
      expect(result).toEqual({
        id: caseId,
        data: mockCaseData,
      });
    });

    it('should return empty data object when case_details is missing', async () => {
      mockGet.mockResolvedValue({
        data: {},
      });

      const result = await ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId);

      expect(result).toEqual({
        id: caseId,
        data: {},
      });
    });

    it('should return empty data object when case_data is missing', async () => {
      mockGet.mockResolvedValue({
        data: {
          case_details: {},
        },
      });

      const result = await ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId);

      expect(result).toEqual({
        id: caseId,
        data: {},
      });
    });

    it('should throw HTTPError with 404 status for an invalid case id before calling CCD', async () => {
      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, '../evil', eventId)).rejects.toMatchObject({
        message: 'Invalid case reference format',
        status: 404,
      });
      expect(mockGet).not.toHaveBeenCalled();
    });

    it('logs what identifies a CCD failure without the response payload (HDPI-8953)', async () => {
      mockGet.mockRejectedValue({
        response: {
          status: 422,
          data: {
            message: 'Case data validation failed',
            exception: 'uk.gov.hmcts.ccd.endpoint.exceptions.ValidationException',
            details: { applicantForename: 'John', applicantSurname: 'Doe' },
          },
        },
        message: 'Request failed',
      });

      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow(HTTPError);

      const logged = mockLoggerError.mock.calls.map(([line]) => String(line)).join('\n');
      expect(logged).toContain(
        'status=422 message=Case data validation failed ' +
          'exception=uk.gov.hmcts.ccd.endpoint.exceptions.ValidationException'
      );
      expect(logged).not.toContain('John');
    });

    it('keeps the body of a CCD error that is not JSON, which has no message field', async () => {
      mockGet.mockRejectedValue({
        response: { status: 502, data: '<html>502 Bad Gateway</html>' },
        message: 'Request failed',
      });

      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow(HTTPError);

      const logged = mockLoggerError.mock.calls.map(([line]) => String(line)).join('\n');
      expect(logged).toContain('status=502 body=<html>502 Bad Gateway</html>');
    });

    it('reports which case failed, taken from the request URL', async () => {
      mockGet.mockRejectedValue({
        config: { url: `${mockUrl}/cases/${caseId}/event-triggers/${eventId}?ignore-warning=false` },
        response: { status: 502, data: { message: 'Callback failed' } },
        message: 'Request failed',
      });

      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow(HTTPError);

      expect(mockLoggerError).toHaveBeenCalledWith(expect.any(String), { caseReference: caseId });
    });

    it('leaves the case reference undefined when the failing request has no case in its URL', async () => {
      mockGet.mockRejectedValue({
        config: { url: `${mockUrl}/case-types/PCS` },
        response: { status: 500, data: { message: 'Boom' } },
        message: 'Request failed',
      });

      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow(HTTPError);

      expect(mockLoggerError).toHaveBeenCalledWith(expect.any(String), { caseReference: undefined });
    });

    it('should throw HTTPError with 403 status on unauthorized access', async () => {
      mockGet.mockRejectedValue({
        response: { status: 403, data: { message: 'Forbidden' } },
        message: 'Request failed',
      });

      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow('Not authorised');
    });

    it('should throw HTTPError with 403 status on case not found (404)', async () => {
      mockGet.mockRejectedValue({
        response: { status: 404, data: { message: 'Not found' } },
        message: 'Case not found',
      });

      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow('Access denied');
      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toMatchObject({
        status: 403,
      });
    });

    it('should throw HTTPError with 403 status on invalid case (400)', async () => {
      mockGet.mockRejectedValue({
        response: { status: 400, data: { message: 'Case ID is not valid' } },
        message: 'Bad request',
      });

      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow('Access denied');
      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toMatchObject({
        status: 403,
      });
    });

    it('should throw HTTPError on unexpected error', async () => {
      mockGet.mockRejectedValue(new Error('Network error'));

      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow(
        'CCD case service error'
      );
    });
  });

  describe('getCaseById read', () => {
    it('should retrieve read case data from data', async () => {
      const mockCaseData = { statementOfCase: ['document'] };

      mockGet.mockResolvedValue({
        data: {
          id: caseId,
          data: mockCaseData,
        },
      });

      const result = await ccdCaseService.getCaseById(accessToken, caseId);

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
          }),
        })
      );
      expect(result).toEqual({
        id: caseId,
        data: mockCaseData,
      });
    });

    it('should return empty data object when data is missing', async () => {
      mockGet.mockResolvedValue({
        data: {
          id: caseId,
        },
      });

      const result = await ccdCaseService.getCaseById(accessToken, caseId);

      expect(result).toEqual({
        id: caseId,
        data: {},
      });
    });

    it('should throw HTTPError with 404 status for an invalid case id before calling CCD', async () => {
      await expect(ccdCaseService.getCaseById(accessToken, '../evil')).rejects.toMatchObject({
        message: 'Invalid case reference format',
        status: 404,
      });
      expect(mockGet).not.toHaveBeenCalled();
    });

    it('should throw HTTPError with 403 status on case not found (404)', async () => {
      mockGet.mockRejectedValue({
        response: { status: 404, data: { message: 'Not found' } },
        message: 'Case not found',
      });

      await expect(ccdCaseService.getCaseById(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getCaseById(accessToken, caseId)).rejects.toThrow('Access denied');
      await expect(ccdCaseService.getCaseById(accessToken, caseId)).rejects.toMatchObject({ status: 403 });
    });

    it('should throw HTTPError with 403 status on invalid case (400)', async () => {
      mockGet.mockRejectedValue({
        response: { status: 400, data: { message: 'Case ID is not valid' } },
        message: 'Bad request',
      });

      await expect(ccdCaseService.getCaseById(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getCaseById(accessToken, caseId)).rejects.toThrow('Access denied');
      await expect(ccdCaseService.getCaseById(accessToken, caseId)).rejects.toMatchObject({ status: 403 });
    });

    it('maps 502 CallbackException from about-to-start callback to Access denied HTTPError', async () => {
      mockGet.mockRejectedValue({
        response: {
          status: 502,
          data: {
            exception: 'uk.gov.hmcts.ccd.endpoint.exceptions.CallbackException',
            status: 502,
            message:
              'Callback to service has been unsuccessful for event Dashboard view url https://pcs-api.example.com/callbacks/about-to-start?eventId=respondPossessionClaim caseTypeId PCS caseEvent Id respondPossessionClaim callbackType AboutToStart',
          },
        },
        message: 'Bad Gateway',
      });

      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getCaseByIdForEvent(accessToken, caseId, eventId)).rejects.toThrow('Access denied');
    });
  });

  describe('getExistingCaseData', () => {
    it('should retrieve existing case data from respondPossessionClaim event trigger', async () => {
      const mockCaseData = { defendantName: 'Jane Doe' };

      mockGet.mockResolvedValue({
        data: {
          case_details: {
            case_data: mockCaseData,
          },
        },
      });

      const result = await ccdCaseService.getExistingCaseData(accessToken, caseId);

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}/event-triggers/respondPossessionClaim?ignore-warning=false`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
          }),
        })
      );
      expect(result).toEqual({
        case_details: {
          case_data: mockCaseData,
        },
      });
    });

    it('should throw HTTPError with 403 status on case not found (404)', async () => {
      mockGet.mockRejectedValue({
        response: { status: 404, data: { message: 'Not found' } },
        message: 'Case not found',
      });

      await expect(ccdCaseService.getExistingCaseData(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getExistingCaseData(accessToken, caseId)).rejects.toThrow('Access denied');
      await expect(ccdCaseService.getExistingCaseData(accessToken, caseId)).rejects.toMatchObject({ status: 403 });
    });

    it('should throw HTTPError with 403 status on invalid case (400)', async () => {
      mockGet.mockRejectedValue({
        response: { status: 400, data: { message: 'Case ID is not valid' } },
        message: 'Bad request',
      });

      await expect(ccdCaseService.getExistingCaseData(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getExistingCaseData(accessToken, caseId)).rejects.toThrow('Access denied');
      await expect(ccdCaseService.getExistingCaseData(accessToken, caseId)).rejects.toMatchObject({ status: 403 });
    });

    it('should preserve direct 403 from CCD', async () => {
      mockGet.mockRejectedValue({
        response: { status: 403, data: { message: 'Forbidden' } },
        message: 'Request failed',
      });

      await expect(ccdCaseService.getExistingCaseData(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getExistingCaseData(accessToken, caseId)).rejects.toThrow('Not authorised');
    });

    it('maps 502 CallbackException from about-to-start callback to Access denied HTTPError', async () => {
      mockGet.mockRejectedValue({
        response: {
          status: 502,
          data: {
            exception: 'uk.gov.hmcts.ccd.endpoint.exceptions.CallbackException',
            status: 502,
            message:
              'Callback to service has been unsuccessful for event Respond to possession claim url https://pcs-api.example.com/callbacks/about-to-start?eventId=respondPossessionClaim caseTypeId PCS caseEvent Id respondPossessionClaim callbackType AboutToStart',
          },
        },
        message: 'Bad Gateway',
      });

      await expect(ccdCaseService.getExistingCaseData(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getExistingCaseData(accessToken, caseId)).rejects.toThrow('Access denied');
    });

    it('should retrieve case by ID with client context headers', async () => {
      const mockCaseData = { applicantForename: 'John', applicantSurname: 'Doe' };

      mockGet.mockResolvedValue({
        data: {
          case_details: {
            case_data: mockCaseData,
          },
        },
      });

      const clientContextHeaders: ClientContextHeaders = {
        selectedPartyId: 'abc',
      };

      const result = await ccdCaseService.getCaseByIdForEvent(
        accessToken,
        caseId,
        'respondPossessionClaim',
        clientContextHeaders
      );

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}/event-triggers/respondPossessionClaim?ignore-warning=false`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
            'Client-Context': '{"selectedPartyId":"abc"}',
          }),
        })
      );
      expect(result).toEqual({
        id: caseId,
        data: mockCaseData,
      });
    });
  });

  describe('createPossessionClaim', () => {
    const data = {
      citizenPossessionClaim: {
        propertyAddress: { AddressLine1: '1 High Street', PostTown: 'Luton', PostCode: 'LU1 1AB' },
        eligibility: {
          claimantType: 'PRIVATE_LANDLORD' as const,
          isTrespass: 'NO' as const,
          whoIsClaiming: 'MYSELF' as const,
        },
      },
    };

    it('starts and submits the citizen create event for the case type', async () => {
      mockGet.mockResolvedValue({ data: { token: 'event-token' } });
      mockPost.mockResolvedValue({ data: { id: '1777000000000001', data: {} } });

      const result = await ccdCaseService.createPossessionClaim(accessToken, data);

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/case-types/PCS/event-triggers/citizenCreatePossessionClaim`,
        expect.anything()
      );
      expect(mockPost).toHaveBeenCalledWith(
        `${mockUrl}/case-types/PCS/cases`,
        expect.objectContaining({
          data,
          event: expect.objectContaining({ id: 'citizenCreatePossessionClaim' }),
          event_token: 'event-token',
        }),
        expect.anything()
      );
      expect(result).toEqual({ id: '1777000000000001', data: {} });
    });

    it('gives each call of the create a timeout', async () => {
      mockGet.mockResolvedValue({ data: { token: 'event-token' } });
      mockPost.mockResolvedValue({ data: { id: '1777000000000001', data: {} } });
      await ccdCaseService.createPossessionClaim(accessToken, data);
      expect(mockGet.mock.calls[0][1]).toMatchObject({ timeout: 30_000 });
      expect(mockPost.mock.calls[0][2]).toMatchObject({ timeout: 30_000 });
    });

    it('reports pcs-api refusing the claim with its reasons', async () => {
      mockGet.mockResolvedValue({ data: { token: 'event-token' } });
      mockPost.mockRejectedValue({
        message: 'Unprocessable',
        response: { status: 422, data: { callbackErrors: ['PROPERTY_NOT_IN_ENGLAND'] } },
      });

      await expect(ccdCaseService.createPossessionClaim(accessToken, data)).rejects.toMatchObject({
        reasons: ['PROPERTY_NOT_IN_ENGLAND'],
        status: 422,
      });
    });
  });

  describe('createCaseFromPaper', () => {
    it('starts and submits the create event with the scan id as the case data', async () => {
      mockGet.mockResolvedValue({ data: { token: 'event-token' } });
      mockPost.mockResolvedValue({ data: { id: '1777000000000001', data: {} } });

      const result = await ccdCaseService.createCaseFromPaper(accessToken, '5d1e8c3a-7b2f-4a96-8e0d-3c4f9a1b6e27');

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/case-types/PCS/event-triggers/ext:createCaseFromPaper`,
        expect.anything()
      );
      expect(mockPost).toHaveBeenCalledWith(
        `${mockUrl}/case-types/PCS/cases`,
        expect.objectContaining({
          data: { paperScanId: '5d1e8c3a-7b2f-4a96-8e0d-3c4f9a1b6e27' },
          event: { id: 'ext:createCaseFromPaper' },
          event_token: 'event-token',
        }),
        expect.anything()
      );
      expect(result).toEqual({ id: '1777000000000001', data: {} });
    });

    it('reports pcs-api refusing the case with its reasons', async () => {
      mockGet.mockResolvedValue({ data: { token: 'event-token' } });
      mockPost.mockRejectedValue({
        message: 'Unprocessable',
        response: { status: 422, data: { callbackErrors: ['The postcode is not in England or Wales.'] } },
      });

      await expect(
        ccdCaseService.createCaseFromPaper(accessToken, '5d1e8c3a-7b2f-4a96-8e0d-3c4f9a1b6e27')
      ).rejects.toMatchObject({
        reasons: ['The postcode is not in England or Wales.'],
        status: 422,
      });
    });
  });

  describe('updateCase', () => {
    const draftEvent = { id: 'respondPossessionClaim', pageId: 'respondToPossessionDraftSavePage' };

    it('throws HTTPError if case id is missing', async () => {
      await expect(ccdCaseService.updateDraft(draftEvent, accessToken, '', { data: {} })).rejects.toThrow(HTTPError);

      await expect(ccdCaseService.updateDraft(draftEvent, accessToken, '', { data: {} })).rejects.toThrow(
        'Cannot UPDATE draft, Case Id not specified'
      );
    });
  });

  describe('submitGeneralApplication', () => {
    it('throws HTTPError if case id is missing', async () => {
      await expect(ccdCaseService.submitGeneralApplication(accessToken, { id: '', data: {} })).rejects.toThrow(
        HTTPError
      );
      await expect(ccdCaseService.submitGeneralApplication(accessToken, { id: '', data: {} })).rejects.toThrow(
        'Invalid case reference format'
      );
    });

    it('submits via a CCD event', async () => {
      const citizenGenAppRequest: CitizenGenAppRequest = { applicationType: GenAppType.ADJOURN };
      const ccdData: CcdCase = { id: caseId, data: { citizenGenAppRequest } };
      const eventToken = 'event token here';

      mockGet.mockResolvedValue({
        data: {
          token: eventToken,
        },
      });

      const expectedMakeAnApplicationResponse = {
        state: GenAppState.PENDING_GEN_APP_ISSUED,
        serviceRequestReference: 'SR-1234',
        feeAmount: 10.99,
      };

      mockPost.mockResolvedValue({
        data: {
          after_submit_callback_response: {
            confirmation_body: JSON.stringify(expectedMakeAnApplicationResponse),
          },
        },
      });

      const actualMakeAnApplicationResponse = await ccdCaseService.submitGeneralApplication(accessToken, ccdData);

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}/event-triggers/makeAnApplication`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
          }),
        })
      );

      expect(mockPost).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}/events`,
        {
          data: {
            citizenGenAppRequest,
          },
          event: {
            id: 'makeAnApplication',
          },
          event_token: eventToken,
          ignore_warning: false,
        },
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
          }),
        })
      );

      expect(actualMakeAnApplicationResponse).toEqual(expectedMakeAnApplicationResponse);
    });

    it('throws HTTPError if confirmation body is missing from response', async () => {
      const citizenGenAppRequest: CitizenGenAppRequest = { applicationType: GenAppType.ADJOURN };
      const ccdData: CcdCase = { id: caseId, data: { citizenGenAppRequest } };
      const eventToken = 'event token here';

      mockGet.mockResolvedValue({
        data: {
          token: eventToken,
        },
      });

      mockPost.mockResolvedValue({
        data: {
          after_submit_callback_response: {
            confirmation_body: undefined,
          },
        },
      });

      await expect(ccdCaseService.submitGeneralApplication(accessToken, ccdData)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.submitGeneralApplication(accessToken, ccdData)).rejects.toThrow(
        'No confirmation body found in response data'
      );
    });
  });

  describe('getDefendantSupport', () => {
    const supportFlags = { partyName: 'Jo Bloggs', roleOnCase: 'Defendant', details: [] } as unknown as CcdFlags;

    it('starts requestSupport and returns the defendant party id and its support flags', async () => {
      mockGet.mockResolvedValue({
        data: {
          token: 'support-token',
          case_details: { case_data: { partySupport: [{ id: 'party-1', value: { supportFlags } }] } },
        },
      });

      const result = await ccdCaseService.getDefendantSupport(accessToken, caseId);

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}/event-triggers/requestSupport?ignore-warning=false`,
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: `Bearer ${accessToken}` }) })
      );
      expect(result).toEqual({ partyId: 'party-1', supportFlags });
    });

    it('throws 403 when the user owns no defendant party on the case', async () => {
      mockGet.mockResolvedValue({
        data: { token: 'support-token', case_details: { case_data: { partySupport: [] } } },
      });

      await expect(ccdCaseService.getDefendantSupport(accessToken, caseId)).rejects.toMatchObject({ status: 403 });
    });

    it('throws 403 rather than choosing when more than one party is eligible (guard bypass or bad data)', async () => {
      mockGet.mockResolvedValue({
        data: {
          token: 'support-token',
          case_details: {
            case_data: {
              partySupport: [
                { id: 'party-1', value: { supportFlags } },
                { id: 'party-2', value: { supportFlags } },
              ],
            },
          },
        },
      });

      await expect(ccdCaseService.getDefendantSupport(accessToken, caseId)).rejects.toMatchObject({ status: 403 });
      await expect(ccdCaseService.submitDefendantSupportFlags(accessToken, caseId, supportFlags)).rejects.toMatchObject(
        {
          status: 403,
        }
      );
      expect(mockPost).not.toHaveBeenCalled();
    });

    it('throws 404 for an invalid case reference without calling CCD', async () => {
      await expect(ccdCaseService.getDefendantSupport(accessToken, 'not-a-case')).rejects.toMatchObject({
        status: 404,
      });
      expect(mockGet).not.toHaveBeenCalled();
    });
  });

  describe('submitDefendantSupportFlags', () => {
    const existingSupport = { partyName: 'Jo Bloggs', roleOnCase: 'Defendant', details: [] };
    const supportFlags = {
      partyName: 'Jo Bloggs',
      roleOnCase: 'Defendant',
      details: [{ id: 'f1', value: { flagCode: 'RA0042', path: [] } }],
    } as unknown as CcdFlags;

    it('submits the flags under the defendant party via the requestSupport event', async () => {
      mockGet.mockResolvedValue({
        data: {
          token: 'support-token',
          case_details: {
            case_data: { partySupport: [{ id: 'party-1', value: { supportFlags: existingSupport } }] },
          },
        },
      });
      mockPost.mockResolvedValue({ data: { id: caseId, data: {} } });

      const result = await ccdCaseService.submitDefendantSupportFlags(accessToken, caseId, supportFlags);

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}/event-triggers/requestSupport?ignore-warning=false`,
        expect.anything()
      );
      expect(mockPost).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}/events`,
        expect.objectContaining({
          event: expect.objectContaining({ id: 'requestSupport' }),
          event_token: 'support-token',
          data: { partySupport: [{ id: 'party-1', value: { supportFlags } }] },
        }),
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: `Bearer ${accessToken}` }) })
      );
      expect(result).toEqual({ id: caseId, data: {} });
    });

    it('does not submit when the START phase finds no eligible party', async () => {
      mockGet.mockResolvedValue({ data: { token: 'support-token', case_details: { case_data: {} } } });

      await expect(ccdCaseService.submitDefendantSupportFlags(accessToken, caseId, supportFlags)).rejects.toMatchObject(
        { status: 403 }
      );
      expect(mockPost).not.toHaveBeenCalled();
    });
  });

  describe('getDashboardView', () => {
    it('GETs dashboardView event trigger and returns transformed dashboard data', async () => {
      mockGet.mockResolvedValue({
        data: {
          case_details: {
            case_data: {
              dashboardData: {
                notifications: [
                  {
                    id: 'n1',
                    value: {
                      templateId: 'Defendant.CaseIssued',
                      templateValues: [{ id: 'k1', value: { key: 'foo', value: 'bar' } }],
                    },
                  },
                ],
                taskGroups: [
                  {
                    id: 'g1',
                    value: {
                      groupId: 'CLAIM',
                      tasks: [
                        {
                          id: 't1',
                          value: { templateId: 'ViewClaim', status: 'AVAILABLE' },
                        },
                      ],
                    },
                  },
                ],
                propertyAddress: {
                  AddressLine1: '1 Test Street',
                  PostTown: 'London',
                  PostCode: 'SW1A 1AA',
                },
              },
            },
          },
        },
      });

      const result = await ccdCaseService.getDashboardView(accessToken, caseId);

      expect(mockGet).toHaveBeenCalledWith(
        `${mockUrl}/cases/${caseId}/event-triggers/dashboardView?ignore-warning=false`,
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: `Bearer ${accessToken}`,
          }),
        })
      );

      expect(result).toEqual({
        notifications: [{ templateId: 'Defendant.CaseIssued', templateValues: { foo: 'bar' } }],
        taskGroups: [
          {
            groupId: 'CLAIM',
            tasks: [{ templateId: 'ViewClaim', status: 'AVAILABLE' }],
          },
        ],
        propertyAddress: '1 Test Street, London, SW1A 1AA',
        relatedApplications: [],
      });
    });

    it('returns empty notifications and task groups when dashboardData is absent', async () => {
      mockGet.mockResolvedValue({
        data: {
          case_details: {
            case_data: {},
          },
        },
      });

      const result = await ccdCaseService.getDashboardView(accessToken, caseId);

      expect(result).toEqual({
        notifications: [],
        taskGroups: [],
        propertyAddress: undefined,
        relatedApplications: [],
      });
    });

    it('maps 404 from CCD to Access denied HTTPError', async () => {
      mockGet.mockRejectedValue({
        response: { status: 404, data: {} },
        message: 'Not found',
      });

      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow('Access denied');
      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toMatchObject({ status: 403 });
    });

    it('maps 400 from CCD to Access denied HTTPError', async () => {
      mockGet.mockRejectedValue({
        response: { status: 400, data: {} },
        message: 'Bad request',
      });

      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow('Access denied');
      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toMatchObject({ status: 403 });
    });

    it('maps 502 CallbackException from about-to-start callback to Access denied HTTPError', async () => {
      mockGet.mockRejectedValue({
        response: {
          status: 502,
          data: {
            exception: 'uk.gov.hmcts.ccd.endpoint.exceptions.CallbackException',
            status: 502,
            message:
              'Callback to service has been unsuccessful for event Dashboard view url https://pcs-api.example.com/callbacks/about-to-start?eventId=dashboardView caseTypeId PCS caseEvent Id dashboardView callbackType AboutToStart',
          },
        },
        message: 'Bad Gateway',
      });

      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow('Access denied');
    });

    it('preserves 502 CallbackException without about-to-start as CCD case service error', async () => {
      mockGet.mockRejectedValue({
        response: {
          status: 502,
          data: {
            exception: 'uk.gov.hmcts.ccd.endpoint.exceptions.CallbackException',
            status: 502,
            message: 'Callback to service has been unsuccessful for event ... callbackType AboutToSubmit',
          },
        },
        message: 'Bad Gateway',
      });

      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow('CCD case service error');
      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toMatchObject({ status: 502 });
    });

    it('preserves generic 502 as CCD case service HTTPError', async () => {
      mockGet.mockRejectedValue({
        response: { status: 502, data: { message: 'Upstream unavailable' } },
        message: 'Bad Gateway',
      });

      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow('CCD case service error');
    });

    it('preserves 503 as CCD case service HTTPError', async () => {
      mockGet.mockRejectedValue({
        response: { status: 503, data: {} },
        message: 'Service unavailable',
      });

      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow('CCD case service error');
    });

    it('maps other HTTP errors to CCD case service HTTPError', async () => {
      mockGet.mockRejectedValue({
        response: { status: 500, data: {} },
        message: 'Server error',
      });

      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow(HTTPError);
      await expect(ccdCaseService.getDashboardView(accessToken, caseId)).rejects.toThrow('CCD case service error');
    });
  });
});

describe('updateCase', () => {
  const draftEvent = { id: 'respondPossessionClaim', pageId: 'respondToPossessionDraftSavePage' };

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should throw HTTPError if case id is missing', async () => {
    await expect(ccdCaseService.updateDraft(draftEvent, accessToken, '', { data: {} })).rejects.toThrow(HTTPError);
    await expect(ccdCaseService.updateDraft(draftEvent, accessToken, '', { data: {} })).rejects.toThrow(
      'Cannot UPDATE draft, Case Id not specified'
    );
  });

  it('should call CCD validate endpoint and return merged data with caller-supplied id', async () => {
    const mockData = { defendantName: 'John Doe' };

    mockPost.mockResolvedValue({
      data: { data: mockData, _links: { self: { href: 'self' } } },
    });

    const result = await ccdCaseService.updateDraft(draftEvent, accessToken, caseId, mockData);

    expect(mockPost).toHaveBeenCalledWith(
      `${mockUrl}/case-types/PCS/validate?pageId=respondPossessionClaimrespondToPossessionDraftSavePage`,
      {
        event: {
          id: 'respondPossessionClaim',
          summary: 'Citizen respondPossessionClaim draft save summary',
          description: 'Citizen respondPossessionClaim draft save description',
        },
        case_reference: caseId,
        event_data: mockData,
        ignore_warning: false,
      },
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: `Bearer ${accessToken}`,
          experimental: true,
        }),
      })
    );

    expect(result).toEqual({ id: caseId, data: mockData });
  });

  it('should throw HTTPError when draft save fails with a generic error', async () => {
    mockPost.mockRejectedValue({
      response: { status: 500 },
      message: 'Server exploded',
    });

    await expect(ccdCaseService.updateDraft(draftEvent, accessToken, caseId, { foo: 'bar' })).rejects.toThrow(
      HTTPError
    );

    await expect(ccdCaseService.updateDraft(draftEvent, accessToken, caseId, { foo: 'bar' })).rejects.toThrow(
      'CCD case service error'
    );
  });

  it('should surface CCD callback errors when the validate endpoint returns 422', async () => {
    mockPost.mockRejectedValue({
      response: {
        status: 422,
        data: { callbackErrors: ['Invalid submission: immutable field nameKnown'] },
      },
      message: 'Unprocessable Entity',
    });

    await expect(ccdCaseService.updateDraft(draftEvent, accessToken, caseId, { foo: 'bar' })).rejects.toThrow(
      'CCD callback rejected request: Invalid submission: immutable field nameKnown'
    );
  });

  it('should call CCD validate endpoint with client context headers and return merged data with caller-supplied id', async () => {
    const mockData = { defendantName: 'John Doe' };

    mockPost.mockResolvedValue({
      data: { data: mockData, _links: { self: { href: 'self' } } },
    });

    const clientContextHeaders: ClientContextHeaders = {
      selectedPartyId: 'abc',
    };

    const result = await ccdCaseService.updateDraft(draftEvent, accessToken, caseId, mockData, clientContextHeaders);

    expect(mockPost).toHaveBeenCalledWith(
      `${mockUrl}/case-types/PCS/validate?pageId=respondPossessionClaimrespondToPossessionDraftSavePage`,
      {
        event: {
          id: 'respondPossessionClaim',
          summary: 'Citizen respondPossessionClaim draft save summary',
          description: 'Citizen respondPossessionClaim draft save description',
        },
        case_reference: caseId,
        event_data: mockData,
        ignore_warning: false,
      },
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: `Bearer ${accessToken}`,
          experimental: true,
          'Client-Context': '{"selectedPartyId":"abc"}',
        }),
      })
    );

    expect(result).toEqual({ id: caseId, data: mockData });
  });

  describe('searchOwnCases', () => {
    it('searches every state, newest first, with a size cap, using the citizen’s own token', async () => {
      mockPost.mockResolvedValue({
        data: { total: 2, cases: [{ id: 1111222233334444, state: 'CASE_ISSUED' }, { id: '2222333344445555' }] },
      });

      const result = await ccdCaseService.searchOwnCases(accessToken);

      expect(result).toEqual(['1111222233334444', '2222333344445555']);
      expect(mockPost).toHaveBeenCalledWith(
        `${mockUrl}/searchCases?ctid=PCS`,
        { query: { match_all: {} }, sort: [{ created_date: { order: 'desc' } }], size: 100 },
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: `Bearer ${accessToken}` }) })
      );
    });

    it('is empty when the search finds nothing', async () => {
      mockPost.mockResolvedValue({ data: {} });
      expect(await ccdCaseService.searchOwnCases(accessToken)).toEqual([]);
    });

    it('fails when the search fails', async () => {
      mockPost.mockRejectedValue({ message: 'boom', response: { status: 500 } });
      await expect(ccdCaseService.searchOwnCases(accessToken)).rejects.toBeDefined();
    });
  });

  describe('filterCasesCreatedBy', () => {
    const other = '6543210987654321';

    it('asks CCD for the user’s own roles on the cases and keeps those with [CREATOR], in the order given', async () => {
      mockPost.mockResolvedValue({
        data: {
          case_users: [
            { case_id: caseId, user_id: 'user-1', case_role: '[CREATOR]' },
            { case_id: other, user_id: 'user-1', case_role: '[DEFENDANT]' },
          ],
        },
      });

      expect(await ccdCaseService.filterCasesCreatedBy(accessToken, 'user-1', [other, caseId])).toEqual([caseId]);
      expect(mockPost).toHaveBeenCalledWith(
        `${mockUrl}/case-users/search`,
        { case_ids: [other, caseId], user_ids: ['user-1'] },
        expect.objectContaining({ headers: expect.objectContaining({ Authorization: `Bearer ${accessToken}` }) })
      );
    });

    it('ignores a [CREATOR] assignment that belongs to another user', async () => {
      mockPost.mockResolvedValue({
        data: { case_users: [{ case_id: caseId, user_id: 'user-2', case_role: '[CREATOR]' }] },
      });
      expect(await ccdCaseService.filterCasesCreatedBy(accessToken, 'user-1', [caseId])).toEqual([]);
    });

    it('is empty without asking CCD when there are no cases or no user', async () => {
      expect(await ccdCaseService.filterCasesCreatedBy(accessToken, 'user-1', [])).toEqual([]);
      expect(await ccdCaseService.filterCasesCreatedBy(accessToken, '', [caseId])).toEqual([]);
      expect(mockPost).not.toHaveBeenCalled();
    });

    it('fails when CCD refuses', async () => {
      mockPost.mockRejectedValue({ message: 'forbidden', response: { status: 403 } });
      await expect(ccdCaseService.filterCasesCreatedBy(accessToken, 'user-1', [caseId])).rejects.toBeDefined();
    });
  });
});
