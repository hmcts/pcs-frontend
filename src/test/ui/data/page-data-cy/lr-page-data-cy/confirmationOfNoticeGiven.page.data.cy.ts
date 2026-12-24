export const confirmationOfNoticeGiven = {
  mainHeader: `Manylion yr hysbysiad`,
  backLink: `Yn ôl`,
  getDidClaimantGiveYouQuestion(claimantName: string): string {
    return `A wnaeth ${claimantName} hysbysu’r diffynnydd am eu bwriad i ddechrau achos meddiannu?`;
  },
  defendantNotSureRadioOption: `Diffynnydd ddim yn siŵr`,
  noRadioOption: `Naddo`,
  orHintText: `neu`,
  saveAndContinueButton: `Cadw a pharhau`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  yesRadioOption: `Do`,
  thereIsAProblemErrorMessageHeader: `There is a problem`,
  selectIfNoticeOfIntentionGivenErrorMessage(claimantName: string): string {
    return `Select if ${claimantName} gave the defendant notice of their intention to begin possession proceedings`;
  },
  feedbackLink: ``,
  pageSlug: `confirmation-of-notice-given`,
};
