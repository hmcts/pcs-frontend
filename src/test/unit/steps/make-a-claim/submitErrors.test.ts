import type { Request } from 'express';

import { CallbackRejectedError } from '../../../../main/HttpError';
import {
  draftChangedUrl,
  isDraftChanged,
  sectionDraftChangedItems,
} from '../../../../main/steps/make-a-claim/submitErrors';

jest.mock('@modules/steps', () => ({
  ...jest.requireActual('@modules/steps'),
  getTranslationFunction: () => (key: string) => key,
}));

const CASE = '1777027600017761';

const refused = (...reasons: string[]) => new CallbackRejectedError(reasons, 422);

describe('draft changed elsewhere', () => {
  it('is recognised from the refusal and sends the claimant to check their answers again', () => {
    expect(isDraftChanged(refused('DRAFT_CHANGED'))).toBe(true);
    expect(isDraftChanged(refused('DRAFT_NOT_FOUND'))).toBe(false);
    expect(isDraftChanged(new Error('DRAFT_CHANGED'))).toBe(false);
    expect(draftChangedUrl(CASE)).toBe(`/case/${CASE}/make-a-claim/check-your-answers?submitError=DRAFT_CHANGED`);
  });

  it("sends a refused save from a section's page to that section's check your answers page (HDPI-10428)", () => {
    const page = (step: string) => `/case/${CASE}/make-a-claim/${step}?submitError=DRAFT_CHANGED`;
    expect(draftChangedUrl(CASE, 'claimant-name')).toBe(page('claimant-cya'));
    expect(draftChangedUrl(CASE, 'claimant-cya')).toBe(page('claimant-cya'));
    expect(draftChangedUrl(CASE, 'defendant-name')).toBe(page('defendant-cya'));
    expect(draftChangedUrl(CASE, 'remove-claimant')).toBe(page('claimant-cya'));
    expect(draftChangedUrl(CASE, 'remove-defendant')).toBe(page('defendant-cya'));
    expect(draftChangedUrl(CASE, 'not-a-step')).toBe(page('check-your-answers'));
  });

  it("tells the claimant on a section's check your answers page, without asking them to submit again", () => {
    const req = (submitError?: string) => ({ query: { submitError } }) as unknown as Request;
    expect(sectionDraftChangedItems(req('DRAFT_CHANGED'))).toEqual([
      { text: 'makeAClaim:submitErrors.sectionDraftChanged' },
    ]);
    expect(sectionDraftChangedItems(req())).toEqual([]);
    expect(sectionDraftChangedItems(req('failed'))).toEqual([]);
  });
});
