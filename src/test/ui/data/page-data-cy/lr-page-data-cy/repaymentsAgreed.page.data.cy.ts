import { formatDateFromParts, getRelativeDate } from '../../../utils/common/date.utils';

const claimIssueDate = (): string => {
  const today = getRelativeDate();
  return formatDateFromParts(today.day, today.month, today.year) ?? '20 May 2025';
};

export const repaymentsAgreed = {
  mainHeader: 'Cytundeb ad-dalu',
  hasDefendantComeToAgreementQuestion: (claimantsName: string) =>
    `A yw’r diffynnydd wedi dod i unrhyw gytundeb gyda ${claimantsName} i ad-dalu’r ôl-ddyledion ers ${claimIssueDate()}?`,
  yesRadioOption: `Do`,
  noRadioOption: `Naddo`,
  detailsTextInput: `Agreed £1000 last year`,
  defendantNotSureRadioOption: `Diffynnydd ddim yn siŵr`,
  saveAndContinueButton: `Cadw a pharhau`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  youCanEnterUpToHiddenHintText: `Gallwch nodi hyd at 500 o nodau`,
  tooManyCharacterHiddenHintText: `Mae gennych 1 nod yn ormod`,
  backLink: `Yn ôl`,
  giveDetailsHiddenTextLabel: `Rhowch fanylion faint maent wedi cytuno i’w dalu a phryd`,
  thereIsAProblemErrorMessageHeader: `There is a problem`,
  getSelectAgreementErrorMessage: (claimantsName: string) =>
    `Select if the defendant has come to any agreement with ${claimantsName} to repay the arrears since ${claimIssueDate()}`,
  mustBe500CharactersOrFewerErrorMessage: `Repayment agreement details must be 500 characters or less`,
  emojiTextInput: `👉 😄`,
  emojiErrorMessage: `Give details about how much the defendant agreed to pay, how often they will pay and when the agreement was made must only include letters a to z, and special characters such as hyphens, spaces and apostrophes`,
  pageSlug: `repayments-agreed`,
};
