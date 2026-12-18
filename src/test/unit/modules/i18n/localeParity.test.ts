import fs from 'fs';
import path from 'path';

const LOCALES = path.resolve(__dirname, '../../../../main/assets/locales');
const EN = path.join(LOCALES, 'en');
const CY = path.join(LOCALES, 'cy');

/**
 * Keys still rendering English (HDPI-9039 "Scope 2"). Three shapes:
 *
 *  - no Welsh supplied anywhere in the service, awaiting the language team;
 *  - two competing renderings already live, needing a house-style ruling
 *    ("Check your answers", "Regular expenses");
 *  - a placeholder whose English has since drifted, so the original
 *    "cy<English>" no longer matches the current source string - these were
 *    invisible to the first version of this check.
 *
 * This list must only ever shrink. Adding to it needs a Jira reference.
 */
const UNTRANSLATED_ALLOWLIST = new Set([
  'respondToClaim/checkYourAnswersPersonalDetails.json::rows.correspondenceAddressConfirmation.fallbackLabel',
  'respondToClaim/endOfJourneyCya.json::heading',
  'respondToClaim/endOfJourneyCya.json::pageTitle',
  'respondToClaim/endOfJourneyCya.json::sections.regularExpenses',
  'respondToClaim/legalrep/counterClaimHaveYouAppliedForHelp.json::revealedHwfQuestionHint',
  'respondToClaim/legalrep/counterClaimSpecificSum.json::noSpecificFeeText',
  'respondToClaim/legalrep/counterClaimSpecificSum.json::specificFeeText',
  'respondToClaim/legalrep/tenancyDateDetails.json::dateLabel',
  'respondToClaim/legalrep/tenancyDateDetails.json::errors.confirmTenancyDate',
  'respondToClaim/legalrep/tenancyDateDetails.json::heading',
  'respondToClaim/legalrep/tenancyDateDetails.json::hintText',
  'respondToClaim/legalrep/tenancyDateDetails.json::question',
  'respondToClaim/legalrep/tenancyTypeDetails.json::tenancyTypeOther',

  // Private landlord make a claim upload limits, awaiting the Welsh Language Unit
  'common.json::errors.documentUpload.fileEmptyOrDamaged',
  'common.json::errors.documentUpload.restrictedFileTooLarge',

  // Private landlord claimant account page, behind private-landlord-make-a-claim-enabled
  'claimList.json::claimantHeading',
  'claimList.json::claimsMade.heading',
  'claimList.json::claimsMade.claimState',
  'claimList.json::claimsMade.claimNumber',
  'claimList.json::claimsMade.draftClaim',
  'claimList.json::claimsMade.submittedClaim',
  'claimList.json::claimsMade.noClaims',
  'claimList.json::claimsMade.makeAClaim',
  'claimList.json::claimsMade.unpaidClaim',
  'claimList.json::claimsMade.unavailable',
  // HDPI-1234: Awaiting approved Welsh translation.
  'viewTheResponse.json::defendant.smsMobileNumber',

  // HDPI-8858 - waiting on translations for these pages
  'footer/cookies.json::pageTitle',
  'footer/cookies.json::cookies.title',
  'footer/cookies.json::cookies.description1',
  'footer/cookies.json::cookies.description2',
  'footer/cookies.json::cookies.description3',
  'footer/cookies.json::howCookiesAreUsedInThisService.title',
  'footer/cookies.json::howCookiesAreUsedInThisService.description1',
  'footer/cookies.json::cookieTable.header.name',
  'footer/cookies.json::cookieTable.header.purpose',
  'footer/cookies.json::cookieTable.header.expires',
  'footer/cookies.json::cookieTable.row1.purpose',
  'footer/cookies.json::cookieTable.row2.purpose',
  'footer/cookies.json::cookieTable.row2.expires',
  'footer/cookies.json::cookieTable.row3.purpose',
  'footer/cookies.json::cookieTable.row3.expires',
  'footer/cookies.json::cookieTable.row4.purpose',
  'footer/cookies.json::cookieTable.row4.expires',
  'footer/cookies.json::cookieTable.row5.purpose',
  'footer/cookies.json::cookieTable.row5.expires',
  'footer/cookies.json::cookieTable.row6.purpose',
  'footer/cookies.json::cookieTable.row6.expires',
  'footer/cookies.json::cookieTable.row7.purpose',
  'footer/cookies.json::cookieTable.row7.expires',
  'footer/cookies.json::cookieTable.row8.purpose',
  'footer/cookies.json::cookieTable.row8.expires',
  'footer/get-help.json::pageTitle',
  'footer/get-help.json::myHMCTSContactDetails.title',
  'footer/get-help.json::myHMCTSContactDetails.description1',
  'footer/get-help.json::possessionsClaimContactDetails.title',
  'footer/get-help.json::possessionsClaimContactDetails.description1',
  'footer/get-help.json::nationalContactCentreForCivilFamilyCourtContactDetails.title',
  'footer/get-help.json::nationalContactCentreForCivilFamilyCourtContactDetails.description1',
  'footer/get-help.json::getHelp.title',
  'footer/get-help.json::getHelp.description1',
  'footer/privacy-policy.json::pageTitle',
  'footer/privacy-policy.json::privacyPolicy.title',
  'footer/privacy-policy.json::privacyPolicy.list.item1',
  'footer/privacy-policy.json::privacyPolicy.list.item2',
  'footer/privacy-policy.json::privacyPolicy.list.item3',
  'footer/privacy-policy.json::privacyPolicy.list.item4',
  'footer/privacy-policy.json::privacyPolicy.list.item5',
  'footer/privacy-policy.json::privacyPolicy.list.item6',
  'footer/privacy-policy.json::privacyPolicy.list.item7',
  'footer/privacy-policy.json::privacyPolicy.list.item8',
  'footer/privacy-policy.json::overview.overview.title',
  'footer/privacy-policy.json::overview.overview.description1',
  'footer/privacy-policy.json::overview.whoManagesThisService.title',
  'footer/privacy-policy.json::overview.whoManagesThisService.description1',
  'footer/privacy-policy.json::overview.whoManagesThisService.description2',
  'footer/privacy-policy.json::overview.whoManagesThisService.description3',
  'footer/privacy-policy.json::overview.whyWeCollectYourPersonalData.title',
  'footer/privacy-policy.json::overview.whyWeCollectYourPersonalData.description1',
  'footer/privacy-policy.json::overview.whyWeCollectYourPersonalData.description2',
  'footer/privacy-policy.json::overview.typesOfPersonalDataWeCollect.title',
  'footer/privacy-policy.json::overview.typesOfPersonalDataWeCollect.description1',
  'footer/privacy-policy.json::overview.typesOfPersonalDataWeCollect.description2',
  'footer/privacy-policy.json::overview.usingYourData.title',
  'footer/privacy-policy.json::overview.usingYourData.description1',
  'footer/privacy-policy.json::overview.usingYourData.description2',
  'footer/privacy-policy.json::overview.usingYourData.description3',
  'footer/privacy-policy.json::overview.usingYourData.list.item1',
  'footer/privacy-policy.json::overview.usingYourData.list.item2',
  'footer/privacy-policy.json::overview.usingYourData.list.item3',
  'footer/privacy-policy.json::overview.usingYourData.list.item4',
  'footer/privacy-policy.json::overview.usingYourData.list.item5',
  'footer/privacy-policy.json::overview.usingYourData.list.item6',
  'footer/privacy-policy.json::overview.usingYourData.list.item7',
  'footer/privacy-policy.json::overview.usingYourData.list.item8',
  'footer/privacy-policy.json::overview.usingYourData.list.item9',
  'footer/privacy-policy.json::overview.usingYourData.list.item10',
  'footer/privacy-policy.json::overview.storingYourData.title',
  'footer/privacy-policy.json::overview.storingYourData.description1',
  'footer/privacy-policy.json::overview.storingYourData.description2',
  'footer/privacy-policy.json::overview.storingYourData.description3',
  'footer/privacy-policy.json::overview.sharingYourData.title',
  'footer/privacy-policy.json::overview.sharingYourData.description1',
  'footer/privacy-policy.json::overview.sharingYourData.description2',
  'footer/privacy-policy.json::overview.sharingYourData.description3',
  'footer/privacy-policy.json::overview.sharingYourData.description4',
  'footer/privacy-policy.json::overview.storingAndSharingYourDataInternationally.title',
  'footer/privacy-policy.json::overview.storingAndSharingYourDataInternationally.description1',
  'footer/privacy-policy.json::overview.yourRights.title',
  'footer/privacy-policy.json::overview.yourRights.description1',
  'footer/privacy-policy.json::overview.yourRights.description2',
  'footer/privacy-policy.json::overview.yourRights.description3',
  'footer/privacy-policy.json::overview.yourRights.description4',
  'footer/privacy-policy.json::overview.howToComplain.title',
  'footer/privacy-policy.json::overview.howToComplain.description1',
  'footer/privacy-policy.json::overview.howToComplain.description2',
  'footer/privacy-policy.json::overview.howToComplain.description3',
  'footer/privacy-policy.json::overview.howToComplain.description4',
  'footer/privacy-policy.json::overview.theServiceYouAreUsing.title',
  'footer/privacy-policy.json::overview.theServiceYouAreUsing.description1',
  'footer/privacy-policy.json::overview.theServiceYouAreUsing.list.item1',
  'footer/privacy-policy.json::overview.theServiceYouAreUsing.list.item2',
  'footer/privacy-policy.json::overview.theServiceYouAreUsing.list.item3',
  'footer/privacy-policy.json::overview.theServiceYouAreUsing.list.item4',
  'footer/privacy-policy.json::overview.theServiceYouAreUsing.list.item5',
  'footer/privacy-policy.json::overview.theServiceYouAreUsing.list.item6',
  'footer/privacy-policy.json::appealABenefitDecisionService.usingTheAppealABenefitDecisionService.title',
  'footer/privacy-policy.json::appealABenefitDecisionService.thePersonalDataWeNeed3.title',
  'footer/privacy-policy.json::appealABenefitDecisionService.thePersonalDataWeNeed3.description1',
  'footer/privacy-policy.json::appealABenefitDecisionService.thePersonalDataWeNeed3.description2',
  'footer/privacy-policy.json::appealABenefitDecisionService.thePersonalDataWeNeed3.description3',
  'footer/privacy-policy.json::appealABenefitDecisionService.receivingNotifications2.title',
  'footer/privacy-policy.json::appealABenefitDecisionService.receivingNotifications2.description1',
  'footer/privacy-policy.json::appealABenefitDecisionService.receivingNotifications2.description2',
  'footer/privacy-policy.json::appealABenefitDecisionService.receivingNotifications2.description3',
  'footer/privacy-policy.json::appealABenefitDecisionService.storingAndSharingYourData.title',
  'footer/privacy-policy.json::appealABenefitDecisionService.storingAndSharingYourData.description1',
  'footer/privacy-policy.json::appealABenefitDecisionService.storingAndSharingYourData.description2',
  'footer/privacy-policy.json::applyForDivorceService.usingTheApplyForADivorceService.title',
  'footer/privacy-policy.json::applyForDivorceService.thePersonalDataWeNeed.title',
  'footer/privacy-policy.json::applyForDivorceService.thePersonalDataWeNeed.description1',
  'footer/privacy-policy.json::applyForDivorceService.receivingNotifications.title',
  'footer/privacy-policy.json::applyForDivorceService.receivingNotifications.description1',
  'footer/privacy-policy.json::applyForDivorceService.storingYourData2.title',
  'footer/privacy-policy.json::applyForDivorceService.storingYourData2.description1',
  'footer/privacy-policy.json::applyForDivorceService.storingYourData2.description2',
  'footer/privacy-policy.json::applyForDivorceService.storingYourData2.description3',
  'footer/privacy-policy.json::applyForDivorceService.storingYourData2.description4',
  'footer/privacy-policy.json::applyForDivorceService.sharingYourData2.title',
  'footer/privacy-policy.json::applyForDivorceService.sharingYourData2.description1',
  'footer/privacy-policy.json::applyForDivorceService.sharingYourData2.description2',
  'footer/privacy-policy.json::applyForDivorceService.sharingYourData2.description3',
  'footer/privacy-policy.json::applyForDivorceService.sharingYourData2.description4',
  'footer/privacy-policy.json::applyForDivorceService.sharingYourData2.description5',
  'footer/privacy-policy.json::applyForProbateService.usingTheApplyForProbateService.title',
  'footer/privacy-policy.json::applyForProbateService.thePersonalDataWeCollect.title',
  'footer/privacy-policy.json::applyForProbateService.thePersonalDataWeCollect.description1',
  'footer/privacy-policy.json::applyForProbateService.storingYourData4.title',
  'footer/privacy-policy.json::applyForProbateService.storingYourData4.description1',
  'footer/privacy-policy.json::applyForProbateService.storingYourData4.description2',
  'footer/privacy-policy.json::applyForProbateService.storingYourData4.description3',
  'footer/privacy-policy.json::applyForProbateService.storingYourData5.title',
  'footer/privacy-policy.json::applyForProbateService.storingYourData5.description1',
  'footer/privacy-policy.json::applyForProbateService.beforeYouSubmitYourInformation2.title',
  'footer/privacy-policy.json::applyForProbateService.beforeYouSubmitYourInformation2.description1',
  'footer/privacy-policy.json::applyForProbateService.afterYouSubmitYourInformation2.title',
  'footer/privacy-policy.json::applyForProbateService.afterYouSubmitYourInformation2.description1',
  'footer/privacy-policy.json::applyForProbateService.sharingYourData4.title',
  'footer/privacy-policy.json::applyForProbateService.sharingYourData4.description1',
  'footer/privacy-policy.json::applyForProbateService.sharingYourData4.description2',
  'footer/privacy-policy.json::applyForProbateService.sharingYourData4.description3',
  'footer/privacy-policy.json::applyForProbateService.sharingYourData4.description4',
  'footer/privacy-policy.json::applyForProbateService.sharingYourData4.description5',
  'footer/privacy-policy.json::applyForProbateService.sharingYourData4.description6',
  'footer/privacy-policy.json::moneyClaimsService.usingTheMoneyClaimsService.title',
  'footer/privacy-policy.json::moneyClaimsService.thePersonalDataWeNeed2.title',
  'footer/privacy-policy.json::moneyClaimsService.thePersonalDataWeNeed2.description1',
  'footer/privacy-policy.json::moneyClaimsService.thePersonalDataWeNeed2.description2',
  'footer/privacy-policy.json::moneyClaimsService.thePersonalDataWeNeed2.description3',
  'footer/privacy-policy.json::moneyClaimsService.storingYourData3.title',
  'footer/privacy-policy.json::moneyClaimsService.storingYourData3.description1',
  'footer/privacy-policy.json::moneyClaimsService.beforeYouSubmitYourInformation.title',
  'footer/privacy-policy.json::moneyClaimsService.beforeYouSubmitYourInformation.description1',
  'footer/privacy-policy.json::moneyClaimsService.afterYouSubmitYourInformation.title',
  'footer/privacy-policy.json::moneyClaimsService.afterYouSubmitYourInformation.description1',
  'footer/privacy-policy.json::moneyClaimsService.afterYouSubmitYourInformation.description2',
  'footer/privacy-policy.json::moneyClaimsService.sharingYourData3.title',
  'footer/privacy-policy.json::moneyClaimsService.sharingYourData3.description1',
  'footer/privacy-policy.json::moneyClaimsService.sharingYourData3.description2',
  'footer/privacy-policy.json::moneyClaimsService.sharingYourData3.description3',
  'footer/privacy-policy.json::familyPublicLawService.usingTheFamilyPublicLawService.title',
  'footer/privacy-policy.json::familyPublicLawService.whatIsThePersonalDataThatWe.title',
  'footer/privacy-policy.json::familyPublicLawService.whatIsThePersonalDataThatWe.description1',
  'footer/privacy-policy.json::familyPublicLawService.whatIsThePersonalDataThatWe.description2',
  'footer/privacy-policy.json::familyPublicLawService.whatWeDoWithYourData.title',
  'footer/privacy-policy.json::familyPublicLawService.whatWeDoWithYourData.description1',
  'footer/privacy-policy.json::familyPublicLawService.whatWeDoWithYourData.description2',
  'footer/privacy-policy.json::familyPublicLawService.whatWeDoWithYourData.description3',
  'footer/privacy-policy.json::familyPublicLawService.whatWeDoWithYourData.description4',
  'footer/privacy-policy.json::familyPublicLawService.yourRights2.title',
  'footer/privacy-policy.json::familyPublicLawService.yourRights2.description1',
  'footer/privacy-policy.json::familyPublicLawService.yourRights2.description2',
  'footer/privacy-policy.json::familyPublicLawService.sharingYourData5.title',
  'footer/privacy-policy.json::familyPublicLawService.sharingYourData5.description1',
  'footer/privacy-policy.json::familyPublicLawService.receivingNotifications3.title',
  'footer/privacy-policy.json::familyPublicLawService.receivingNotifications3.description1',
  'footer/privacy-policy.json::familyPublicLawService.receivingNotifications3.description2',
  'footer/privacy-policy.json::familyPublicLawService.howToComplain2.title',
  'footer/privacy-policy.json::familyPublicLawService.howToComplain2.description1',
  'footer/privacy-policy.json::familyPublicLawService.howToComplain2.description2',
  'footer/privacy-policy.json::appealAnImmigrationOrAsylumDecisionService.usingTheAppealAnImmigrationOrAsylum.title',
  'footer/privacy-policy.json::appealAnImmigrationOrAsylumDecisionService.thePersonalDataWeNeed4.title',
  'footer/privacy-policy.json::appealAnImmigrationOrAsylumDecisionService.thePersonalDataWeNeed4.description1',
  'footer/privacy-policy.json::appealAnImmigrationOrAsylumDecisionService.storingAndSharingYourData2.title',
  'footer/privacy-policy.json::appealAnImmigrationOrAsylumDecisionService.storingAndSharingYourData2.description1',
  'footer/privacy-policy.json::appealAnImmigrationOrAsylumDecisionService.afterYouSubmitYourInformation3.title',
  'footer/privacy-policy.json::appealAnImmigrationOrAsylumDecisionService.afterYouSubmitYourInformation3.description1',
  'footer/privacy-policy.json::appealAnImmigrationOrAsylumDecisionService.afterYouSubmitYourInformation3.description2',
  'footer/privacy-policy.json::appealAnImmigrationOrAsylumDecisionService.afterYouSubmitYourInformation3.description3',
  'footer/privacy-policy.json::possessionClaimsService.usingThePossessionClaimsService.title',
  'footer/privacy-policy.json::possessionClaimsService.thePersonalDataWeNeed5.title',
  'footer/privacy-policy.json::possessionClaimsService.thePersonalDataWeNeed5.description1',
  'footer/privacy-policy.json::possessionClaimsService.thePersonalDataWeNeed5.description2',
  'footer/privacy-policy.json::possessionClaimsService.thePersonalDataWeNeed5.description3',
  'footer/privacy-policy.json::possessionClaimsService.storingYourData6.title',
  'footer/privacy-policy.json::possessionClaimsService.storingYourData6.description1',
  'footer/privacy-policy.json::possessionClaimsService.beforeYouSubmitYourInformation3.title',
  'footer/privacy-policy.json::possessionClaimsService.beforeYouSubmitYourInformation3.description1',
  'footer/privacy-policy.json::possessionClaimsService.afterYouSubmitYourInformation4.title',
  'footer/privacy-policy.json::possessionClaimsService.afterYouSubmitYourInformation4.description1',
  'footer/privacy-policy.json::possessionClaimsService.afterYouSubmitYourInformation4.description2',
  'footer/privacy-policy.json::possessionClaimsService.sharingYourData6.title',
  'footer/privacy-policy.json::possessionClaimsService.sharingYourData6.description1',
  'footer/privacy-policy.json::possessionClaimsService.sharingYourData6.description2',
  'footer/terms-and-conditions.json::pageTitle',
  'footer/terms-and-conditions.json::termsAndConditions.title',
  'footer/terms-and-conditions.json::termsAndConditions.description1',
  'footer/terms-and-conditions.json::termsAndConditions.description2',
  'footer/terms-and-conditions.json::termsAndConditions.description3',
  'footer/terms-and-conditions.json::termsAndConditions.description4',
  'footer/terms-and-conditions.json::whoWeAre.title',
  'footer/terms-and-conditions.json::whoWeAre.description1',
  'footer/terms-and-conditions.json::whoWeAre.description2',
  'footer/terms-and-conditions.json::termsOfService.title',
  'footer/terms-and-conditions.json::termsOfService.description1',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.title',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description1',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description2',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description3',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description4',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description5',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description6',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description7',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description8',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description9',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description10',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description11',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description12',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description13',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description14',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description15',
  'footer/terms-and-conditions.json::howToUseThisServiceResponsibly.description16',

  // HDPI-7558 - radio option wording, waiting on Welsh translations
  'respondToClaim/legalrep/priorityDebtDetails.json::frequencyQuestion',
  'respondToClaim/legalrep/priorityDebtDetails.json::frequency.week',
  'respondToClaim/legalrep/priorityDebtDetails.json::frequency.month',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.householdBills',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.loanPayments',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.childSpousalMaintenance',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.mobilePhone',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.groceryShopping',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.fuelParkingTransport',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.schoolCosts',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.clothing',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.otherExpenses',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequency.week',
  'respondToClaim/legalrep/whatOtherRegularExpensesDoYouHave.json::frequency.month',
  'respondToClaim/legalrep/whatRegularIncomeDoYouReceive.json::frequencyLegend.incomeFromJobs',
  'respondToClaim/legalrep/whatRegularIncomeDoYouReceive.json::frequencyLegend.pension',
  'respondToClaim/legalrep/whatRegularIncomeDoYouReceive.json::frequencyLegend.universalCredit',
  'respondToClaim/legalrep/whatRegularIncomeDoYouReceive.json::frequencyLegend.otherBenefits',
  'respondToClaim/priorityDebtDetails.json::frequencyQuestion',
  'respondToClaim/priorityDebtDetails.json::frequency.week',
  'respondToClaim/priorityDebtDetails.json::frequency.month',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::subFieldsLegend.householdBills',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::subFieldsLegend.loanPayments',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::subFieldsLegend.childSpousalMaintenance',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::subFieldsLegend.mobilePhone',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::subFieldsLegend.groceryShopping',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::subFieldsLegend.fuelParkingTransport',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::subFieldsLegend.schoolCosts',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::subFieldsLegend.clothing',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::subFieldsLegend.otherExpenses',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.householdBills',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.loanPayments',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.childSpousalMaintenance',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.mobilePhone',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.groceryShopping',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.fuelParkingTransport',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.schoolCosts',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.clothing',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequencyLegend.otherExpenses',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequency.week',
  'respondToClaim/whatOtherRegularExpensesDoYouHave.json::frequency.month',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::subFieldsLegend.incomeFromJobs',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::subFieldsLegend.pension',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::subFieldsLegend.universalCredit',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::subFieldsLegend.otherBenefits',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::subFieldsLegend.moneyFromElsewhere',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::frequencyLegend.incomeFromJobs',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::frequencyLegend.pension',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::frequencyLegend.universalCredit',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::frequencyLegend.otherBenefits',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::frequency.week',
  'respondToClaim/whatRegularIncomeDoYouReceive.json::frequency.month',

  // HDPI-4622 - suspend eviction (defendant-general-applications-r-2), translations to be done as part of HDPI-9561
  'makeAnApplication/chooseAnApplication.json::pageTitle_r2',
  'makeAnApplication/chooseAnApplication.json::caption_r2',
  'makeAnApplication/chooseAnApplication.json::heading_r2',
  'makeAnApplication/chooseAnApplication.json::errors.typeOfApplication_r2',

  // An upload from a page the claim no longer asks for (HDPI-10495), awaiting the Welsh Language Unit
  'common.json::errors.documentUpload.uploadNotAsked',
]);

/**
 * Files whose en and cy key sets already diverged before HDPI-9039 (13 keys
 * present only in en, so they fall back to English; 65 orphaned only in cy).
 * Untouched here to keep this change translation-only. Must only ever shrink.
 */
const KEY_DRIFT_ALLOWLIST = new Set([
  'eligibility.json',
  'respondToClaim/correspondenceAddress.json',
  'respondToClaim/legalrep/defendantDateOfBirth.json',
  'respondToClaim/legalrep/defendantNameConfirmation.json',
  'respondToClaim/legalrep/endOfJourneyCya.json',
  'respondToClaim/legalrep/exceptionalHardship.json',
  'respondToClaim/legalrep/haveYouAppliedForUniversalCredit.json',
  'respondToClaim/legalrep/instalmentPayments.json',
  'respondToClaim/legalrep/nonRentArrearsDispute.json',
  'respondToClaim/legalrep/priorityDebts.json',
  'respondToClaim/legalrep/repaymentsAgreed.json',
  'respondToClaim/legalrep/tenancyDateDetails.json',
  'respondToClaim/legalrep/whatRegularIncomeDoYouReceive.json',
  'respondToClaim/legalrep/writtenTerms.json',
  'respondToClaim/repaymentsAgreed.json',
  'uploadAdditionalDocuments/checkYourAnswers.json',
]);

/**
 * Files written ahead of their Welsh, holding a "cy" marker on every value. Their pages stay in English until the
 * translation replaces them all. Must only ever shrink.
 */
const AWAITING_TRANSLATION = new Set<string>([
  // Private landlord make a claim, behind private-landlord-make-a-claim-enabled
  'makeAClaim.json',
  'makeAClaim/start.json',
  'makeAClaim/claimantType.json',
  'makeAClaim/notPrivateLandlord.json',
  'makeAClaim/trespass.json',
  'makeAClaim/trespassIneligible.json',
  'makeAClaim/propertyAddress.json',
  'makeAClaim/propertyCountry.json',
  'makeAClaim/propertyIneligible.json',
  'makeAClaim/propertyNoCourt.json',
  'makeAClaim/whoIsClaiming.json',
  'makeAClaim/solicitorIneligible.json',
  'makeAClaim/litigationFriendIneligible.json',
  'makeAClaim/agentIneligible.json',
  'makeAClaim/eligible.json',
  'makeAClaim/taskList.json',
  'makeAClaim/yourDetails.json',
  'makeAClaim/individualOrOrganisation.json',
  'makeAClaim/claimantName.json',
  'makeAClaim/organisationName.json',
  'makeAClaim/claimantAddress.json',
  'makeAClaim/claimantEmail.json',
  'makeAClaim/claimantPhone.json',
  'makeAClaim/claimantTextMessage.json',
  'makeAClaim/multipleClaimants.json',
  'makeAClaim/additionalClaimantType.json',
  'makeAClaim/additionalClaimantName.json',
  'makeAClaim/additionalClaimantOrganisationName.json',
  'makeAClaim/additionalClaimantAddress.json',
  'makeAClaim/additionalClaimantEmail.json',
  'makeAClaim/additionalClaimantPhone.json',
  'makeAClaim/additionalClaimantTextMessage.json',
  'makeAClaim/removeClaimant.json',
  'makeAClaim/defendantDetails.json',
  'makeAClaim/defendantName.json',
  'makeAClaim/defendantAddress.json',
  'makeAClaim/additionalDefendants.json',
  'makeAClaim/removeDefendant.json',
  'makeAClaim/defendantCya.json',
  'makeAClaim/tenancyDetails.json',
  'makeAClaim/tenancyType.json',
  'makeAClaim/tenancyStartDate.json',
  'makeAClaim/tenancyAgreement.json',
  'makeAClaim/uploadTenancyAgreement.json',
  // Private landlord make a claim, Wales: occupation contract, written terms, Rent Smart Wales, deposit, HMO,
  // mandatory documents and grounds (HDPI-10224, HDPI-10294, HDPI-10295)
  'makeAClaim/occupationContractType.json',
  'makeAClaim/occupationContractStartDate.json',
  'makeAClaim/occupationContractAgreement.json',
  'makeAClaim/uploadOccupationContract.json',
  'makeAClaim/writtenTermsServed.json',
  'makeAClaim/writtenTermsMethod.json',
  'makeAClaim/writtenTermsAvailable.json',
  'makeAClaim/uploadWrittenTerms.json',
  'makeAClaim/rentSmartWales.json',
  'makeAClaim/licensedAgent.json',
  'makeAClaim/depositReceived.json',
  'makeAClaim/depositProtected.json',
  'makeAClaim/hmo.json',
  'makeAClaim/hmoLicenceAvailable.json',
  'makeAClaim/uploadHmoLicence.json',
  'makeAClaim/mandatoryDocuments.json',
  'makeAClaim/epcAvailable.json',
  'makeAClaim/uploadEpc.json',
  'makeAClaim/epcServed.json',
  'makeAClaim/epcMethod.json',
  'makeAClaim/gasSafetyAvailable.json',
  'makeAClaim/uploadGasSafety.json',
  'makeAClaim/gasSafetyServed.json',
  'makeAClaim/gasSafetyMethod.json',
  'makeAClaim/eicrAvailable.json',
  'makeAClaim/uploadEicr.json',
  'makeAClaim/eicrServed.json',
  'makeAClaim/eicrMethod.json',
  'makeAClaim/walesDocumentsCya.json',
  'makeAClaim/uploadedDocuments.json',
  'makeAClaim/cannotContinue.json',
  'makeAClaim/walesGrounds.json',
  'makeAClaim/rentArrearsClaim.json',
  'makeAClaim/excludedGroundsClaim.json',
  'makeAClaim/excludedGrounds.json',
  'makeAClaim/excludedReason.json',
  'makeAClaim/rentArrearsGrounds.json',
  'makeAClaim/otherGroundsClaim.json',
  'makeAClaim/otherGrounds.json',
  'makeAClaim/regulatedGrounds.json',
  'makeAClaim/otherTenancyGrounds.json',
  'makeAClaim/groundReason.json',
  'makeAClaim/tenancyCya.json',
  'makeAClaim/noticeDetails.json',
  'makeAClaim/noticeServed.json',
  'makeAClaim/noticeType.json',
  'makeAClaim/noticeWarning.json',
  'makeAClaim/walesNoticeType.json',
  'makeAClaim/noticeMethod.json',
  'makeAClaim/noticeAvailable.json',
  'makeAClaim/uploadNotice.json',
  'makeAClaim/noticeCya.json',
  'makeAClaim/rentArrears.json',
  'makeAClaim/rentAmount.json',
  'makeAClaim/rentFrequency.json',
  'makeAClaim/rentDueDay.json',
  'makeAClaim/rentDueWeekday.json',
  'makeAClaim/rentInterval.json',
  'makeAClaim/rentPaymentPattern.json',
  'makeAClaim/rentSummary.json',
  'makeAClaim/rentStatementDue.json',
  'makeAClaim/rentStatementRemovePayment.json',
  'makeAClaim/deleteRentStatement.json',
  'makeAClaim/deleteSupportRequests.json',
  'makeAClaim/arrearsAtNotice.json',
  'makeAClaim/currentArrears.json',
  'makeAClaim/arrearsProof.json',
  'makeAClaim/uploadRentStatement.json',
  'makeAClaim/statementPeriod.json',
  'makeAClaim/rentStatement.json',
  'makeAClaim/rentStatementPayment.json',
  'makeAClaim/moneyJudgment.json',
  'makeAClaim/recoverySteps.json',
  'makeAClaim/arrearsCya.json',
  'makeAClaim/circumstances.json',
  'makeAClaim/defendantCircumstances.json',
  'makeAClaim/claimantCircumstances.json',
  'makeAClaim/situationCya.json',
  'makeAClaim/claimantCya.json',
  'makeAClaim/otherInformation.json',
  'makeAClaim/uploadOtherDocuments.json',
  'makeAClaim/otherReasons.json',
  'makeAClaim/generalApplication.json',
  'makeAClaim/yourSupport.json',
  'makeAClaim/yourSupportError.json',
  'makeAClaim/equalityAndDiversity.json',
  'makeAClaim/languageUsed.json',
  'makeAClaim/checkYourAnswers.json',
  // Private landlord make a claim, Help with fees for the claim fee: where the general application's Welsh says the
  // same it is copied, the rest awaits the Welsh Language Unit
  'makeAClaim/doYouNeedHelpPayingTheFee.json',
  'makeAClaim/haveYouAlreadyAppliedForHelpWithFees.json',
  'makeAClaim/youNeedToApplyForHelpWithYourClaimFee.json',
  'claimantDashboard.json',
]);

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

const jsonFiles = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap(e =>
      e.isDirectory() ? jsonFiles(path.join(dir, e.name)) : e.name.endsWith('.json') ? [path.join(dir, e.name)] : []
    );

const flatten = (value: Json, prefix = ''): Record<string, Json> => {
  if (Array.isArray(value)) {
    return Object.assign({}, ...value.map((v, i) => flatten(v, `${prefix}[${i}]`)));
  }
  if (value !== null && typeof value === 'object') {
    return Object.assign({}, ...Object.entries(value).map(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k)));
  }
  return { [prefix]: value };
};

const read = (file: string) => flatten(JSON.parse(fs.readFileSync(file, 'utf8')));
/**
 * An untranslated marker: the literal "cy" stuck on the front of English text,
 * either directly before a capital or a tag, or left as a bare word. Matched
 * anywhere in the value so a marker inside HTML is caught too. No Welsh word is
 * a bare "cy", and none has "cy" immediately before a capital, so this does not
 * fire on real translations such as "cyflwynwyd".
 */
const PLACEHOLDER = /\bcy(?=[A-Z<])|\bcy\s+(?=[A-Za-z<])/;

const tokens = (s: string) => (s.match(/\{\{.*?\}\}/g) ?? []).map(t => t.replace(/\s+/g, '')).sort();

const files = jsonFiles(EN).map(f => path.relative(EN, f));

describe('en/cy locale parity', () => {
  it('has a cy file for every en file', () => {
    expect(files.filter(f => !fs.existsSync(path.join(CY, f)))).toEqual([]);
  });

  describe.each(files)('%s', file => {
    const en = read(path.join(EN, file));
    const cy = fs.existsSync(path.join(CY, file)) ? read(path.join(CY, file)) : {};
    const pairs = Object.entries(en).filter(
      ([key, value]) => typeof value === 'string' && typeof cy[key] === 'string'
    ) as [string, string][];

    it('has the same keys in cy as in en', () => {
      const drifted = KEY_DRIFT_ALLOWLIST.has(file);
      const missingFromCy = drifted ? [] : Object.keys(en).filter(k => !(k in cy));
      const orphanedInCy = drifted ? [] : Object.keys(cy).filter(k => !(k in en));
      expect({ missingFromCy, orphanedInCy }).toEqual({ missingFromCy: [], orphanedInCy: [] });
    });

    it('has no untranslated "cy" markers', () => {
      const awaiting = AWAITING_TRANSLATION.has(file);
      const untranslated = (awaiting ? [] : pairs)
        .filter(([, value]) => value.trim() !== '')
        .filter(([key]) => PLACEHOLDER.test(cy[key] as string))
        .map(([key]) => `${file}::${key}`)
        .filter(id => !UNTRANSLATED_ALLOWLIST.has(id));
      expect(untranslated).toEqual([]);
    });

    it('keeps every {{interpolation}} token from en in cy', () => {
      const drifted = pairs
        .filter(([key, value]) => JSON.stringify(tokens(value)) !== JSON.stringify(tokens(cy[key] as string)))
        .map(([key]) => `${file}::${key}`);
      expect(drifted).toEqual([]);
    });
  });
});
