import type { Request } from 'express';

import { getNextStep, getPreviousStep } from '../../../../main/modules/steps/flow';
import { CcdCaseModel } from '../../../../main/services/ccdCaseData.model';
import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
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

const next = (claim: CitizenPossessionClaim, step: string) =>
  getNextStep(requestFor({ grounds: { hasRentArrearsGrounds: 'YES' }, ...claim }), step, flowConfig, {});

const previous = (claim: CitizenPossessionClaim, step: string) =>
  getPreviousStep(requestFor({ grounds: { hasRentArrearsGrounds: 'YES' }, ...claim }), step, flowConfig, {});

describe('the rent arrears pages', () => {
  it.each([
    ['rent-arrears', {}, 'rent-amount'],
    ['rent-amount', {}, 'rent-frequency'],
    ['rent-frequency', { rentArrears: { rentFrequency: 'OTHER' } }, 'rent-payment-pattern'],
    ['rent-frequency', { rentArrears: { rentFrequency: 'MONTHLY' } }, 'current-arrears'],
    ['rent-payment-pattern', { rentArrears: { rentFrequency: 'OTHER' } }, 'current-arrears'],
    ['current-arrears', { notice: { noticeServed: 'YES' } }, 'arrears-at-notice'],
    ['current-arrears', { notice: { noticeServed: 'NO' } }, 'money-judgment'],
    ['arrears-at-notice', { notice: { noticeServed: 'YES' } }, 'money-judgment'],
    ['money-judgment', {}, 'recovery-steps'],
    ['recovery-steps', {}, 'rent-summary'],
    ['rent-summary', { rentArrears: { rentFrequency: 'MONTHLY' } }, 'arrears-proof'],
    [
      'arrears-proof',
      { rentArrears: { rentFrequency: 'MONTHLY', proofType: 'UPLOAD_STATEMENT' } },
      'upload-rent-statement',
    ],
    [
      'upload-rent-statement',
      { rentArrears: { rentFrequency: 'MONTHLY', proofType: 'UPLOAD_STATEMENT' } },
      'arrears-cya',
    ],
  ] as [string, CitizenPossessionClaim, string][])('goes from %s with %j to %s', async (step, claim, expected) => {
    await expect(next(claim, step)).resolves.toBe(expected);
  });

  it('asks the rent due day for monthly rent and the due weekday for weekly rent after Create a rent statement', async () => {
    const monthly: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'MONTHLY', proofType: 'TABLE' } };
    await expect(next(monthly, 'arrears-proof')).resolves.toBe('rent-due-day');
    await expect(next(monthly, 'rent-due-day')).resolves.toBe('statement-period');
    const weekly: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'WEEKLY', proofType: 'TABLE' } };
    await expect(next(weekly, 'arrears-proof')).resolves.toBe('rent-due-weekday');
    await expect(next(weekly, 'rent-due-weekday')).resolves.toBe('statement-period');
  });

  it('creates a rent statement from the start date, then shows it', async () => {
    const table: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'WEEKLY', proofType: 'TABLE' } };
    await expect(next(table, 'statement-period')).resolves.toBe('rent-statement');
    await expect(next(table, 'rent-statement')).resolves.toBe('arrears-cya');
  });

  it('asks for an upload, not a created statement, for Upload a rent statement', async () => {
    const upload: CitizenPossessionClaim = { rentArrears: { rentFrequency: 'MONTHLY', proofType: 'UPLOAD_STATEMENT' } };
    await expect(next(upload, 'arrears-proof')).resolves.toBe('upload-rent-statement');
    await expect(next(upload, 'upload-rent-statement')).resolves.toBe('arrears-cya');
  });

  it('skips the upload or create page for an informal arrangement, which goes straight to the upload', async () => {
    const informal: CitizenPossessionClaim = {
      rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL' },
    };
    await expect(next(informal, 'rent-summary')).resolves.toBe('upload-rent-statement');
    await expect(next(informal, 'upload-rent-statement')).resolves.toBe('arrears-cya');
  });

  it('offers rent paid at fixed intervals the upload or create page, and asks the interval to create one', async () => {
    const fixed: CitizenPossessionClaim = {
      rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'FIXED_INTERVALS' },
    };
    await expect(next(fixed, 'rent-summary')).resolves.toBe('arrears-proof');
    const create: CitizenPossessionClaim = {
      rentArrears: { ...fixed.rentArrears, proofType: 'TABLE', rentIntervalCount: 3, rentIntervalUnit: 'MONTHS' },
    };
    await expect(next(create, 'arrears-proof')).resolves.toBe('rent-interval');
    await expect(next(create, 'rent-interval')).resolves.toBe('statement-period');
    const upload: CitizenPossessionClaim = { rentArrears: { ...fixed.rentArrears, proofType: 'UPLOAD_STATEMENT' } };
    await expect(next(upload, 'arrears-proof')).resolves.toBe('upload-rent-statement');
  });

  it('goes back through the rent arrears questions in order', async () => {
    const other: CitizenPossessionClaim = {
      rentArrears: { rentFrequency: 'OTHER', rentPaymentPattern: 'INFORMAL' },
      notice: { noticeServed: 'YES' },
    };
    await expect(previous(other, 'upload-rent-statement')).resolves.toBe('rent-summary');
    await expect(previous(other, 'rent-summary')).resolves.toBe('recovery-steps');
    await expect(previous(other, 'recovery-steps')).resolves.toBe('money-judgment');
    await expect(previous(other, 'money-judgment')).resolves.toBe('arrears-at-notice');
    await expect(previous(other, 'arrears-at-notice')).resolves.toBe('current-arrears');
    await expect(previous(other, 'current-arrears')).resolves.toBe('rent-payment-pattern');
    await expect(previous(other, 'rent-payment-pattern')).resolves.toBe('rent-frequency');
  });
});
