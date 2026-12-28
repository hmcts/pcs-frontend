import start from '../../../fixtures/paperClaimReviewStart.json';

import type { ParticularsForm } from '@utils/paperClaimReview/particulars';
import {
  particularsAnswers,
  particularsFromAnswers,
  particularsFromBody,
  particularsNoteLines,
  scheduleSummary,
} from '@utils/paperClaimReview/particulars';
import type { PaperClaimReviewRequest, PaperClaimReviewStart } from '@utils/paperClaimReview/types';

const fixture = start as unknown as PaperClaimReviewStart;
const options = fixture.options;
const chosen = [{ value: 'ASSURED_GROUND_8', label: 'Serious rent arrears (ground 8)' }];

const run = (form: ParticularsForm, country: string | null = 'ENGLAND', read?: PaperClaimReviewRequest) => {
  const issues: { id: string; message: string }[] = [];
  const result = particularsAnswers(form, { options, country, chosen, read }, issues);
  return { result, issues };
};
const blank = (): ParticularsForm => particularsFromAnswers({});
const filled = (): ParticularsForm => particularsFromAnswers(fixture.answers);
const messageFor = (issues: { id: string; message: string }[], id: string): string | undefined =>
  issues.find(issue => issue.id === id)?.message;

describe('particularsAnswers', () => {
  it('sends nothing when nothing was answered', () => {
    expect(run(blank())).toEqual({ result: undefined, issues: [] });
  });

  it('keeps what the paper form said, without the parts it did not say', () => {
    const { result, issues } = run(filled(), 'ENGLAND', fixture.answers as unknown as PaperClaimReviewRequest);
    expect(issues).toEqual([]);
    expect(result?.groundReasons).toEqual([
      { ground: '8', reason: 'The tenant owes more than two months rent.' },
      { reason: 'The tenant has also let the garden fall into disrepair.' },
    ]);
    expect(result?.notice).toEqual({ served: true, type: 'NOTICE_SEEKING_POSSESSION', dateServed: '2026-09-03' });
    expect(result?.arrears?.schedule?.entries).toBe(2);
  });

  it('sends a no as provided false, served false and present false', () => {
    const form = {
      ...blank(),
      arrearsRecoveryProvided: 'NO' as const,
      noticeServed: 'NO' as const,
      underlesseePresent: 'NO' as const,
    };
    expect(run(form).result).toEqual({
      arrearsRecovery: { provided: false },
      notice: { served: false },
      underlesseeOrMortgagee: { present: false },
    });
  });

  it('asks for details when information is provided, and limits them', () => {
    const form = {
      ...blank(),
      arrearsRecoveryProvided: 'YES' as const,
      defendantCircumstancesProvided: 'YES' as const,
      claimantCircumstancesProvided: 'YES' as const,
      claimantCircumstancesDetails: 'x'.repeat(951),
    };
    const { issues } = run(form);
    expect(messageFor(issues, 'particulars-arrearsRecovery-details')).toBe(
      'Give details of the previous steps taken to recover the rent arrears.'
    );
    expect(messageFor(issues, 'particulars-defendantCircumstances-details')).toBe(
      'Give details of the defendants’ circumstances.'
    );
    expect(messageFor(issues, 'particulars-claimantCircumstances-details')).toContain('950 characters or fewer');
  });

  it('limits the steps to recover the arrears to 500 characters', () => {
    const form = { ...blank(), arrearsRecoveryProvided: 'YES' as const, arrearsRecoveryDetails: 'x'.repeat(501) };
    expect(messageFor(run(form).issues, 'particulars-arrearsRecovery-details')).toContain('500 characters or fewer');
  });

  it('limits a reason for a ground to 500 characters', () => {
    const form = { ...blank(), groundReasons: { ASSURED_GROUND_8: 'x'.repeat(501) } };
    expect(messageFor(run(form).issues, 'particulars-groundReasons-ASSURED_GROUND_8')).toContain(
      '500 characters or fewer'
    );
  });

  it('checks a served notice for its type, the other type and the date', () => {
    const served = { ...blank(), noticeServed: 'YES' as const };
    expect(run(served).issues.map(issue => issue.id)).toEqual([
      'particulars-notice-type',
      'particulars-notice-dateServed-day',
    ]);
    const other = {
      ...served,
      noticeType: 'OTHER',
      noticeOtherType: 'x'.repeat(61),
      noticeDate: { day: '3', month: '9', year: '2026' },
    };
    expect(messageFor(run(other).issues, 'particulars-notice-otherTypeDetails')).toContain('60 characters or fewer');
    const future = { ...served, noticeType: 'NOTICE_TO_QUIT', noticeDate: { day: '1', month: '1', year: '2999' } };
    expect(messageFor(run(future).issues, 'particulars-notice-dateServed-day')).toBe(
      'The date the notice was served cannot be today or in the future.'
    );
  });

  it('asks the demotion and suspension questions only when they are claimed, and limits the reasons to 250', () => {
    const form = {
      ...blank(),
      demotion: 'YES' as const,
      demotionReason: 'x'.repeat(251),
      suspension: 'YES' as const,
    };
    const { issues } = run(form);
    expect(messageFor(issues, 'particulars-alternatives-demotionReason')).toContain('250 characters or fewer');
    expect(issues.map(issue => issue.id)).toEqual(
      expect.arrayContaining([
        'particulars-alternatives-demotionHousingAct',
        'particulars-alternatives-suspensionHousingAct',
      ])
    );
  });

  it('does not send the underlessee or the alternatives for a Wales claim', () => {
    const { result } = run(filled(), 'WALES');
    expect(result?.underlesseeOrMortgagee).toBeUndefined();
    expect(result?.alternatives).toBeUndefined();
    expect(result?.notice).toBeDefined();
  });
});

describe('particularsFromBody', () => {
  it('reads the reasons by the value of the ground', () => {
    const form = particularsFromBody({ 'particulars-groundReasons-ASSURED_GROUND_8': 'Owes rent.\r\n' });
    expect(form.groundReasons).toEqual({ ASSURED_GROUND_8: 'Owes rent.' });
  });
});

describe('case note lines', () => {
  const request = (particulars: PaperClaimReviewRequest['particulars']): PaperClaimReviewRequest =>
    ({ particulars }) as PaperClaimReviewRequest;

  it('keeps the reasons that are for no chosen ground', () => {
    const lines = particularsNoteLines(
      request({
        groundReasons: [{ ground: '8', reason: 'Owes.' }, { ground: '14', reason: 'Noise.' }, { reason: 'General.' }],
      }),
      chosen
    ).map(line => line.line);
    expect(lines).toEqual([
      'N119 4.1, reason for ground 14, which was not chosen: Noise.',
      'N119 4.1, reason not for a ground: General.',
    ]);
  });

  it('keeps the steps to recover the arrears only when there is no arrears total', () => {
    const particulars = { arrearsRecovery: { provided: true, details: 'Letters.' } };
    expect(particularsNoteLines(request(particulars), chosen).map(line => line.line)).toEqual([
      'N119 5, Steps already taken to recover any arrears: Letters.',
    ]);
    expect(particularsNoteLines({ ...request(particulars), arrearsTotal: '100.00' }, chosen)).toEqual([]);
  });
});

describe('scheduleSummary', () => {
  it('summarises the schedule that was read', () => {
    const rows = scheduleSummary(fixture.answers.particulars!.arrears!.schedule);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map(row => row.value).join(' ')).toContain('£1,750.00');
  });
});
