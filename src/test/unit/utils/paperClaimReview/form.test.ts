import start from '../../../fixtures/paperClaimReviewStart.json';

import {
  applyClaimantAction,
  applyDefendantAction,
  blankClaimant,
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
  scanPages: { number: number; label: string; toCheck: number; current: boolean }[];
  rowPages: Record<string, number[]>;
  initialPage: number;
  paged: boolean;
  [key: string]: unknown;
}

const harbourRow = {
  addressLine1: '3 Harbour Row',
  addressLine2: '',
  addressLine3: '',
  postTown: 'Salford',
  county: 'Greater Manchester',
  postCode: 'M5 3AA',
};

const fixture = start as unknown as PaperClaimReviewStart;
const { options } = fixture;

function validForm(): FormAnswers {
  const form = formFromAnswers(fixture.answers);
  form.claimantType = 'PRIVATE_LANDLORD';
  form.grounds = ['ASSURED_GROUND_12'];
  form.groundsChosen = true;
  form.shownGroundSet = 'ASSURED_PRIVATE_LANDLORD';
  form.feesBranch = 'PAID';
  form.feesPaymentMethod = 'CARD';
  form.signedBy = 'CLAIMANT';
  form.agreementsTicked = ['BELIEVE_TRUE'];
  form.signerFullName = 'Priya Raman';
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

const messages = (form: FormAnswers): string[] => validateForm(form, options).issues.map(issue => issue.message);

describe('claimants', () => {
  it('fills the form from the claimant and the additional claimants', () => {
    const form = formFromAnswers(fixture.answers);

    expect(form.claimant).toMatchObject({
      type: 'PERSON',
      firstName: 'Priya',
      lastName: 'Raman',
      organisationName: '',
    });
    expect(form.claimant.address.postCode).toBe('M5 3AA');
    expect(form.additionalClaimants).toHaveLength(1);
    expect(form.additionalClaimants[0]).toMatchObject({ type: 'PERSON', firstName: 'Dev', lastName: 'Raman' });
  });

  it('reads the claimants from the posted controls', () => {
    const form = formFromBody({
      'claimant-type': 'ORGANISATION',
      'claimant-organisationName': ' Acacia Homes Ltd ',
      'additionalClaimants-0-type': 'PERSON',
      'additionalClaimants-0-firstName': 'Dev',
      'additionalClaimants-1-type': 'nonsense',
    });

    expect(form.claimant).toMatchObject({ type: 'ORGANISATION', organisationName: 'Acacia Homes Ltd' });
    expect(form.additionalClaimants.map(c => c.type)).toEqual(['PERSON', '']);
  });

  it('adds and removes additional claimants', () => {
    const form = validForm();

    expect(applyClaimantAction(form, 'add-claimant')).toBe(true);
    expect(form.additionalClaimants).toHaveLength(2);
    expect(applyClaimantAction(form, 'remove-claimant-0')).toBe(true);
    expect(form.additionalClaimants.map(c => c.firstName)).toEqual(['']);
    expect(applyClaimantAction(form, 'continue')).toBe(false);
  });

  it('sends only the names of the chosen kind, and no additional claimants when there are none', () => {
    const form = validForm();
    form.claimant = {
      ...form.claimant,
      type: 'ORGANISATION',
      firstName: 'left over',
      lastName: 'left over',
      organisationName: 'Acacia Homes Ltd',
    };
    form.additionalClaimants = [];

    const { request } = validateForm(form, options);

    expect(request?.claimant).toEqual({
      type: 'ORGANISATION',
      organisationName: 'Acacia Homes Ltd',
      address: expect.objectContaining({ postCode: 'M5 3AA' }),
    });
    expect(request).not.toHaveProperty('additionalClaimants');
  });

  it('asks for the kind and names, numbering the additional claimants from 2', () => {
    const form = validForm();
    const here = form.claimant.address;
    form.claimant = { ...blankClaimant(), address: here };
    form.additionalClaimants = [
      { ...blankClaimant(), address: here },
      { ...blankClaimant(), type: 'PERSON', firstName: 'Dev', address: here },
      { ...blankClaimant(), type: 'ORGANISATION', address: here },
    ];

    expect(validateForm(form, options).issues).toEqual([
      { id: 'claimant-type', message: 'Say whether the claimant is a person or an organisation.' },
      { id: 'additionalClaimants-0-type', message: 'Say whether claimant 2 is a person or an organisation.' },
      { id: 'additionalClaimants-1-lastName', message: 'Enter the first and last name of claimant 3.' },
      {
        id: 'additionalClaimants-2-organisationName',
        message: 'Enter the name of the organisation that is claimant 4.',
      },
    ]);
  });

  it('limits names to 60 characters', () => {
    const form = validForm();
    const here = form.claimant.address;
    form.claimant = { ...blankClaimant(), type: 'PERSON', firstName: 'x'.repeat(61), lastName: 'Raman', address: here };
    form.additionalClaimants = [
      { ...blankClaimant(), type: 'ORGANISATION', organisationName: 'y'.repeat(61), address: here },
    ];

    expect(messages(form)).toEqual([
      'The first and last name of the claimant must be 60 characters or fewer.',
      'The name of the organisation that is claimant 2 must be 60 characters or fewer.',
    ]);
  });
});

describe('formFromAnswers with little or nothing read', () => {
  it('gives an empty form for an empty answers object, as after a scan that could not be read', () => {
    const form = formFromAnswers({});

    expect(form.defendants).toHaveLength(1);
    expect(form).toMatchObject({
      legislativeCountry: '',
      claimant: { type: '' },
      additionalClaimants: [],
      grounds: [],
      groundsChosen: false,
      tenancyType: '',
      startDate: { day: '', month: '', year: '' },
      rentAmount: '',
      perDayCorrect: '',
      arrearsTotal: '',
    });
    expect(form.propertyAddress.postCode).toBe('');
  });

  it('keeps what is there when only some answers are', () => {
    const form = formFromAnswers({ legislativeCountry: 'WALES', rent: { amount: '500.00' } });

    expect(form).toMatchObject({ legislativeCountry: 'WALES', rentAmount: '500.00', tenancyType: '' });
  });
});

describe('grounds', () => {
  it('re-renders rather than checking grounds against a set the page did not show', () => {
    const form = validForm();
    form.shownGroundSet = '';
    form.grounds = [];

    expect(validateForm(form, options)).toEqual({ issues: [], groundsChanged: true });

    form.shownGroundSet = 'SECURE_OR_FLEXIBLE';
    form.grounds = ['SECURE_RENT_ARREARS'];
    expect(validateForm(form, options)).toEqual({ issues: [], groundsChanged: true });
  });

  it('still reports the other errors when the set changed', () => {
    const form = validForm();
    form.shownGroundSet = '';
    form.rentAmount = '';

    const result = validateForm(form, options);

    expect(result.groundsChanged).toBe(true);
    expect(result.issues.map(issue => issue.id)).toEqual(['rent-amount']);
  });

  it('sends no grounds when no set applies to the claim', () => {
    const form = validForm();
    form.tenancyType = 'DEMOTED_TENANCY';
    form.grounds = ['ASSURED_GROUND_12'];

    expect(validateForm(form, options).request?.grounds).toEqual([]);
  });

  it('asks for at least one', () => {
    const form = validForm();
    form.grounds = [];
    expect(validateForm(form, options).issues).toEqual([
      { id: 'grounds', message: 'Select at least one ground for possession.' },
    ]);
  });

  it('does not ask for a ground while no set can be shown, so the fields that decide the set are asked first', () => {
    const form = validForm();
    form.grounds = [];
    form.claimantType = '';
    expect(issueIds(form)).toEqual(['claimantType']);

    form.claimantType = 'PRIVATE_LANDLORD';
    form.tenancyType = '';
    expect(issueIds(form)).toEqual(['tenancy-type']);

    form.tenancyType = 'ASSURED_TENANCY';
    form.legislativeCountry = '';
    expect(issueIds(form)).toEqual(['legislativeCountry']);
  });

  it('refuses a ground that is not in the set for the country, tenancy and claimant', () => {
    const form = validForm();
    form.grounds = ['SECURE_RENT_ARREARS'];
    expect(messages(form)).toEqual([
      'Select the grounds for possession from the list for this type of tenancy or contract.',
    ]);
  });

  it('does not check the set until the tenancy type and claimant type are valid, so those errors come first', () => {
    const form = validForm();
    form.tenancyType = '';
    form.grounds = ['SECURE_RENT_ARREARS'];
    expect(issueIds(form)).toEqual(['tenancy-type']);

    const other = validForm();
    other.claimantType = 'COMMUNITY_LANDLORD';
    other.grounds = ['SECURE_RENT_ARREARS'];
    expect(issueIds(other)).toEqual(['claimantType']);
  });

  it('needs details of the other ground, up to 500 characters, and sends them only then', () => {
    const form = validForm();
    form.grounds = ['ASSURED_OTHER'];
    expect(validateForm(form, options).issues).toEqual([
      { id: 'grounds-otherDescription', message: 'Give details of the other ground for possession.' },
    ]);

    form.otherGroundDescription = 'x'.repeat(501);
    expect(messages(form)).toEqual(['The details of the other ground for possession must be 500 characters or fewer.']);

    form.otherGroundDescription = 'Sub-letting without consent';
    expect(validateForm(form, options).request).toMatchObject({
      grounds: ['ASSURED_OTHER'],
      otherGroundDescription: 'Sub-letting without consent',
    });

    const unrelated = validForm();
    unrelated.otherGroundDescription = 'left over';
    expect(validateForm(unrelated, options).request).not.toHaveProperty('otherGroundDescription');
  });

  it('reads the ticked grounds from the posted controls', () => {
    expect(formFromBody({ grounds: 'A', 'grounds-chosen': 'YES' })).toMatchObject({
      grounds: ['A'],
      groundsChosen: true,
    });
    expect(formFromBody({ grounds: ['A', 'B'], 'grounds-otherDescription': ' details ' })).toMatchObject({
      grounds: ['A', 'B'],
      groundsChosen: false,
      otherGroundDescription: 'details',
    });
    expect(formFromBody({}).grounds).toEqual([]);
  });
});

describe('validateForm', () => {
  it('builds the request from a complete form, matching the contract', () => {
    const { issues, request } = validateForm(validForm(), options);

    expect(issues).toEqual([]);
    expect(request).toEqual({
      particulars: {
        arrearsRecovery: { provided: true, details: 'Two reminder letters were sent in July and August 2026.' },
        notice: { served: true, type: 'NOTICE_SEEKING_POSSESSION', dateServed: '2026-09-03' },
        defendantCircumstances: { provided: true, details: 'The defendant works nights.' },
        claimantCircumstances: { provided: true, details: 'The claimant relies on the rent to meet the mortgage.' },
        underlesseeOrMortgagee: { present: false },
        alternatives: {
          demotion: true,
          suspension: false,
          demotionHousingAct: 'SECTION_6A_2',
          expressTermsServed: true,
          expressTermsDetails: 'The terms are those of the original tenancy.',
          demotionReason: 'The tenant has caused repeated noise nuisance.',
        },
        arrears: { totalDate: '2026-02-01', atNotice: '875.00' },
      },
      propertyAddress: {
        addressLine1: '14 Acacia Avenue',
        addressLine2: 'Chorlton',
        addressLine3: '',
        postTown: 'Manchester',
        county: 'Greater Manchester',
        postCode: 'M21 9TB',
      },
      legislativeCountry: 'ENGLAND',
      claimant: { type: 'PERSON', firstName: 'Priya', lastName: 'Raman', address: harbourRow },
      additionalClaimants: [{ type: 'PERSON', firstName: 'Dev', lastName: 'Raman', address: harbourRow }],
      claimantType: 'PRIVATE_LANDLORD',
      grounds: ['ASSURED_GROUND_12'],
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
      fees: { paymentMethod: 'CARD' },
      statementOfTruth: { completedBy: 'CLAIMANT', agreement: 'BELIEVE_TRUE', fullName: 'Priya Raman' },
      contact: { email: 'priya.raman@example.com', phoneNumber: '0161 496 0734' },
      paperOnly: {
        includesResidentialProperty: true,
        humanRightsAct: false,
        personsInPossession: 'The defendants and their children.',
        legalRepresentativeCosts: '79.50',
        totalAmount: '483.50',
        reference: 'RL/BW/2291',
        dxNumber: 'DX 700999 Fictionford 3',
      },
    });
  });

  it('asks for what is missing', () => {
    const form = formFromAnswers(fixture.answers);
    form.propertyAddress.addressLine1 = '';
    form.claimant.lastName = '';

    expect(issueIds(form)).toEqual([
      'propertyAddress-addressLine1',
      'claimant-lastName',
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
    form.claimant.firstName = '<b>Priya</b>';
    form.perDayCorrect = 'NO';
    const request = validateForm(form, options).request!;

    const rows = Object.fromEntries(summaryRows(request, options).map(row => [row.key, row.html]));

    expect(rows['Claimant']).toBe('&lt;b&gt;Priya&lt;/b&gt; Raman<br>Person');
    expect(rows['Claimant 2']).toBe('Dev Raman<br>Person');
    expect(rows['Grounds for possession']).toBe('Ground 12 - breach of the tenancy');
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

describe('reviewViewModel grounds', () => {
  const grounds = (form: FormAnswers): { shown: boolean; ticked: string[]; headings: string[] } => {
    const model = reviewViewModel(fixture, form, []) as unknown as {
      groundsShown: boolean;
      groundGroups: { heading: string; items: { value: string; checked: boolean; id: string }[] }[];
    };
    return {
      shown: model.groundsShown,
      ticked: model.groundGroups.flatMap(group => group.items.filter(item => item.checked).map(item => item.value)),
      headings: model.groundGroups.map(group => group.heading),
    };
  };

  it('shows no grounds until the country, tenancy type and claimant type are chosen', () => {
    expect(grounds(formFromAnswers(fixture.answers))).toEqual({ shown: false, ticked: [], headings: [] });
  });

  it('shows the set for the claim under its headings, with what the scan ticked pre-selected', () => {
    const form = formFromAnswers(fixture.answers);
    form.claimantType = 'PRIVATE_LANDLORD';

    expect(grounds(form)).toEqual({
      shown: true,
      ticked: ['ASSURED_GROUND_12'],
      headings: ['Mandatory grounds', 'Discretionary grounds', 'Other grounds'],
    });
  });

  it("leaves the caseworker's ticks alone once they have chosen, keeping those that still apply", () => {
    const form = formFromAnswers(fixture.answers);
    form.claimantType = 'PRIVATE_LANDLORD';
    form.groundsChosen = true;
    form.grounds = ['ASSURED_GROUND_8', 'SECURE_RENT_ARREARS'];

    expect(grounds(form).ticked).toEqual(['ASSURED_GROUND_8']);

    form.grounds = [];
    expect(grounds(form).ticked).toEqual([]);
  });

  it('uses the set for the Welsh contract type', () => {
    const form = formFromAnswers(fixture.answers);
    form.legislativeCountry = 'WALES';
    form.tenancyWalesType = 'STANDARD_CONTRACT';
    form.claimantType = 'COMMUNITY_LANDLORD';

    expect(grounds(form).ticked).toEqual(['WALES_BREACH_157']);
  });

  it('says there are no grounds when everything that decides the set is chosen but no set exists', () => {
    const form = formFromAnswers(fixture.answers);
    form.claimantType = 'PRIVATE_LANDLORD';
    form.tenancyType = 'DEMOTED_TENANCY';
    const none = reviewViewModel(fixture, form, []) as unknown as { groundsNoSet: boolean; groundsShown: boolean };
    expect(none).toMatchObject({ groundsNoSet: true, groundsShown: false });

    form.claimantType = '';
    expect((reviewViewModel(fixture, form, []) as unknown as { groundsNoSet: boolean }).groundsNoSet).toBe(false);
  });

  it('names the set shown, for the page to post back', () => {
    const form = formFromAnswers(fixture.answers);
    form.claimantType = 'PRIVATE_LANDLORD';
    expect((reviewViewModel(fixture, form, []) as unknown as { groundSetName: string }).groundSetName).toBe(
      'ASSURED_PRIVATE_LANDLORD'
    );
  });

  it('puts the grounds field beside the grounds, as ticked on the form', () => {
    const model = reviewViewModel(fixture, formFromAnswers(fixture.answers), []) as ViewModel;

    expect(model.fieldsByRow.grounds.map(field => field.key)).toEqual(['POSSESSION_GROUNDS']);
    expect(model.fieldsByRow.grounds[0]).toMatchObject({
      readAsLabel: 'Ticked on the form',
      readLines: ['Rent arrears; Other breach of tenancy'],
      readPage: 5,
    });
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
      readLines: ['14 Acacia Avenue, Chorlton, Manchester, Greater Manchester, M219TB'],
      readPage: 9,
    });
    expect(model.fieldsByRow.claimant[0]).toMatchObject({ checked: true, confidence: '97% confident' });
    expect(model.calculatedDailyCharge).toBe('21.35');
    expect(model.scanPages[8]).toMatchObject({ number: 9, label: 'N119 page 1' });
    expect(model.scanPages[16]).toMatchObject({ number: 17, label: 'N119 page 9' });
    expect(model.documentUrl).toBe(`/paper-claim/${fixture.scanId}/scan.pdf`);
  });

  it('shows the daily rate with the daily charge input for another rent frequency', () => {
    const form = formFromAnswers(fixture.answers);

    const fixed = reviewViewModel(fixture, form, []) as ViewModel;
    form.rentFrequency = 'OTHER';
    const other = reviewViewModel(fixture, form, []) as ViewModel;

    expect(fixed.fieldsByRow.dailyRate.map(f => f.key)).toEqual(['DAILY_RENT']);
    expect(fixed.fieldsByRow.rentDailyCharge).toEqual([]);
    expect(other.fieldsByRow.dailyRate).toEqual([]);
    expect(other.fieldsByRow.rentDailyCharge.map(f => f.key)).toEqual(['DAILY_RENT']);
    expect(other.rowPages.rentAmount).toEqual([10]);
  });

  it('puts each answer on the page its region is on, and those with no region with the answers they go with', () => {
    const { rowPages } = reviewViewModel(fixture, formFromAnswers(fixture.answers), []) as ViewModel;

    expect(rowPages).toMatchObject({
      propertyAddress: [9],
      legislativeCountry: [9],
      claimant: [2, 3, 9],
      claimantType: [2, 3, 9],
      defendants: [3, 9],
      contact: [8],
      residentialProperty: [1],
      legalCosts: [1],
      totalAmount: [1],
      humanRightsAct: [5],
      personsInPossession: [10],
      grounds: [5],
      tenancyType: [10],
      tenancyStartDate: [10],
      rentFrequency: [10],
      rentAmount: [10],
      dailyRate: [10],
      arrearsTotal: [10],
      fees: [6],
      statementOfTruth: [7],
    });
  });

  it('stops counting the court fee fields of the branch not chosen on page 6', () => {
    const read = {
      ...fixture,
      fields: fixture.fields.map(field =>
        field.key === 'FEE_PAYMENT_METHOD' ? { ...field, outcome: 'EXTRACTED' as const } : field
      ),
    };
    const counts = (change: (form: FormAnswers) => void): number | undefined => {
      const form = formFromAnswers(fixture.answers);
      change(form);
      return (reviewViewModel(read, form, []) as ViewModel).scanPages.find(page => page.number === 6)?.toCheck;
    };

    expect(counts(() => undefined)).toBe(2);
    expect(counts(form => Object.assign(form, { feesBranch: 'PAID', feesPaymentMethod: 'CARD' }))).toBe(0);
    expect(counts(form => Object.assign(form, { feesBranch: 'PAID', feesPaymentMethod: 'PBA' }))).toBe(1);
    expect(
      counts(form => Object.assign(form, { feesBranch: 'NOT_INCLUDED', feesNotIncludedReason: 'HWF_EX160' }))
    ).toBe(1);
  });

  it('puts an answer read from several pages on each of them, and counts it on each', () => {
    const fields = fixture.fields.map(field =>
      field.key === 'DEFENDANT_NAMES'
        ? {
            ...field,
            outcome: 'LOW_CONFIDENCE' as const,
            regions: [1, 3, 4, 9].map(page => ({ page, polygon: [0, 0, 1, 0, 1, 1, 0, 1] })),
          }
        : field
    );

    const model = reviewViewModel({ ...fixture, fields }, formFromAnswers(fixture.answers), []) as ViewModel;

    expect(model.rowPages.defendants).toEqual([1, 3, 4, 9]);
    expect(model.rowPages.propertyAddress).toEqual([9]);
    expect(model.scanPages.filter(page => page.toCheck).map(page => [page.number, page.toCheck])).toEqual([
      [1, 1],
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 1],
      [6, 3],
      [7, 1],
      [9, 2],
      [10, 2],
      [12, 1],
    ]);
  });

  it('counts, for each page, the answers that still need checking, and opens on the first page with an answer', () => {
    const counts = (checked: string[]): Record<number, number> =>
      Object.fromEntries(
        (reviewViewModel(fixture, formFromAnswers(fixture.answers), checked) as ViewModel).scanPages
          .filter(page => page.toCheck)
          .map(page => [page.number, page.toCheck])
      );

    expect(counts([])).toEqual({ 2: 1, 5: 1, 6: 3, 7: 1, 9: 1, 10: 2, 12: 1 });
    expect(counts(['PROPERTY_ADDRESS', 'POSSESSION_GROUNDS', 'FEE_PAYMENT_METHOD'])).toEqual({
      2: 1,
      6: 2,
      7: 1,
      10: 2,
      12: 1,
    });
    const model = reviewViewModel(fixture, formFromAnswers(fixture.answers), []) as ViewModel;
    expect(model.initialPage).toBe(1);
    expect(model.scanPages.find(page => page.current)?.number).toBe(1);
    expect(model.paged).toBe(true);
  });

  it('opens on the page of the first answer with an error', () => {
    const model = reviewViewModel(
      fixture,
      formFromAnswers(fixture.answers),
      [],
      ['rent-amount', 'claimantType']
    ) as ViewModel;

    expect(model.initialPage).toBe(10);
  });

  it('shows every answer together when nothing was located on the scan', () => {
    const none = { ...fixture, fields: [], extraction: { status: 'FAILED' as const } };

    const model = reviewViewModel(none, formFromAnswers({}), []) as ViewModel;

    expect(model.paged).toBe(false);
    expect(model.initialPage).toBe(1);
    expect(Object.values(model.rowPages).every(pages => pages.join() === '1')).toBe(true);
  });

  it('gives the client what it needs to link the form to the scan', () => {
    const model = reviewViewModel(fixture, formFromAnswers(fixture.answers), []) as {
      clientData: { fields: unknown[]; claimantTypes: unknown };
    };

    expect(model.clientData.fields).toHaveLength(fixture.fields.length);
    expect(model.clientData.claimantTypes).toEqual(fixture.options.claimantTypes);
  });
});

describe('the addresses of the claimants and defendants', () => {
  const blankAddress = { addressLine1: '', addressLine2: '', addressLine3: '', postTown: '', county: '', postCode: '' };
  const readFrom = (change: (form: FormAnswers) => void): ReturnType<typeof validateForm> => {
    const form = validForm();
    change(form);
    return validateForm(form, options);
  };

  it("reads each claimant's address from the scan and from the posted controls", () => {
    const form = formFromBody({
      'claimant-address-addressLine1': ' 3 Harbour Row ',
      'claimant-address-postCode': 'M5 3AA',
      'additionalClaimants-0-address-postTown': 'Salford',
    });

    expect(form.claimant.address).toMatchObject({ addressLine1: '3 Harbour Row', postCode: 'M5 3AA' });
    expect(form.additionalClaimants[0].address.postTown).toBe('Salford');
  });

  it('requires an address for the claimant, and each additional claimant, and sends it', () => {
    const { issues, request } = readFrom(form => {
      form.claimant.address = { ...blankAddress };
      form.additionalClaimants[0].address = { ...blankAddress, addressLine1: '1 High Street' };
    });

    expect(issues).toEqual([
      { id: 'claimant-address-addressLine1', message: 'Enter the address of the claimant.' },
      { id: 'additionalClaimants-0-address-postTown', message: 'Enter the town or city of the address of claimant 2.' },
      { id: 'additionalClaimants-0-address-postCode', message: 'Enter the postcode of the address of claimant 2.' },
    ]);
    expect(request).toBeUndefined();
  });

  it('asks for the first line and a real postcode', () => {
    const { issues } = readFrom(form => {
      form.claimant.address = { ...blankAddress, postTown: 'Salford', postCode: 'nope' };
    });

    expect(issues).toEqual([
      { id: 'claimant-address-addressLine1', message: 'Enter the first line of the address of the claimant.' },
      { id: 'claimant-address-postCode', message: 'Enter a valid postcode for the address of the claimant.' },
    ]);
  });

  it('sends the postcode as AA9 9AA', () => {
    const { request } = readFrom(form => {
      form.claimant.address = { ...form.claimant.address, postCode: 'm53aa' };
    });

    expect(request?.claimant?.address?.postCode).toBe('M5 3AA');
  });

  it('asks both questions about the address of a defendant whose address was not read', () => {
    const form = formFromAnswers({
      ...fixture.answers,
      defendants: [{ nameKnown: true, firstName: 'Tomasz', lastName: 'Kowalski' }],
    });
    form.claimantType = 'PRIVATE_LANDLORD';

    expect(form.defendants[0]).toMatchObject({ addressKnown: '', addressSameAsProperty: '' });
    expect(validateForm({ ...validForm(), defendants: form.defendants }, options).issues).toEqual([
      { id: 'defendants-0-addressKnown', message: 'Say whether the address of defendant 1 is known' },
    ]);
  });

  it("keeps the address read for a defendant whose address is not the property's, and asks only for what is missing", () => {
    const other = {
      addressLine1: '2 Elm Road',
      addressLine2: '',
      addressLine3: '',
      postTown: 'Leeds',
      county: '',
      postCode: 'LS1 1AA',
    };
    const form = formFromAnswers({
      ...fixture.answers,
      defendants: [
        {
          nameKnown: true,
          firstName: 'Tomasz',
          lastName: 'Kowalski',
          addressKnown: true,
          addressSameAsProperty: false,
          correspondenceAddress: other,
        },
      ],
    });

    expect(form.defendants[0]).toMatchObject({ addressKnown: 'YES', addressSameAsProperty: 'NO' });
    expect(form.defendants[0].correspondenceAddress.addressLine1).toBe('2 Elm Road');
    expect(validateForm({ ...validForm(), defendants: form.defendants }, options).request?.defendants[0]).toMatchObject(
      { addressSameAsProperty: false, correspondenceAddress: { addressLine1: '2 Elm Road' } }
    );
  });
});

describe('the type of tenancy and the other rent frequency read from the scan', () => {
  it('shows what was written for a tenancy type that could not be matched, beside the empty choice', () => {
    const fields = fixture.fields.map(field =>
      field.key === 'TENANCY_TYPE'
        ? { ...field, outcome: 'LOW_CONFIDENCE' as const, text: 'Regulated tenancy', confidence: 0.6 }
        : field
    );
    const answers = { ...fixture.answers, tenancy: { ...fixture.answers.tenancy, type: undefined } };

    const model = reviewViewModel({ ...fixture, fields, answers }, formFromAnswers(answers), []) as unknown as {
      answers: FormAnswers;
      fieldsByRow: Record<string, { tagText: string; readLines: string[]; readPage: number }[]>;
    };

    expect(model.answers.tenancyType).toBe('');
    expect(model.fieldsByRow.tenancyType[0]).toMatchObject({
      tagText: 'Check this',
      readLines: ['Regulated tenancy'],
      readPage: 10,
    });
  });

  it('fills in the other rent frequency that was written, and sends it', () => {
    const answers = {
      ...fixture.answers,
      rent: { amount: '650.00', frequency: 'OTHER' as const, otherFrequency: 'Every four weeks', dailyCharge: '23.21' },
    };
    const form = { ...formFromAnswers(answers), claimantType: 'PRIVATE_LANDLORD', perDayCorrect: '' as const };
    form.grounds = ['ASSURED_GROUND_12'];
    form.groundsChosen = true;
    form.shownGroundSet = 'ASSURED_PRIVATE_LANDLORD';
    form.feesBranch = 'PAID';
    form.feesPaymentMethod = 'CARD';
    form.signedBy = 'CLAIMANT';
    form.agreementsTicked = ['BELIEVE_TRUE'];
    form.signerFullName = 'Priya Raman';

    expect(form.rentOtherFrequency).toBe('Every four weeks');
    expect(validateForm(form, options).request?.rent).toMatchObject({
      frequency: 'OTHER',
      otherFrequency: 'Every four weeks',
    });
  });
});

describe('line breaks in free text', () => {
  const paragraphs = (length: number): string => {
    const breaks = 6;
    const letters = length - breaks;
    const size = Math.floor(letters / (breaks + 1));
    const parts = Array.from({ length: breaks + 1 }, (_, i) =>
      'x'.repeat(i === breaks ? letters - size * breaks : size)
    );
    return parts.join('\r\n');
  };

  it('counts a line break once, as the character count does, when reading what was posted', () => {
    const body = {
      'particulars-defendantCircumstances-provided': 'YES',
      'particulars-defendantCircumstances-details': paragraphs(950),
      'particulars-arrearsRecovery-provided': 'YES',
      'particulars-arrearsRecovery-details': paragraphs(500),
      'paperOnly-personsInPossession': 'A\r\nB\rC',
    };
    const form = formFromBody(body);

    expect(form.defendantCircumstancesDetails).toHaveLength(950);
    expect(form.defendantCircumstancesDetails).not.toContain('\r');
    expect(form.arrearsRecoveryDetails).toHaveLength(500);
    expect(form.personsInPossession).toBe('A\nB\nC');
  });

  it('does not refuse an answer of exactly the limit written with line breaks', () => {
    const form = {
      ...validForm(),
      ...formFromBody({
        'particulars-defendantCircumstances-provided': 'YES',
        'particulars-defendantCircumstances-details': paragraphs(950),
        'particulars-claimantCircumstances-provided': 'YES',
        'particulars-claimantCircumstances-details': paragraphs(950),
      }),
    };
    const { issues } = validateForm(form, fixture.options);

    expect(issues.filter(issue => issue.id.startsWith('particulars-'))).toEqual([]);
  });
});
