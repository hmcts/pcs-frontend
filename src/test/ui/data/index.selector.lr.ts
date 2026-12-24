import * as englishData from './page-data/lr-page-data';
import * as welshData from './page-data-cy/lr-page-data-cy';

type PageData = typeof englishData;
type PageKey = keyof PageData;

const english: PageData = { ...englishData };
const welsh: Record<string, object | undefined> = { ...welshData };

// Copy property descriptors (not values) so getters, e.g. the postal address header, stay live
const copy = (target: object, ...sources: (object | undefined)[]): void =>
  sources.forEach(source => source && Object.defineProperties(target, Object.getOwnPropertyDescriptors(source)));

const data = Object.fromEntries(
  Object.entries(english).map(([key, page]) => [
    key,
    Object.defineProperties({}, Object.getOwnPropertyDescriptors(page)),
  ])
) as PageData;

export function setPageDataLanguage(): void {
  const isWelsh = process.env.RUN_E2E_IN_WELSH === 'true';

  for (const key of Object.keys(english) as PageKey[]) {
    copy(data[key], english[key], isWelsh ? welsh[key] : undefined);
  }
}

setPageDataLanguage();

export const {
  startNow,
  resumeResponse,
  defendantNameConfirmation,
  defendantDateOfBirth,
  correspondenceAddress,
  emailConfirmation,
  tenancyTypeDetails,
  tenancyDateUnknown,
  confirmationOfNoticeGiven,
  noticeDateWhenNotProvided,
  nonRentArrearsDispute,
  doYouHaveAnyDependantChildren,
  doYouHaveAnyOtherDependants,
  doAnyOtherAdultsLiveInYourHome,
  wouldYouHaveSomewhereElseToLiveIfYouHadToLeaveYourHome,
  yourCircumstances,
  exceptionalHardship,
  incomeAndExpenses,
  whatRegularIncomeDoYouReceive,
  haveYouAppliedForUniversalCredit,
  priorityDebts,
  whatOtherRegularExpensesDoYouHave,
  priorityDebtDetails,
  otherConsiderations,
  uploadFiles,
  languageUsed,
  rentArrears,
  noticeDateWhenProvided,
  repaymentsAgreed,
  selectDefendant,
  contactPreferencesTextMessageLR,
  howMuchAffordToPay,
  instalmentPayments,
  repaymentsMade,
  counterClaimWhatAreYouClaimingFor,
  counterClaim,
  counterClaimSpecificSumOfMoney,
  counterClaimFee,
  counterClaimAgainstWhom,
  counterClaimAbout,
  counterClaimHaveYouAppliedForHelp,
  counterclaimYouNeedToApplyForHelpWithYourFees,
  counterClaimOrderOtherThanSum,
  counterclaimDoYouWantToUploadFiles,
  uploadAdditionalDocuments,
  uploadFilesToSupportYourCounterclaim,
  endOfJourneyCYA,
  exemptLandlord,
  writtenTerms,
  tenancyDateDetails,
  doYouWantToUploadFilesToSupportYourCounterclaim,
  responseSubmittedCounterclaimFeePaymentNeeded,
} = data;
