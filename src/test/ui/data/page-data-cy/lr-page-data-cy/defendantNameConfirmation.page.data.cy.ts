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
  thereIsAProblemErrorMessageHeader: `There is a problem`,
  youMustSayErrorMessage(clientFirstName: string, clientLastName: string): string {
    return `You must say if the defendant’s name is ${clientFirstName} ${clientLastName}`;
  },
  enterDefendantFirstNameErrorMessage: `Enter the defendant’s first name`,
  enterDefendantLastNameErrorMessage: `Enter the defendant’s last name`,
  defendantFirstNameHiddenTextLabel: `Enw cyntaf y diffynnydd`,
  defendantLastNameHiddenTextLabel: `Cyfenw’r diffynnydd`,
  firstNameInputText: `John`,
  lastNameInputText: `Doe`,
  emojiTextInput: `👉 😄`,
  emojiFirstNameErrorMessage: `Defendant’s first name must only include letters a to z, and special characters such as hyphens, spaces and apostrophes`,
  emojiLastNameErrorMessage: `Defendant’s last name must only include letters a to z, and special characters such as hyphens, spaces and apostrophes`,
  feedbackLink: ``,
  pageSlug: `defendant-name-confirmation`,
  signOutLink: `Allgofnodi`,
};
