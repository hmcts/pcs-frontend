import * as fs from 'fs';
import * as path from 'path';

import type { Application, NextFunction, Request, RequestHandler, Response } from 'express';
import { Environment } from 'nunjucks';

import { VIEW_RESPONSE_ROUTE } from '../../../main/constants/caseRoutes';
import { oidcMiddleware } from '../../../main/middleware';

import { getRequestLanguage, getTranslationFunction } from '@modules/i18n';
import viewTheResponseRoute from '@routes/viewTheResponse';
import type { CcdCaseData, CcdDefendantResponses } from '@services/ccdCase.interface';
import { ccdCaseService } from '@services/ccdCaseService';
import { RELEASE_1_4_ENABLED } from '@utils/featureFlags';
import { getLaunchDarklyFlag } from '@utils/getLaunchDarklyFlag';
import { isRespondToClaimEnabledForRelease } from '@utils/isRespondToClaimEnabledForUser';

const mockIsRespondToClaimEnabledForRelease = isRespondToClaimEnabledForRelease as jest.MockedFunction<
  typeof isRespondToClaimEnabledForRelease
>;

jest.mock('../../../main/middleware', () => ({
  oidcMiddleware: jest.fn((req, res, next) => next()),
}));

jest.mock('@utils/getLaunchDarklyFlag', () => ({
  getLaunchDarklyFlag: jest.fn(),
}));

const translationStrings: Record<string, string> = {
  'common:options.yes': 'Yes',
  'common:options.no': 'No',
  'common:options.imNotSure': "I'm not sure",
  'viewTheResponse:frequency.weekly': 'Weekly',
  'viewTheResponse:frequency.monthly': 'Monthly',
  'viewTheResponse:incomeFrequencies.WEEKLY': 'received every week',
  'viewTheResponse:incomeFrequencies.MONTHLY': 'received every month',
  'viewTheResponse:paymentFrequencies.WEEKLY': 'paid every week',
  'viewTheResponse:paymentFrequencies.MONTHLY': 'paid every month',
  'viewTheResponse:defendant.freeLegalAdviceOptions.YES': 'Yes',
  'viewTheResponse:defendant.freeLegalAdviceOptions.NO': 'No',
  'viewTheResponse:defendant.freeLegalAdviceOptions.PREFER_NOT_TO_SAY': 'Prefer not to say',
  'viewTheResponse:counterclaim.claimTypeOptions.PAYMENT_OR_COMPENSATION': 'A sum of money or compensation',
  'viewTheResponse:counterclaim.claimTypeOptions.SOMETHING_ELSE': 'Something else',
  'viewTheResponse:counterclaim.claimTypeOptions.BOTH': 'Both',
  'viewTheResponse:counterclaim.needHelpWithFeesOptions.NO': 'I do not need help paying the fee',
  'viewTheResponse:personsUnknown': 'Persons unknown',
  'viewTheResponse:addressUnknown': 'Address unknown',
  'viewTheResponse:sections.defendant1Details': 'Defendant 1 details',
  'viewTheResponse:sections.additionalDefendantDetails': 'Additional defendant {{number}} details',
  'viewTheResponse:sections.rankedDefendantDetails': 'Defendant {{number}} details',
  'viewTheResponse:answers.possessionNoticeReceived.yes': 'Yes',
  'viewTheResponse:answers.possessionNoticeReceived.no': 'No',
  'viewTheResponse:answers.makeCounterClaim.yes': 'Yes',
  'viewTheResponse:answers.makeCounterClaim.no': 'No',
  'viewTheResponse:answers.anyPaymentsMade.yes': 'Yes',
  'viewTheResponse:answers.anyPaymentsMade.no': 'No',
  'viewTheResponse:answers.repaymentPlanAgreed.yes': 'Yes',
  'viewTheResponse:answers.repaymentPlanAgreed.no': 'No',
  'viewTheResponse:answers.repayArrearsInstalments.yes': 'Yes',
  'viewTheResponse:answers.repayArrearsInstalments.no': 'No',
  'viewTheResponse:answers.dependantChildren.yes': 'Yes',
  'viewTheResponse:answers.dependantChildren.no': 'No',
  'viewTheResponse:answers.otherDependants.yes': 'Yes',
  'viewTheResponse:answers.otherDependants.no': 'No',
  'viewTheResponse:answers.otherTenants.yes': 'Yes',
  'viewTheResponse:answers.otherTenants.no': 'No',
  'viewTheResponse:answers.alternativeAccommodation.yes': 'Yes',
  'viewTheResponse:answers.alternativeAccommodation.no': 'No',
  'viewTheResponse:answers.shareAdditionalCircumstances.yes': 'Yes',
  'viewTheResponse:answers.shareAdditionalCircumstances.no': 'No',
  'viewTheResponse:answers.exceptionalHardship.yes': 'Yes',
  'viewTheResponse:answers.exceptionalHardship.no': 'No',
  'viewTheResponse:answers.universalCreditApplied.yes': 'Yes',
  'viewTheResponse:answers.universalCreditApplied.no': 'No',
  'viewTheResponse:answers.priorityDebts.yes': 'Yes',
  'viewTheResponse:answers.priorityDebts.no': 'No',
  'viewTheResponse:answers.otherConsiderations.yes': 'Yes',
  'viewTheResponse:answers.otherConsiderations.no': 'No',
  'viewTheResponse:answers.isClaimAmountKnown.yes': 'Yes',
  'viewTheResponse:answers.isClaimAmountKnown.no': 'No',
  'viewTheResponse:answers.appliedForHwf.yes': 'Yes',
  'viewTheResponse:answers.appliedForHwf.no': 'No',
};

jest.mock('@modules/i18n', () => ({
  getRequestLanguage: jest.fn(() => 'en'),
  getTranslationFunction: jest.fn(
    () =>
      ((key: string, options?: Record<string, unknown>) =>
        (translationStrings[key] ?? key).replace(/{{(\w+)}}/g, (_match, name) =>
          String(options?.[name] ?? '')
        )) as import('i18next').TFunction
  ),
}));

jest.mock('@services/ccdCaseService', () => ({
  ccdCaseService: {
    getCaseById: jest.fn(),
  },
}));

jest.mock('@utils/isRespondToClaimEnabledForUser', () => ({
  isRespondToClaimEnabledForRelease: jest.fn(),
}));

function buildComprehensiveCaseData(): CcdCaseData {
  return {
    legislativeCountry: 'Wales',
    claimantName: 'Example Claimant Ltd',
    propertyAddress: {
      AddressLine1: '10 Second Avenue',
      PostTown: 'London',
      PostCode: 'W3 7RX',
    },
    claimGroundSummaries: [
      {
        id: 'ground-1',
        value: {
          category: 'rent',
          code: 'G1',
          label: 'Rent arrears',
          isRentArrears: 'Yes',
        },
      },
    ],
    isExemptLandlord: 'YES',
    dateSubmitted: '2026-02-01',
    allDefendants: [
      { id: 'def-1', value: { firstName: 'Jane', lastName: 'Defendant' } },
      {
        id: 'def-2',
        value: {
          nameKnown: 'YES',
          firstName: 'Peter',
          lastName: 'Parker',
          addressKnown: 'YES',
          addressSameAsProperty: 'YES',
          dateOfBirth: '1985-07-20',
        },
      },
    ] as CcdCaseData['allDefendants'],
    possessionClaimResponse: {
      currentDefendantPartyId: 'def-1',
      claimIssuedDate: '2026-02-05',
      claimantServiceAddress: {
        AddressLine1: '1 Claimant Street',
        PostTown: 'London',
        PostCode: 'E1 1AA',
      },
      defendantContactDetails: {
        party: {
          firstName: 'Jane',
          lastName: 'Defendant',
          emailAddress: 'jane.defendant@example.com',
          phoneNumberProvided: 'YES',
          phoneNumber: '07700900000',
          address: {
            AddressLine1: '2 Defendant Road',
            PostTown: 'London',
            PostCode: 'N1 1AA',
          },
        },
      },
      defendantResponses: {
        statementOfTruthCompletedBy: 'Jane Defendant',
        contactByText: 'YES',
        contactByPhone: 'YES',
        contactByEmail: 'YES',
        contactByPost: 'YES',
        freeLegalAdvice: 'YES',
        dateOfBirth: '1990-05-15',
        disputeClaim: 'YES',
        disputeClaimDetails: 'I dispute the amount claimed',
        tenancyTypeConfirmation: 'NOT_SURE',
        tenancyType: 'Assured shorthold',
        tenancyStartDateConfirmation: 'YES',
        tenancyStartDate: '2018-03-01',
        possessionNoticeReceived: 'NO',
        noticeReceivedDate: '2025-12-01',
        rentArrearsAmountConfirmation: 'YES',
        rentArrearsAmount: '125000',
        exemptLandlord: 'YES',
        landlordLicensed: 'NO',
        writtenTerms: 'NOT_SURE',
        paymentAgreement: {
          anyPaymentsMade: 'YES',
          paymentDetails: 'Paid £500 in January',
          repaymentPlanAgreed: 'NOT_SURE',
          repaymentAgreedDetails: 'Verbal agreement',
          repayArrearsInstalments: 'YES',
          additionalRentContribution: '5000',
          additionalContributionFrequency: 'WEEKLY',
        },
        householdCircumstances: {
          shareAdditionalCircumstances: 'YES',
          additionalCircumstancesDetails: 'Health issues',
          exceptionalHardship: 'NO',
          exceptionalHardshipDetails: 'N/A',
          dependantChildren: 'YES',
          dependantChildrenDetails: 'Two children',
          otherDependants: 'NO',
          otherDependantDetails: '',
          alternativeAccommodation: 'NOT_SURE',
          alternativeAccommodationTransferDate: '2026-06-01',
          otherTenants: 'YES',
          otherTenantsDetails: 'One lodger',
          incomeFromJobs: 'YES',
          incomeFromJobsAmount: '250000',
          incomeFromJobsFrequency: 'MONTHLY',
          pension: 'NO',
          universalCredit: 'YES',
          universalCreditAmount: '10000',
          universalCreditFrequency: 'MONTHLY',
          otherBenefits: 'YES',
          otherBenefitsAmount: '5000',
          otherBenefitsFrequency: 'WEEKLY',
          moneyFromElsewhere: 'YES',
          moneyFromElsewhereDetails: 'Family support',
          priorityDebts: 'YES',
          debtTotal: '300000',
          debtContribution: '15000',
          debtContributionFrequency: 'MONTHLY',
          householdBills: { applies: 'YES', amount: '12000', frequency: 'MONTHLY' },
          loanPayments: { applies: 'NO' },
          childSpousalMaintenance: { applies: 'YES', amount: '8000', frequency: 'WEEKLY' },
          mobilePhone: { applies: 'YES', amount: '3000', frequency: 'MONTHLY' },
          groceryShopping: { applies: 'YES', amount: '20000', frequency: 'WEEKLY' },
          fuelParkingTransport: { applies: 'YES', amount: '4000', frequency: 'MONTHLY' },
          schoolCosts: { applies: 'NO' },
          clothing: { applies: 'YES', amount: '2000', frequency: 'MONTHLY' },
          otherExpenses: { applies: 'YES', amount: '1000', frequency: 'WEEKLY' },
        },
        otherConsiderations: 'YES',
        otherConsiderationsDetails: 'Awaiting housing benefit',
        makeCounterClaim: 'YES',
        counterClaim: {
          claimType: 'PAYMENT_OR_COMPENSATION',
          isClaimAmountKnown: 'YES',
          claimAmount: '500000',
          estimatedMaxClaimAmount: '750000',
          counterClaimAgainst: [{ id: 'claimant-1', value: { orgName: 'Example Claimant Ltd' } }],
          counterClaimFor: 'Unpaid repair costs',
          counterClaimReasons: 'The landlord did not carry out agreed repairs',
          otherOrderRequestDetails: 'Order the claimant to pay compensation',
          otherOrderRequestFacts: 'Repair invoices were sent on 1 January 2026',
          needHelpWithFees: 'NO',
        },
      },
    },
  };
}

function buildAlternateBranchesCaseData(): CcdCaseData {
  return {
    dateSubmitted: 'also-invalid',
    possessionClaimResponse: {
      claimIssuedDate: 'not-a-valid-date',
      defendantContactDetails: {
        party: {
          firstName: 'Alex',
          lastName: 'Smith',
          phoneNumberProvided: 'NO',
          address: {},
        },
      },
      defendantResponses: {
        tenancyStartDate: 'bad-date-value',
        disputeClaim: 'NO',
        tenancyTypeConfirmation: 'NO',
        possessionNoticeReceived: 'NOT_SURE',
        exemptLandlord: undefined,
        householdCircumstances: {
          incomeFromJobs: 'NO',
          universalCredit: 'NO',
          hasAppliedForUniversalCredit: 'YES',
          ucApplicationDate: '2026-01-15',
          pension: 'YES',
          pensionAmount: '10000',
          pensionFrequency: 'MONTHLY',
        },
      },
    },
  };
}

describe('viewTheResponse route', () => {
  let app: Application;

  const caseReference = '1234567890123456';

  function mockCaseById(data: CcdCaseData) {
    (ccdCaseService.getCaseById as jest.Mock).mockResolvedValue({
      id: caseReference,
      data,
    });
  }

  function viewTheResponseRequest(options: {
    caseReference?: string | number;
    sessionUser?: { accessToken?: string };
  }): Request {
    return {
      params: options.caseReference === undefined ? {} : { caseReference: options.caseReference },
      session: { user: options.sessionUser },
    } as unknown as Request;
  }

  function getHandler(): RequestHandler {
    const fn = (app.get as jest.Mock).mock.calls.find(call => call[0] === VIEW_RESPONSE_ROUTE)?.[2];
    if (typeof fn !== 'function') {
      throw new Error('view-the-response handler not registered');
    }
    return fn as RequestHandler;
  }

  beforeEach(() => {
    app = {
      get: jest.fn(),
    } as unknown as Application;
    (getLaunchDarklyFlag as jest.Mock).mockResolvedValue(true);
    mockIsRespondToClaimEnabledForRelease.mockResolvedValue(true);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should register GET /case/:caseReference/view-the-response with oidc middleware', () => {
    viewTheResponseRoute(app);

    expect(app.get).toHaveBeenCalledWith(VIEW_RESPONSE_ROUTE, oidcMiddleware, expect.any(Function));
  });

  it('should render the view-the-response template with case data from getCaseById', async () => {
    mockCaseById({
      propertyAddress: {
        AddressLine1: '10 Second Avenue',
        PostTown: 'London',
        PostCode: 'W3 7RX',
      },
      dateSubmitted: '2026-02-01',
      possessionClaimResponse: {
        claimIssuedDate: '2026-02-05',
        defendantResponses: {
          statementOfTruthCompletedBy: 'DEFENDANT',
        },
      },
    });

    viewTheResponseRoute(app);

    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      next
    );

    expect(ccdCaseService.getCaseById).toHaveBeenCalledWith('access-token-1', caseReference);
    expect(next).not.toHaveBeenCalled();
    expect(res.render).toHaveBeenCalledWith(
      'view-the-response',
      expect.objectContaining({
        caseReferenceDisplay: '1234-5678-9012-3456',
        caseDates: expect.objectContaining({
          rows: expect.arrayContaining([
            expect.objectContaining({
              key: { text: 'viewTheResponse:summary.dateIssued' },
              value: { text: '5 February 2026' },
            }),
            expect.objectContaining({
              key: { text: 'viewTheResponse:summary.dateSubmitted' },
              value: { text: '1 February 2026' },
            }),
          ]),
        }),
        dashboardUrl: `/case/${caseReference}/dashboard`,
        viewDocumentsUrl: `/case/${caseReference}/view-documents`,
      })
    );
  });

  it('should render all summary sections when case data is comprehensive', async () => {
    mockCaseById(buildComprehensiveCaseData());

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      next
    );

    expect(next).not.toHaveBeenCalled();
    const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
    expect(renderArgs.claimantDetails.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:claimantDetails.name' },
          value: { text: 'Example Claimant Ltd' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:claimantDetails.address' },
          value: { text: '1 Claimant Street, London, E1 1AA' },
        }),
      ])
    );
    expect(renderArgs.defendant1Details.rows.length).toBeGreaterThan(0);
    expect(renderArgs.defendant1Details.rows.map((row: { key: { text: string } }) => row.key.text)).toEqual([
      'viewTheResponse:defendant.name',
      'viewTheResponse:defendant.phone',
      'viewTheResponse:defendant.email',
      'viewTheResponse:defendant.address',
      'viewTheResponse:defendant.dateOfBirth',
    ]);
    expect(renderArgs.additionalDefendantDetails).toEqual([]);
    expect(renderArgs.responseToClaim.rows.length).toBeGreaterThan(0);
    expect(renderArgs.paymentsOrAgreements.rows.length).toBeGreaterThan(0);
    expect(renderArgs.householdAndCircumstances.rows.length).toBeGreaterThan(0);
    expect(renderArgs.regularIncome.rows.length).toBeGreaterThan(0);
    expect(renderArgs.priorityDebts.rows.length).toBeGreaterThan(0);
    expect(renderArgs.regularExpenses.rows.length).toBeGreaterThan(0);
    expect(renderArgs.additionalInformation.rows.length).toBeGreaterThan(0);
    expect(renderArgs.counterclaim.rows.length).toBeGreaterThan(0);
    expect(renderArgs.responseToClaim.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:responseToClaim.exemptLandlord' },
          value: { text: 'Yes' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:responseToClaim.rentArrearsAmountConfirmation' },
          value: { text: 'Yes' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:responseToClaim.makeCounterClaim' },
          value: { text: 'Yes' },
        }),
      ])
    );
    expect(renderArgs.responseToClaim.rows).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:responseToClaim.rentArrearsAmount' },
        }),
      ])
    );
    expect(renderArgs.regularIncome.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:income.fromJobs' },
          value: { text: '£2500.00 received every month' },
        }),
      ])
    );
    expect(renderArgs.priorityDebts.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:debts.debtContribution' },
          value: { text: '£150.00 paid every month' },
        }),
      ])
    );
    expect(renderArgs.regularExpenses.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:expenses.householdBills' },
          value: { text: '£120.00 paid every month' },
        }),
      ])
    );
    expect(renderArgs.paymentsOrAgreements.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:payments.additionalContribution' },
          value: { text: '£50.00' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:payments.additionalContributionFrequency' },
          value: { text: 'Weekly' },
        }),
      ])
    );
    expect(renderArgs.counterclaim.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.type' },
          value: { text: 'A sum of money or compensation' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.amountKnown' },
          value: { text: 'Yes' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.amount' },
          value: { text: '£5000.00' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.against' },
          value: { text: 'Example Claimant Ltd' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.for' },
          value: { text: 'Unpaid repair costs' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.reasons' },
          value: { text: 'The landlord did not carry out agreed repairs' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.ordersRequested' },
          value: { text: 'Order the claimant to pay compensation' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.factsForCourt' },
          value: { text: 'Repair invoices were sent on 1 January 2026' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.needHelpWithFees' },
          value: { text: 'I do not need help paying the fee' },
        }),
      ])
    );
    expect(renderArgs.counterclaim.rows).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.estimatedMaxAmount' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.againstName' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.againstAddress' },
        }),
      ])
    );
  });

  it('shows a citizen-supplied phone when contact-by-phone is Yes even if phoneNumberProvided is NO', async () => {
    mockCaseById({
      possessionClaimResponse: {
        claimIssuedDate: '2026-02-05',
        defendantContactDetails: {
          party: {
            firstName: 'Jane',
            lastName: 'Defendant',
            phoneNumberProvided: 'NO',
            phoneNumber: '07700900444',
            addressKnown: 'YES',
            address: {
              AddressLine1: '2 Defendant Road',
              PostTown: 'London',
              PostCode: 'N1 1AA',
            },
          },
        },
        defendantResponses: {
          contactByPhone: 'YES',
          dateOfBirth: '1990-05-15',
        },
      },
    });

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      next
    );

    expect(next).not.toHaveBeenCalled();
    const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
    expect(renderArgs.defendant1Details.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:defendant.phone' },
          value: { text: '07700900444' },
        }),
      ])
    );
  });

  it('does not show a phone number when contact-by-phone is No', async () => {
    mockCaseById({
      possessionClaimResponse: {
        claimIssuedDate: '2026-02-05',
        defendantContactDetails: {
          party: {
            firstName: 'Jane',
            lastName: 'Defendant',
            phoneNumberProvided: 'YES',
            phoneNumber: '07700900444',
            addressKnown: 'YES',
            address: {
              AddressLine1: '2 Defendant Road',
              PostTown: 'London',
              PostCode: 'N1 1AA',
            },
          },
        },
        defendantResponses: {
          contactByPhone: 'NO',
          dateOfBirth: '1990-05-15',
        },
      },
    });

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      next
    );

    expect(next).not.toHaveBeenCalled();
    const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
    expect(renderArgs.defendant1Details.rows).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:defendant.phone' },
        }),
      ])
    );
  });

  it('shows the SMS mobile number under the phone number when release 1.4 is on', async () => {
    mockCaseById({
      possessionClaimResponse: {
        claimIssuedDate: '2026-02-05',
        defendantContactDetails: {
          party: {
            firstName: 'Jane',
            lastName: 'Defendant',
            phoneNumber: '01632960001',
            textMessageNumber: '07700900982',
          },
        },
        defendantResponses: {
          contactByPhone: 'YES',
          contactByText: 'YES',
        },
      },
    });

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      next
    );

    expect(next).not.toHaveBeenCalled();
    const rows = (res.render as jest.Mock).mock.calls[0][1].defendant1Details.rows;
    expect(rows).toEqual(
      expect.arrayContaining([
        {
          key: { text: 'viewTheResponse:defendant.smsMobileNumber' },
          value: { text: '07700900982' },
        },
      ])
    );
    expect(
      rows.findIndex((row: { key: { text: string } }) => row.key.text === 'viewTheResponse:defendant.smsMobileNumber')
    ).toBe(rows.findIndex((row: { key: { text: string } }) => row.key.text === 'viewTheResponse:defendant.phone') + 1);
  });

  it('does not show the SMS mobile number when release 1.4 is off', async () => {
    (getLaunchDarklyFlag as jest.Mock).mockImplementation((_req, flagName) =>
      Promise.resolve(flagName !== RELEASE_1_4_ENABLED)
    );

    mockCaseById({
      possessionClaimResponse: {
        claimIssuedDate: '2026-02-05',
        defendantContactDetails: {
          party: {
            firstName: 'Jane',
            lastName: 'Defendant',
            phoneNumber: '01632960001',
            textMessageNumber: '07700900982',
          },
        },
        defendantResponses: {
          contactByPhone: 'YES',
          contactByText: 'YES',
        },
      },
    });

    viewTheResponseRoute(app);
    const res = { render: jest.fn() } as unknown as Response;

    await getHandler()(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const rowKeys = (res.render as jest.Mock).mock.calls[0][1].defendant1Details.rows.map(
      (row: { key: { text: string } }) => row.key.text
    );
    expect(rowKeys).toContain('viewTheResponse:defendant.phone');
    expect(rowKeys).not.toContain('viewTheResponse:defendant.smsMobileNumber');
  });

  it('does not show the SMS mobile number when contact-by-text is No', async () => {
    const data = buildComprehensiveCaseData();
    data.possessionClaimResponse!.defendantResponses!.contactByText = 'NO';
    mockCaseById(data);

    viewTheResponseRoute(app);
    const res = { render: jest.fn() } as unknown as Response;

    await getHandler()(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const rowKeys = (res.render as jest.Mock).mock.calls[0][1].defendant1Details.rows.map(
      (row: { key: { text: string } }) => row.key.text
    );
    expect(rowKeys).not.toContain('viewTheResponse:defendant.smsMobileNumber');
  });

  it('does not show the SMS mobile number when it matches the phone number', async () => {
    const data = buildComprehensiveCaseData();
    data.possessionClaimResponse!.defendantContactDetails!.party!.phoneNumber = '07700 900 982';
    data.possessionClaimResponse!.defendantContactDetails!.party!.textMessageNumber = ' 07700900982 ';
    data.possessionClaimResponse!.defendantResponses!.contactByPhone = 'YES';
    data.possessionClaimResponse!.defendantResponses!.contactByText = 'YES';
    mockCaseById(data);

    viewTheResponseRoute(app);
    const res = { render: jest.fn() } as unknown as Response;

    await getHandler()(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const rowKeys = (res.render as jest.Mock).mock.calls[0][1].defendant1Details.rows.map(
      (row: { key: { text: string } }) => row.key.text
    );
    expect(rowKeys).toContain('viewTheResponse:defendant.phone');
    expect(rowKeys).not.toContain('viewTheResponse:defendant.smsMobileNumber');
  });

  it('should omit defendant email when they did not opt in', async () => {
    const data = buildComprehensiveCaseData();
    data.possessionClaimResponse!.defendantResponses!.contactByEmail = 'NO';
    mockCaseById(data);

    viewTheResponseRoute(app);
    const res = { render: jest.fn() } as unknown as Response;

    await getHandler()(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const rowKeys = (res.render as jest.Mock).mock.calls[0][1].defendant1Details.rows.map(
      (row: { key: { text: string } }) => row.key.text
    );
    expect(rowKeys).not.toContain('viewTheResponse:defendant.email');
  });

  it('should omit defendant email when opted in but no address was entered', async () => {
    const data = buildComprehensiveCaseData();
    data.possessionClaimResponse!.defendantContactDetails!.party!.emailAddress = '   ';
    mockCaseById(data);

    viewTheResponseRoute(app);
    const res = { render: jest.fn() } as unknown as Response;

    await getHandler()(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const rowKeys = (res.render as jest.Mock).mock.calls[0][1].defendant1Details.rows.map(
      (row: { key: { text: string } }) => row.key.text
    );
    expect(rowKeys).not.toContain('viewTheResponse:defendant.email');
  });

  it('should show persons unknown when additional defendant name is redacted with no name fields', async () => {
    mockIsRespondToClaimEnabledForRelease.mockResolvedValue(false);
    mockCaseById({
      propertyAddress: {
        AddressLine1: 'Clapping Gate',
        AddressLine2: 'Knowles Lane',
        PostTown: 'Whitchurch',
        PostCode: 'SY13 2LH',
      },
      possessionClaimResponse: {
        currentDefendantPartyId: 'def-1',
        defendantResponses: { disputeClaim: 'NO' },
      },
      allDefendants: [
        { id: 'def-1', value: { firstName: 'Jane', lastName: 'Defendant' } },
        { id: 'def-2', value: {} },
      ],
    } as CcdCaseData);

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      next
    );

    const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
    expect(renderArgs.additionalDefendantDetails[0].rows).toEqual([
      expect.objectContaining({
        key: { text: 'viewTheResponse:defendant.name' },
        value: { text: 'Persons unknown' },
      }),
      expect.objectContaining({
        key: { text: 'viewTheResponse:defendant.address' },
        value: { text: 'Address unknown' },
      }),
    ]);
  });

  it('should show persons unknown for additional defendants when name is not known', async () => {
    mockIsRespondToClaimEnabledForRelease.mockResolvedValue(false);
    mockCaseById({
      possessionClaimResponse: {
        currentDefendantPartyId: 'def-1',
        defendantResponses: { disputeClaim: 'NO' },
      },
      allDefendants: [
        { id: 'def-1', value: { firstName: 'Jane', lastName: 'Defendant' } },
        { id: 'def-2', value: { nameKnown: 'NO', addressKnown: 'NO' } },
      ],
    } as CcdCaseData);

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      next
    );

    const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
    expect(renderArgs.additionalDefendantDetails[0].rows).toEqual([
      expect.objectContaining({
        key: { text: 'viewTheResponse:defendant.name' },
        value: { text: 'Persons unknown' },
      }),
      expect.objectContaining({
        key: { text: 'viewTheResponse:defendant.address' },
        value: { text: 'Address unknown' },
      }),
    ]);
  });

  it('should show other co-defendants as additional defendant sections when viewer is not defendant 1 on the claim', async () => {
    mockIsRespondToClaimEnabledForRelease.mockResolvedValue(false);
    mockCaseById({
      possessionClaimResponse: {
        currentDefendantPartyId: 'def-2',
        defendantResponses: { disputeClaim: 'NO' },
      },
      allDefendants: [
        { id: 'def-1', value: { firstName: 'Jane', lastName: 'Defendant' } },
        { id: 'def-2', value: { firstName: 'Peter', lastName: 'Parker' } },
      ],
    } as CcdCaseData);

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const { additionalDefendantDetails } = (res.render as jest.Mock).mock.calls[0][1];
    expect(additionalDefendantDetails).toHaveLength(1);
    expect(additionalDefendantDetails[0].rows).toEqual([
      expect.objectContaining({
        key: { text: 'viewTheResponse:defendant.name' },
        value: { text: 'Jane Defendant' },
      }),
      expect.objectContaining({
        key: { text: 'viewTheResponse:defendant.address' },
        value: { text: 'Address unknown' },
      }),
    ]);
  });

  it('should omit the viewing defendant from additional defendant sections', async () => {
    mockIsRespondToClaimEnabledForRelease.mockResolvedValue(false);
    mockCaseById({
      possessionClaimResponse: {
        currentDefendantPartyId: 'def-1',
        defendantResponses: { disputeClaim: 'NO' },
      },
      allDefendants: [
        { id: 'def-1', value: { firstName: 'Jane', lastName: 'Defendant' } },
        { id: 'def-2', value: { firstName: 'Peter', lastName: 'Parker' } },
      ],
    } as CcdCaseData);

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const { additionalDefendantDetails } = (res.render as jest.Mock).mock.calls[0][1];
    expect(additionalDefendantDetails).toHaveLength(1);
    expect(additionalDefendantDetails[0].rows).toEqual([
      expect.objectContaining({
        key: { text: 'viewTheResponse:defendant.name' },
        value: { text: 'Peter Parker' },
      }),
      expect.objectContaining({
        key: { text: 'viewTheResponse:defendant.address' },
        value: { text: 'Address unknown' },
      }),
    ]);
  });

  it('should map counterclaim rows 3 and 4 exclusively by whether the amount is known', async () => {
    mockCaseById({
      possessionClaimResponse: {
        defendantResponses: {
          makeCounterClaim: 'YES',
          counterClaim: {
            claimType: 'PAYMENT_OR_COMPENSATION',
            isClaimAmountKnown: 'NO',
            estimatedMaxClaimAmount: '750000',
          },
        },
      },
    });

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const { counterclaim } = (res.render as jest.Mock).mock.calls[0][1];
    expect(counterclaim.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.estimatedMaxAmount' },
          value: { text: '£7500.00' },
        }),
      ])
    );
    expect(counterclaim.rows).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.amount' },
        }),
      ])
    );
  });

  it('should join multiple counterclaim against parties for row 5', async () => {
    mockCaseById({
      possessionClaimResponse: {
        defendantResponses: {
          makeCounterClaim: 'YES',
          counterClaim: {
            claimType: 'SOMETHING_ELSE',
            counterClaimAgainst: [
              { id: 'c1', value: { orgName: 'Claimant Org' } },
              { id: 'd2', value: { firstName: 'Peter', lastName: 'Parker' } },
            ],
            counterClaimFor: 'An injunction',
          },
        },
      },
    });

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const { counterclaim } = (res.render as jest.Mock).mock.calls[0][1];
    expect(counterclaim.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.against' },
          value: { text: 'Claimant Org, Peter Parker' },
        }),
      ])
    );
    expect(counterclaim.rows).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.amountKnown' },
        }),
      ])
    );
  });

  it('should format yes/no values regardless of API casing', async () => {
    mockCaseById({
      possessionClaimResponse: {
        defendantResponses: {
          disputeClaim: 'Yes',
          rentArrearsAmountConfirmation: 'No',
          makeCounterClaim: 'Yes',
          counterClaim: {
            claimType: 'PAYMENT_OR_COMPENSATION',
            isClaimAmountKnown: 'Yes',
            claimAmount: '500000',
          },
        } as unknown as CcdDefendantResponses,
      },
    });

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
    expect(renderArgs.responseToClaim.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:responseToClaim.disputeClaim' },
          value: { text: 'Yes' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:responseToClaim.rentArrearsAmountConfirmation' },
          value: { text: 'No' },
        }),
      ])
    );
    expect(renderArgs.counterclaim.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:counterclaim.amountKnown' },
          value: { text: 'Yes' },
        }),
      ])
    );
  });

  it('should resolve claimant name from claimantOrganisations when case-level name is absent', async () => {
    mockCaseById({
      possessionClaimResponse: {
        claimantOrganisations: [{ id: 'claimant-1', value: 'Possession Claims Solicitor Org' }],
        defendantResponses: {},
      },
    } as CcdCaseData);

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
    expect(renderArgs.claimantDetails.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:claimantDetails.name' },
          value: { text: 'Possession Claims Solicitor Org' },
        }),
      ])
    );
  });

  it('should show universal credit as no when not receiving or applying', async () => {
    mockCaseById({
      possessionClaimResponse: {
        defendantResponses: {
          householdCircumstances: {
            universalCredit: 'NO',
            hasAppliedForUniversalCredit: 'NO',
          },
        },
      },
    });

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      jest.fn()
    );

    const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
    expect(renderArgs.regularIncome.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:income.universalCredit' },
          value: { text: 'No' },
        }),
      ])
    );
  });

  it('should handle alternate yes/no branches and invalid dates', async () => {
    mockCaseById(buildAlternateBranchesCaseData());

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      res,
      next
    );

    expect(next).not.toHaveBeenCalled();
    const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
    expect(renderArgs.caseDates.rows[0].value.text).toBe('');
    expect(renderArgs.caseDates.rows[1].value.text).toBe('');
    expect(renderArgs.regularIncome.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:income.universalCreditApplied' },
          value: { text: 'Yes' },
        }),
        expect.objectContaining({
          key: { text: 'viewTheResponse:income.universalCreditApplicationDate' },
          value: { text: '15 January 2026' },
        }),
      ])
    );
  });

  describe('tenancy start date handling', () => {
    it('should display tenancy start date when provided via the unknown start date page (no confirmation)', async () => {
      mockCaseById({
        possessionClaimResponse: {
          defendantResponses: {
            tenancyStartDate: '2021-06-15',
          },
        },
      });

      viewTheResponseRoute(app);
      const handler = getHandler();
      const res = { render: jest.fn() } as unknown as Response;

      await handler(
        viewTheResponseRequest({
          caseReference,
          sessionUser: { accessToken: 'access-token-1' },
        }),
        res,
        jest.fn()
      );

      const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
      expect(renderArgs.responseToClaim.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: { text: 'viewTheResponse:responseToClaim.tenancyStartDate' },
            value: { text: '15 June 2021' },
          }),
        ])
      );
      expect(renderArgs.responseToClaim.rows).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: { text: 'viewTheResponse:responseToClaim.tenancyStartDateConfirmation' },
          }),
        ])
      );
    });

    it('should display both confirmation and corrected date when defendant answered NO', async () => {
      mockCaseById({
        possessionClaimResponse: {
          defendantResponses: {
            tenancyStartDateConfirmation: 'NO',
            tenancyStartDate: '2021-06-15',
          },
        },
      });

      viewTheResponseRoute(app);
      const handler = getHandler();
      const res = { render: jest.fn() } as unknown as Response;

      await handler(
        viewTheResponseRequest({
          caseReference,
          sessionUser: { accessToken: 'access-token-1' },
        }),
        res,
        jest.fn()
      );

      const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
      expect(renderArgs.responseToClaim.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: { text: 'viewTheResponse:responseToClaim.tenancyStartDateConfirmation' },
            value: { text: 'No' },
          }),
          expect.objectContaining({
            key: { text: 'viewTheResponse:responseToClaim.tenancyStartDate' },
            value: { text: '15 June 2021' },
          }),
        ])
      );
    });

    it('should not display tenancy start date when defendant confirmed YES', async () => {
      mockCaseById({
        possessionClaimResponse: {
          defendantResponses: {
            tenancyStartDateConfirmation: 'YES',
            tenancyStartDate: '2021-06-15',
          },
        },
      });

      viewTheResponseRoute(app);
      const handler = getHandler();
      const res = { render: jest.fn() } as unknown as Response;

      await handler(
        viewTheResponseRequest({
          caseReference,
          sessionUser: { accessToken: 'access-token-1' },
        }),
        res,
        jest.fn()
      );

      const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
      expect(renderArgs.responseToClaim.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: { text: 'viewTheResponse:responseToClaim.tenancyStartDateConfirmation' },
            value: { text: 'Yes' },
          }),
        ])
      );
      expect(renderArgs.responseToClaim.rows).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: { text: 'viewTheResponse:responseToClaim.tenancyStartDate' },
          }),
        ])
      );
    });

    it('should not display tenancy start date row when unknown start date was skipped', async () => {
      mockCaseById({
        possessionClaimResponse: {
          defendantResponses: {},
        },
      });

      viewTheResponseRoute(app);
      const handler = getHandler();
      const res = { render: jest.fn() } as unknown as Response;

      await handler(
        viewTheResponseRequest({
          caseReference,
          sessionUser: { accessToken: 'access-token-1' },
        }),
        res,
        jest.fn()
      );

      const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
      expect(renderArgs.responseToClaim.rows).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            key: { text: 'viewTheResponse:responseToClaim.tenancyStartDate' },
          }),
          expect.objectContaining({
            key: { text: 'viewTheResponse:responseToClaim.tenancyStartDateConfirmation' },
          }),
        ])
      );
    });
  });

  it('should accept numeric case reference params', async () => {
    mockCaseById({
      dateSubmitted: '2026-02-01',
      possessionClaimResponse: {
        defendantResponses: {},
      },
    });

    viewTheResponseRoute(app);
    const handler = getHandler();
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference: Number(caseReference),
        sessionUser: { accessToken: 'access-token-1' },
      }),
      { render: jest.fn() } as unknown as Response,
      next
    );

    expect(ccdCaseService.getCaseById).toHaveBeenCalledWith('access-token-1', caseReference);
    expect(next).not.toHaveBeenCalled();
  });

  it('should return 404 when defendant response is not on case data', async () => {
    mockCaseById({});

    viewTheResponseRoute(app);
    const handler = getHandler();
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      { render: jest.fn() } as unknown as Response,
      next
    );

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'Defendant response not found' }));
  });

  it('should return 404 when case reference is invalid', async () => {
    viewTheResponseRoute(app);

    const handler = getHandler();
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference: 'not-a-case-ref',
        sessionUser: { accessToken: 'access-token-1' },
      }),
      { render: jest.fn() } as unknown as Response,
      next
    );

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'Invalid case reference format' }));
    expect(ccdCaseService.getCaseById).not.toHaveBeenCalled();
  });

  it('should return 401 when access token is missing', async () => {
    viewTheResponseRoute(app);

    const handler = getHandler();
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: {},
      }),
      { render: jest.fn() } as unknown as Response,
      next
    );

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'Authentication required' }));
    expect(ccdCaseService.getCaseById).not.toHaveBeenCalled();
  });

  it('should forward errors from getCaseById', async () => {
    const serviceError = new Error('CCD unavailable');
    (ccdCaseService.getCaseById as jest.Mock).mockRejectedValue(serviceError);

    viewTheResponseRoute(app);
    const handler = getHandler();
    const next: NextFunction = jest.fn();

    await handler(
      viewTheResponseRequest({
        caseReference,
        sessionUser: { accessToken: 'access-token-1' },
      }),
      { render: jest.fn() } as unknown as Response,
      next
    );

    expect(next).toHaveBeenCalledWith(serviceError);
  });

  async function renderResponse(data: CcdCaseData) {
    mockCaseById(data);
    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;
    await handler(
      viewTheResponseRequest({ caseReference, sessionUser: { accessToken: 'access-token-1' } }),
      res,
      jest.fn()
    );
    return (res.render as jest.Mock).mock.calls[0][1];
  }

  it('should build responsePdfUrl when the defence document is present in allDocuments', async () => {
    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      allDocuments: [
        {
          id: 'doc-response-1',
          value: {
            document_filename: 'Defence - Defendant 2.pdf',
            document_binary_url: 'http://dm-store/doc-response-1/binary',
            category_id: 'statementsOfCase',
          },
        },
      ],
      possessionClaimResponse: {
        responseDocumentId: 'doc-response-1',
        defendantResponses: {},
      },
    } as unknown as CcdCaseData);

    expect(renderArgs.responsePdfUrl).toBe(`/case/${caseReference}/view-documents/doc-response-1`);
  });

  it('should not build responsePdfUrl when responseDocumentId does not match a document in allDocuments', async () => {
    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      allDocuments: [
        {
          id: 'some-other-doc',
          value: {
            document_filename: 'Defence - Defendant 1.pdf',
            document_binary_url: 'http://dm-store/some-other-doc/binary',
            category_id: 'statementsOfCase',
          },
        },
      ],
      possessionClaimResponse: {
        responseDocumentId: 'not-present',
        defendantResponses: {},
      },
    } as unknown as CcdCaseData);

    expect(renderArgs.responsePdfUrl).toBeUndefined();
  });

  it('should not build responsePdfUrl when the response PDF has not been generated yet', async () => {
    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      possessionClaimResponse: {
        defendantResponses: {},
      },
    } as CcdCaseData);

    expect(renderArgs.responsePdfUrl).toBeUndefined();
  });

  it('should not build responsePdfUrl when the matching document is missing its binary url', async () => {
    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      allDocuments: [
        {
          id: 'doc-response-1',
          value: {
            document_filename: 'Defence - Defendant 2.pdf',
            category_id: 'statementsOfCase',
          },
        },
      ],
      possessionClaimResponse: {
        responseDocumentId: 'doc-response-1',
        defendantResponses: {},
      },
    } as unknown as CcdCaseData);

    expect(renderArgs.responsePdfUrl).toBeUndefined();
  });
  it('should format every date in Welsh when the request language is cy', async () => {
    mockIsRespondToClaimEnabledForRelease.mockResolvedValue(false);
    (getRequestLanguage as jest.Mock).mockReturnValueOnce('cy');
    mockCaseById(buildComprehensiveCaseData());

    viewTheResponseRoute(app);
    const handler = getHandler();
    const res = { render: jest.fn() } as unknown as Response;
    const next: NextFunction = jest.fn();

    await handler(viewTheResponseRequest({ caseReference, sessionUser: { accessToken: 'access-token-1' } }), res, next);

    expect(next).not.toHaveBeenCalled();
    const renderArgs = (res.render as jest.Mock).mock.calls[0][1];
    expect(renderArgs.caseDates.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: { text: '5 Chwefror 2026' } }),
        expect.objectContaining({ value: { text: '1 Chwefror 2026' } }),
      ])
    );
    expect(renderArgs.defendant1Details.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: { text: 'viewTheResponse:defendant.dateOfBirth' },
          value: { text: '15 Mai 1990' },
        }),
      ])
    );
    expect(renderArgs.additionalDefendantDetails[0].rows).toEqual(
      expect.arrayContaining([expect.objectContaining({ value: { text: '20 Gorffennaf 1985' } })])
    );
    expect(renderArgs.responseToClaim.rows).toEqual(
      expect.arrayContaining([expect.objectContaining({ value: { text: '1 Rhagfyr 2025' } })])
    );
    expect(renderArgs.householdAndCircumstances.rows).toEqual(
      expect.arrayContaining([expect.objectContaining({ value: { text: '1 Mehefin 2026' } })])
    );
  });

  describe('Welsh dates not covered above', () => {
    const renderInWelsh = async (data: CcdCaseData) => {
      (getRequestLanguage as jest.Mock).mockReturnValueOnce('cy');
      mockCaseById(data);
      viewTheResponseRoute(app);
      const res = { render: jest.fn() } as unknown as Response;
      await getHandler()(
        viewTheResponseRequest({ caseReference, sessionUser: { accessToken: 'access-token-1' } }),
        res,
        jest.fn()
      );
      return (res.render as jest.Mock).mock.calls[0][1];
    };

    it('shows the corrected tenancy start date in Welsh', async () => {
      const data = buildComprehensiveCaseData();
      Object.assign(data.possessionClaimResponse!.defendantResponses!, {
        tenancyStartDateConfirmation: 'NO',
        tenancyStartDate: '2018-03-01',
      });

      const renderArgs = await renderInWelsh(data);

      expect(renderArgs.responseToClaim.rows).toEqual(
        expect.arrayContaining([
          { key: { text: 'viewTheResponse:responseToClaim.tenancyStartDate' }, value: { text: '1 Mawrth 2018' } },
        ])
      );
    });

    it('shows the Universal Credit application date in Welsh', async () => {
      const data = buildComprehensiveCaseData();
      Object.assign(data.possessionClaimResponse!.defendantResponses!.householdCircumstances!, {
        universalCredit: 'NO',
        hasAppliedForUniversalCredit: 'YES',
        ucApplicationDate: '2026-04-10',
      });

      const renderArgs = await renderInWelsh(data);

      expect(renderArgs.regularIncome.rows).toEqual(
        expect.arrayContaining([
          {
            key: { text: 'viewTheResponse:income.universalCreditApplicationDate' },
            value: { text: '10 Ebrill 2026' },
          },
        ])
      );
    });

    it('puts the Welsh claim issue date into the payment question', async () => {
      const t = jest.fn((key: string, options?: Record<string, unknown>) =>
        key === 'viewTheResponse:payments.anyPaymentsMade' ? `payments since ${options?.claimIssueDate}` : key
      );
      (getTranslationFunction as jest.Mock).mockReturnValueOnce(t);

      const renderArgs = await renderInWelsh(buildComprehensiveCaseData());

      expect(renderArgs.paymentsOrAgreements.rows[0].key.text).toBe('payments since 5 Chwefror 2026');
    });
  });

  it('shows a counterclaim type that has no translation as words rather than its code', async () => {
    const data = buildComprehensiveCaseData();
    data.possessionClaimResponse!.defendantResponses!.counterClaim!.claimType = 'NEW_TYPE_FROM_PCS_API' as never;
    mockCaseById(data);
    viewTheResponseRoute(app);
    const res = { render: jest.fn() } as unknown as Response;

    await getHandler()(
      viewTheResponseRequest({ caseReference, sessionUser: { accessToken: 'access-token-1' } }),
      res,
      jest.fn()
    );

    const rows = (res.render as jest.Mock).mock.calls[0][1].counterclaim.rows as { value: { text: string } }[];
    const values = rows.map(row => row.value.text);
    expect(values).not.toContain('NEW_TYPE_FROM_PCS_API');
    expect(values).toContain('New type from pcs api');
  });

  it('should number the defendant section using the rank of the viewing defendant', async () => {
    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      allDefendants: [
        { id: 'def-1', value: { rank: 1 } },
        { id: 'def-2', value: { rank: 2 } },
      ],
      possessionClaimResponse: {
        currentDefendantPartyId: 'def-2',
        defendantContactDetails: {
          party: { firstName: 'Bob', lastName: 'Tenant' },
        },
        defendantResponses: {},
      },
    } as unknown as CcdCaseData);

    expect(renderArgs.defendant1Details.sectionTitle).toBe('Defendant 2 details');
  });

  it('should fall back to the legacy defendant title when the release flag is off', async () => {
    mockIsRespondToClaimEnabledForRelease.mockResolvedValue(false);

    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      allDefendants: [{ id: 'def-2', value: { rank: 2 } }],
      possessionClaimResponse: {
        currentDefendantPartyId: 'def-2',
        defendantContactDetails: {
          party: { firstName: 'Bob', lastName: 'Tenant' },
        },
        defendantResponses: {},
      },
    } as unknown as CcdCaseData);

    expect(renderArgs.defendant1Details.sectionTitle).toBe('Defendant 1 details');
  });

  it('should build counterclaimPdfUrl when counterclaimDocumentId matches a document in allDocuments', async () => {
    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      allDocuments: [
        {
          id: 'counterclaim-pdf-id',
          value: {
            document_filename: 'Counterclaim - Defendant 1.pdf',
            document_binary_url: 'http://dm-store/documents/counterclaim-pdf-id/binary',
            category_id: 'statementsOfCase',
          },
        },
      ],
      possessionClaimResponse: {
        counterclaimDocumentId: 'counterclaim-pdf-id',
        defendantResponses: {},
      },
    } as unknown as CcdCaseData);

    expect(renderArgs.counterclaimPdfUrl).toBe(`/case/${caseReference}/view-documents/counterclaim-pdf-id`);
  });

  it('should not build counterclaimPdfUrl when release 1.4 is off', async () => {
    (getLaunchDarklyFlag as jest.Mock).mockImplementation((_req, flagName) =>
      Promise.resolve(flagName !== RELEASE_1_4_ENABLED)
    );

    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      allDocuments: [
        {
          id: 'counterclaim-pdf-id',
          value: {
            document_filename: 'Counterclaim - Defendant 1.pdf',
            document_binary_url: 'http://dm-store/documents/counterclaim-pdf-id/binary',
            category_id: 'statementsOfCase',
          },
        },
      ],
      possessionClaimResponse: {
        counterclaimDocumentId: 'counterclaim-pdf-id',
        defendantResponses: {},
      },
    } as unknown as CcdCaseData);

    expect(renderArgs.counterclaimPdfUrl).toBeUndefined();
  });

  it('should not build counterclaimPdfUrl when counterclaimDocumentId is not present', async () => {
    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      possessionClaimResponse: {
        defendantResponses: {},
      },
    } as CcdCaseData);

    expect(renderArgs.counterclaimPdfUrl).toBeUndefined();
  });

  it('should not build counterclaimPdfUrl when counterclaimDocumentId does not match a document in allDocuments', async () => {
    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      allDocuments: [
        {
          id: 'some-other-doc',
          value: {
            document_filename: 'Counterclaim - Defendant 1.pdf',
            document_binary_url: 'http://dm-store/some-other-doc/binary',
            category_id: 'statementsOfCase',
          },
        },
      ],
      possessionClaimResponse: {
        counterclaimDocumentId: 'not-present',
        defendantResponses: {},
      },
    } as unknown as CcdCaseData);

    expect(renderArgs.counterclaimPdfUrl).toBeUndefined();
  });

  it('should not build counterclaimPdfUrl when the matching document is missing its binary url', async () => {
    const renderArgs = await renderResponse({
      dateSubmitted: '2026-02-01',
      allDocuments: [
        {
          id: 'counterclaim-pdf-id',
          value: {
            document_filename: 'Counterclaim - Defendant 1.pdf',
            category_id: 'statementsOfCase',
          },
        },
      ],
      possessionClaimResponse: {
        counterclaimDocumentId: 'counterclaim-pdf-id',
        defendantResponses: {},
      },
    } as unknown as CcdCaseData);

    expect(renderArgs.counterclaimPdfUrl).toBeUndefined();
  });
});

describe('view-the-response template - response PDF link', () => {
  // Render the real PDF-link block from the production template so that a broken
  // conditional (e.g. a mistyped `{% if dateSubmitted andresponsePdfUrl %}`) fails
  // this test instead of only surfacing as a 500 at runtime.
  const templatePath = path.resolve(__dirname, '../../../main/views/view-the-response.njk');
  const templateSource = fs.readFileSync(templatePath, 'utf8');
  const pdfBlockMatch = templateSource.match(
    /\{%\s*if dateSubmitted\s*%\}\s*<h2 class="govuk-heading-m">[\s\S]*?pdf\.heading[\s\S]*?<\/h2>\s*<p class="govuk-body">\s*\{%\s*if dateSubmitted and responsePdfUrl\s*%\}[\s\S]*?pdf\.linkText[\s\S]*?\{%\s*endif\s*%\}\s*<\/p>\s*<p class="govuk-body">\s*\{%\s*if counterclaimPdfUrl\s*%\}[\s\S]*?\{%\s*endif\s*%\}\s*<\/p>\s*\{%\s*endif\s*%\}/
  );

  const t = (key: string) =>
    (
      ({
        'viewTheResponse:pdf.heading': 'Response PDF',
        'viewTheResponse:pdf.linkText': 'Download the response',
      }) as Record<string, string>
    )[key] ?? key;

  function renderPdfBlock(context: Record<string, unknown>): string {
    if (!pdfBlockMatch) {
      throw new Error('Could not locate the response PDF block in view-the-response.njk');
    }
    return new Environment(null, { autoescape: true }).renderString(pdfBlockMatch[0], { t, ...context });
  }

  it('locates the response PDF block in the template', () => {
    expect(pdfBlockMatch).not.toBeNull();
  });

  it('renders the PDF link with the resolved url and safe external-link attributes', () => {
    const html = renderPdfBlock({
      dateSubmitted: '2026-02-01',
      responsePdfUrl: '/case/1234567890123456/view-documents/doc-response-1',
    });

    expect(html).toContain('href="/case/1234567890123456/view-documents/doc-response-1"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('Download the response');
  });

  it('renders the heading but no link when the PDF url is not available', () => {
    const html = renderPdfBlock({ dateSubmitted: '2026-02-01' });

    expect(html).toContain('Response PDF');
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('Download the response');
  });

  it('renders nothing when the response has not been submitted', () => {
    const html = renderPdfBlock({ responsePdfUrl: '/case/1234567890123456/view-documents/doc-response-1' });

    expect(html.trim()).toBe('');
  });
});
