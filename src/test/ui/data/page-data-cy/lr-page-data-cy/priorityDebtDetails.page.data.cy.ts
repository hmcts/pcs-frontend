import { RELEASE_1_4_ENABLED, whenLdFlagPageData } from '../../../utils/actions/custom-actions/launchDarkly.action';

const priorityDebtDetailsDefault = {
  mainHeader: `Manylion dyledion blaenoriaeth`,
  whatIsTheTotalAmountQuestion: `Beth yw’r cyfanswm sy’n ddyledus gan y diffynnydd ar gyfer eu holl ddyledion blaenoriaeth?`,
  howMuchDoesDefendantPayQuestion: `Faint mae’r diffynnydd yn ei dalu tuag at eu dyledion blaenoriaeth bob wythnos neu fis?`,
  enterTotalAmountHintText: `Rhowch y cyfanswm mewn punnoedd a cheiniogau, er enghraifft £148.00 neu £148.50`,
  weekRadioOption: `cyPaid every week`,
  monthRadioOption: `cyPaid every month`,
  saveAndContinueButton: `Cadw a pharhau`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  backLink: `Yn ôl`,
  incorrectFormatTextInput: `10*9a484.00`,
  negativeTextInput: `-100.00`,
  billionTextInput: `1000000001.00`,
  totalAmountTextInput: `1000.00`,
  amountYouPayTextInput: `1000.00`,
  thereIsAProblemErrorMessageHeader: `There is a problem`,
  enterTheTotalAmountErrorMessage: `Enter the total amount the defendant owes for all their priority debts`,
  enterTheAmountDefendantPaysErrorMessage: `Enter the amount the defendant pays towards their priority debts each week or month`,
  enterTotalAmountInTheCorrectFormatErrorMessage: `Enter an amount in the correct format, for example 148 or 148.50`,
  enterAmountYouPayInTheCorrectFormatErrorMessage: `Enter an amount in the correct format, for example 148 or 148.50`,
  selectHowFrequentlyErrorMessage: `Select how frequently you pay the amount you entered above`,
  totalAmountMustBeLessThanBillionErrorMessage: `The total amount the defendant owes for all their priority debts must be less than £1 billion`,
  amountDefendantPaysMustBeLessThanBillionErrorMessage: `TThe amount the defendant pays towards their priority debts each week or month must be less than £1 billion`,
  totalAmountNegativeValueErrorMessage: `The total amount the defendant owes for all their priority debts must be £0.00 or above`,
  amountYouPayNegativeValueErrorMessage: `The amount the defendant pays towards their priority debts each week or month must be £0.00 or above`,
  feedbackLink: ``,
  pageSlug: `priority-debt-details`,
};

const priorityDebtDetailsLegacy = {
  ...priorityDebtDetailsDefault,
  paidEveryParagraph: ``,
  weekRadioOption: ``,
  monthRadioOption: ``,
};

export const priorityDebtDetails = whenLdFlagPageData(RELEASE_1_4_ENABLED, {
  on: priorityDebtDetailsDefault,
  off: priorityDebtDetailsLegacy,
});
