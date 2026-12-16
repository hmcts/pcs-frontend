import type { Request } from 'express';

import { flowConfig } from '../../../../main/steps/make-a-claim/flow.config';
import {
  forgetStatementStartWhenUnused,
  hasCreatedStatement,
  warnBeforeClearingStatement,
  warnedStepOf,
} from '../../../../main/steps/make-a-claim/rentStatementWarning';
import { stepRegistry } from '../../../../main/steps/make-a-claim/stepRegistry';

import { getNextStep } from '@modules/steps/flow';
import type { CitizenPossessionClaim } from '@services/citizenPossessionClaim.interface';

const ROWS = [{ value: { periodStart: '2026-06-01' } }];

function request(
  claim: CitizenPossessionClaim,
  body: Record<string, string> = {},
  query: Record<string, string> = {},
  method = 'POST'
): Request {
  return {
    method,
    body,
    query,
    res: { locals: { validatedCase: { id: '1234', data: { citizenPossessionClaim: claim } } } },
  } as unknown as Request;
}

describe('the rent statement deletion warning', () => {
  const created: CitizenPossessionClaim = { rentArrears_ProofType: 'TABLE', rentStatement: { rentHistoryTable: ROWS } };
  const fixed: CitizenPossessionClaim = {
    ...created,
    rentDetails_Frequency: 'OTHER',
    rentStatement: { ...created.rentStatement, rentPaymentPattern: 'FIXED_INTERVALS' },
  };
  const warnOnProof = warnBeforeClearingStatement('arrears-proof');
  const warnOnPattern = warnBeforeClearingStatement('rent-payment-pattern');
  const warning = (from: string, returnTo = '') =>
    `/case/1234/make-a-claim/delete-rent-statement?from=${from}${returnTo}`;

  it('does not treat a draft version stored as a string as out of date', () => {
    const stored = { ...created, draftVersion: '5' } as unknown as CitizenPossessionClaim;
    expect(warnOnProof(request(stored, { proofType: 'UPLOAD_STATEMENT', draftVersion: '5' }))).toContain(
      'delete-rent-statement?from=arrears-proof'
    );
    expect(warnOnProof(request(stored, { proofType: 'UPLOAD_STATEMENT', draftVersion: '4' }))).toContain(
      'submitError='
    );
  });

  it('counts a statement as created only when it has a period', () => {
    expect(hasCreatedStatement(created)).toBe(true);
    expect(hasCreatedStatement({ rentArrears_ProofType: 'TABLE', rentStatement: { rentHistoryTable: [] } })).toBe(
      false
    );
    expect(hasCreatedStatement({})).toBe(false);
  });

  it('warns on a change to uploading, carrying the Change link it was made from', () => {
    expect(warnOnProof(request(created, { proofType: 'UPLOAD_STATEMENT' }))).toBe(warning('arrears-proof'));
    expect(warnOnProof(request(created, { proofType: 'UPLOAD_STATEMENT' }, { returnTo: 'arrears-cya' }))).toBe(
      warning('arrears-proof', '&returnTo=arrears-cya')
    );
  });

  it('warns on a change to an informal arrangement', () => {
    expect(warnOnPattern(request(fixed, { rentPaymentPattern: 'INFORMAL' }))).toBe(warning('rent-payment-pattern'));
  });

  it.each([
    ['an answer that keeps the statement', warnOnProof, created, { proofType: 'TABLE' }],
    ['an answer that is not one of the choices', warnOnProof, created, { proofType: 'LEDGER' }],
    ['no created statement', warnOnProof, {}, { proofType: 'UPLOAD_STATEMENT' }],
    [
      'a statement with no periods',
      warnOnProof,
      { rentArrears_ProofType: 'TABLE' as const, rentStatement: { rentHistoryTable: [] } },
      { proofType: 'UPLOAD_STATEMENT' },
    ],
    ['fixed intervals', warnOnPattern, fixed, { rentPaymentPattern: 'FIXED_INTERVALS' }],
    [
      'an informal arrangement for rent that is not at another frequency',
      warnOnPattern,
      { ...created, rentDetails_Frequency: 'MONTHLY' as const },
      { rentPaymentPattern: 'INFORMAL' },
    ],
    ['a confirmed change', warnOnProof, created, { proofType: 'UPLOAD_STATEMENT', confirmDeleteStatement: 'yes' }],
  ])('does not warn for %s', (_name, warn, claim, body) => {
    expect(warn(request(claim, body))).toBeUndefined();
  });

  it('does not warn when the page is only shown', () => {
    expect(warnOnProof(request(created, {}, {}, 'GET'))).toBeUndefined();
  });

  it('names only the pages whose answers can clear a statement', () => {
    expect(warnedStepOf(request(created, {}, { from: 'arrears-proof' }))).toBe('arrears-proof');
    expect(warnedStepOf(request(created, {}, { from: 'rent-payment-pattern' }))).toBe('rent-payment-pattern');
    expect(warnedStepOf(request(created, {}, { from: 'rent-amount' }))).toBeUndefined();
    expect(warnedStepOf(request(created, {}, { from: '__proto__' }))).toBeUndefined();
    expect(warnedStepOf(request(created))).toBeUndefined();
  });

  it('is a page the journey only reaches by redirect, never as the next page', async () => {
    expect(stepRegistry['delete-rent-statement']).toBeDefined();
    expect(await getNextStep(request(created), 'rent-statement-remove-payment', flowConfig, {})).not.toBe(
      'delete-rent-statement'
    );
    expect(await getNextStep(request(created), 'rent-statement', flowConfig, {})).not.toBe('delete-rent-statement');
  });

  describe('the remembered rent statement start date', () => {
    const withSession = (rentStatementPeriods?: Record<string, { statementStart: string }>) =>
      ({
        ...request(created),
        session: { rentStatementPeriods },
      }) as unknown as Request;
    const remembered = { '1234': { statementStart: '2026-06-01' }, '5678': { statementStart: '2026-01-01' } };
    const deleted: CitizenPossessionClaim = { rentArrears_ProofType: 'UPLOAD_STATEMENT' };
    const tableNoRows: CitizenPossessionClaim = { rentArrears_ProofType: 'TABLE' };

    it('is forgotten for the claim whose created statement the save deletes, and for no other', () => {
      const req = withSession(remembered);
      forgetStatementStartWhenUnused(req, created, deleted);
      expect(req.session.rentStatementPeriods).toEqual({ '5678': { statementStart: '2026-01-01' } });
    });

    it('is kept when the statement is kept, as when the claimant goes back and nothing is saved', () => {
      const req = withSession(remembered);
      forgetStatementStartWhenUnused(req, created, created);
      expect(req.session.rentStatementPeriods).toEqual(remembered);
    });

    it('is kept when there was no created statement to delete', () => {
      const req = withSession(remembered);
      forgetStatementStartWhenUnused(req, tableNoRows, tableNoRows);
      expect(req.session.rentStatementPeriods).toEqual(remembered);
    });

    it('is forgotten with no rows when the claim is no longer proved by a created statement', () => {
      const req = withSession(remembered);
      forgetStatementStartWhenUnused(req, tableNoRows, deleted);
      expect(req.session.rentStatementPeriods).toEqual({ '5678': { statementStart: '2026-01-01' } });
    });

    it('is forgotten when the claim no longer has any rent arrears answers', () => {
      const req = withSession(remembered);
      forgetStatementStartWhenUnused(req, created, {});
      expect(req.session.rentStatementPeriods).toEqual({ '5678': { statementStart: '2026-01-01' } });
    });

    it('is kept when the proof type is deleted but other rent answers remain, as a rent frequency change does', () => {
      const req = withSession(remembered);
      forgetStatementStartWhenUnused(
        req,
        { rentArrears_Total: '300000', rentArrears_ProofType: 'TABLE', rentDetails_CurrentRent: '100000' },
        { rentArrears_Total: '300000', rentDetails_CurrentRent: '100000' }
      );
      expect(req.session.rentStatementPeriods).toEqual(remembered);
    });

    it('is forgotten when every arrears answer is deleted, even if the rent itself is kept', () => {
      const req = withSession(remembered);
      forgetStatementStartWhenUnused(
        req,
        { rentArrears_Total: '300000', rentArrears_ProofType: 'TABLE', rentDetails_CurrentRent: '100000' },
        { rentDetails_CurrentRent: '100000' }
      );
      expect(req.session.rentStatementPeriods).toEqual({ '5678': { statementStart: '2026-01-01' } });
    });

    it('is kept when there were no arrears answers before or after the save', () => {
      const req = withSession(remembered);
      forgetStatementStartWhenUnused(req, { rentDetails_CurrentRent: '1' }, { rentDetails_CurrentRent: '1' });
      expect(req.session.rentStatementPeriods).toEqual(remembered);
    });

    it('does nothing when no date is remembered', () => {
      const req = withSession(undefined);
      forgetStatementStartWhenUnused(req, created, deleted);
      expect(req.session.rentStatementPeriods).toBeUndefined();
    });
  });
});
