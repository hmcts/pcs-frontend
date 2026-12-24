import { convertDateFormat } from '../../../utils/common/date.utils';
import { submitCaseApiData } from '../../api-data';

export const noticeDateWhenProvided = {
  mainHeader: `Dyddiad yr hysbysiad`,
  backLink: `Yn ôl`,
  noticeGivenDateLabel: `Gwnaethant gyflwyno hysbysiad i’r diffynnydd yn ceisio meddiant ar ${convertDateFormat(submitCaseApiData.submitCaseRentNonRentCorrespondenceAddressUnknown.notice_PostedDate)}`,
  whenMakingClaimHintText: () =>
    `Wrth wneud yr hawliad, roedd yn rhaid i ${process.env.CLAIMANT_NAME} roi’r dyddiad pan wnaethant roi’r hysbysiad i’r diffynnydd (y dyddiad cyflwyno).`,
  noticeDetailsGivenLabel: () => `Manylion yr hysbysiad a roddwyd gan ${process.env.CLAIMANT_NAME}:`,
  getWhenDidYouReceiveNoticeQuestion: `Pryd wnaeth y diffynnydd gael yr hysbysiad gan ${process.env.CLAIMANT_NAME} (dewisol)?`,
  exampleHintText: `Er enghraifft, 27 9 2022`,
  dayTextLabel: `Diwrnod`,
  monthTextLabel: `Mis`,
  yearTextLabel: `Blwyddyn`,
  saveAndContinueButton: `Cadw a pharhau`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  thereIsAProblemErrorMessageHeader: `There is a problem`,
  theDateDefendantReceivedNoticeErrorMessage: `The date the defendant received notice must either be today’s date or in the past`,
  feedbackLink: ``,
  pageSlug: `confirmation-of-notice-date-when-provided`,
  noticeDocumentDynamicLink: 'Gweld copi o’r hysbysiad (yn agor mewn tab newydd)',
};
