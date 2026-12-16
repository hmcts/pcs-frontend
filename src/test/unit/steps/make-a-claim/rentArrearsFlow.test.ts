import type { Request } from 'express';

import { getNextStep, getPreviousStep } from '../../../../main/modules/steps/flow';
import { CcdCaseModel } from '../../../../main/services/ccdCaseData.model';
import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { groundsOf, withGrounds } from '../../../../main/services/citizenPossessionClaim.interface';
import { flowConfig } from '../../../../main/steps/make-a-claim/flow.config';

function requestFor(claim: CitizenPossessionClaim): Request {
  const req = {} as Request;
  req.res = {
    locals: {
      validatedCase: new CcdCaseModel({ id: '1777027600017761', data: { citizenPossessionClaim: claim } }),
    },
  } as unknown as Request['res'];
  return req;
}

/** The claim, with rent owed when it has no grounds of its own. */
const withDefaultGrounds = (claim: CitizenPossessionClaim) =>
  Object.keys(groundsOf(claim)).length ? claim : withGrounds(claim, { hasRentArrearsGrounds: 'YES' });

const next = (claim: CitizenPossessionClaim, step: string) =>
  getNextStep(requestFor(withDefaultGrounds(claim)), step, flowConfig, {});

const previous = (claim: CitizenPossessionClaim, step: string) =>
  getPreviousStep(requestFor(withDefaultGrounds(claim)), step, flowConfig, {});

describe('the rent arrears pages', () => {
  it.each([
    ['rent-arrears', {}, 'rent-amount'],
    ['rent-amount', {}, 'rent-frequency'],
    ['rent-frequency', { rentDetails_Frequency: 'OTHER' }, 'rent-payment-pattern'],
    ['rent-frequency', { rentDetails_Frequency: 'MONTHLY' }, 'current-arrears'],
    ['rent-payment-pattern', { rentDetails_Frequency: 'OTHER' }, 'current-arrears'],
    ['current-arrears', { noticeServed: 'Yes' }, 'money-judgment'],
    ['current-arrears', { noticeServed: 'No' }, 'money-judgment'],
    ['money-judgment', {}, 'recovery-steps'],
    ['recovery-steps', {}, 'rent-summary'],
    ['rent-summary', { rentDetails_Frequency: 'MONTHLY' }, 'arrears-proof'],
    [
      'arrears-proof',
      { rentDetails_Frequency: 'MONTHLY', rentArrears_ProofType: 'UPLOAD_STATEMENT' },
      'upload-rent-statement',
    ],
    [
      'upload-rent-statement',
      { rentDetails_Frequency: 'MONTHLY', rentArrears_ProofType: 'UPLOAD_STATEMENT' },
      'arrears-cya',
    ],
  ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
    await expect(next(claim, step)).resolves.toBe(expected);
  });

  it('asks the rent due day for monthly rent and the due weekday for weekly rent after Create a rent statement', async () => {
    const monthly: CitizenPossessionClaim = { rentDetails_Frequency: 'MONTHLY', rentArrears_ProofType: 'TABLE' };
    await expect(next(monthly, 'arrears-proof')).resolves.toBe('rent-due-day');
    await expect(next(monthly, 'rent-due-day')).resolves.toBe('statement-period');
    const weekly: CitizenPossessionClaim = { rentDetails_Frequency: 'WEEKLY', rentArrears_ProofType: 'TABLE' };
    await expect(next(weekly, 'arrears-proof')).resolves.toBe('rent-due-weekday');
    await expect(next(weekly, 'rent-due-weekday')).resolves.toBe('statement-period');
  });

  it('creates a rent statement from the start date, then shows it', async () => {
    const table: CitizenPossessionClaim = { rentDetails_Frequency: 'WEEKLY', rentArrears_ProofType: 'TABLE' };
    await expect(next(table, 'statement-period')).resolves.toBe('rent-statement');
    await expect(next(table, 'rent-statement')).resolves.toBe('arrears-cya');
  });

  it('asks for an upload, not a created statement, for Upload a rent statement', async () => {
    const upload: CitizenPossessionClaim = {
      rentDetails_Frequency: 'MONTHLY',
      rentArrears_ProofType: 'UPLOAD_STATEMENT',
    };
    await expect(next(upload, 'arrears-proof')).resolves.toBe('upload-rent-statement');
    await expect(next(upload, 'upload-rent-statement')).resolves.toBe('arrears-cya');
  });

  it('skips the upload or create page for an informal arrangement, which goes straight to the upload', async () => {
    const informal: CitizenPossessionClaim = {
      rentDetails_Frequency: 'OTHER',
      rentStatement: { rentPaymentPattern: 'INFORMAL' },
    };
    await expect(next(informal, 'rent-summary')).resolves.toBe('upload-rent-statement');
    await expect(next(informal, 'upload-rent-statement')).resolves.toBe('arrears-cya');
  });

  it('offers rent paid at fixed intervals the upload or create page, and asks the interval to create one', async () => {
    const fixed: CitizenPossessionClaim = {
      rentDetails_Frequency: 'OTHER',
      rentStatement: { rentPaymentPattern: 'FIXED_INTERVALS' },
    };
    await expect(next(fixed, 'rent-summary')).resolves.toBe('arrears-proof');
    const create: CitizenPossessionClaim = {
      ...fixed,
      rentArrears_ProofType: 'TABLE',
      rentStatement: { ...fixed.rentStatement, rentIntervalCount: 3, rentIntervalUnit: 'MONTHS' },
    };
    await expect(next(create, 'arrears-proof')).resolves.toBe('rent-interval');
    await expect(next(create, 'rent-interval')).resolves.toBe('statement-period');
    const upload: CitizenPossessionClaim = { ...fixed, rentArrears_ProofType: 'UPLOAD_STATEMENT' };
    await expect(next(upload, 'arrears-proof')).resolves.toBe('upload-rent-statement');
  });

  it('goes back through the rent arrears questions in order', async () => {
    const other: CitizenPossessionClaim = {
      rentDetails_Frequency: 'OTHER',
      rentStatement: { rentPaymentPattern: 'INFORMAL' },
      noticeServed: 'Yes',
    };
    await expect(previous(other, 'upload-rent-statement')).resolves.toBe('rent-summary');
    await expect(previous(other, 'rent-summary')).resolves.toBe('recovery-steps');
    await expect(previous(other, 'recovery-steps')).resolves.toBe('money-judgment');
    await expect(previous(other, 'money-judgment')).resolves.toBe('current-arrears');
    await expect(previous(other, 'current-arrears')).resolves.toBe('rent-payment-pattern');
    await expect(previous(other, 'rent-payment-pattern')).resolves.toBe('rent-frequency');
  });
});
