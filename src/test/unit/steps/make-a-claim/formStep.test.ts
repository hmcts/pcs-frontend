import type { NextFunction, Request, Response } from 'express';

import { CallbackRejectedError } from '../../../../main/HttpError';
import { saveClaimDraft } from '../../../../main/steps/make-a-claim/claimDraft';
import { createMakeAClaimStep, saveFromPage } from '../../../../main/steps/make-a-claim/formStep';

import { getNextStep } from '@modules/steps/flow';
import type { FormBuilderConfig } from '@modules/steps/formBuilder/formFieldConfig.interface';
import type { CitizenPossessionClaim } from '@services/citizenPossessionClaim.interface';

const post = jest.fn();
let built: FormBuilderConfig | undefined;

jest.mock('@modules/steps', () => ({
  ...jest.requireActual('@modules/steps'),
  createFormStep: (config: FormBuilderConfig) => {
    built = config;
    return { name: config.stepName, postController: { post } };
  },
  getTranslationFunction: () => (key: string) => key,
  getStepTranslations: () => ({}),
}));
jest.mock('@modules/steps/flow', () => ({
  ...jest.requireActual('@modules/steps/flow'),
  getNextStep: jest.fn(),
}));
jest.mock('../../../../main/steps/make-a-claim/claimDraft', () => ({
  ...jest.requireActual('../../../../main/steps/make-a-claim/claimDraft'),
  saveClaimDraft: jest.fn(),
}));

describe('where a refused save sends the claimant (HDPI-10428)', () => {
  const refusedFrom = async (url: string) => {
    jest.mocked(saveClaimDraft).mockRejectedValueOnce(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    const redirect = jest.fn();
    const req = { originalUrl: url, res: { locals: { validatedCase: { id: '1' } }, redirect } } as unknown as Request;
    await saveFromPage(req, {}, []);
    return redirect.mock.calls[0][1];
  };

  it('is the check your answers page of the section the page is in', async () => {
    expect(await refusedFrom('/case/1/make-a-claim/claimant-cya')).toBe(
      '/case/1/make-a-claim/claimant-cya?submitError=DRAFT_CHANGED'
    );
    expect(await refusedFrom('/case/1/make-a-claim/defendant-name?index=1')).toBe(
      '/case/1/make-a-claim/defendant-cya?submitError=DRAFT_CHANGED'
    );
  });

  it('is the final check your answers page when the claim another tab saved leaves the section out', async () => {
    const stored = { claimDueToRentArrears: 'No' };
    jest
      .mocked(saveClaimDraft)
      .mockRejectedValueOnce(Object.assign(new CallbackRejectedError(['DRAFT_CHANGED'], 422), { storedClaim: stored }));
    const redirect = jest.fn();
    const req = {
      originalUrl: '/case/1/make-a-claim/rent-amount',
      res: {
        locals: { validatedCase: { id: '1', data: { citizenPossessionClaim: { claimDueToRentArrears: 'Yes' } } } },
        redirect,
      },
    } as unknown as Request;
    await saveFromPage(req, {}, []);
    expect(redirect.mock.calls[0][1]).toBe('/case/1/make-a-claim/check-your-answers?submitError=DRAFT_CHANGED');
  });

  it('is the final check your answers page for a page before submitting', async () => {
    expect(await refusedFrom('/case/1/make-a-claim/language-used')).toBe(
      '/case/1/make-a-claim/check-your-answers?submitError=DRAFT_CHANGED'
    );
  });
});

describe('Save for later with an answer the page would refuse (HDPI-10429)', () => {
  const saved = { claimant: { individualOrOrganisation: 'INDIVIDUAL' as const, firstName: 'Jo', lastName: 'Smith' } };
  const saveFrom = async (body: Record<string, unknown>, errors: Record<string, string>) => {
    jest.mocked(saveClaimDraft).mockReset().mockResolvedValue(undefined);
    createMakeAClaimStep({ stepName: 'claimant-name', fields: [] });
    const req = {
      body,
      originalUrl: '/case/1/make-a-claim/claimant-name',
      res: {
        locals: { validatedCase: { id: '1', data: { citizenPossessionClaim: saved } }, saveForLaterErrors: errors },
      },
    } as unknown as Request;
    await built!.beforeRedirect!(req);
    return jest.mocked(saveClaimDraft).mock.calls[0][1].claimant;
  };

  it("keeps the page's saved answers instead of storing one it would refuse", async () => {
    const claimant = await saveFrom(
      { action: 'saveForLater', firstName: 'Jo😀', lastName: 'X'.repeat(70) },
      { firstName: 'Must only include letters', lastName: 'Must be 60 characters or less' }
    );
    expect(claimant).toMatchObject({ firstName: 'Jo', lastName: 'Smith' });
  });

  it("still saves the page's other answers", async () => {
    const claimant = await saveFrom(
      { action: 'saveForLater', firstName: 'Joanna', lastName: 'X'.repeat(70) },
      { lastName: 'Must be 60 characters or less' }
    );
    expect(claimant).toMatchObject({ firstName: 'Joanna', lastName: 'Smith' });
  });

  it('keeps the whole saved address when any part of it is refused, rather than mixing old and new parts', async () => {
    jest.mocked(saveClaimDraft).mockReset().mockResolvedValue(undefined);
    createMakeAClaimStep({ stepName: 'claimant-address', fields: [] });
    const oldAddress = { AddressLine1: '1 Old Road', PostTown: 'Oldtown', PostCode: 'AB1 2CD' };
    const req = {
      body: {
        action: 'saveForLater',
        'claimant-addressLine1': '2 New Street',
        'claimant-town': 'Newtown',
        'claimant-postcode': '<b>AB1</b>',
      },
      originalUrl: '/case/1/make-a-claim/claimant-address',
      res: {
        locals: {
          validatedCase: { id: '1', data: { citizenPossessionClaim: { claimant: { address: oldAddress } } } },
          saveForLaterErrors: { 'claimant-postcode': 'Postcode must not include HTML, such as <b>' },
        },
      },
    } as unknown as Request;
    await built!.beforeRedirect!(req);
    expect(jest.mocked(saveClaimDraft).mock.calls[0][1].claimant?.address).toEqual(oldAddress);
  });

  it('keeps the saved answer when what was typed was only tags, and so is blank once they are removed', async () => {
    jest.mocked(saveClaimDraft).mockReset().mockResolvedValue(undefined);
    createMakeAClaimStep({ stepName: 'claimant-name', fields: [] });
    const req = {
      body: { action: 'saveForLater', firstName: '', lastName: 'Smith' },
      originalUrl: '/case/1/make-a-claim/claimant-name',
      res: {
        locals: {
          validatedCase: { id: '1', data: { citizenPossessionClaim: saved } },
          saveForLaterErrors: { firstName: 'First name must not include HTML, such as <b>' },
          saveForLaterHtmlFields: ['firstName'],
        },
      },
    } as unknown as Request;
    await built!.beforeRedirect!(req);
    expect(jest.mocked(saveClaimDraft).mock.calls[0][1].claimant).toMatchObject({ firstName: 'Jo', lastName: 'Smith' });
  });

  it("keeps a defendant's saved 'same as the property' answer when the correspondence address typed is refused", async () => {
    jest.mocked(saveClaimDraft).mockReset().mockResolvedValue(undefined);
    createMakeAClaimStep({ stepName: 'defendant-address', fields: [] });
    const req = {
      body: {
        action: 'saveForLater',
        sameAsProperty: 'no',
        'defendant-addressLine1': '2 New Street',
        'defendant-town': 'Newtown',
        'defendant-postcode': '<b>AB1</b>',
      },
      query: {},
      originalUrl: '/case/1/make-a-claim/defendant-address',
      res: {
        locals: {
          validatedCase: {
            id: '1',
            data: {
              citizenPossessionClaim: {
                defendants: [{ id: 'd1', value: { addressSameAsPossession: 'YES', addressKnown: 'YES' } }],
              },
            },
          },
          saveForLaterErrors: { 'defendant-postcode': 'Postcode must not include HTML, such as <b>' },
        },
      },
    } as unknown as Request;
    await built!.beforeRedirect!(req);
    expect(jest.mocked(saveClaimDraft).mock.calls[0][1].defendants?.[0]?.value).toMatchObject({
      addressSameAsPossession: 'YES',
      addressKnown: 'YES',
    });
  });

  it("keeps the page's other answers when a refused address has nothing saved to put back", async () => {
    jest.mocked(saveClaimDraft).mockReset().mockResolvedValue(undefined);
    createMakeAClaimStep({ stepName: 'defendant-address', fields: [] });
    const req = {
      body: {
        action: 'saveForLater',
        sameAsProperty: 'no',
        'defendant-addressLine1': '2 New Street',
        'defendant-postcode': '<b>AB1</b>',
        otherAnswer: 'kept',
      },
      query: {},
      originalUrl: '/case/1/make-a-claim/defendant-address',
      res: {
        locals: {
          validatedCase: {
            id: '1',
            data: { citizenPossessionClaim: { defendants: [{ id: 'd1', value: { addressSameAsPossession: 'YES' } }] } },
          },
          saveForLaterErrors: { 'defendant-postcode': 'Postcode must not include HTML, such as <b>' },
        },
      },
    } as unknown as Request;
    await built!.beforeRedirect!(req);
    expect(req.body).toMatchObject({ sameAsProperty: 'yes', otherAnswer: 'kept' });
    expect(req.body['defendant-addressLine1']).toBeUndefined();
  });

  it('keeps no new choice on an address page when nothing at all was saved', async () => {
    jest.mocked(saveClaimDraft).mockReset().mockResolvedValue(undefined);
    createMakeAClaimStep({ stepName: 'defendant-address', fields: [] });
    const req = {
      body: { action: 'saveForLater', sameAsProperty: 'no', 'defendant-postcode': '<b>AB1</b>', otherAnswer: 'kept' },
      query: {},
      originalUrl: '/case/1/make-a-claim/defendant-address',
      res: {
        locals: {
          validatedCase: {
            id: '1',
            data: { citizenPossessionClaim: { defendants: [{ id: 'd1', value: { nameKnown: 'YES' } }] } },
          },
          saveForLaterErrors: { 'defendant-postcode': 'Postcode must not include HTML, such as <b>' },
        },
      },
    } as unknown as Request;
    await built!.beforeRedirect!(req);
    expect(req.body.sameAsProperty).toBeUndefined();
    expect(req.body.otherAnswer).toBe('kept');
  });

  it('keeps the choice that needs no address when a hidden address part was refused', async () => {
    jest.mocked(saveClaimDraft).mockReset().mockResolvedValue(undefined);
    createMakeAClaimStep({ stepName: 'defendant-address', fields: [] });
    const req = {
      body: { action: 'saveForLater', sameAsProperty: 'yes', 'defendant-postcode': '<b>AB1</b>' },
      query: {},
      originalUrl: '/case/1/make-a-claim/defendant-address',
      res: {
        locals: {
          validatedCase: {
            id: '1',
            data: { citizenPossessionClaim: { defendants: [{ id: 'd1', value: { nameKnown: 'YES' } }] } },
          },
          saveForLaterErrors: { 'defendant-postcode': 'Postcode must not include HTML, such as <b>' },
        },
      },
    } as unknown as Request;
    await built!.beforeRedirect!(req);
    expect(jest.mocked(saveClaimDraft).mock.calls[0][1].defendants?.[0]?.value).toMatchObject({
      addressSameAsPossession: 'YES',
    });
  });

  it('restores a saved address part the page did not post, such as the county', async () => {
    jest.mocked(saveClaimDraft).mockReset().mockResolvedValue(undefined);
    createMakeAClaimStep({ stepName: 'claimant-address', fields: [] });
    const oldAddress = { AddressLine1: '1 Old Road', PostTown: 'Oldtown', County: 'Oldshire', PostCode: 'AB1 2CD' };
    const req = {
      body: { action: 'saveForLater', 'claimant-addressLine1': '2 New Street', 'claimant-postcode': '<b>AB1</b>' },
      originalUrl: '/case/1/make-a-claim/claimant-address',
      res: {
        locals: {
          validatedCase: { id: '1', data: { citizenPossessionClaim: { claimant: { address: oldAddress } } } },
          saveForLaterErrors: { 'claimant-postcode': 'Postcode must not include HTML, such as <b>' },
        },
      },
    } as unknown as Request;
    await built!.beforeRedirect!(req);
    expect(jest.mocked(saveClaimDraft).mock.calls[0][1].claimant?.address).toEqual(oldAddress);
  });

  it('counts a blank date as unanswered, so the rest of the page is saved', async () => {
    jest.mocked(saveClaimDraft).mockReset().mockResolvedValue(undefined);
    createMakeAClaimStep({ stepName: 'tenancy-start-date', fields: [] });
    const req = {
      body: { action: 'saveForLater', tenancyStartDate: { day: '', month: '', year: '' } },
      originalUrl: '/case/1/make-a-claim/tenancy-start-date',
      res: {
        locals: {
          validatedCase: { id: '1', data: { citizenPossessionClaim: { tenancy_TenancyLicenceDate: '2024-01-01' } } },
          saveForLaterErrors: { tenancyStartDate: 'Enter the date' },
        },
      },
    } as unknown as Request;
    await built!.beforeRedirect!(req);
    expect(jest.mocked(saveClaimDraft).mock.calls[0][1].tenancy_TenancyLicenceDate).toBeUndefined();
  });

  it('still saves a part-answered page, where the only errors are unanswered questions', async () => {
    const claimant = await saveFrom(
      { action: 'saveForLater', firstName: 'Joanna', lastName: '' },
      { lastName: 'Enter your last name' }
    );
    expect(claimant).toMatchObject({ firstName: 'Joanna', lastName: undefined });
  });
});

describe('a save refused because another tab saved first', () => {
  it('undoes what the page changed in the session before redirecting, because ending the response saves the session', async () => {
    jest.mocked(saveClaimDraft).mockRejectedValueOnce(new CallbackRejectedError(['DRAFT_CHANGED'], 422));
    const order: string[] = [];
    const req = {
      res: { locals: { validatedCase: { id: '1' } }, redirect: jest.fn(() => order.push('redirect')) },
    } as unknown as Request;
    const saved = await saveFromPage(req, {}, [], () => order.push('undo'));
    expect(saved).toBe(false);
    expect(order).toEqual(['undo', 'redirect']);
  });
});

describe('a page that redirects requests it cannot be shown for', () => {
  const step = (redirect?: string) =>
    createMakeAClaimStep({ stepName: 'remove-defendant', fields: [], redirectWhen: () => redirect });
  const res = () => ({ redirect: jest.fn() }) as unknown as Response;
  const settle = () => new Promise(resolve => setImmediate(resolve));

  beforeEach(() => post.mockReset());

  it('passes a failed save on to the error handler rather than leaving it unhandled', async () => {
    const failure = new Error('save failed');
    post.mockRejectedValue(failure);
    const next = jest.fn() as NextFunction;
    await step().postController!.post({} as Request, res(), next);
    await settle();
    expect(next).toHaveBeenCalledWith(failure);
  });

  it('redirects without saving when the page cannot be shown', async () => {
    const response = res();
    await step('/summary').postController!.post({} as Request, response, jest.fn());
    expect(response.redirect).toHaveBeenCalledWith(303, '/summary');
    expect(post).not.toHaveBeenCalled();
  });
});

describe('the Back link of a page opened from a summary page', () => {
  const backUrlOf = async (query: Record<string, unknown>, ownBackUrl?: string, stepName = 'claimant-name') => {
    createMakeAClaimStep({
      stepName,
      fields: [],
      extendGetContent: () => (ownBackUrl ? { backUrl: ownBackUrl } : {}),
    });
    const req = {
      method: 'GET',
      query,
      originalUrl: '/case/1/make-a-claim/claimant-name',
      res: { locals: { validatedCase: { id: '1' } } },
    } as unknown as Request;
    const content = (await built!.extendGetContent!(req, { fields: [] } as never)) as Record<string, unknown>;
    return content.backUrl;
  };

  it('goes to the summary page named by returnTo, in place of the page’s own Back link', async () => {
    expect(await backUrlOf({ returnTo: 'claimant-cya' })).toBe('/case/1/make-a-claim/claimant-cya');
    expect(
      await backUrlOf({ index: '1', returnTo: 'defendant-cya' }, '/case/1/make-a-claim/defendant-name?index=1')
    ).toBe('/case/1/make-a-claim/defendant-cya');
    expect(await backUrlOf({ returnTo: 'check-your-answers' }, '/own')).toBe('/case/1/make-a-claim/check-your-answers');
  });

  it('keeps the page’s own Back link without a returnTo it recognises, and on the summary page itself', async () => {
    expect(await backUrlOf({}, '/own')).toBe('/own');
    expect(await backUrlOf({ returnTo: 'https://example.com' }, '/own')).toBe('/own');
    expect(await backUrlOf({ returnTo: 'task-list' }, '/own')).toBe('/own');
    expect(await backUrlOf({ returnTo: 'claimant-cya' }, '/own', 'claimant-cya')).toBe('/own');
  });
});

describe('the walk after a change from a summary page (HDPI-10524)', () => {
  const afterChange = async (walksPastRentSummary: boolean, next: Record<string, string>) => {
    jest.mocked(getNextStep).mockImplementation(async (_req, step) => next[step as string] ?? null);
    createMakeAClaimStep({ stepName: 'rent-frequency', fields: [], walksPastRentSummary });
    const req = {
      query: { returnTo: 'rent-summary' },
      session: { user: {} },
      res: { locals: { validatedCase: { id: '1', data: { citizenPossessionClaim: {} } } } },
    } as unknown as Request;
    return built!.resolveRedirectAfterPost!(req);
  };
  const flow = {
    'rent-frequency': 'rent-summary',
    'rent-summary': 'rent-due-weekday',
    'rent-due-weekday': 'arrears-cya',
  };

  it('stops at the Rent arrears summary unless the page walks past it', async () => {
    expect(await afterChange(false, flow)).toBe('/case/1/make-a-claim/rent-summary');
  });

  it('carries on past the summary to the next question still to answer, keeping returnTo', async () => {
    expect(await afterChange(true, flow)).toBe('/case/1/make-a-claim/rent-due-weekday?returnTo=rent-summary');
  });

  it('returns to the summary when nothing after it is left to answer', async () => {
    expect(await afterChange(true, { 'rent-frequency': 'rent-summary', 'rent-summary': 'arrears-cya' })).toBe(
      '/case/1/make-a-claim/rent-summary'
    );
  });
});

describe('the remembered rent statement start date when a save deleting the statement does not go through', () => {
  const saveUploadingOver = async (failure?: Error) => {
    createMakeAClaimStep({ stepName: 'arrears-proof', fields: [] });
    // What pcs-api would hold were the save to go through, which the request is left holding either way, so that
    // forgetting the date after a save that did not go through would show.
    const stored = { rentArrears_ProofType: 'UPLOAD_STATEMENT' } as CitizenPossessionClaim;
    const locals = { validatedCase: { id: '1', data: { citizenPossessionClaim: {} as CitizenPossessionClaim } } };
    if (failure) {
      jest.mocked(saveClaimDraft).mockRejectedValueOnce(failure);
    } else {
      jest.mocked(saveClaimDraft).mockImplementationOnce(async () => {
        locals.validatedCase.data.citizenPossessionClaim = stored;
      });
    }
    const session = { rentStatementPeriods: { '1': { statementStart: '2026-06-01' } } };
    locals.validatedCase.data.citizenPossessionClaim = {
      rentArrears_ProofType: 'TABLE',
      rentStatement: { rentHistoryTable: [{ value: { periodStart: '2026-06-01' } }] },
    } as CitizenPossessionClaim;
    const req = {
      body: { proofType: 'UPLOAD_STATEMENT' },
      session,
      res: { locals, redirect: jest.fn() },
    } as unknown as Request;
    if (failure) {
      locals.validatedCase.data.citizenPossessionClaim = stored;
    }
    try {
      await built!.beforeRedirect!(req);
    } catch {
      // the failure is the point of the test
    }
    return session.rentStatementPeriods;
  };

  it('is kept when the save fails for any other reason', async () => {
    expect(await saveUploadingOver(new Error('pcs-api timed out'))).toEqual({ '1': { statementStart: '2026-06-01' } });
  });

  it('is kept when the save is refused because another tab saved first', async () => {
    expect(await saveUploadingOver(new CallbackRejectedError(['DRAFT_CHANGED'], 422))).toEqual({
      '1': { statementStart: '2026-06-01' },
    });
  });

  it('is forgotten once the save goes through', async () => {
    expect(await saveUploadingOver()).toEqual({});
  });
});
