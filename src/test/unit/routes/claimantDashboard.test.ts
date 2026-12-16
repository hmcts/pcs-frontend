import type { Application, NextFunction, Request, RequestHandler, Response } from 'express';

import claimantDashboardRoutes from '@routes/claimantDashboard';
import { findClaimantClaim } from '@utils/claimantClaims';

jest.mock('../../../main/middleware/oidc', () => ({ oidcMiddleware: jest.fn() }));
jest.mock('@modules/i18n', () => ({ getTranslationFunction: jest.fn(() => (key: string) => key) }));
jest.mock('@utils/claimantClaims', () => ({
  ...jest.requireActual('@utils/claimantClaims'),
  findClaimantClaim: jest.fn(),
}));

const CASE = '1234567890123456';
const ADDRESS = { addressLine1: '15 Garden Drive', postTown: 'Luton', postcode: 'LU1 1AB' };

function handler(): RequestHandler {
  const app = { get: jest.fn() } as unknown as Application;
  claimantDashboardRoutes(app);
  return (app.get as jest.Mock).mock.calls[0][2] as RequestHandler;
}

function req(accessToken: string | null = 'token'): Request {
  return {
    params: { caseReference: CASE },
    session: { user: accessToken ? { accessToken, uid: 'user-1' } : undefined },
    i18n: { loadNamespaces: jest.fn().mockResolvedValue(undefined) },
  } as unknown as Request;
}

function res(): Response {
  return { render: jest.fn(), redirect: jest.fn() } as unknown as Response;
}

describe('claimantDashboard route', () => {
  const next: NextFunction = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('registers the claimant dashboard path', () => {
    const app = { get: jest.fn() } as unknown as Application;
    claimantDashboardRoutes(app);
    expect(app.get).toHaveBeenCalledWith(
      '/case/:caseReference/claimant-dashboard',
      expect.anything(),
      expect.anything()
    );
  });

  it('is unauthorised without an access token', async () => {
    await handler()(req(null), res(), next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 401 }));
  });

  it('is not found when the case is not one the citizen created', async () => {
    (findClaimantClaim as jest.Mock).mockResolvedValue(undefined);
    const response = res();

    await handler()(req(), response, next);

    expect(findClaimantClaim).toHaveBeenCalledWith('token', 'user-1', CASE);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 404 }));
    expect(response.render).not.toHaveBeenCalled();
  });

  it('sends a draft claim to its task list', async () => {
    (findClaimantClaim as jest.Mock).mockResolvedValue({ caseReference: CASE, state: 'AWAITING_SUBMISSION_TO_HMCTS' });
    const response = res();

    await handler()(req(), response, next);

    expect(response.redirect).toHaveBeenCalledWith(303, `/case/${CASE}/make-a-claim/task-list`);
    expect(response.render).not.toHaveBeenCalled();
  });

  it('renders the address, case number and links to the claim form and documents, and a task to pay the unpaid fee', async () => {
    (findClaimantClaim as jest.Mock).mockResolvedValue({
      caseReference: CASE,
      state: 'PENDING_CASE_ISSUED',
      propertyAddress: ADDRESS,
    });
    const response = res();

    await handler()(req(), response, next);

    const view = (response.render as jest.Mock).mock.calls[0];
    expect(view[0]).toBe('claimant-dashboard');
    expect(view[1]).toEqual(
      expect.objectContaining({
        propertyAddress: '15 Garden Drive, Luton, LU1 1AB',
        caseNumber: '1234-5678-9012-3456',
        claimMade: true,
      })
    );
    const tasks = view[1].taskGroups.flatMap((group: { tasks: unknown[] }) => group.tasks);
    expect(tasks).toEqual([
      expect.objectContaining({
        title: { text: 'claimantDashboard:tasks.payClaimFee' },
        href: `/case/${CASE}/pay-claim-fee`,
      }),
      expect.objectContaining({
        title: { text: 'claimantDashboard:tasks.viewClaimForm' },
        href: `/case/${CASE}/view-documents`,
      }),
      expect.objectContaining({
        title: { text: 'claimantDashboard:tasks.viewDocuments' },
        href: `/case/${CASE}/view-documents`,
      }),
    ]);
  });

  it('offers no payment, and no application among the tasks, once the fee is paid', async () => {
    (findClaimantClaim as jest.Mock).mockResolvedValue({
      caseReference: CASE,
      state: 'CASE_ISSUED',
      paymentStatus: 'PAID',
    });
    const response = res();

    await handler()(req(), response, next);

    const groups = (response.render as jest.Mock).mock.calls[0][1].taskGroups;
    expect(groups.map((group: { groupId: string }) => group.groupId)).toEqual(['claim', 'documents']);
    const tasks = groups.flatMap((group: { tasks: unknown[] }) => group.tasks);
    expect(JSON.stringify(tasks)).not.toContain('payClaimFee');
    expect(JSON.stringify(tasks)).not.toContain('make-an-application');
  });

  it('offers no payment when Help with Fees covers the claim fee', async () => {
    (findClaimantClaim as jest.Mock).mockResolvedValue({
      caseReference: CASE,
      state: 'CASE_ISSUED',
      paymentStatus: null,
      helpWithFeesReference: 'HWF-A1B-23C',
    });
    const response = res();

    await handler()(req(), response, next);

    const tasks = (response.render as jest.Mock).mock.calls[0][1].taskGroups.flatMap(
      (group: { tasks: unknown[] }) => group.tasks
    );
    expect(JSON.stringify(tasks)).not.toContain('payClaimFee');
    expect(JSON.stringify(tasks)).not.toContain('pay-claim-fee');
    expect(tasks).toHaveLength(2);
  });

  it('shows no claim panel for a state the court has moved past', async () => {
    (findClaimantClaim as jest.Mock).mockResolvedValue({ caseReference: CASE, state: 'HEARING_READINESS' });
    const response = res();

    await handler()(req(), response, next);

    expect((response.render as jest.Mock).mock.calls[0][1].claimMade).toBe(false);
  });

  it('offers no application or upload while the claim waits for its fee to be paid', async () => {
    (findClaimantClaim as jest.Mock).mockResolvedValue({
      caseReference: CASE,
      state: 'PENDING_CASE_ISSUED',
      paymentStatus: 'NOT_PAID',
    });
    const response = res();

    await handler()(req(), response, next);

    expect((response.render as jest.Mock).mock.calls[0][1].iWantToLinks).toEqual([]);
  });

  it.each([
    ['CASE_ISSUED', 'PAID'],
    ['HEARING_READINESS', 'PAID'],
  ])(
    'links to making an application and uploading documents, as the defendant dashboard does, once the claim is %s',
    async (state, paymentStatus) => {
      (findClaimantClaim as jest.Mock).mockResolvedValue({ caseReference: CASE, state, paymentStatus });
      const response = res();

      await handler()(req(), response, next);

      expect((response.render as jest.Mock).mock.calls[0][1].iWantToLinks).toEqual([
        { key: 'askCourtToMakeOrder', href: `/case/${CASE}/make-an-application/choose-an-application` },
        { key: 'uploadAdditionalDocuments', href: `/case/${CASE}/upload-additional-documents/start-evidence-upload` },
      ]);
    }
  );

  it('passes a failure to next', async () => {
    const error = new Error('CCD down');
    (findClaimantClaim as jest.Mock).mockRejectedValue(error);

    await handler()(req(), res(), next);

    expect(next).toHaveBeenCalledWith(error);
  });
});
