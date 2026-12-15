import { Application, NextFunction, Request, Response } from 'express';
import type { TFunction } from 'i18next';

import { HTTPError } from '../HttpError';
import { VIEW_DOCUMENTS_ROUTE, VIEW_RESPONSE_ROUTE } from '../constants/caseRoutes';
import { oidcMiddleware } from '../middleware';
import { isWalesProperty, normalizeYesNoValue, penceToPounds } from '../steps/utils';

import { getRequestLanguage, getTranslationFunction } from '@modules/i18n';
import { Logger } from '@modules/logger';
import { getDashboardUrl } from '@routes/dashboard';
import type {
  CcdCaseAddress,
  CcdCaseData,
  CcdCollectionItem,
  CcdCounterClaim,
  CcdDefendantParty,
  CcdParty,
  HouseholdCircumstances,
  IncomeExpenseDetails,
  PaymentAgreement,
  YesNoNotSureValue,
  YesNoValue,
} from '@services/ccdCase.interface';
import { CcdCaseModel } from '@services/ccdCaseData.model';
import { ccdCaseService } from '@services/ccdCaseService';
import { formatCaseReferenceForDisplay, sanitiseCaseReference } from '@utils/caseReference';
import { formatAddress } from '@utils/ccdDashboardUtils';
import { findCaseDocumentById } from '@utils/documentUtils';
import { RELEASE_1_4_ENABLED } from '@utils/featureFlags';
import { formatLocalisedDate } from '@utils/formatLocalisedDate';
import { getLaunchDarklyFlag } from '@utils/getLaunchDarklyFlag';
import { isRespondToClaimEnabledForRelease } from '@utils/isRespondToClaimEnabledForUser';
import { enumToSentence } from '@utils/viewTheClaim/viewTheClaimUtils';

const logger = Logger.getLogger('viewTheResponse');

interface SummaryRow {
  key: { text: string };
  value: { text: string };
}

function summaryKey(text: string): SummaryRow['key'] {
  return { text };
}

interface SummarySection {
  rows: SummaryRow[];
}

interface TitledSummarySection extends SummarySection {
  sectionTitle: string;
}

function formatGdsDate(value: string | undefined | null, lang: string): string | null {
  if (!value) {
    return null;
  }
  return formatLocalisedDate(value, lang) ?? formatLocalisedDate(value.substring(0, 10), lang) ?? null;
}

function isYes(value: string | null | undefined): boolean {
  return normalizeYesNoValue(value) === 'YES';
}

function isNo(value: string | null | undefined): boolean {
  return normalizeYesNoValue(value) === 'NO';
}

// `answerKey` picks the question's own Welsh yes/no (Oes, Do, Hoffwn…) from `answers.*`, so the
// summary matches what the defendant chose; without it the generic Ydy / Nac ydy is used.
function yesNo(t: TFunction, value: YesNoValue | string | undefined, answerKey?: string): string {
  if (!value) {
    return '';
  }
  const normalized = normalizeYesNoValue(value);
  if (normalized === 'YES') {
    return answerKey ? t(`viewTheResponse:answers.${answerKey}.yes`) : t('common:options.yes');
  }
  if (normalized === 'NO') {
    return answerKey ? t(`viewTheResponse:answers.${answerKey}.no`) : t('common:options.no');
  }
  return '';
}

function yesNoNotSure(t: TFunction, value: YesNoNotSureValue | string | undefined, answerKey?: string): string {
  if (!value) {
    return '';
  }
  const yesNoLabel = yesNo(t, value, answerKey);
  if (yesNoLabel) {
    return yesNoLabel;
  }
  if (value.trim().toUpperCase() === 'NOT_SURE') {
    return t('common:options.imNotSure');
  }
  return '';
}

function formatMoneyAmount(pence: string | number | undefined): string {
  const pounds = penceToPounds(pence);
  return pounds ? `£${pounds}` : '';
}

function formatIncomeValue(t: TFunction, amount: string | undefined, frequency: string | undefined | null): string {
  const money = formatMoneyAmount(amount);
  const freq =
    frequency === 'WEEKLY' || frequency === 'MONTHLY' ? t(`viewTheResponse:incomeFrequencies.${frequency}`) : '';
  if (money && freq) {
    return `${money} ${freq}`;
  }
  return money || freq;
}

function formatPaymentValue(t: TFunction, amount: string | undefined, frequency: string | undefined | null): string {
  const money = formatMoneyAmount(amount);
  const freq =
    frequency === 'WEEKLY' || frequency === 'MONTHLY' ? t(`viewTheResponse:paymentFrequencies.${frequency}`) : '';
  if (money && freq) {
    return `${money} ${freq}`;
  }
  return money || freq;
}

function frequencyLabel(t: TFunction, frequency: string | undefined | null): string {
  if (!frequency) {
    return '';
  }
  const labelKey = {
    weekly: 'viewTheResponse:frequency.weekly',
    every2Weeks: 'viewTheResponse:frequency.every2Weeks',
    every4Weeks: 'viewTheResponse:frequency.every4Weeks',
    monthly: 'viewTheResponse:frequency.monthly',
    WEEKLY: 'viewTheResponse:frequency.weekly',
    MONTHLY: 'viewTheResponse:frequency.monthly',
  }[frequency];
  return labelKey ? t(labelKey) : '';
}

function joinName(firstName?: string, lastName?: string): string {
  return [firstName, lastName].filter(Boolean).join(' ').trim();
}

function resolveAdditionalDefendantName(t: TFunction, party: CcdParty | undefined): string {
  if (!party || Object.keys(party).length === 0 || isNo(party.nameKnown)) {
    return t('viewTheResponse:personsUnknown');
  }

  if (party.firstName === 'Person unknown' && party.lastName === 'Person unknown') {
    return t('viewTheResponse:personsUnknown');
  }

  return joinName(party.firstName, party.lastName) || t('viewTheResponse:personsUnknown');
}

function resolveDefendantPostalAddress(
  t: TFunction,
  party: CcdDefendantParty | CcdParty | undefined,
  propertyAddress?: CcdCaseAddress
): string {
  if (isNo(party?.addressKnown)) {
    return t('viewTheResponse:addressUnknown');
  }

  if (isYes(party?.addressSameAsProperty)) {
    return formatAddress(propertyAddress) ?? t('viewTheResponse:addressUnknown');
  }

  const addressText = addressToString(party?.address);
  return addressText || t('viewTheResponse:addressUnknown');
}

function addressToString(address: CcdCaseAddress | undefined): string {
  if (!address || Object.keys(address).length === 0) {
    return '';
  }
  return formatAddress(address) ?? '';
}

function pushRow(rows: SummaryRow[], label: string, value: string | null | undefined): void {
  if (value && value.trim().length > 0) {
    rows.push({ key: summaryKey(label), value: { text: value } });
  }
}

function buildCaseDatesSummary(t: TFunction, dateSubmitted: string | null, dateIssued: string | null): SummarySection {
  return {
    rows: [
      { key: summaryKey(t('viewTheResponse:summary.dateIssued')), value: { text: dateIssued ?? '' } },
      { key: summaryKey(t('viewTheResponse:summary.dateSubmitted')), value: { text: dateSubmitted ?? '' } },
    ],
  };
}

function buildStatementOfTruthSummary(t: TFunction, completedByName: string | undefined): SummarySection {
  return {
    rows: [
      {
        key: summaryKey(t('viewTheResponse:statementOfTruth.completedBy')),
        value: { text: completedByName?.trim() ?? '' },
      },
    ],
  };
}

function partyDisplayName(party: CcdParty | undefined): string {
  return [party?.orgName, party?.firstName, party?.lastName].filter(Boolean).join(' ').trim();
}

function formatCounterClaimParties(parties: CcdCollectionItem<CcdParty>[] | undefined): string {
  return (parties ?? [])
    .map(p => partyDisplayName(p.value))
    .filter(Boolean)
    .join(', ');
}

function buildClaimantDetails(t: TFunction, caseData: CcdCaseData): SummarySection {
  const rows: SummaryRow[] = [];
  const serviceAddress = caseData.possessionClaimResponse?.claimantServiceAddress;
  pushRow(rows, t('viewTheResponse:claimantDetails.name'), resolveClaimantName(caseData));
  pushRow(
    rows,
    t('viewTheResponse:claimantDetails.address'),
    serviceAddress ? (formatAddress(serviceAddress) ?? '') : ''
  );
  return { rows };
}

function resolveClaimantName(caseData: CcdCaseData): string {
  return new CcdCaseModel({ id: '', data: caseData }).claimantName;
}

function buildDefendant1Details(
  t: TFunction,
  caseData: CcdCaseData,
  rankedDefendantNumbering: boolean,
  lang: string,
  release14Enabled: boolean
): TitledSummarySection {
  const rows: SummaryRow[] = [];
  const party: CcdDefendantParty | undefined = caseData.possessionClaimResponse?.defendantContactDetails?.party;
  const responses = caseData.possessionClaimResponse?.defendantResponses;
  const addressUnknown = isNo(party?.addressKnown);

  pushRow(rows, t('viewTheResponse:defendant.name'), joinName(party?.firstName, party?.lastName));
  const phoneNumber = isYes(responses?.contactByPhone) ? party?.phoneNumber?.trim() : undefined;
  if (!addressUnknown && phoneNumber) {
    pushRow(rows, t('viewTheResponse:defendant.phone'), phoneNumber);
  }
  // HDPI-8891: gate EN SMS row until Welsh (HDPI-9746); release-1.4-enabled for now.
  const smsMobileNumber =
    release14Enabled && isYes(responses?.contactByText)
      ? party?.textMessageNumber?.trim()?.replace(/\s+/g, '')
      : undefined;
  const normalizedPhoneNumber = phoneNumber?.replace(/\s+/g, '');
  if (!addressUnknown && smsMobileNumber && smsMobileNumber !== normalizedPhoneNumber) {
    pushRow(rows, t('viewTheResponse:defendant.smsMobileNumber'), smsMobileNumber);
  }
  const emailAddress = isYes(responses?.contactByEmail) ? party?.emailAddress?.trim() : undefined;
  if (emailAddress) {
    pushRow(rows, t('viewTheResponse:defendant.email'), emailAddress);
  }
  pushRow(
    rows,
    t('viewTheResponse:defendant.address'),
    resolveDefendantPostalAddress(t, party, caseData.propertyAddress)
  );
  if (!addressUnknown) {
    pushRow(rows, t('viewTheResponse:defendant.dateOfBirth'), formatGdsDate(responses?.dateOfBirth, lang) ?? '');
  }

  return { rows, sectionTitle: defendantSectionTitle(t, caseData, rankedDefendantNumbering) };
}

function defendantSectionTitle(t: TFunction, caseData: CcdCaseData, rankedDefendantNumbering: boolean): string {
  if (!rankedDefendantNumbering) {
    return t('viewTheResponse:sections.defendant1Details');
  }

  const currentDefendantPartyId = caseData.possessionClaimResponse?.currentDefendantPartyId;
  const currentDefendant = (caseData.allDefendants ?? []).find(defendant => defendant.id === currentDefendantPartyId);
  const rank = typeof currentDefendant?.value.rank === 'number' ? currentDefendant.value.rank : undefined;

  return t('viewTheResponse:sections.rankedDefendantDetails', { number: rank });
}

function buildAdditionalDefendantDetails(t: TFunction, caseData: CcdCaseData, lang: string): TitledSummarySection[] {
  const defendants = caseData.allDefendants ?? [];
  if (defendants.length < 2) {
    return [];
  }

  const currentDefendantPartyId = caseData.possessionClaimResponse?.currentDefendantPartyId;

  return defendants
    .filter(defendant => !currentDefendantPartyId || defendant.id !== currentDefendantPartyId)
    .map((defendant, index) => {
      const party = defendant.value;
      const rows: SummaryRow[] = [];
      const addressUnknown = isNo(party.addressKnown);

      pushRow(rows, t('viewTheResponse:defendant.name'), resolveAdditionalDefendantName(t, party));
      pushRow(
        rows,
        t('viewTheResponse:defendant.address'),
        resolveDefendantPostalAddress(t, party, caseData.propertyAddress)
      );
      if (!addressUnknown) {
        pushRow(rows, t('viewTheResponse:defendant.dateOfBirth'), formatGdsDate(party.dateOfBirth, lang) ?? '');
      }

      return {
        sectionTitle: t('viewTheResponse:sections.additionalDefendantDetails', { number: index + 1 }),
        rows,
      };
    });
}

function buildResponseToClaim(
  t: TFunction,
  caseData: CcdCaseData,
  showExemptLandlord: boolean,
  lang: string
): SummarySection {
  const rows: SummaryRow[] = [];
  const responses = caseData.possessionClaimResponse?.defendantResponses;

  if (showExemptLandlord) {
    pushRow(rows, t('viewTheResponse:responseToClaim.exemptLandlord'), yesNoNotSure(t, responses?.exemptLandlord));
  }
  pushRow(
    rows,
    t('viewTheResponse:responseToClaim.tenancyTypeConfirmation'),
    yesNoNotSure(t, responses?.tenancyTypeConfirmation)
  );
  if (isNo(responses?.tenancyTypeConfirmation)) {
    pushRow(rows, t('viewTheResponse:responseToClaim.tenancyType'), responses?.tenancyType);
  }
  const confirmation = responses?.tenancyStartDateConfirmation;
  pushRow(rows, t('viewTheResponse:responseToClaim.tenancyStartDateConfirmation'), yesNoNotSure(t, confirmation));
  if (isNo(confirmation) || (!confirmation && responses?.tenancyStartDate)) {
    pushRow(
      rows,
      t('viewTheResponse:responseToClaim.tenancyStartDate'),
      formatGdsDate(responses?.tenancyStartDate, lang) ?? ''
    );
  }
  pushRow(rows, t('viewTheResponse:responseToClaim.writtenTerms'), yesNoNotSure(t, responses?.writtenTerms));
  pushRow(
    rows,
    t('viewTheResponse:responseToClaim.possessionNoticeReceived'),
    yesNoNotSure(t, responses?.possessionNoticeReceived, 'possessionNoticeReceived')
  );
  pushRow(
    rows,
    t('viewTheResponse:responseToClaim.noticeReceivedDate'),
    formatGdsDate(responses?.noticeReceivedDate, lang) ?? ''
  );
  pushRow(
    rows,
    t('viewTheResponse:responseToClaim.rentArrearsAmountConfirmation'),
    yesNoNotSure(t, responses?.rentArrearsAmountConfirmation)
  );
  if (isNo(responses?.rentArrearsAmountConfirmation)) {
    pushRow(
      rows,
      t('viewTheResponse:responseToClaim.rentArrearsAmount'),
      formatMoneyAmount(responses?.rentArrearsAmount)
    );
  }
  pushRow(rows, t('viewTheResponse:responseToClaim.disputeClaim'), yesNo(t, responses?.disputeClaim));
  if (isYes(responses?.disputeClaim)) {
    pushRow(rows, t('viewTheResponse:responseToClaim.disputeDetails'), responses?.disputeClaimDetails);
  }
  pushRow(
    rows,
    t('viewTheResponse:responseToClaim.makeCounterClaim'),
    yesNo(t, responses?.makeCounterClaim, 'makeCounterClaim')
  );
  return { rows };
}

function resolveClaimIssueDate(caseData: CcdCaseData, dateIssued: string | null, lang: string): string {
  return (
    formatGdsDate(caseData.claimIssueDate, lang) ??
    formatGdsDate(caseData.possessionClaimResponse?.claimIssuedDate, lang) ??
    dateIssued ??
    ''
  );
}

function buildPaymentsOrAgreements(
  t: TFunction,
  caseData: CcdCaseData,
  dateIssued: string | null,
  lang: string
): SummarySection {
  const rows: SummaryRow[] = [];
  const payment: PaymentAgreement | undefined = caseData.possessionClaimResponse?.defendantResponses?.paymentAgreement;
  if (!payment) {
    return { rows };
  }
  const paymentLabelContext = {
    claimantName: resolveClaimantName(caseData),
    claimIssueDate: resolveClaimIssueDate(caseData, dateIssued, lang),
  };
  pushRow(
    rows,
    t('viewTheResponse:payments.anyPaymentsMade', paymentLabelContext),
    yesNo(t, payment.anyPaymentsMade, 'anyPaymentsMade')
  );
  pushRow(rows, t('viewTheResponse:payments.paymentDetails'), payment.paymentDetails);
  pushRow(
    rows,
    t('viewTheResponse:payments.repaymentPlanAgreed', paymentLabelContext),
    yesNoNotSure(t, payment.repaymentPlanAgreed, 'repaymentPlanAgreed')
  );
  pushRow(rows, t('viewTheResponse:payments.repaymentAgreedDetails'), payment.repaymentAgreedDetails);
  pushRow(
    rows,
    t('viewTheResponse:payments.repayArrearsInstalments'),
    yesNo(t, payment.repayArrearsInstalments, 'repayArrearsInstalments')
  );
  if (payment.additionalRentContribution || payment.additionalContributionFrequency) {
    pushRow(
      rows,
      t('viewTheResponse:payments.additionalContribution'),
      formatMoneyAmount(payment.additionalRentContribution)
    );
    pushRow(
      rows,
      t('viewTheResponse:payments.additionalContributionFrequency'),
      frequencyLabel(t, payment.additionalContributionFrequency)
    );
  }
  return { rows };
}

function buildHouseholdAndCircumstances(t: TFunction, caseData: CcdCaseData, lang: string): SummarySection {
  const rows: SummaryRow[] = [];
  const hc: HouseholdCircumstances | undefined =
    caseData.possessionClaimResponse?.defendantResponses?.householdCircumstances;
  if (!hc) {
    return { rows };
  }
  pushRow(rows, t('viewTheResponse:household.dependantChildren'), yesNo(t, hc.dependantChildren, 'dependantChildren'));
  pushRow(rows, t('viewTheResponse:household.dependantChildrenDetails'), hc.dependantChildrenDetails);
  pushRow(rows, t('viewTheResponse:household.otherDependants'), yesNo(t, hc.otherDependants, 'otherDependants'));
  pushRow(rows, t('viewTheResponse:household.otherDependantDetails'), hc.otherDependantDetails);
  pushRow(rows, t('viewTheResponse:household.otherTenants'), yesNo(t, hc.otherTenants, 'otherTenants'));
  pushRow(rows, t('viewTheResponse:household.otherTenantsDetails'), hc.otherTenantsDetails);
  pushRow(
    rows,
    t('viewTheResponse:household.alternativeAccommodation'),
    yesNoNotSure(t, hc.alternativeAccommodation, 'alternativeAccommodation')
  );
  pushRow(
    rows,
    t('viewTheResponse:household.alternativeAccommodationDate'),
    formatGdsDate(hc.alternativeAccommodationTransferDate, lang) ?? ''
  );
  pushRow(
    rows,
    t('viewTheResponse:household.shareAdditional'),
    yesNo(t, hc.shareAdditionalCircumstances, 'shareAdditionalCircumstances')
  );
  pushRow(rows, t('viewTheResponse:household.additionalDetails'), hc.additionalCircumstancesDetails);
  pushRow(
    rows,
    t('viewTheResponse:household.exceptionalHardship'),
    yesNo(t, hc.exceptionalHardship, 'exceptionalHardship')
  );
  pushRow(rows, t('viewTheResponse:household.exceptionalHardshipDetails'), hc.exceptionalHardshipDetails);
  return { rows };
}

function buildIncomeRow(
  t: TFunction,
  rows: SummaryRow[],
  applies: YesNoValue | undefined,
  amount: string | undefined,
  frequency: string | undefined,
  labelKey: string
): void {
  if (!isYes(applies)) {
    pushRow(rows, t(labelKey), yesNo(t, applies));
    return;
  }
  pushRow(rows, t(labelKey), formatIncomeValue(t, amount, frequency));
}

function buildRegularIncome(t: TFunction, caseData: CcdCaseData, lang: string): SummarySection {
  const rows: SummaryRow[] = [];
  const hc = caseData.possessionClaimResponse?.defendantResponses?.householdCircumstances;
  if (!hc) {
    return { rows };
  }
  buildIncomeRow(
    t,
    rows,
    hc.incomeFromJobs,
    hc.incomeFromJobsAmount,
    hc.incomeFromJobsFrequency,
    'viewTheResponse:income.fromJobs'
  );
  buildIncomeRow(t, rows, hc.pension, hc.pensionAmount, hc.pensionFrequency, 'viewTheResponse:income.pension');
  if (isYes(hc.universalCredit)) {
    pushRow(
      rows,
      t('viewTheResponse:income.universalCredit'),
      formatIncomeValue(t, hc.universalCreditAmount ?? undefined, hc.universalCreditFrequency ?? undefined)
    );
  } else if (isYes(hc.hasAppliedForUniversalCredit)) {
    pushRow(
      rows,
      t('viewTheResponse:income.universalCreditApplied'),
      t('viewTheResponse:answers.universalCreditApplied.yes')
    );
    pushRow(
      rows,
      t('viewTheResponse:income.universalCreditApplicationDate'),
      formatGdsDate(hc.ucApplicationDate, lang) ?? ''
    );
  } else {
    pushRow(rows, t('viewTheResponse:income.universalCredit'), yesNo(t, hc.universalCredit));
  }
  buildIncomeRow(
    t,
    rows,
    hc.otherBenefits,
    hc.otherBenefitsAmount,
    hc.otherBenefitsFrequency,
    'viewTheResponse:income.otherBenefits'
  );
  pushRow(rows, t('viewTheResponse:income.moneyFromElsewhere'), yesNo(t, hc.moneyFromElsewhere));
  pushRow(rows, t('viewTheResponse:income.moneyFromElsewhereDetails'), hc.moneyFromElsewhereDetails);
  return { rows };
}

function buildPriorityDebts(t: TFunction, caseData: CcdCaseData): SummarySection {
  const rows: SummaryRow[] = [];
  const hc = caseData.possessionClaimResponse?.defendantResponses?.householdCircumstances;
  if (!hc) {
    return { rows };
  }
  pushRow(rows, t('viewTheResponse:debts.hasPriorityDebts'), yesNo(t, hc.priorityDebts, 'priorityDebts'));
  pushRow(rows, t('viewTheResponse:debts.debtTotal'), formatMoneyAmount(hc.debtTotal));
  if (hc.debtContribution || hc.debtContributionFrequency) {
    pushRow(
      rows,
      t('viewTheResponse:debts.debtContribution'),
      formatPaymentValue(t, hc.debtContribution, hc.debtContributionFrequency)
    );
  }
  return { rows };
}

function buildExpenseRow(
  t: TFunction,
  rows: SummaryRow[],
  detail: IncomeExpenseDetails | undefined,
  labelKey: string
): void {
  if (!detail) {
    return;
  }
  if (!isYes(detail.applies)) {
    pushRow(rows, t(labelKey), yesNo(t, detail.applies));
    return;
  }
  pushRow(rows, t(labelKey), formatPaymentValue(t, detail.amount, detail.frequency));
}

function buildRegularExpenses(t: TFunction, caseData: CcdCaseData): SummarySection {
  const rows: SummaryRow[] = [];
  const hc = caseData.possessionClaimResponse?.defendantResponses?.householdCircumstances;
  if (!hc) {
    return { rows };
  }
  buildExpenseRow(t, rows, hc.householdBills, 'viewTheResponse:expenses.householdBills');
  buildExpenseRow(t, rows, hc.loanPayments, 'viewTheResponse:expenses.loanPayments');
  buildExpenseRow(t, rows, hc.childSpousalMaintenance, 'viewTheResponse:expenses.childSpousalMaintenance');
  buildExpenseRow(t, rows, hc.mobilePhone, 'viewTheResponse:expenses.mobilePhone');
  buildExpenseRow(t, rows, hc.groceryShopping, 'viewTheResponse:expenses.groceryShopping');
  buildExpenseRow(t, rows, hc.fuelParkingTransport, 'viewTheResponse:expenses.fuelParkingTransport');
  buildExpenseRow(t, rows, hc.schoolCosts, 'viewTheResponse:expenses.schoolCosts');
  buildExpenseRow(t, rows, hc.clothing, 'viewTheResponse:expenses.clothing');
  buildExpenseRow(t, rows, hc.otherExpenses, 'viewTheResponse:expenses.other');
  return { rows };
}

function buildAdditionalInformation(t: TFunction, caseData: CcdCaseData): SummarySection {
  const rows: SummaryRow[] = [];
  const responses = caseData.possessionClaimResponse?.defendantResponses;
  pushRow(
    rows,
    t('viewTheResponse:additional.otherConsiderations'),
    yesNo(t, responses?.otherConsiderations, 'otherConsiderations')
  );
  pushRow(rows, t('viewTheResponse:additional.otherConsiderationsDetails'), responses?.otherConsiderationsDetails);
  return { rows };
}

const COUNTERCLAIM_TYPES = ['PAYMENT_OR_COMPENSATION', 'SOMETHING_ELSE', 'BOTH'];

function buildCounterclaim(t: TFunction, caseData: CcdCaseData): SummarySection {
  const rows: SummaryRow[] = [];
  const responses = caseData.possessionClaimResponse?.defendantResponses;
  if (!responses || !isYes(responses.makeCounterClaim) || !responses.counterClaim) {
    return { rows };
  }

  const cc: CcdCounterClaim = responses.counterClaim;

  // A type without a translation (e.g. a new pcs-api type) is shown as words rather than hidden or shown as its code.
  if (cc.claimType) {
    pushRow(
      rows,
      t('viewTheResponse:counterclaim.type'),
      COUNTERCLAIM_TYPES.includes(cc.claimType)
        ? t(`viewTheResponse:counterclaim.claimTypeOptions.${cc.claimType}`)
        : enumToSentence(cc.claimType)
    );
  }

  const claimsMoney = cc.claimType === 'PAYMENT_OR_COMPENSATION' || cc.claimType === 'BOTH';
  if (claimsMoney && cc.isClaimAmountKnown) {
    pushRow(rows, t('viewTheResponse:counterclaim.amountKnown'), yesNo(t, cc.isClaimAmountKnown, 'isClaimAmountKnown'));
    if (isYes(cc.isClaimAmountKnown)) {
      pushRow(rows, t('viewTheResponse:counterclaim.amount'), formatMoneyAmount(cc.claimAmount));
    } else if (isNo(cc.isClaimAmountKnown)) {
      pushRow(
        rows,
        t('viewTheResponse:counterclaim.estimatedMaxAmount'),
        formatMoneyAmount(cc.estimatedMaxClaimAmount)
      );
    }
  }

  pushRow(rows, t('viewTheResponse:counterclaim.against'), formatCounterClaimParties(cc.counterClaimAgainst));
  pushRow(rows, t('viewTheResponse:counterclaim.for'), cc.counterClaimFor);
  pushRow(rows, t('viewTheResponse:counterclaim.reasons'), cc.counterClaimReasons);
  pushRow(rows, t('viewTheResponse:counterclaim.ordersRequested'), cc.otherOrderRequestDetails);
  pushRow(rows, t('viewTheResponse:counterclaim.factsForCourt'), cc.otherOrderRequestFacts);

  if (cc.needHelpWithFees) {
    const feesLabel = t(
      `viewTheResponse:counterclaim.needHelpWithFeesOptions.${cc.needHelpWithFees}`,
      yesNo(t, cc.needHelpWithFees)
    );
    pushRow(rows, t('viewTheResponse:counterclaim.needHelpWithFees'), feesLabel);
  }
  if (cc.appliedForHwf) {
    pushRow(rows, t('viewTheResponse:counterclaim.appliedForHwf'), yesNo(t, cc.appliedForHwf, 'appliedForHwf'));
    if (isYes(cc.appliedForHwf)) {
      pushRow(rows, t('viewTheResponse:counterclaim.hwfReference'), cc.hwfReferenceNumber);
    }
  }

  return { rows };
}

function resolveDocumentUrl(
  documentId: string | undefined,
  caseData: CcdCaseData,
  caseReference: string
): string | undefined {
  if (!documentId) {
    return undefined;
  }
  const document = findCaseDocumentById(caseData as unknown as Record<string, unknown>, documentId);
  if (!document) {
    return undefined;
  }
  return `${VIEW_DOCUMENTS_ROUTE.replace(':caseReference', caseReference)}/${documentId}`;
}

export default function viewTheResponseRoutes(app: Application): void {
  app.get(VIEW_RESPONSE_ROUTE, oidcMiddleware, async (req: Request, res: Response, next: NextFunction) => {
    const rawRef = req.params?.caseReference;
    const caseReference =
      typeof rawRef === 'string' || typeof rawRef === 'number' ? sanitiseCaseReference(rawRef) : null;

    if (!caseReference) {
      logger.error('Invalid case reference format', { caseReference: rawRef });
      return next(new HTTPError('Invalid case reference format', 404));
    }

    const accessToken = req.session.user?.accessToken;
    if (!accessToken) {
      logger.error('viewTheResponse: user not authenticated - no access token');
      return next(new HTTPError('Authentication required', 401));
    }

    try {
      const ccdCase = await ccdCaseService.getCaseById(accessToken, caseReference);
      const caseData = ccdCase.data;
      const responses = caseData.possessionClaimResponse?.defendantResponses;

      if (!responses) {
        return next(new HTTPError('Defendant response not found', 404));
      }

      const t = getTranslationFunction(req, ['viewTheResponse', 'common']);
      const lang = getRequestLanguage(req);
      const release12Enabled = await isRespondToClaimEnabledForRelease(req);
      const release14Enabled = await getLaunchDarklyFlag(req, RELEASE_1_4_ENABLED, false);
      const showExemptLandlord = release12Enabled && isWalesProperty(caseData);
      const rankedDefendantNumbering = release12Enabled && release14Enabled;

      const dateSubmitted = formatGdsDate(caseData.dateSubmitted, lang);
      const dateIssued = formatGdsDate(caseData.possessionClaimResponse?.claimIssuedDate, lang);
      const completedBy = responses?.statementOfTruthCompletedBy;

      const sections = {
        claimantDetails: buildClaimantDetails(t, caseData),
        defendant1Details: buildDefendant1Details(t, caseData, rankedDefendantNumbering, lang, release14Enabled),
        additionalDefendantDetails: rankedDefendantNumbering ? [] : buildAdditionalDefendantDetails(t, caseData, lang),
        responseToClaim: buildResponseToClaim(t, caseData, showExemptLandlord, lang),
        paymentsOrAgreements: buildPaymentsOrAgreements(t, caseData, dateIssued, lang),
        householdAndCircumstances: buildHouseholdAndCircumstances(t, caseData, lang),
        regularIncome: buildRegularIncome(t, caseData, lang),
        priorityDebts: buildPriorityDebts(t, caseData),
        regularExpenses: buildRegularExpenses(t, caseData),
        additionalInformation: buildAdditionalInformation(t, caseData),
        counterclaim: buildCounterclaim(t, caseData),
      };

      return res.render('view-the-response', {
        t,
        propertyAddress: formatAddress(caseData.propertyAddress),
        caseReferenceDisplay: formatCaseReferenceForDisplay(caseReference),
        caseDates: buildCaseDatesSummary(t, dateSubmitted, dateIssued),
        statementOfTruth: buildStatementOfTruthSummary(t, completedBy),
        dateSubmitted,
        ...sections,
        dashboardUrl: getDashboardUrl(caseReference),
        viewDocumentsUrl: VIEW_DOCUMENTS_ROUTE.replace(':caseReference', caseReference),
        counterclaimPdfUrl: release14Enabled
          ? resolveDocumentUrl(caseData.possessionClaimResponse?.counterclaimDocumentId, caseData, caseReference)
          : undefined,
        responsePdfUrl: release12Enabled
          ? resolveDocumentUrl(caseData.possessionClaimResponse?.responseDocumentId, caseData, caseReference)
          : undefined,
      });
    } catch (e) {
      logger.error(`Failed to fetch case data for case ${caseReference}. Error was: ${String(e)}`);
      return next(e);
    }
  });
}
