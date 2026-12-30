export const defendantNameConfirmation = {
  mainHeader(clientFirstName: string, clientLastName: string): string {
    return `Ai ${clientFirstName} ${clientLastName} yw enw eich cleient?`;
  },
  get thisIsTheNameHintText(): string {
    return `Dyma’r enw a ddarparwyd gan ${process.env.CLAIMANT_NAME}`;
  },
  yesRadioOption: `Ie`,
  noRadioOption: `Na`,
  saveAndContinueButton: `Cadw a pharhau`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  backLink: `Yn ôl`,
  thereIsAProblemErrorMessageHeader: `Mae yna broblem`,
  youMustSayErrorMessage(clientFirstName: string, clientLastName: string): string {
    return `Mae’n rhaid i chi ddweud os mai enw eich cleient yw ${clientFirstName} ${clientLastName}`;
  },
  enterDefendantFirstNameErrorMessage: `Enw cyntaf eich cleient`,
  enterDefendantLastNameErrorMessage: `Cyfenw eich cleient`,
  defendantFirstNameHiddenTextLabel: `Enw cyntaf y diffynnydd`,
  defendantLastNameHiddenTextLabel: `Cyfenw’r diffynnydd`,
  feedbackLink: `adborth (yn agor mewn tab newydd)`,
  pageSlug: `defendant-name-confirmation`,
  signOutLink: `Allgofnodi`,
};
