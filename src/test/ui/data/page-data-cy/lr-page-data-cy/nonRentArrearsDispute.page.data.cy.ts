import { generateRandomString } from '../../../utils/common/string.utils';

export const nonRentArrearsDispute = {
  mainHeader: `Hawliad ${process.env.CLAIMANT_NAME}`,
  doYouWantToDisputeQuestion: `A ydy’r diffynnydd yn gwrthwynebu unrhyw rannau eraill o’r hawliad?`,
  explainPartOfClaimHiddenTextLabel: `Eglurwch pa rannau o’r hawliad nad yw’r diffynnydd yn cytuno â nhw`,
  explainClaimTextInput: `Example - Do not agree with claim 1`,
  yesRadioOption: `Ydy`,
  noRadioOption: `Nac ydy`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  saveAndContinueButton: `Cadw a pharhau`,
  backLink: `Yn ôl`,
  emojiTextInput: `👉 😄`,
  emojiExplainPartsOfClaimErrorMessage: `Explain which parts of the claim the defendant disputes must only include letters a to z, and special characters such as hyphens, spaces and apostrophes`,
  detailsCharLimitInputText: generateRandomString(6501),
  tooManyCharacterHiddenHintText: `Mae gennych 1 nod yn ormod`,
  youHave6500CharactersHiddenHintText: `Mae gennych 6500 nod ar ôl`,
  thereIsAProblemErrorMessageHeader: `There is a problem`,
  selectIfYouWantToDisputeErrorMessage: `Select if the defendant wants to dispute any other parts of the claim`,
  partsOfClaimDoNotAgreeErrorMessage: `Enter the parts of the claim the defendant does not agree with`,
  charLimitErrorMessage: `Explanation must be 6500 characters or less`,
  pageSlug: `non-rent-arrears-dispute`,
};
