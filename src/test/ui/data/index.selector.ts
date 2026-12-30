import * as englishData from './page-data';
import * as welshData from './page-data-cy';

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
  const isWelsh = process.env.RUN_E2E_IN_WELSH === 'true' && process.env.WELSH_ENABLED === 'true';

  for (const key of Object.keys(english) as PageKey[]) {
    copy(data[key], english[key], isWelsh ? welsh[key] : undefined);
  }
}

export const {
  accessDenied,
  accessYourCase,
  adjustmentToGetIntoBuilding,
  askYourSolicitorToRespond,
  bringSupportToCourtHearing,
  checkYourAnswersRTC,
  claims,
  confirmationOfNoticeGiven,
  contactPreferenceEmailOrPost,
  contactPreferencesTelephone,
  contactPreferencesTextMessage,
  correspondenceAddress,
  counterClaim,
  counterClaimAbout,
  counterClaimAgainstWhom,
  counterClaimApplicationFeeAmount,
  counterClaimFee,
  counterClaimHaveYouAppliedForHelp,
  counterClaimOrderOtherThanSum,
  counterClaimPaymentSuccessful,
  counterClaimSpecificSumOfMoney,
  counterClaimWhatAreYouClaimingFor,
  counterclaimYouNeedToApplyForHelpWithYourFees,
  dashboard,
  defendantDateOfBirth,
  defendantNameCapture,
  defendantNameConfirmation,
  disputeClaimInterstitial,
  documentInAlternativeFormat,
  doAnyOtherAdultsLiveInYourHome,
  doYouHaveAnyDependantChildren,
  doYouHaveAnyOtherDependants,
  doYouHaveASolicitor,
  doYouWantToUploadFilesToSupportYourCounterclaim,
  endNow,
  equalityAndDiversityStart,
  equalityAndDiversityAbilityToCarryOutActivity,
  equalityAndDiversityDOB,
  equalityAndDiversityEnd,
  equalityAndDiversityEthinicGroup,
  equalityAndDiversityHealthCondiotion,
  equalityAndDiversityHowYouThink,
  equalityAndDiversityLanguage,
  equalityAndDiversityMarriedOrCivilPartnership,
  equalityAndDiversityPregnancy,
  equalityAndDiversityReligion,
  equalityAndDiversitySameGender,
  equalityAndDiversityYourSex,
  exceptionalHardship,
  exemptLandLord,
  feelComfortableDuringHearing,
  feedback,
  freeLegalAdvice,
  haveYouAppliedForUniversalCredit,
  helpcommunicatingAndUnderstanding,
  helpWithForms,
  home,
  howMuchAffordToPay,
  incomeAndExpenses,
  installmentPayments,
  languageUsed,
  nonRentArrearsDispute,
  noticeDateWhenNotProvided,
  noticeDateWhenProvided,
  otherConsiderations,
  paymentDetails,
  paymentInterstitial,
  physicalMentalOrLearningDisability,
  priorityDebtDetails,
  priorityDebts,
  reasonableAdjustmentsTriage,
  rentArrears,
  repaymentsAgreed,
  repaymentsMade,
  requestCertainTypeOfHearing,
  responseAndCounterClaimSubmitted,
  responseSubmitted,
  responseSubmittedCounterclaimFeePaymentNeeded,
  reviewSupport,
  serviceRequestPayment,
  startNow,
  statementOfTruth,
  supportRequest,
  supportRequestNotSent,
  taskList,
  tenancyDateDetails,
  tenancyDateUnknown,
  tenancyTypeDetails,
  uploadDocuments,
  uploadFiles,
  uploadFilesToSupportYourCounterclaim,
  viewTheResponse,
  whatAreYouClaimingFor,
  whatOtherRegularExpensesDoYouHave,
  whatRegularIncomeDoYouReceive,
  wouldYouHaveSomewhereElseToLiveIfYouHadToLeaveYourHome,
  writtenTerms,
  yourCircumstances,
  yourHouseholdAndCircumstances,

  // Court hearings
  viewHearingDocuments,

  // Documents
  startEvidenceUpload,
  confirmIfTheseDocumentsRelateToAnApplication,
  uploadYourDocuments,
  viewDocuments,
  checkYourAnswers,
  documentsUploaded,

  // Orders and notices from court
  viewOrdersAndNotices,

  // The claim
  viewTheClaim,

  // General applications
  chooseAnApplication,
  checkYourAnswersGenApps,
  applicationSubmitted,
  askToAdjournTheCourtHearing,
  doYouNeedHelpPayingTheFee,
  doYouWantToUploadDocumentsToSupportYourApplication,
  haveTheOtherPartiesAgreedToThisApplication,
  haveYouAlreadyAppliedForHelpWithFees,
  isTheCourtHearingInTheNext14Days,
  uploadDocumentsToSupportYourApplication,
  whatOrderDoYouWantTheCourtToMakeAndWhy,
  whichLanguageDidYouUseToCompleteThisService,
  askTheCourtToSetAsideTheOrder,
  askTheCourtToMakeAnOrder,
  areThereAnyReasonsThatThisApplicationShouldNotBeShared,
  youNeedToApplyForHelpWithYourApplicationFee,
  viewAllApplications,
  payForYourApplication,
  confirmYourPayment,
} = data;
