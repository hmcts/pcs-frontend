import { CallbackRejectedError } from '../../../../main/HttpError';
import { draftChangedUrl, isDraftChanged } from '../../../../main/steps/make-a-claim/submitErrors';

const CASE = '1777027600017761';

const refused = (...reasons: string[]) => new CallbackRejectedError(reasons, 422);

describe('draft changed elsewhere', () => {
  it('is recognised from the refusal and sends the claimant to check their answers again', () => {
    expect(isDraftChanged(refused('DRAFT_CHANGED'))).toBe(true);
    expect(isDraftChanged(refused('DRAFT_NOT_FOUND'))).toBe(false);
    expect(isDraftChanged(new Error('DRAFT_CHANGED'))).toBe(false);
    expect(draftChangedUrl(CASE)).toBe(`/case/${CASE}/make-a-claim/check-your-answers?submitError=DRAFT_CHANGED`);
  });
});
