const mockLogger = {
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
};

jest.mock('@modules/logger', () => ({
  Logger: {
    getLogger: jest.fn(() => mockLogger),
  },
}));

const mockOidcMiddleware = jest.fn((req, res, next) => next());
jest.mock('../../../main/middleware/oidc', () => ({
  oidcMiddleware: mockOidcMiddleware,
}));

const mockCitizenOnlyMiddleware = jest.fn((req, res, next) => next());
jest.mock('../../../main/middleware/citizenOnlyStepsAccess', () => ({
  citizenOnlyStepsAccessMiddleware: mockCitizenOnlyMiddleware,
}));

const mockFeatureMiddleware = jest.fn((req, res, next) => next());
jest.mock('../../../main/middleware/respondToClaimFeatureMiddleware', () => ({
  respondToClaimFeatureMiddleware: mockFeatureMiddleware,
}));

const mockCuiYsMiddleware = jest.fn((req, res, next) => next());
jest.mock('../../../main/middleware/cuiYourSupportFeatureMiddleware', () => ({
  cuiYourSupportFeatureMiddleware: mockCuiYsMiddleware,
}));

const mockGetPayload = jest.fn();
jest.mock('@services/cuiRa/cuiRaService', () => ({
  cuiRaService: { getPayload: mockGetPayload },
}));

const mockUpdateDraft = jest.fn();
const mockGetCaseByIdForEvent = jest.fn();
const mockSubmitDefendantSupportFlags = jest.fn();
jest.mock('@services/ccdCaseService', () => ({
  ccdCaseService: {
    updateDraft: mockUpdateDraft,
    getCaseByIdForEvent: mockGetCaseByIdForEvent,
    submitDefendantSupportFlags: mockSubmitDefendantSupportFlags,
  },
}));

const mockGetValidS2SToken = jest.fn();
jest.mock('@modules/http', () => ({
  http: { getValidS2SToken: mockGetValidS2SToken },
}));

const mockSafeRedirect303 = jest.fn();
jest.mock('@utils/safeRedirect', () => ({
  safeRedirect303: mockSafeRedirect303,
}));

import type { Application, Request, Response } from 'express';

import { CallbackRejectedError } from '../../../main/HttpError';
import reasonableAdjustmentsCallbackRoutes from '../../../main/routes/reasonableAdjustmentsCallback';
import { RESPOND_TO_CLAIM_DRAFT_EVENT } from '../../../main/steps/respond-to-claim/draftEvent';

const ROUTE = '/case/:caseReference/respond-to-claim/reasonable-adjustments/callback/:id';
const confirmationUrl = '/case/123/respond-to-claim/reasonable-adjustments-confirmation';
const cancelledUrl = '/case/123/respond-to-claim/reasonable-adjustments-cancelled';
const errorUrl = '/case/123/respond-to-claim/reasonable-adjustments-error';

describe('reasonableAdjustmentsCallback routes', () => {
  let mockAppGet: jest.Mock;

  const buildReq = (): Request =>
    ({
      params: { caseReference: '123', id: 'abc-1' },
      session: { user: { accessToken: 'user-tok' }, clientContext: { context: 'x' } },
    }) as unknown as Request;

  // The route handler is the last argument registered (after oidc + feature-flag middleware).
  const getHandler = () => mockAppGet.mock.calls[0].at(-1) as (req: Request, res: Response) => Promise<void>;

  // The existing in-progress response the callback loads before writing flags. Includes
  // claimant-side fields to prove the callback narrows to the defendant slice and does not
  // round-trip them back through the citizen draft-save.
  const existingResponse = {
    defendantResponses: { situation_HasMoved: 'NO' },
    defendantContactDetails: { party: { emailAddress: 'defendant@example.com' } },
    claimantName: 'Acme Landlord',
    claimantEnteredDefendantDetails: { firstName: 'Jo' },
  };
  // Only the defendant slice should be re-sent (defendantContactDetails + defendantResponses), and
  // every pre-submission write records Your Support as complete.
  const expectedDefendantSlice = {
    defendantContactDetails: { party: { emailAddress: 'defendant@example.com' } },
    defendantResponses: { situation_HasMoved: 'NO', completedSections: ['YOUR_SUPPORT'] },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetValidS2SToken.mockResolvedValue('s2s-tok');
    mockGetCaseByIdForEvent.mockResolvedValue({ id: '123', data: { possessionClaimResponse: existingResponse } });
    mockAppGet = jest.fn();
    reasonableAdjustmentsCallbackRoutes({ get: mockAppGet } as unknown as Application);
  });

  it('registers the callback route behind oidc, the citizen-only guard, the respond-to-claim and the Your Support feature-flag middleware', () => {
    expect(mockAppGet).toHaveBeenCalledWith(
      ROUTE,
      mockOidcMiddleware,
      mockCitizenOnlyMiddleware,
      mockFeatureMiddleware,
      mockCuiYsMiddleware,
      expect.any(Function)
    );
  });

  it('redirects to the error page when no S2S service token is available', async () => {
    mockGetValidS2SToken.mockRejectedValue(new Error('no valid S2S token'));
    const res = {} as unknown as Response;

    await getHandler()(buildReq(), res);

    expect(mockGetPayload).not.toHaveBeenCalled();
    expect(mockSafeRedirect303).toHaveBeenCalledWith(res, errorUrl, '/case/123', ['/case']);
  });

  it('loads the current response and persists the flags (path remapped to CCD ListValue) on submit', async () => {
    // cui-ra emits path items as { name }; pcs-api wants { value } (ListValue<String>).
    const flags = {
      partyName: 'John Doe',
      roleOnCase: 'Defendant',
      details: [
        {
          id: 'd1',
          value: {
            name: 'Language interpreter',
            flagCode: 'RA0042',
            path: [{ id: 'p1', name: 'Reasonable adjustment' }, { name: 'Support' }],
          },
        },
      ],
    };
    mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123', replacementFlags: flags });
    const res = {} as unknown as Response;

    await getHandler()(buildReq(), res);

    expect(mockGetPayload).toHaveBeenCalledWith('abc-1', 's2s-tok');
    // Loads the in-progress defendant response so the REPLACE-style draft-save doesn't wipe answers.
    expect(mockGetCaseByIdForEvent).toHaveBeenCalledWith('user-tok', '123', 'respondPossessionClaim', {
      context: 'x',
    });
    expect(mockUpdateDraft).toHaveBeenCalledWith(
      RESPOND_TO_CLAIM_DRAFT_EVENT,
      'user-tok',
      '123',
      {
        possessionClaimResponse: {
          ...expectedDefendantSlice,
          defendantFlags: {
            partyName: 'John Doe',
            roleOnCase: 'Defendant',
            details: [
              {
                id: 'd1',
                value: {
                  name: 'Language interpreter',
                  flagCode: 'RA0042',
                  path: [{ id: 'p1', value: 'Reasonable adjustment' }, { value: 'Support' }],
                },
              },
            ],
          },
        },
      },
      { context: 'x' }
    );
    expect(mockSubmitDefendantSupportFlags).not.toHaveBeenCalled();
    expect(mockSafeRedirect303).toHaveBeenCalledWith(res, confirmationUrl, '/case/123', ['/case']);
  });

  it('persists flagsAsSupplied and confirms on a removal (cui-ra sends an empty replacementFlags alongside it)', async () => {
    // Observed cui-ra behaviour on a pure removal: replacementFlags is present but EMPTY, and
    // flagsAsSupplied carries the real set (with the removed flag marked Inactive). We must pick the
    // populated flagsAsSupplied, not the empty replacementFlags, and persist + confirm.
    const suppliedFlags = {
      partyName: 'John Doe',
      roleOnCase: 'Defendant',
      details: [{ id: 'd1', value: { flagCode: 'RA0042', status: 'Inactive', path: [] } }],
    };
    mockGetPayload.mockResolvedValue({
      action: 'submit',
      correlationId: '123',
      replacementFlags: { partyName: 'John Doe', roleOnCase: 'Defendant', details: [] },
      flagsAsSupplied: suppliedFlags,
    });
    const res = {} as unknown as Response;

    await getHandler()(buildReq(), res);

    expect(mockUpdateDraft).toHaveBeenCalledWith(
      RESPOND_TO_CLAIM_DRAFT_EVENT,
      'user-tok',
      '123',
      { possessionClaimResponse: { ...expectedDefendantSlice, defendantFlags: suppliedFlags } },
      { context: 'x' }
    );
    expect(mockSafeRedirect303).toHaveBeenCalledWith(res, confirmationUrl, '/case/123', ['/case']);
  });

  describe('submitted the microsite without adding or changing anything', () => {
    // Both flag collections come back empty. That is an explicit "no support needed", so the draft is
    // marked complete (task-list row Done) and the citizen still sees the "not changed" page.
    const noSupportNeededSlice = {
      defendantContactDetails: expectedDefendantSlice.defendantContactDetails,
      defendantResponses: { situation_HasMoved: 'NO', completedSections: ['YOUR_SUPPORT'] },
    };

    it('records YOUR_SUPPORT as a completed section when the payload carries no flags at all', async () => {
      mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123' });
      const res = {} as unknown as Response;

      await getHandler()(buildReq(), res);

      expect(mockUpdateDraft).toHaveBeenCalledWith(
        RESPOND_TO_CLAIM_DRAFT_EVENT,
        'user-tok',
        '123',
        { possessionClaimResponse: noSupportNeededSlice },
        { context: 'x' }
      );
      expect(mockSubmitDefendantSupportFlags).not.toHaveBeenCalled();
      expect(mockSafeRedirect303).toHaveBeenCalledWith(res, cancelledUrl, '/case/123', ['/case']);
    });

    it('records YOUR_SUPPORT when replacementFlags is present but its details are empty', async () => {
      mockGetPayload.mockResolvedValue({
        action: 'submit',
        correlationId: '123',
        replacementFlags: { partyName: 'John Doe', roleOnCase: 'Defendant', details: [] },
      });
      const res = {} as unknown as Response;

      await getHandler()(buildReq(), res);

      expect(mockUpdateDraft).toHaveBeenCalledWith(
        RESPOND_TO_CLAIM_DRAFT_EVENT,
        'user-tok',
        '123',
        { possessionClaimResponse: noSupportNeededSlice },
        { context: 'x' }
      );
      expect(mockSafeRedirect303).toHaveBeenCalledWith(res, cancelledUrl, '/case/123', ['/case']);
    });

    it('keeps flags already on the draft when recording "no support needed"', async () => {
      const storedFlags = {
        partyName: 'John Doe',
        roleOnCase: 'Defendant',
        details: [{ id: 'd1', value: { flagCode: 'RA0042', path: [] } }],
      };
      mockGetCaseByIdForEvent.mockResolvedValue({
        id: '123',
        data: { possessionClaimResponse: { ...existingResponse, defendantFlags: storedFlags } },
      });
      mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123' });
      const res = {} as unknown as Response;

      await getHandler()(buildReq(), res);

      expect(mockUpdateDraft).toHaveBeenCalledWith(
        RESPOND_TO_CLAIM_DRAFT_EVENT,
        'user-tok',
        '123',
        { possessionClaimResponse: { ...noSupportNeededSlice, defendantFlags: storedFlags } },
        { context: 'x' }
      );
    });

    it('writes nothing when Your Support is already recorded as complete (the write would be identical)', async () => {
      mockGetCaseByIdForEvent.mockResolvedValue({
        id: '123',
        data: {
          possessionClaimResponse: {
            ...existingResponse,
            defendantResponses: { situation_HasMoved: 'NO', completedSections: ['YOUR_SUPPORT'] },
          },
        },
      });
      mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123' });
      const res = {} as unknown as Response;

      await getHandler()(buildReq(), res);

      expect(mockUpdateDraft).not.toHaveBeenCalled();
      expect(mockSafeRedirect303).toHaveBeenCalledWith(res, cancelledUrl, '/case/123', ['/case']);
    });

    it('redirects to the error page when recording "no support needed" fails', async () => {
      mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123' });
      mockUpdateDraft.mockRejectedValueOnce(new Error('ccd down'));
      const res = {} as unknown as Response;

      await getHandler()(buildReq(), res);

      expect(mockSafeRedirect303).toHaveBeenCalledWith(res, errorUrl, '/case/123', ['/case']);
    });
  });

  it('normalises the draft like every other draft save before writing (stale answers are dropped)', async () => {
    // contactByText is only reachable when contactByPhone is YES; the shared normaliser removes the
    // stale answer, and the callback must go through it rather than re-persisting the draft verbatim.
    mockGetCaseByIdForEvent.mockResolvedValue({
      id: '123',
      data: {
        possessionClaimResponse: {
          ...existingResponse,
          defendantResponses: { situation_HasMoved: 'NO', contactByPhone: 'NO', contactByText: 'YES' },
        },
      },
    });
    mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123' });
    const res = {} as unknown as Response;

    await getHandler()(buildReq(), res);

    const saved = mockUpdateDraft.mock.calls[0][3] as {
      possessionClaimResponse: { defendantResponses: Record<string, unknown> };
    };
    expect(saved.possessionClaimResponse.defendantResponses).toEqual({
      situation_HasMoved: 'NO',
      contactByPhone: 'NO',
      completedSections: ['YOUR_SUPPORT'],
    });
  });

  it('redirects to the "not changed" page and writes nothing when the action is cancel', async () => {
    mockGetPayload.mockResolvedValue({ action: 'cancel', correlationId: '123' });
    const res = {} as unknown as Response;

    await getHandler()(buildReq(), res);

    expect(mockUpdateDraft).not.toHaveBeenCalled();
    expect(mockSubmitDefendantSupportFlags).not.toHaveBeenCalled();
    expect(mockSafeRedirect303).toHaveBeenCalledWith(res, cancelledUrl, '/case/123', ['/case']);
  });

  it('redirects to the error page when payload retrieval fails', async () => {
    mockGetPayload.mockRejectedValue(new Error('boom'));
    const res = {} as unknown as Response;

    await getHandler()(buildReq(), res);

    expect(mockSafeRedirect303).toHaveBeenCalledWith(res, errorUrl, '/case/123', ['/case']);
  });

  it('refuses to persist and redirects to the error page when the payload correlationId does not match the case', async () => {
    const flags = { partyName: 'John Doe', roleOnCase: 'Defendant', details: [] };
    // correlationId belongs to a different case than the one in the callback URL (123).
    mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '999', replacementFlags: flags });
    const res = {} as unknown as Response;

    await getHandler()(buildReq(), res);

    // Access check runs first; the mismatch is caught before any persistence.
    expect(mockGetCaseByIdForEvent).toHaveBeenCalled();
    expect(mockUpdateDraft).not.toHaveBeenCalled();
    expect(mockSafeRedirect303).toHaveBeenCalledWith(res, errorUrl, '/case/123', ['/case']);
  });

  it('redirects to the error page when loading the current response fails', async () => {
    const flags = { partyName: 'x', roleOnCase: 'y', details: [] };
    mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123', replacementFlags: flags });
    mockGetCaseByIdForEvent.mockRejectedValue(new Error('case load down'));
    const res = {} as unknown as Response;

    await getHandler()(buildReq(), res);

    expect(mockUpdateDraft).not.toHaveBeenCalled();
    expect(mockSafeRedirect303).toHaveBeenCalledWith(res, errorUrl, '/case/123', ['/case']);
  });

  it('redirects to the error page when persisting the flags fails', async () => {
    const flags = { partyName: 'x', roleOnCase: 'y', details: [{ id: 'd1', value: { flagCode: 'RA0001' } }] };
    mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123', replacementFlags: flags });
    mockUpdateDraft.mockRejectedValue(new Error('ccd down'));
    const res = {} as unknown as Response;

    await getHandler()(buildReq(), res);

    expect(mockSafeRedirect303).toHaveBeenCalledWith(res, errorUrl, '/case/123', ['/case']);
  });

  it('redirects to the error page with the duplicate flag message when draft save is rejected', async () => {
    const flags = { partyName: 'x', roleOnCase: 'y', details: [{ id: 'd1', value: { flagCode: 'RA0001' } }] };
    mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123', replacementFlags: flags });
    mockUpdateDraft.mockRejectedValue(
      new CallbackRejectedError(['More than one of the same flag cannot be added'], 422)
    );
    const res = {} as unknown as Response;

    await getHandler()(buildReq(), res);

    expect(mockSafeRedirect303).toHaveBeenCalledWith(
      res,
      `${errorUrl}?duplicateFlag=1`,
      '/case/123',
      ['/case']
    );
  });

  describe('after the response has been submitted', () => {
    // Post-submit the respondPossessionClaim START returns only the SUBMITTED marker: the draft has
    // been deleted, so there is nothing to re-send and the flags must go to the party instead.
    const submittedResponse = { defendantResponses: { status: 'SUBMITTED' } };
    const flags = {
      partyName: 'John Doe',
      roleOnCase: 'Defendant',
      details: [{ id: 'd1', value: { flagCode: 'RA0042', path: [{ id: 'p1', name: 'Reasonable adjustment' }] } }],
    };

    beforeEach(() => {
      mockGetCaseByIdForEvent.mockResolvedValue({ id: '123', data: { possessionClaimResponse: submittedResponse } });
      mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123', replacementFlags: flags });
    });

    it('writes the flags to the party through requestSupport instead of the respond draft', async () => {
      const res = {} as unknown as Response;

      await getHandler()(buildReq(), res);

      expect(mockSubmitDefendantSupportFlags).toHaveBeenCalledWith('user-tok', '123', {
        partyName: 'John Doe',
        roleOnCase: 'Defendant',
        details: [{ id: 'd1', value: { flagCode: 'RA0042', path: [{ id: 'p1', value: 'Reasonable adjustment' }] } }],
      });
      expect(mockUpdateDraft).not.toHaveBeenCalled();
      expect(mockSafeRedirect303).toHaveBeenCalledWith(res, confirmationUrl, '/case/123', ['/case']);
    });

    it('shows the "not changed" page and writes nothing when nothing was changed (no draft to mark)', async () => {
      mockGetPayload.mockResolvedValue({ action: 'submit', correlationId: '123' });
      const res = {} as unknown as Response;

      await getHandler()(buildReq(), res);

      expect(mockUpdateDraft).not.toHaveBeenCalled();
      expect(mockSubmitDefendantSupportFlags).not.toHaveBeenCalled();
      expect(mockSafeRedirect303).toHaveBeenCalledWith(res, cancelledUrl, '/case/123', ['/case']);
    });

    it('redirects to the error page when the requestSupport write fails', async () => {
      mockSubmitDefendantSupportFlags.mockRejectedValue(new Error('ccd down'));
      const res = {} as unknown as Response;

      await getHandler()(buildReq(), res);

      expect(mockUpdateDraft).not.toHaveBeenCalled();
      expect(mockSafeRedirect303).toHaveBeenCalledWith(res, errorUrl, '/case/123', ['/case']);
    });
  });
});
