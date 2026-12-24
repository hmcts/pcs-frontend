export const counterClaim = {
  mainHeader: `Gwrth-hawliad`,
  thereWillBeParagraph: `Bydd dolen i wneud gwrth-hawliad unwaith y byddwch wedi cyflwyno’r ymateb.`,
  getDoYouWantToMakeACounterclaimQuestion: (): string => {
    return `A yw’r diffynnydd yn cynllunio i wneud gwrth-hawliad yn erbyn ${process.env.CLAIMANT_NAME}?`;
  },
  yesRadioOption: `Ydy`,
  noRadioOption: `Nac ydy`,
  backLink: `Yn ôl`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  saveAndContinueButton: `Cadw a pharhau`,
  feedbackLink: ``,
  pageSlug: `counter-claim`,
  selectIfDefendantPlanningToMakeClaimErrorMessage: `Select if the defendant is planning to make a counterclaim`,
  thereIsAProblemErrorMessageHeader: `There is a problem`,
};
