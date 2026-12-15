import type { Request } from 'express';

import type { CitizenPossessionClaim } from '../../../../main/services/citizenPossessionClaim.interface';
import { flowConfig } from '../../../../main/steps/make-a-claim/flow.config';
import { stepRegistry } from '../../../../main/steps/make-a-claim/stepRegistry';
import { supportCard } from '../../../../main/steps/make-a-claim/summary';
import {
  clearSupportRequests,
  hasSupportRequests,
  isUnconfirmedNoSupport,
  warnBeforeClearingSupport,
} from '../../../../main/steps/make-a-claim/supportRequestWarning';

import { getNextStep } from '@modules/steps/flow';
import type { CcdFlagDetailInCollection } from '@services/cuiRa/cuiRa.interface';

const flag = (status: string): CcdFlagDetailInCollection => ({
  id: 'f',
  value: {
    name: 'Phone hearing',
    name_cy: 'Phone hearing',
    status,
    flagCode: 'RA0033',
    path: [{ id: 'p', value: 'Party' }],
    dateTimeModified: '2026-12-01T10:00:00',
    dateTimeCreated: '2026-12-01T10:00:00',
    hearingRelevant: 'No',
    availableExternally: 'Yes',
  },
});
const withFlags = (...statuses: string[]): CitizenPossessionClaim => ({
  otherInformation: {
    languageUsed: 'WELSH',
    supportFlags: { partyName: 'Billy', roleOnCase: 'Claimant', details: statuses.map(flag) },
  },
});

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
    session: { user: { email: 'a@example.test' } },
    params: { caseReference: '1234' },
    res: { locals: { validatedCase: { id: '1234', data: { citizenPossessionClaim: claim } } } },
  } as unknown as Request;
}

describe('the support requests deletion warning', () => {
  const requested = withFlags('Requested');
  const skip = { choice: 'skip' };
  const warning = '/case/1234/make-a-claim/delete-support-requests';

  it('counts support as requested only while a request is not inactive', () => {
    expect(hasSupportRequests(requested)).toBe(true);
    expect(hasSupportRequests(withFlags('Inactive', 'Active'))).toBe(true);
    expect(hasSupportRequests(withFlags('Inactive'))).toBe(false);
    expect(hasSupportRequests(withFlags())).toBe(false);
    expect(hasSupportRequests({ otherInformation: {} })).toBe(false);
    expect(hasSupportRequests({})).toBe(false);
  });

  it('warns on "I do not need any support" when requests exist, carrying the Change link it came from', () => {
    expect(warnBeforeClearingSupport(request(requested, skip))).toBe(warning);
    expect(warnBeforeClearingSupport(request(requested, skip, { returnTo: 'check-your-answers' }))).toBe(
      `${warning}?returnTo=check-your-answers`
    );
  });

  it('carries the draft version the page was shown with', () => {
    expect(warnBeforeClearingSupport(request({ ...requested, draftVersion: 3 }, { ...skip, draftVersion: '3' }))).toBe(
      `${warning}?draftVersion=3`
    );
  });

  it('refuses a warning for a page that is out of date with the saved claim', () => {
    const saved = { ...requested, draftVersion: 5 };
    expect(warnBeforeClearingSupport(request(saved, { ...skip, draftVersion: '3' }))).toContain(
      'submitError=DRAFT_CHANGED'
    );
  });

  it.each([
    ['no requests', {}, skip],
    ['only inactive requests', withFlags('Inactive'), skip],
    ['the choice to go on to the questions', requested, { choice: 'continue' }],
    ['a confirmed choice', requested, { ...skip, confirmClearSupport: 'yes' }],
    ['no choice', requested, {}],
  ])('does not warn for %s', (_name, claim, body) => {
    expect(warnBeforeClearingSupport(request(claim, body))).toBeUndefined();
  });

  it('does not warn when the page is only shown', () => {
    expect(warnBeforeClearingSupport(request(requested, {}, {}, 'GET'))).toBeUndefined();
    expect(isUnconfirmedNoSupport(request(requested, skip, {}, 'GET'))).toBe(false);
  });

  it('carries only a well-formed draft version through the warning', () => {
    expect(warnBeforeClearingSupport(request(requested, { ...skip, draftVersion: '5abc' }))).toBe(warning);
    expect(warnBeforeClearingSupport(request(requested, { ...skip, draftVersion: 'x' }))).toBe(warning);
    expect(warnBeforeClearingSupport(request({ ...requested, draftVersion: 5 }, { ...skip, draftVersion: '5' }))).toBe(
      `${warning}?draftVersion=5`
    );
  });

  it('clears the requests still wanted, keeping inactive ones and the party, so check your answers shows none', () => {
    const claim = withFlags('Requested', 'Inactive');
    expect(supportCard(request(claim)).rows[0].value.html).toBe('Phone hearing');
    clearSupportRequests(claim);
    expect(claim.otherInformation?.languageUsed).toBe('WELSH');
    expect(claim.otherInformation?.supportFlags).toMatchObject({ partyName: 'Billy', roleOnCase: 'Claimant' });
    expect(claim.otherInformation?.supportFlags?.details.map(d => d.value.status)).toEqual(['Inactive']);
    expect(supportCard(request(claim)).rows[0].value.html).toBe('makeAClaim:summary.noSupportRequested');
    const onlyWanted = withFlags('Requested');
    clearSupportRequests(onlyWanted);
    expect(onlyWanted.otherInformation?.supportFlags?.details).toEqual([]);
    expect(supportCard(request(onlyWanted)).rows[0].value.html).toBe('makeAClaim:summary.noSupportRequested');
    expect(() => clearSupportRequests({})).not.toThrow();
  });

  it('has the warning and the not changed pages, reached only by redirect or link, never as the next page', async () => {
    expect(stepRegistry['delete-support-requests']).toBeDefined();
    expect(stepRegistry['your-support-not-changed']).toBeDefined();
    expect(await getNextStep(request(requested), 'your-support', flowConfig, {})).not.toMatch(
      /delete-support-requests|your-support-not-changed/
    );
    expect(await getNextStep(request(requested), 'general-application', flowConfig, {})).not.toMatch(
      /delete-support-requests|your-support-not-changed/
    );
  });
});
