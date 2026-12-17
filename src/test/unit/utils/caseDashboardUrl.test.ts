import type { Request } from 'express';

import { caseDashboardUrl } from '@utils/caseDashboardUrl';

const CASE = '1234567890123456';

function req(claimantOfCase?: boolean): Request {
  return { res: { locals: { claimantOfCase } } } as unknown as Request;
}

describe('caseDashboardUrl', () => {
  it('is the claimant dashboard for the claimant of the case', () => {
    expect(caseDashboardUrl(req(true), CASE)).toBe(`/case/${CASE}/claimant-dashboard`);
  });

  it('is the case dashboard for anyone else', () => {
    expect(caseDashboardUrl(req(false), CASE)).toBe(`/case/${CASE}/dashboard`);
    expect(caseDashboardUrl(req(), CASE)).toBe(`/case/${CASE}/dashboard`);
  });

  it('is null without a valid case reference', () => {
    expect(caseDashboardUrl(req(true), undefined)).toBeNull();
    expect(caseDashboardUrl(req(true), 'not-a-case')).toBeNull();
    expect(caseDashboardUrl(req(false), undefined)).toBeNull();
  });
});
