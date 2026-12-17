import { step as additionalClaimantAddress } from './additional-claimant-address';
import { step as additionalClaimantEmail } from './additional-claimant-email';
import { step as additionalClaimantName } from './additional-claimant-name';
import { step as additionalClaimantOrganisationName } from './additional-claimant-organisation-name';
import { step as additionalClaimantPhone } from './additional-claimant-phone';
import { step as additionalClaimantTextMessage } from './additional-claimant-text-message';
import { step as additionalClaimantType } from './additional-claimant-type';
import { step as additionalDefendants } from './additional-defendants';
import { step as arrearsAtNotice } from './arrears-at-notice';
import { step as arrearsCya } from './arrears-cya';
import { step as arrearsProof } from './arrears-proof';
import { step as cannotContinue } from './cannot-continue';
import { step as checkYourAnswers } from './check-your-answers';
import { step as circumstances } from './circumstances';
import { step as claimantAddress } from './claimant-address';
import { step as claimantCircumstances } from './claimant-circumstances';
import { step as claimantCya } from './claimant-cya';
import { step as claimantEmail } from './claimant-email';
import { step as claimantName } from './claimant-name';
import { step as claimantPhone } from './claimant-phone';
import { step as claimantTextMessage } from './claimant-text-message';
import { step as currentArrears } from './current-arrears';
import { step as defendantAddress } from './defendant-address';
import { step as defendantCircumstances } from './defendant-circumstances';
import { step as defendantCya } from './defendant-cya';
import { step as defendantDetails } from './defendant-details';
import { step as defendantName } from './defendant-name';
import { step as deleteRentStatement } from './delete-rent-statement';
import { step as deleteSupportRequests } from './delete-support-requests';
import { step as depositProtected } from './deposit-protected';
import { step as depositReceived } from './deposit-received';
import { step as doYouNeedHelpPayingTheFee } from './do-you-need-help-paying-the-fee';
import { step as eicrAvailable } from './eicr-available';
import { step as eicrMethod } from './eicr-method';
import { step as eicrServed } from './eicr-served';
import { step as eligible } from './eligible';
import { step as epcAvailable } from './epc-available';
import { step as epcMethod } from './epc-method';
import { step as epcServed } from './epc-served';
import { step as equalityAndDiversity } from './equality-and-diversity';
import { step as excludedGrounds } from './excluded-grounds';
import { step as excludedGroundsClaim } from './excluded-grounds-claim';
import { step as excludedReason } from './excluded-reason';
import { step as gasSafetyAvailable } from './gas-safety-available';
import { step as gasSafetyMethod } from './gas-safety-method';
import { step as gasSafetyServed } from './gas-safety-served';
import { step as generalApplication } from './general-application';
import { step as groundReason } from './ground-reason';
import { step as haveYouAlreadyAppliedForHelpWithFees } from './have-you-already-applied-for-help-with-fees';
import { step as hmo } from './hmo';
import { step as hmoLicenceAvailable } from './hmo-licence-available';
import { step as individualOrOrganisation } from './individual-or-organisation';
import { step as languageUsed } from './language-used';
import { step as licensedAgent } from './licensed-agent';
import { step as mandatoryDocuments } from './mandatory-documents';
import { step as moneyJudgment } from './money-judgment';
import { step as multipleClaimants } from './multiple-claimants';
import { step as noticeAvailable } from './notice-available';
import { step as noticeCya } from './notice-cya';
import { step as noticeDetails } from './notice-details';
import { step as noticeMethod } from './notice-method';
import { step as noticeServed } from './notice-served';
import { step as noticeType } from './notice-type';
import { step as noticeWarning } from './notice-warning';
import { step as occupationContractAgreement } from './occupation-contract-agreement';
import { step as occupationContractStartDate } from './occupation-contract-start-date';
import { step as occupationContractType } from './occupation-contract-type';
import { step as organisationName } from './organisation-name';
import { step as otherGrounds } from './other-grounds';
import { step as otherGroundsClaim } from './other-grounds-claim';
import { step as otherInformation } from './other-information';
import { step as otherReasons } from './other-reasons';
import { step as otherTenancyGrounds } from './other-tenancy-grounds';
import { step as recoverySteps } from './recovery-steps';
import { step as regulatedGrounds } from './regulated-grounds';
import { step as removeClaimant } from './remove-claimant';
import { step as removeDefendant } from './remove-defendant';
import { step as rentAmount } from './rent-amount';
import { step as rentArrears } from './rent-arrears';
import { step as rentArrearsClaim } from './rent-arrears-claim';
import { step as rentArrearsGrounds } from './rent-arrears-grounds';
import { step as rentDueDay } from './rent-due-day';
import { step as rentDueWeekday } from './rent-due-weekday';
import { step as rentFrequency } from './rent-frequency';
import { step as rentInterval } from './rent-interval';
import { step as rentPaymentPattern } from './rent-payment-pattern';
import { step as rentSmartWales } from './rent-smart-wales';
import { step as rentStatement } from './rent-statement';
import { step as rentStatementDue } from './rent-statement-due';
import { step as rentStatementPayment } from './rent-statement-payment';
import { step as rentStatementRemovePayment } from './rent-statement-remove-payment';
import { step as rentSummary } from './rent-summary';
import { step as situationCya } from './situation-cya';
import { step as statementPeriod } from './statement-period';
import { step as taskList } from './task-list';
import { step as tenancyAgreement } from './tenancy-agreement';
import { step as tenancyCya } from './tenancy-cya';
import { step as tenancyDetails } from './tenancy-details';
import { step as tenancyStartDate } from './tenancy-start-date';
import { step as tenancyType } from './tenancy-type';
import { step as uploadEicr } from './upload-eicr';
import { step as uploadEpc } from './upload-epc';
import { step as uploadGasSafety } from './upload-gas-safety';
import { step as uploadHmoLicence } from './upload-hmo-licence';
import { step as uploadNotice } from './upload-notice';
import { step as uploadOccupationContract } from './upload-occupation-contract';
import { step as uploadOtherDocuments } from './upload-other-documents';
import { step as uploadRentStatement } from './upload-rent-statement';
import { step as uploadTenancyAgreement } from './upload-tenancy-agreement';
import { step as uploadWrittenTerms } from './upload-written-terms';
import { step as uploadedDocuments } from './uploaded-documents';
import { step as walesDocumentsCya } from './wales-documents-cya';
import { step as walesGrounds } from './wales-grounds';
import { step as walesNoticeType } from './wales-notice-type';
import { step as writtenTermsAvailable } from './written-terms-available';
import { step as writtenTermsMethod } from './written-terms-method';
import { step as writtenTermsServed } from './written-terms-served';
import { step as youNeedToApplyForHelpWithYourClaimFee } from './you-need-to-apply-for-help-with-your-claim-fee';
import { step as yourDetails } from './your-details';
import { step as yourSupport } from './your-support';
import { step as yourSupportError } from './your-support-error';
import { step as yourSupportNotChanged } from './your-support-not-changed';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const stepRegistry: Record<string, StepDefinition> = {
  eligible,
  'task-list': taskList,
  'do-you-need-help-paying-the-fee': doYouNeedHelpPayingTheFee,
  'have-you-already-applied-for-help-with-fees': haveYouAlreadyAppliedForHelpWithFees,
  'you-need-to-apply-for-help-with-your-claim-fee': youNeedToApplyForHelpWithYourClaimFee,
  'your-details': yourDetails,
  'individual-or-organisation': individualOrOrganisation,
  'claimant-name': claimantName,
  'organisation-name': organisationName,
  'claimant-address': claimantAddress,
  'claimant-email': claimantEmail,
  'claimant-phone': claimantPhone,
  'claimant-text-message': claimantTextMessage,
  'multiple-claimants': multipleClaimants,
  'additional-claimant-type': additionalClaimantType,
  'additional-claimant-name': additionalClaimantName,
  'additional-claimant-organisation-name': additionalClaimantOrganisationName,
  'additional-claimant-address': additionalClaimantAddress,
  'additional-claimant-email': additionalClaimantEmail,
  'additional-claimant-phone': additionalClaimantPhone,
  'additional-claimant-text-message': additionalClaimantTextMessage,
  'claimant-cya': claimantCya,
  'defendant-details': defendantDetails,
  'defendant-name': defendantName,
  'defendant-address': defendantAddress,
  'additional-defendants': additionalDefendants,
  'defendant-cya': defendantCya,
  'tenancy-details': tenancyDetails,
  'tenancy-type': tenancyType,
  'tenancy-start-date': tenancyStartDate,
  'tenancy-agreement': tenancyAgreement,
  'upload-tenancy-agreement': uploadTenancyAgreement,
  'occupation-contract-type': occupationContractType,
  'occupation-contract-start-date': occupationContractStartDate,
  'occupation-contract-agreement': occupationContractAgreement,
  'upload-occupation-contract': uploadOccupationContract,
  'written-terms-served': writtenTermsServed,
  'written-terms-method': writtenTermsMethod,
  'written-terms-available': writtenTermsAvailable,
  'upload-written-terms': uploadWrittenTerms,
  'rent-smart-wales': rentSmartWales,
  'licensed-agent': licensedAgent,
  'excluded-grounds-claim': excludedGroundsClaim,
  'excluded-grounds': excludedGrounds,
  'excluded-reason': excludedReason,
  'other-tenancy-grounds': otherTenancyGrounds,
  'regulated-grounds': regulatedGrounds,
  'rent-arrears-claim': rentArrearsClaim,
  'rent-arrears-grounds': rentArrearsGrounds,
  'other-grounds-claim': otherGroundsClaim,
  'other-grounds': otherGrounds,
  'wales-grounds': walesGrounds,
  'ground-reason': groundReason,
  'notice-details': noticeDetails,
  'notice-served': noticeServed,
  'notice-type': noticeType,
  'notice-warning': noticeWarning,
  'wales-notice-type': walesNoticeType,
  'notice-method': noticeMethod,
  'notice-available': noticeAvailable,
  'upload-notice': uploadNotice,
  'notice-cya': noticeCya,
  'tenancy-cya': tenancyCya,
  'rent-arrears': rentArrears,
  'rent-amount': rentAmount,
  'rent-frequency': rentFrequency,
  'rent-payment-pattern': rentPaymentPattern,
  'rent-due-day': rentDueDay,
  'rent-due-weekday': rentDueWeekday,
  'rent-interval': rentInterval,
  'rent-summary': rentSummary,
  'arrears-at-notice': arrearsAtNotice,
  'current-arrears': currentArrears,
  'arrears-proof': arrearsProof,
  'upload-rent-statement': uploadRentStatement,
  'statement-period': statementPeriod,
  'rent-statement': rentStatement,
  'rent-statement-payment': rentStatementPayment,
  'rent-statement-due': rentStatementDue,
  'rent-statement-remove-payment': rentStatementRemovePayment,
  'delete-rent-statement': deleteRentStatement,
  'money-judgment': moneyJudgment,
  'recovery-steps': recoverySteps,
  'arrears-cya': arrearsCya,
  circumstances,
  'defendant-circumstances': defendantCircumstances,
  'claimant-circumstances': claimantCircumstances,
  'situation-cya': situationCya,
  'deposit-received': depositReceived,
  'deposit-protected': depositProtected,
  hmo,
  'hmo-licence-available': hmoLicenceAvailable,
  'upload-hmo-licence': uploadHmoLicence,
  'mandatory-documents': mandatoryDocuments,
  'epc-available': epcAvailable,
  'upload-epc': uploadEpc,
  'epc-served': epcServed,
  'epc-method': epcMethod,
  'gas-safety-available': gasSafetyAvailable,
  'upload-gas-safety': uploadGasSafety,
  'gas-safety-served': gasSafetyServed,
  'gas-safety-method': gasSafetyMethod,
  'eicr-available': eicrAvailable,
  'upload-eicr': uploadEicr,
  'eicr-served': eicrServed,
  'eicr-method': eicrMethod,
  'wales-documents-cya': walesDocumentsCya,
  'upload-other-documents': uploadOtherDocuments,
  'uploaded-documents': uploadedDocuments,
  'other-information': otherInformation,
  'other-reasons': otherReasons,
  'general-application': generalApplication,
  'your-support': yourSupport,
  'your-support-error': yourSupportError,
  'delete-support-requests': deleteSupportRequests,
  'your-support-not-changed': yourSupportNotChanged,
  'equality-and-diversity': equalityAndDiversity,
  'language-used': languageUsed,
  'check-your-answers': checkYourAnswers,
  'remove-defendant': removeDefendant,
  'remove-claimant': removeClaimant,
  'cannot-continue': cannotContinue,
};
