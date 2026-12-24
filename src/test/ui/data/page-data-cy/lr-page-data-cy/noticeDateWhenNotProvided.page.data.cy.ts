export const noticeDateWhenNotProvided = {
  mainHeader: `Dyddiad yr hysbysiad`,
  backLink: `Yn ôl`,
  didNotProvideNoticeLabel: () =>
    `Ni wnaeth ${process.env.CLAIMANT_NAME} roi’r dyddiad y gwnaethant gyflwyno’r hysbysiad i’r diffynnydd.`,
  getWhenDidYouReceiveNoticeQuestion: () =>
    `Pryd wnaeth y diffynnydd gael yr hysbysiad gan ${process.env.CLAIMANT_NAME} (dewisol)?`,
  exampleHintText: `Er enghraifft, 27 9 2022`,
  dayTextLabel: `Diwrnod`,
  monthTextLabel: `Mis`,
  yearTextLabel: `Blwyddyn`,
  saveAndContinueButton: `Cadw a pharhau`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  thereIsAProblemErrorMessageHeader: `There is a problem`,
  theDateYouReceiveNoticeErrorMessage: `The date the defendant received notice must either be today’s date or in the past`,
  feedbackLink: ``,
  pageSlug: `confirmation-of-notice-date-when-not-provided`,
};
