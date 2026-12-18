import start from '../../../fixtures/paperClaimReviewStart.json';

import {
  applyDefendantAction,
  checkedFromBody,
  formFromAnswers,
  formFromBody,
  summaryRows,
  validateForm,
} from '@utils/paperClaimReview/form';
import type { FormAnswers } from '@utils/paperClaimReview/form';
import type { PaperClaimReviewStart } from '@utils/paperClaimReview/types';
import { reviewViewModel } from '@utils/paperClaimReview/view';

interface ViewModel {
  fieldsByRow: Record<string, { key: string }[]>;
  scanPages: { number: number; label: string }[];
  [key: string]: unknown;
}

const fixture = start as unknown as PaperClaimReviewStart;
const { options } = fixture;

function validForm(): FormAnswers {
  const form = formFromAnswers(fixture.answers);
  form.claimantType = 'PRIVATE_LANDLORD';
  form.perDayCorrect = 'YES';
  return form;
}

const issueIds = (form: FormAnswers): string[] => validateForm(form, options).issues.map(issue => issue.id);

describe('formFromAnswers', () => {
  it('fills the form from what was read', () => {
    const form = formFromAnswers(fixture.answers);

    expect(form.propertyAddress.postCode).toBe('M21 9TB');
    expect(form.legislativeCountry).toBe('ENGLAND');
    expect(form.defendants.map(d => `${d.firstName} ${d.lastName}`)).toEqual(['Tomasz Kowalski', 'Elena Kowalska']);
    expect(form.defendants[0]).toMatchObject({ nameKnown: 'YES', addressKnown: 'YES', addressSameAsProperty: 'YES' });
    expect(form.startDate).toEqual({ day: '1', month: '3', year: '2019' });
    expect(form.rentAmount).toBe('650.00');
    expect(form.perDayCorrect).toBe('');
    expect(form.dailyRateAmended).toBe('21.37');
  });

  it('starts with one blank defendant when none were read', () => {
    expect(formFromAnswers({ ...fixture.answers, defendants: [] }).defendants).toHaveLength(1);
  });
});

describe('formFromBody', () => {
  it('reads the posted controls, trimming text and dropping unknown choices', () => {
    const form = formFromBody({
      'propertyAddress-addressLine1': '  1 High Street ',
      legislativeCountry: 'WALES',
      'defendants-0-nameKnown': 'YES',
      'defendants-0-firstName': 'Sam',
      'defendants-2-nameKnown': 'maybe',
      'tenancy-startDate-year': '2019',
      'dailyRate-perDayCorrect': 'NO',
    });

    expect(form.propertyAddress.addressLine1).toBe('1 High Street');
    expect(form.legislativeCountry).toBe('WALES');
    expect(form.defendants).toHaveLength(2);
    expect(form.defendants[0]).toMatchObject({ nameKnown: 'YES', firstName: 'Sam' });
    expect(form.defendants[1].nameKnown).toBe('');
    expect(form.startDate.year).toBe('2019');
    expect(form.perDayCorrect).toBe('NO');
  });

  it('reads the fields ticked as checked, one or many', () => {
    expect(checkedFromBody({ checked: 'ADDRESS' })).toEqual(['ADDRESS']);
    expect(checkedFromBody({ checked: ['ADDRESS', 'RENT_AMOUNT', '<script>'] })).toEqual(['ADDRESS', 'RENT_AMOUNT']);
    expect(checkedFromBody({})).toEqual([]);
  });
});

describe('applyDefendantAction', () => {
  it('adds and removes defendants and leaves other actions alone', () => {
    const form = validForm();

    expect(applyDefendantAction(form, 'add-defendant')).toBe(true);
    expect(form.defendants).toHaveLength(3);
    expect(applyDefendantAction(form, 'remove-defendant-0')).toBe(true);
    expect(form.defendants.map(d => d.firstName)).toEqual(['Elena', '']);
    expect(applyDefendantAction(form, 'continue')).toBe(false);
  });
});

describe('validateForm', () => {
  it('builds the request from a complete form, matching the contract', () => {
    const { issues, request } = validateForm(validForm(), options);

    expect(issues).toEqual([]);
    expect(request).toEqual({
      propertyAddress: {
        addressLine1: '14 Acacia Avenue',
        addressLine2: 'Chorlton',
        addressLine3: '',
        postTown: 'Manchester',
        county: 'Greater Manchester',
        postCode: 'M21 9TB',
      },
      legislativeCountry: 'ENGLAND',
      claimantName: 'Priya Raman and Dev Raman',
      claimantType: 'PRIVATE_LANDLORD',
      defendants: [
        {
          nameKnown: true,
          firstName: 'Tomasz',
          lastName: 'Kowalski',
          addressKnown: true,
          addressSameAsProperty: true,
          correspondenceAddress: null,
        },
        {
          nameKnown: true,
          firstName: 'Elena',
          lastName: 'Kowalska',
          addressKnown: true,
          addressSameAsProperty: true,
          correspondenceAddress: null,
        },
      ],
      tenancy: {
        type: 'ASSURED_TENANCY',
        otherTypeDetails: null,
        walesType: null,
        walesOtherTypeDetails: null,
        startDate: '2019-03-01',
      },
      rent: { amount: '650.00', frequency: 'MONTHLY', otherFrequency: null, dailyCharge: null },
      dailyRate: { onForm: '21.37', perDayCorrect: true, amended: null },
      arrearsTotal: null,
    });
  });

  it('asks for what is missing', () => {
    const form = formFromAnswers(fixture.answers);
    form.propertyAddress.addressLine1 = '';
    form.claimantName = '';

    expect(issueIds(form)).toEqual([
      'propertyAddress-addressLine1',
      'claimantName',
      'claimantType',
      'dailyRate-perDayCorrect',
    ]);
  });

  it('checks the claimant type and tenancy type against the country', () => {
    const form = validForm();
    form.claimantType = 'COMMUNITY_LANDLORD';
    expect(issueIds(form)).toEqual(['claimantType']);

    form.legislativeCountry = 'WALES';
    form.claimantType = 'COMMUNITY_LANDLORD';
    expect(issueIds(form)).toEqual(['tenancy-walesType']);

    form.tenancyWalesType = 'OTHER';
    expect(issueIds(form)).toEqual(['tenancy-walesOtherTypeDetails']);
    form.tenancyWalesOtherTypeDetails = 'Licence';
    const { request } = validateForm(form, options);
    expect(request?.tenancy).toMatchObject({ type: null, walesType: 'OTHER', walesOtherTypeDetails: 'Licence' });
  });

  it('needs at least one defendant and checks each', () => {
    const form = validForm();
    form.defendants = [];
    expect(issueIds(form)).toEqual(['add-defendant']);

    form.defendants = [
      {
        nameKnown: 'YES',
        firstName: '',
        lastName: 'Kowalski',
        addressKnown: 'YES',
        addressSameAsProperty: 'NO',
        correspondenceAddress: {
          addressLine1: '',
          addressLine2: '',
          addressLine3: '',
          postTown: '',
          county: '',
          postCode: 'nope',
        },
      },
    ];
    expect(issueIds(form)).toEqual([
      'defendants-0-firstName',
      'defendants-0-correspondenceAddress-addressLine1',
      'defendants-0-correspondenceAddress-postTown',
      'defendants-0-correspondenceAddress-postCode',
    ]);
  });

  it('accepts a defendant whose name and address are not known', () => {
    const form = validForm();
    form.defendants = [{ ...form.defendants[0], nameKnown: 'NO', addressKnown: 'NO', addressSameAsProperty: '' }];

    const { request } = validateForm(form, options);

    expect(request?.defendants[0]).toEqual({
      nameKnown: false,
      firstName: null,
      lastName: null,
      addressKnown: false,
      addressSameAsProperty: null,
      correspondenceAddress: null,
    });
  });

  it.each([
    ['not a real date', { day: '31', month: '2', year: '2019' }],
    ['partly given', { day: '1', month: '', year: '2019' }],
    ['not numbers', { day: 'a', month: '3', year: '2019' }],
    ['in the future', { day: '1', month: '1', year: '2999' }],
  ])('rejects a tenancy start date that is %s', (_name, startDate) => {
    const form = validForm();
    form.startDate = startDate;
    expect(issueIds(form)[0]).toMatch(/^tenancy-startDate-/);
  });

  it('rejects a tenancy start year before 1900', () => {
    const form = validForm();
    form.startDate = { day: '1', month: '3', year: '1899' };
    expect(issueIds(form)).toEqual(['tenancy-startDate-year']);
  });

  it('limits how often the rent is paid to 60 characters', () => {
    const form = validForm();
    form.rentFrequency = 'OTHER';
    form.perDayCorrect = '';
    form.rentDailyCharge = '23.21';
    form.rentOtherFrequency = 'x'.repeat(61);
    expect(issueIds(form)).toEqual(['rent-otherFrequency']);

    form.rentOtherFrequency = 'x'.repeat(60);
    expect(issueIds(form)).toEqual([]);
  });

  it('accepts no tenancy start date', () => {
    const form = validForm();
    form.startDate = { day: '', month: '', year: '' };
    expect(validateForm(form, options).request?.tenancy.startDate).toBeNull();
  });

  it('checks money formats', () => {
    const form = validForm();
    form.rentAmount = '6 50';
    form.arrearsTotal = '12.345';
    expect(issueIds(form)).toEqual(['rent-amount', 'arrearsTotal']);
  });

  it('needs the corrected daily charge when the calculated one is wrong', () => {
    const form = validForm();
    form.perDayCorrect = 'NO';
    form.dailyRateAmended = '';
    expect(issueIds(form)).toEqual(['dailyRate-amended']);

    form.dailyRateAmended = '£21.37';
    expect(validateForm(form, options).request?.dailyRate).toEqual({
      onForm: '21.37',
      perDayCorrect: false,
      amended: '21.37',
    });
  });

  it('needs how often and the daily charge for other rent frequencies, and no daily rate answer', () => {
    const form = validForm();
    form.rentFrequency = 'OTHER';
    form.perDayCorrect = '';
    expect(issueIds(form)).toEqual(['rent-otherFrequency', 'rent-dailyCharge']);

    form.rentOtherFrequency = 'every 4 weeks';
    form.rentDailyCharge = '23.21';
    expect(validateForm(form, options).request).toMatchObject({
      rent: { frequency: 'OTHER', otherFrequency: 'every 4 weeks', dailyCharge: '23.21' },
      dailyRate: { perDayCorrect: null, amended: null },
    });
  });
});

describe('summaryRows', () => {
  it('lists the answers with labels, escaping what was typed', () => {
    const form = validForm();
    form.claimantName = '<b>Priya</b>';
    form.perDayCorrect = 'NO';
    const request = validateForm(form, options).request!;

    const rows = Object.fromEntries(summaryRows(request, options).map(row => [row.key, row.html]));

    expect(rows['Claimant name']).toBe('&lt;b&gt;Priya&lt;/b&gt;');
    expect(rows['Claimant type']).toBe('Private landlord');
    expect(rows['Property address']).toContain('14 Acacia Avenue<br>Chorlton');
    expect(rows['Tenancy type']).toBe('Assured tenancy');
    expect(rows['Tenancy start date']).toBe('1 March 2019');
    expect(rows['Rent']).toBe('£650.00 monthly');
    expect(rows['Calculated daily charge']).toBe('£21.35');
    expect(rows['Daily rent used']).toBe('£21.37 (corrected)');
    expect(rows['Total arrears']).toBe('Not given');
  });
});

describe('reviewViewModel', () => {
  it('puts each field under the part of the form it filled and counts the fields to confirm', () => {
    const model = reviewViewModel(fixture, formFromAnswers(fixture.answers), ['CLAIMANT_NAME']) as ViewModel;

    expect(model.fieldsByRow.propertyAddress.map((f: { key: string }) => f.key)).toEqual(['PROPERTY_ADDRESS']);
    expect(model.fieldsByRow.dailyRate.map((f: { key: string }) => f.key)).toEqual(['DAILY_RENT']);
    expect(model.fieldsByRow.arrearsTotal[0]).toMatchObject({ tagText: 'Not on the form', confirmable: false });
    expect(model.fieldsByRow.propertyAddress[0]).toMatchObject({
      tagText: 'Check this',
      readAs: '14 Acacia Avenue, Chorlton, Manchester, Greater Manchester, M219TB, page 9',
    });
    expect(model.fieldsByRow.claimantName[0]).toMatchObject({ checked: true, confidence: '97% confident' });
    expect(model.confirmableCount).toBe(9);
    expect(model.checkedCount).toBe(1);
    expect(model.calculatedDailyCharge).toBe('21.35');
    expect(model.scanPages[8]).toEqual({ number: 9, label: 'N119 9' });
    expect(model.documentUrl).toBe(`/paper-claim/${fixture.scanId}/scan.pdf`);
  });

  it('shows the daily rate with the daily charge input for another rent frequency, and counts it either way', () => {
    const form = formFromAnswers(fixture.answers);

    const fixed = reviewViewModel(fixture, form, []) as ViewModel;
    form.rentFrequency = 'OTHER';
    const other = reviewViewModel(fixture, form, []) as ViewModel;

    expect(fixed.fieldsByRow.dailyRate.map(f => f.key)).toEqual(['DAILY_RENT']);
    expect(fixed.fieldsByRow.rentDailyCharge).toEqual([]);
    expect(other.fieldsByRow.dailyRate).toEqual([]);
    expect(other.fieldsByRow.rentDailyCharge.map(f => f.key)).toEqual(['DAILY_RENT']);
    expect(fixed.confirmableCount).toBe(9);
    expect(other.confirmableCount).toBe(9);
  });

  it('gives the client what it needs to link the form to the scan', () => {
    const model = reviewViewModel(fixture, formFromAnswers(fixture.answers), []) as {
      clientData: { fields: unknown[]; claimantTypes: unknown };
    };

    expect(model.clientData.fields).toHaveLength(fixture.fields.length);
    expect(model.clientData.claimantTypes).toEqual(fixture.options.claimantTypes);
  });
});
