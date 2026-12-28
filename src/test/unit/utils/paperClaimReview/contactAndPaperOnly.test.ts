import start from '../../../fixtures/paperClaimReviewStart.json';

import {
  caseNoteLines,
  contactAndPaperOnlyFromAnswers,
  contactAndPaperOnlyFromBody,
  contactAnswers,
  paperOnlyAnswers,
} from '@utils/paperClaimReview/contactAndPaperOnly';
import { formFromAnswers, summaryRows, validateForm } from '@utils/paperClaimReview/form';
import type { FormAnswers } from '@utils/paperClaimReview/form';
import type { PaperClaimReviewRequest, PaperClaimReviewStart } from '@utils/paperClaimReview/types';

const fixture = start as unknown as PaperClaimReviewStart;
const { options } = fixture;

function validForm(): FormAnswers {
  const form = formFromAnswers(fixture.answers);
  form.claimantType = 'PRIVATE_LANDLORD';
  form.grounds = ['ASSURED_GROUND_12'];
  form.groundsChosen = true;
  form.shownGroundSet = 'ASSURED_PRIVATE_LANDLORD';
  form.perDayCorrect = 'YES';
  form.feesBranch = 'PAID';
  form.feesPaymentMethod = 'CARD';
  form.signedBy = 'CLAIMANT';
  form.agreementsTicked = ['BELIEVE_TRUE'];
  form.signerFullName = 'Priya Raman';
  return form;
}

const request = (form: FormAnswers): PaperClaimReviewRequest => validateForm(form, options).request!;
const issues = (form: FormAnswers): { id: string; message: string }[] => validateForm(form, options).issues;

describe('where documents are sent, and the answers only the paper forms ask', () => {
  it('reads what was read from the scan', () => {
    const form = contactAndPaperOnlyFromAnswers(fixture.answers);

    expect(form).toMatchObject({
      contactEmail: 'priya.raman@example.com',
      contactPhone: '0161 496 0734',
      includesResidentialProperty: 'YES',
      humanRightsAct: 'NO',
      legalRepresentativeCosts: '79.50',
      totalAmount: '483.50',
      reference: 'RL/BW/2291',
      dxNumber: 'DX 700999 Fictionford 3',
    });
    expect(form.contactAddress.addressLine1).toBe('');
  });

  it('reads nothing from a scan that read none of it', () => {
    expect(contactAndPaperOnlyFromAnswers({})).toMatchObject({
      contactEmail: '',
      includesResidentialProperty: '',
      humanRightsAct: '',
    });
  });

  it('reads the controls from the posted body', () => {
    expect(
      contactAndPaperOnlyFromBody({
        'contact-address-addressLine1': ' 1 High Street ',
        'contact-email': 'a@b.com',
        'paperOnly-includesResidentialProperty': 'NO',
        'paperOnly-humanRightsAct': 'maybe',
        'paperOnly-totalAmount': '10',
      })
    ).toMatchObject({
      contactAddress: { addressLine1: '1 High Street' },
      contactEmail: 'a@b.com',
      includesResidentialProperty: 'NO',
      humanRightsAct: '',
      totalAmount: '10',
    });
  });

  it('sends the contact details given, with the address only when one was given, and nothing when none is', () => {
    const none = { ...validForm(), contactEmail: '', contactPhone: '' };
    expect(contactAnswers(none)).toBeUndefined();
    expect(request(none)).not.toHaveProperty('contact');

    const address = {
      ...validForm(),
      contactAddress: {
        ...validForm().contactAddress,
        addressLine1: '1 High Street',
        postTown: 'Leeds',
        postCode: 'LS1 1AA',
      },
    };
    expect(request(address).contact).toEqual({
      address: expect.objectContaining({ addressLine1: '1 High Street' }),
      email: 'priya.raman@example.com',
      phoneNumber: '0161 496 0734',
    });
  });

  it('sends the answers only the paper forms ask as given, amounts as pounds and pence, and nothing when none is given', () => {
    const form = { ...validForm(), legalRepresentativeCosts: '£79.5', totalAmount: 'about 480' };

    expect(request(form).paperOnly).toMatchObject({
      includesResidentialProperty: true,
      humanRightsAct: false,
      legalRepresentativeCosts: '79.50',
      totalAmount: 'about 480',
      reference: 'RL/BW/2291',
    });

    const empty = contactAndPaperOnlyFromAnswers({});
    expect(paperOnlyAnswers(empty)).toBeUndefined();
  });

  it('leaves the checking of these to pcs-api, so a bad email or amount does not stop the request', () => {
    const form = { ...validForm(), contactEmail: 'not an email', contactPhone: '12' };

    expect(issues(form)).toEqual([]);
    expect(request(form).contact).toMatchObject({ email: 'not an email', phoneNumber: '12' });
  });
});

describe('the case note', () => {
  const lines = (change: Partial<PaperClaimReviewRequest>): string[] =>
    caseNoteLines({ ...fixture.answers, fees: {}, ...change }).map(entry => entry.line);

  it('lists the answers only the paper forms ask, labelled as the forms label them', () => {
    expect(lines({})).toEqual([
      'N5 page 1, which includes / does not include residential property: Includes residential property',
      "N5 page 1, Legal representative's costs: £79.50",
      'N5 page 1, Total amount: £483.50',
      'N5 3.5, Does, or will, the claim include any issues under the Human Rights Act 1998?: No',
      'N5 page 8, Reference number: RL/BW/2291',
      'N5 page 8, DX number: DX 700999 Fictionford 3',
      'N119 question 2, Persons in possession of the property: The defendants and their children.',
    ]);
  });

  it('numbers the Human Rights Act question 3.4 on the Welsh form', () => {
    expect(lines({ legislativeCountry: 'WALES' })[3]).toContain('N5 3.4,');
  });

  it('lists the court fee answers the online claim cannot store, and not Help with Fees applied for online', () => {
    const noPaperOnly = { paperOnly: undefined };

    expect(
      lines({ ...noPaperOnly, fees: { notIncludedReason: 'HWF_ONLINE', helpWithFeesReference: 'HWF-A1B-23C' } })
    ).toEqual([]);
    expect(lines({ ...noPaperOnly, fees: { notIncludedReason: 'HWF_EX160' } })).toEqual([
      'N5 page 6, How to pay the court fee: I have not included payment because I am applying for Help with Fees, see attached form EX160',
    ]);
    expect(lines({ ...noPaperOnly, fees: { notIncludedReason: 'OTHER', otherReason: 'Waiting' } })).toEqual([
      'N5 page 6, How to pay the court fee: I have not included payment because (other): Waiting',
    ]);
    expect(lines({ ...noPaperOnly, fees: { paymentMethod: 'CARD' } })).toEqual([
      'N5 page 6, How to pay the court fee: Debit or credit card',
    ]);
    expect(
      lines({ ...noPaperOnly, fees: { paymentMethod: 'PBA', accountNumber: '1234567', reference: 'CASE-42' } })
    ).toEqual([
      'N5 page 6, How to pay the court fee: Fee account (PBA)',
      'N5 page 6, Fee account details, Your account number: PBA1234567',
      'N5 page 6, Fee account details, Your reference: CASE-42',
    ]);
  });

  it('has nothing to list when nothing was given', () => {
    expect(
      caseNoteLines({ ...fixture.answers, paperOnly: undefined, fees: { notIncludedReason: 'HWF_ONLINE' } })
    ).toEqual([]);
  });
});

describe('check your answers', () => {
  const rows = (form: FormAnswers): Record<string, { html: string; anchor: string }> =>
    Object.fromEntries(summaryRows(request(form), options).map(row => [row.key, row]));

  it("lists each claimant's address, with a link to its first line", () => {
    const list = rows(validForm());

    expect(list['Claimant address']).toEqual({
      key: 'Claimant address',
      html: '3 Harbour Row<br>Salford<br>Greater Manchester<br>M5 3AA',
      anchor: 'claimant-address-addressLine1',
    });
    expect(list['Claimant 2 address'].anchor).toBe('additionalClaimants-0-address-addressLine1');
  });

  it('lists where documents are sent and how to reach the claimant, only what was given', () => {
    const list = rows(validForm());

    expect(list['Email address'].html).toBe('priya.raman@example.com');
    expect(list['UK phone number'].anchor).toBe('contact-phoneNumber');
    expect(list).not.toHaveProperty('Address for documents');

    const form = validForm();
    form.contactAddress = {
      ...form.contactAddress,
      addressLine1: '1 High Street',
      postTown: 'Leeds',
      postCode: 'LS1 1AA',
    };
    expect(rows(form)['Address for documents'].html).toBe('1 High Street<br>Leeds<br>LS1 1AA');
  });

  it('says which answers will be recorded in a case note, with a link to the first', () => {
    const row = rows(validForm())['Recorded in a case note'];

    expect(row.html).toContain('N5 page 1, Total amount: £483.50');
    expect(row.html).toContain('N5 page 8, Reference number: RL/BW/2291');
    expect(row.anchor).toBe('paperOnly-includesResidentialProperty');
  });

  it('has no case note row when there is nothing for one', () => {
    const form = {
      ...validForm(),
      ...contactAndPaperOnlyFromAnswers({}),
      feesBranch: 'NOT_INCLUDED' as const,
      feesNotIncludedReason: 'HWF_ONLINE',
      feesHelpWithFeesReference: 'HWF-A1B-23C',
    };

    expect(rows(form)).not.toHaveProperty('Recorded in a case note');
  });
});
