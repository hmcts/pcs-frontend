import { getCurrentFormattedDate } from '../../../utils/common/date.utils';

export const repaymentsMade = {
  getMainHeader: () => {
    return `A yw’r diffynnydd wedi talu unrhyw arian i ${process.env.CLAIMANT_NAME} ers ${getCurrentFormattedDate()}?`;
  },
  yesRadioOption: `Do`,
  noRadioOption: `Naddo`,
  giveDetailsHiddenTextLabel: `Rhowch fanylion faint wnaeth y diffynnydd ei dalu a phryd`,
  detailsTextInput: `Paid £1000 last year`,
  saveAndContinueButton: `Cadw a pharhau`,
  detailsCharLimitInputText: `abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz1234567`,
  tooManyCharacterHiddenHintText: `Mae gennych 1 nod yn ormod`,
  youHave500CharactersHiddenHintText: `Mae gennych 500 nod ar ôl`,
  thereIsAProblemErrorMessageHeader: `There is a problem`,
  getSelectIfYouPaidAnyMoneyErrorMessage: (claimantName: string): string =>
    `Select if the defendant paid any money to ${claimantName} since 20th May 2025?`,
  giveDetailsAboutHowMuchYouPaidErrorMessage: `Give details about how much the defendant paid and when`,
  mustBeUnderCharacterLimitErrorMessage: `Payment details must be 500 characters or less`,
  emojiTextInput: `👉 😄`,
  emojiErrorMessage: `Give details about how much the defendant paid and when must only include letters a to z, and special characters such as hyphens, spaces and apostrophes`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  backLink: `Yn ôl`,
  feedbackLink: ``,
  pageSlug: `repayments-made`,
};
