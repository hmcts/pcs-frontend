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
import { step as claimantAddress } from './claimant-address';
import { step as claimantCya } from './claimant-cya';
import { step as claimantEmail } from './claimant-email';
import { step as claimantName } from './claimant-name';
import { step as claimantPhone } from './claimant-phone';
import { step as claimantTextMessage } from './claimant-text-message';
import { step as currentArrears } from './current-arrears';
import { step as defendantAddress } from './defendant-address';
import { step as defendantCya } from './defendant-cya';
import { step as defendantDetails } from './defendant-details';
import { step as defendantName } from './defendant-name';
import { step as eligible } from './eligible';
import { step as excludedGrounds } from './excluded-grounds';
import { step as excludedGroundsClaim } from './excluded-grounds-claim';
import { step as excludedReason } from './excluded-reason';
import { step as groundReason } from './ground-reason';
import { step as individualOrOrganisation } from './individual-or-organisation';
import { step as moneyJudgment } from './money-judgment';
import { step as multipleClaimants } from './multiple-claimants';
import { step as noticeAvailable } from './notice-available';
import { step as noticeCya } from './notice-cya';
import { step as noticeDetails } from './notice-details';
import { step as noticeMethod } from './notice-method';
import { step as noticeServed } from './notice-served';
import { step as noticeType } from './notice-type';
import { step as organisationName } from './organisation-name';
import { step as otherGrounds } from './other-grounds';
import { step as otherGroundsClaim } from './other-grounds-claim';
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
import { step as rentStatement } from './rent-statement';
import { step as rentStatementDue } from './rent-statement-due';
import { step as rentStatementPayment } from './rent-statement-payment';
import { step as rentStatementRemovePayment } from './rent-statement-remove-payment';
import { step as rentSummary } from './rent-summary';
import { step as statementPeriod } from './statement-period';
import { step as taskList } from './task-list';
import { step as tenancyAgreement } from './tenancy-agreement';
import { step as tenancyCya } from './tenancy-cya';
import { step as tenancyDetails } from './tenancy-details';
import { step as tenancyStartDate } from './tenancy-start-date';
import { step as tenancyType } from './tenancy-type';
import { step as uploadNotice } from './upload-notice';
import { step as uploadRentStatement } from './upload-rent-statement';
import { step as uploadTenancyAgreement } from './upload-tenancy-agreement';
import { step as walesNoticeType } from './wales-notice-type';
import { step as yourDetails } from './your-details';

import type { StepDefinition } from '@modules/steps/stepFormData.interface';

export const stepRegistry: Record<string, StepDefinition> = {
  eligible,
  'task-list': taskList,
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
  'excluded-grounds-claim': excludedGroundsClaim,
  'excluded-grounds': excludedGrounds,
  'excluded-reason': excludedReason,
  'other-tenancy-grounds': otherTenancyGrounds,
  'regulated-grounds': regulatedGrounds,
  'rent-arrears-claim': rentArrearsClaim,
  'rent-arrears-grounds': rentArrearsGrounds,
  'other-grounds-claim': otherGroundsClaim,
  'other-grounds': otherGrounds,
  'ground-reason': groundReason,
  'notice-details': noticeDetails,
  'notice-served': noticeServed,
  'notice-type': noticeType,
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
  'money-judgment': moneyJudgment,
  'recovery-steps': recoverySteps,
  'arrears-cya': arrearsCya,
  'remove-defendant': removeDefendant,
  'remove-claimant': removeClaimant,
};
