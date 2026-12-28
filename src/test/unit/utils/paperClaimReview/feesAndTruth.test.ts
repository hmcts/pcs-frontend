import start from '../../../fixtures/paperClaimReviewStart.json';

import { feesAndTruthFromAnswers, feesAndTruthFromBody } from '@utils/paperClaimReview/feesAndTruth';
import { formFromAnswers, summaryRows, validateForm } from '@utils/paperClaimReview/form';
import type { FormAnswers } from '@utils/paperClaimReview/form';
import type { PaperClaimReviewRequest, PaperClaimReviewStart } from '@utils/paperClaimReview/types';
import { reviewViewModel } from '@utils/paperClaimReview/view';

const fixture = start as unknown as PaperClaimReviewStart;
const { options } = fixture;

function validForm(): FormAnswers {
  const form = formFromAnswers(fixture.answers);
  form.claimantType = 'PRIVATE_LANDLORD';
  form.grounds = ['ASSURED_GROUND_12'];
  form.groundsChosen = true;
  form.shownGroundSet = 'ASSURED_PRIVATE_LANDLORD';
  form.perDayCorrect = 'YES';
  return form;
}

const request = (form: FormAnswers): PaperClaimReviewRequest => validateForm(form, options).request!;

describe('how the court fee is paid', () => {
  it('reads nothing from a scan that ticked nothing', () => {
    expect(feesAndTruthFromAnswers({})).toMatchObject({ feesBranch: '', signedBy: '', dateSigned: { day: '' } });
  });

  it('reads the branch, and the account number without the PBA the form prints before it', () => {
    expect(feesAndTruthFromAnswers({ fees: { notIncludedReason: 'OTHER', otherReason: 'Waiting' } })).toMatchObject({
      feesBranch: 'NOT_INCLUDED',
      feesOtherReason: 'Waiting',
    });
    expect(
      feesAndTruthFromAnswers({ fees: { paymentMethod: 'PBA', accountNumber: 'PBA1234567', reference: 'CASE-42' } })
    ).toMatchObject({ feesBranch: 'PAID', feesAccountNumber: '1234567', feesReference: 'CASE-42' });
  });

  it('reads the controls from the posted body', () => {
    expect(
      feesAndTruthFromBody({
        fees: 'PAID',
        'fees-paymentMethod': 'PBA',
        'fees-accountNumber': ' 1234567 ',
        'fees-reference': 'CASE-42',
      })
    ).toMatchObject({ feesBranch: 'PAID', feesPaymentMethod: 'PBA', feesAccountNumber: '1234567' });
    expect(feesAndTruthFromBody({ fees: 'something else' }).feesBranch).toBe('');
  });

  it.each([
    [
      'Help with Fees applied for online',
      {
        feesNotIncludedReason: 'HWF_ONLINE',
        feesHelpWithFeesReference: 'HWF-A1B-23C',
        feesOtherReason: 'left over',
        feesPaymentMethod: 'CARD',
      },
      { notIncludedReason: 'HWF_ONLINE', helpWithFeesReference: 'HWF-A1B-23C' },
    ],
    [
      'Help with Fees by form',
      { feesNotIncludedReason: 'HWF_EX160', feesHelpWithFeesReference: 'left over' },
      { notIncludedReason: 'HWF_EX160' },
    ],
    [
      'another reason',
      {
        feesNotIncludedReason: 'OTHER',
        feesOtherReason: 'Waiting for a cheque',
        feesHelpWithFeesReference: 'left over',
      },
      { notIncludedReason: 'OTHER', otherReason: 'Waiting for a cheque' },
    ],
  ])('sends only the answers of the reason chosen for %s, and none of the payment', (_name, change, expected) => {
    const form = { ...validForm(), feesBranch: 'NOT_INCLUDED' as const, ...change };

    expect(request(form).fees).toEqual(expected);
  });

  it.each([
    [
      'a method with nothing more to ask',
      { feesPaymentMethod: 'CARD', feesAccountNumber: 'left over' },
      { paymentMethod: 'CARD' },
    ],
    [
      'the fee account',
      { feesPaymentMethod: 'PBA', feesAccountNumber: '1234567', feesReference: 'CASE-42' },
      { paymentMethod: 'PBA', accountNumber: '1234567', reference: 'CASE-42' },
    ],
    [
      'the fee account with no reference',
      { feesPaymentMethod: 'PBA', feesAccountNumber: '1234567', feesReference: '' },
      { paymentMethod: 'PBA', accountNumber: '1234567' },
    ],
  ])('sends only the payment for %s, and no reason', (_name, change, expected) => {
    const form = {
      ...validForm(),
      feesBranch: 'PAID' as const,
      feesNotIncludedReason: 'OTHER',
      feesOtherReason: 'left over',
      ...change,
    };

    expect(request(form).fees).toEqual(expected);
  });

  it('sends an empty answer, for pcs-api to refuse, when nothing was chosen', () => {
    expect(request({ ...validForm(), feesBranch: '', feesPaymentMethod: 'CARD' }).fees).toEqual({});
  });
});

describe('the statement of truth', () => {
  it('reads who signed and what, with the date as parts', () => {
    expect(
      feesAndTruthFromAnswers({
        statementOfTruth: {
          completedBy: 'LEGAL_REPRESENTATIVE',
          agreement: 'AGREED',
          fullName: 'Sam Smith',
          position: 'Partner',
          firmName: 'Smith LLP',
          dateSigned: '2026-03-01',
        },
      })
    ).toMatchObject({
      signedBy: 'LEGAL_REPRESENTATIVE',
      agreementsTicked: ['AGREED'],
      signerFullName: 'Sam Smith',
      signerFirmName: 'Smith LLP',
      dateSigned: { day: '1', month: '3', year: '2026' },
    });
  });

  it('reads the controls from the posted body', () => {
    expect(
      feesAndTruthFromBody({
        'statementOfTruth-completedBy': 'CLAIMANT',
        'statementOfTruth-agreement': 'BELIEVE_TRUE',
        'statementOfTruth-fullName': ' Priya Raman ',
        'statementOfTruth-dateSigned-day': '1',
        'statementOfTruth-dateSigned-month': '3',
        'statementOfTruth-dateSigned-year': '2026',
      })
    ).toMatchObject({ signedBy: 'CLAIMANT', agreementsTicked: ['BELIEVE_TRUE'], signerFullName: 'Priya Raman' });
  });

  it('sends a claimant signing with the claimant agreement, and no firm', () => {
    const form = {
      ...validForm(),
      signedBy: 'CLAIMANT',
      agreementsTicked: ['BELIEVE_TRUE'],
      signerFullName: 'Priya Raman',
      signerPosition: 'Litigation friend',
      signerFirmName: 'left over',
    };

    expect(request(form).statementOfTruth).toEqual({
      completedBy: 'CLAIMANT',
      agreement: 'BELIEVE_TRUE',
      fullName: 'Priya Raman',
      position: 'Litigation friend',
    });
  });

  it('sends a legal representative signing with their own agreement, the firm and the date as ISO', () => {
    const form = {
      ...validForm(),
      signedBy: 'LEGAL_REPRESENTATIVE',
      agreementsTicked: ['AGREED'],
      signerFullName: 'Sam Smith',
      signerPosition: 'Partner',
      signerFirmName: 'Smith LLP',
      dateSigned: { day: '1', month: '3', year: '2026' },
    };

    expect(request(form).statementOfTruth).toEqual({
      completedBy: 'LEGAL_REPRESENTATIVE',
      agreement: 'AGREED',
      fullName: 'Sam Smith',
      position: 'Partner',
      firmName: 'Smith LLP',
      dateSigned: '2026-03-01',
    });
  });

  it('leaves out an agreement that is not the one for who signed', () => {
    const form = { ...validForm(), signedBy: 'CLAIMANT', agreementsTicked: ['AGREED'] };

    expect(request(form).statementOfTruth).not.toHaveProperty('agreement');
  });

  it('takes the agreement for who signed when a box left ticked for the other signer is posted too', () => {
    const body = {
      'statementOfTruth-completedBy': 'LEGAL_REPRESENTATIVE',
      'statementOfTruth-agreement': ['BELIEVE_TRUE', 'AGREED'],
      'statementOfTruth-fullName': 'Sam Smith',
      'statementOfTruth-firmName': 'Smith LLP',
      'statementOfTruth-position': 'Partner',
    };

    const form = { ...validForm(), ...feesAndTruthFromBody(body) };

    expect(form.agreementsTicked).toEqual(['BELIEVE_TRUE', 'AGREED']);
    expect(request(form).statementOfTruth?.agreement).toBe('AGREED');
  });

  it("sends no agreement when only the other signer's box is ticked", () => {
    const form = {
      ...validForm(),
      ...feesAndTruthFromBody({
        'statementOfTruth-completedBy': 'LEGAL_REPRESENTATIVE',
        'statementOfTruth-agreement': 'BELIEVE_TRUE',
      }),
    };

    expect(request(form).statementOfTruth).not.toHaveProperty('agreement');
  });

  it('sends a date that is not a real one as typed, for pcs-api to refuse', () => {
    const form = { ...validForm(), dateSigned: { day: '31', month: '2', year: '2026' } };

    expect(request(form).statementOfTruth?.dateSigned).toBe('2026-02-31');
  });

  it('sends nothing for a date left empty', () => {
    expect(request(validForm()).statementOfTruth).not.toHaveProperty('dateSigned');
  });

  it('sends an empty answer, for pcs-api to refuse, when nobody signed', () => {
    const form = { ...validForm(), signedBy: '', agreementsTicked: ['BELIEVE_TRUE'], signerFullName: '' };

    expect(request(form).statementOfTruth).toEqual({});
  });
});

describe('check your answers', () => {
  const rows = (form: FormAnswers): Record<string, { html: string; anchor: string }> =>
    Object.fromEntries(summaryRows(request(form), options).map(row => [row.key, row]));

  it('lists a reason payment is not included, with what goes with it', () => {
    const form = {
      ...validForm(),
      feesBranch: 'NOT_INCLUDED' as const,
      feesNotIncludedReason: 'HWF_ONLINE',
      feesHelpWithFeesReference: 'HWF-A1B-23C',
    };

    expect(rows(form)['How the court fee is paid']).toEqual({
      key: 'How the court fee is paid',
      html: 'Payment is not included with the claim form<br>I have applied for Help with Fees online<br>Help with Fees reference number: HWF-A1B-23C',
      anchor: 'fees',
    });
  });

  it('lists how it is paid, with the fee account as PBA and seven numbers', () => {
    const form = {
      ...validForm(),
      feesBranch: 'PAID' as const,
      feesPaymentMethod: 'PBA',
      feesAccountNumber: '1234567',
      feesReference: 'CASE-42',
    };

    expect(rows(form)['How the court fee is paid'].html).toBe(
      'Payment is made<br>Pay fee using Payment by Account (PBA)<br>Fee account number: PBA1234567<br>Reference: CASE-42'
    );
  });

  it('lists who signed the statement of truth, what they agreed to and when, with a link back to it', () => {
    const form = {
      ...validForm(),
      signedBy: 'LEGAL_REPRESENTATIVE',
      agreementsTicked: ['AGREED'],
      signerFullName: 'Sam <b>Smith</b>',
      signerPosition: 'Partner',
      signerFirmName: 'Smith LLP',
      dateSigned: { day: '1', month: '3', year: '2026' },
    };

    const row = rows(form)['Statement of truth'];

    expect(row.anchor).toBe('statementOfTruth-completedBy');
    expect(row.html).toBe(
      [
        'Claimant’s legal representative (as defined by CPR 2.3 (1))',
        'The claimant believes that the facts stated in this claim form are true. I am authorised by the claimant to sign this statement.',
        'Full name: Sam &lt;b&gt;Smith&lt;/b&gt;',
        'Position or office held: Partner',
        'Firm: Smith LLP',
        'Date signed: 1 March 2026',
      ].join('<br>')
    );
  });
});

describe('the agreement box on the page again', () => {
  it('ticks only the box of the signer chosen, whatever was left ticked for the other', () => {
    const form = {
      ...validForm(),
      ...feesAndTruthFromBody({
        'statementOfTruth-completedBy': 'LEGAL_REPRESENTATIVE',
        'statementOfTruth-agreement': ['BELIEVE_TRUE', 'AGREED'],
      }),
    };

    const view = reviewViewModel(fixture, form, []) as { agreementItems: { signer: string; checked: boolean }[] };

    expect(view.agreementItems.map(item => [item.signer, item.checked])).toEqual([
      ['CLAIMANT', false],
      ['LEGAL_REPRESENTATIVE', true],
    ]);
  });
});

describe('the review page parts', () => {
  const model = (form: FormAnswers): Record<string, unknown> => reviewViewModel(fixture, form, []);

  it('offers the reasons, payment methods, signers and the one agreement for each signer from the options', () => {
    const view = model(validForm()) as {
      feeNotIncludedItems: { value: string }[];
      paymentMethodItems: { value: string; checked: boolean }[];
      signerItems: { value: string }[];
      agreementItems: { signer: string; value: string; text: string; checked: boolean }[];
    };

    expect(view.feeNotIncludedItems.map(item => item.value)).toEqual(['HWF_ONLINE', 'HWF_EX160', 'OTHER']);
    expect(view.paymentMethodItems.map(item => item.value)).toEqual([
      'CARD',
      'PHONE',
      'EMAIL',
      'CHEQUE',
      'IN_PERSON',
      'PBA',
    ]);
    expect(view.paymentMethodItems.find(item => item.checked)).toBeUndefined();
    expect(view.signerItems.map(item => item.value)).toEqual(['CLAIMANT', 'LEGAL_REPRESENTATIVE']);
    expect(view.agreementItems.map(item => [item.signer, item.value])).toEqual([
      ['CLAIMANT', 'BELIEVE_TRUE'],
      ['LEGAL_REPRESENTATIVE', 'AGREED'],
    ]);
  });

  it('shows the fees and statement of truth fields with their boxes on the pages they are printed on', () => {
    const view = model(validForm()) as {
      rowPages: Record<string, number[]>;
      fieldsByRow: Record<string, { key: string; tagText: string; readAsLabel: string }[]>;
    };

    expect(view.rowPages).toMatchObject({ grounds: [5], fees: [6], statementOfTruth: [7] });
    expect(view.fieldsByRow.fees.map(field => field.key)).toEqual([
      'FEE_NOT_INCLUDED',
      'FEE_PAYMENT_METHOD',
      'FEE_ACCOUNT',
    ]);
    expect(view.fieldsByRow.statementOfTruth.map(field => field.key)).toEqual(['STATEMENT_OF_TRUTH']);
    expect(view.fieldsByRow.fees[0]).toMatchObject({ tagText: 'Not filled in', readAsLabel: 'Ticked on the form' });
    expect(view.fieldsByRow.statementOfTruth[0].readAsLabel).toBe('Read from the form');
  });
});
