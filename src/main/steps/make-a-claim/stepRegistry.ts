import { step as additionalClaimantAddress } from './additional-claimant-address';
import { step as additionalClaimantEmail } from './additional-claimant-email';
import { step as additionalClaimantName } from './additional-claimant-name';
import { step as additionalClaimantOrganisationName } from './additional-claimant-organisation-name';
import { step as additionalClaimantPhone } from './additional-claimant-phone';
import { step as additionalClaimantTextMessage } from './additional-claimant-text-message';
import { step as additionalClaimantType } from './additional-claimant-type';
import { step as additionalDefendants } from './additional-defendants';
import { step as circumstances } from './circumstances';
import { step as claimantAddress } from './claimant-address';
import { step as claimantCircumstances } from './claimant-circumstances';
import { step as claimantCya } from './claimant-cya';
import { step as claimantEmail } from './claimant-email';
import { step as claimantName } from './claimant-name';
import { step as claimantPhone } from './claimant-phone';
import { step as claimantTextMessage } from './claimant-text-message';
import { step as defendantAddress } from './defendant-address';
import { step as defendantCircumstances } from './defendant-circumstances';
import { step as defendantCya } from './defendant-cya';
import { step as defendantDetails } from './defendant-details';
import { step as defendantName } from './defendant-name';
import { step as eligible } from './eligible';
import { step as excludedGrounds } from './excluded-grounds';
import { step as excludedGroundsClaim } from './excluded-grounds-claim';
import { step as excludedReason } from './excluded-reason';
import { step as groundReason } from './ground-reason';
import { step as individualOrOrganisation } from './individual-or-organisation';
import { step as multipleClaimants } from './multiple-claimants';
import { step as organisationName } from './organisation-name';
import { step as otherGrounds } from './other-grounds';
import { step as otherGroundsClaim } from './other-grounds-claim';
import { step as otherTenancyGrounds } from './other-tenancy-grounds';
import { step as regulatedGrounds } from './regulated-grounds';
import { step as removeClaimant } from './remove-claimant';
import { step as removeDefendant } from './remove-defendant';
import { step as rentArrearsClaim } from './rent-arrears-claim';
import { step as rentArrearsGrounds } from './rent-arrears-grounds';
import { step as situationCya } from './situation-cya';
import { step as taskList } from './task-list';
import { step as tenancyAgreement } from './tenancy-agreement';
import { step as tenancyCya } from './tenancy-cya';
import { step as tenancyDetails } from './tenancy-details';
import { step as tenancyStartDate } from './tenancy-start-date';
import { step as tenancyType } from './tenancy-type';
import { step as uploadTenancyAgreement } from './upload-tenancy-agreement';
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
  circumstances,
  'defendant-circumstances': defendantCircumstances,
  'claimant-circumstances': claimantCircumstances,
  'situation-cya': situationCya,
  'other-grounds-claim': otherGroundsClaim,
  'other-grounds': otherGrounds,
  'ground-reason': groundReason,
  'tenancy-cya': tenancyCya,
  'remove-defendant': removeDefendant,
  'remove-claimant': removeClaimant,
};
