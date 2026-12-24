import { RELEASE_1_4_ENABLED, whenLdFlagPageData } from '../../../utils/actions/custom-actions/launchDarkly.action';

const whatOtherRegularExpensesDoYouHaveDefault = {
  mainHeader: `Treuliau`,
  whatOtherRegularExpensesQuestion: `Pa dreuliau misol rheolaidd sydd gan y diffynnydd? (Dewisol)`,
  selectAllThatApplyHintText: `Dewiswch bopeth sy’n berthnasol. Rhaid i’r wybodaeth a ddarperir gan y diffynnydd fod yn wir ac yn gywir.`,

  // Household Bills
  householdBillsParagraph: `Biliau’r cartref (e.e. treth y cyngor, nwy, trydan, dŵr, rhyngrwyd)`,
  householdBillsAmountPaidHiddenLabel: `Swm a dalwyd`,
  householdBillsTotalAmountInput: `450.00`,
  householdBillsWeekHiddenRadioOption: `cyPaid every week`,
  householdBillsMonthHiddenRadioOption: `cyPaid every month`,
  amountReceivedHiddenTextLabel: 'Swm a dalwyd',

  // Loan Payments
  loanPaymentsParagraph: `Taliadau benthyciadau`,
  loanPaymentsAmountPaidHiddenLabel: `Swm a dalwyd`,
  loanPaymentsTotalAmountInput: `200.00`,
  loanPaymentsWeekHiddenRadioOption: `cyPaid every week`,
  loanPaymentsMonthHiddenRadioOption: `cyPaid every month`,

  // Child or Spousal Maintenance
  childSpousalMaintenanceParagraph: `Cynhaliaeth plant neu ŵr/wraig`,
  childSpousalMaintenanceAmountHiddenPaidLabel: `Swm a dalwyd`,
  childSpousalMaintenanceTotalAmountInput: `150.00`,
  childSpousalMaintenanceWeekHiddenRadioOption: `cyPaid every week`,
  childSpousalMaintenanceMonthHiddenRadioOption: `cyPaid every month`,

  // Mobile Phone
  mobilePhoneParagraph: `Ffôn symudol`,
  mobilePhoneAmountPaidHiddenLabel: `Swm a dalwyd`,
  mobilePhoneTotalAmountInput: `50.00`,
  mobilePhoneWeekHiddenRadioOption: `cyPaid every week`,
  mobilePhoneMonthHiddenRadioOption: `cyPaid every month`,

  // Grocery Shopping
  groceryShoppingParagraph: `Siopa bwyd`,
  groceryShoppingAmountPaidHiddenLabel: `Swm a dalwyd`,
  groceryShoppingTotalAmountInput: `300.00`,
  groceryShoppingWeekHiddenRadioOption: `cyPaid every week`,
  groceryShoppingMonthHiddenRadioOption: `cyPaid every month`,

  // Fuel, Parking and Transport
  fuelParkingTransportParagraph: `Tanwydd, parcio a chludiant`,
  fuelParkingTransportAmountPaidHiddenLabel: `Swm a dalwyd`,
  fuelParkingTransportTotalAmountInput: `250.00`,
  fuelParkingTransportWeekHiddenRadioOption: `cyPaid every week`,
  fuelParkingTransportMonthHiddenRadioOption: `cyPaid every month`,

  // School Costs
  schoolCostsParagraph: `Costau ysgol (er enghraifft, gwisg a chinio ysgol)`,
  schoolCostsAmountPaidHiddenLabel: `Swm a dalwyd`,
  schoolCostsTotalAmountInput: `180.00`,
  schoolCostsWeekHiddenRadioOption: `cyPaid every week`,
  schoolCostsMonthHiddenRadioOption: `cyPaid every month`,

  // Clothing
  clothingParagraph: `Dillad`,
  clothingAmountPaidHiddenLabel: `Swm a dalwyd`,
  clothingTotalAmountInput: `100.00`,
  clothingWeekHiddenRadioOption: `cyPaid every week`,
  clothingMonthHiddenRadioOption: `cyPaid every month`,

  // Other
  otherExpensesParagraph: `Arall`,
  otherExpensesAmountPaidHiddenLabel: `Swm a dalwyd`,
  otherExpensesTotalAmountInput: `75.00`,
  otherExpensesWeekHiddenRadioOption: `cyPaid every week`,
  otherExpensesMonthHiddenRadioOption: `cyPaid every month`,

  errorValidationHeader: `Mae yna broblem`,
  // Mandatory Field Errors - Amount Missing
  householdBillsAmountErrorMessage: `Enter the amount the defendant pays for household bills`,
  loanPaymentsAmountErrorMessage: `Enter the amount the defendant pays for loan payments`,
  childSpousalMaintenanceAmountErrorMessage: `Enter the amount the defendant pays for child or spousal maintenance`,
  mobilePhoneAmountErrorMessage: `Enter the amount the defendant pays for a mobile phone`,
  groceryShoppingAmountErrorMessage: `Enter the amount the defendant pays for grocery shopping`,
  fuelParkingTransportAmountErrorMessage: `Enter the amount the defendant pays for fuel, parking and transport`,
  schoolCostsAmountErrorMessage: `Enter the amount the defendant pays for school costs`,
  clothingAmountErrorMessage: `Enter the amount the defendant pays for clothing`,
  otherExpensesAmountErrorMessage: `Enter the amount the defendant pays for other regular expenses`,

  // Mandatory Field Errors - Frequency Missing
  householdBillsFrequencyErrorMessage: `Select how frequently the defendant pays household bills`,
  loanPaymentsFrequencyErrorMessage: `Select how frequently the defendant pays for loan payments`,
  childSpousalMaintenanceFrequencyErrorMessage: `Select how frequently the defendant pays for child or spousal maintenance`,
  mobilePhoneFrequencyErrorMessage: `Select how frequently the defendant pays for a mobile phone`,
  groceryShoppingFrequencyErrorMessage: `Select how frequently the defendant pays for grocery shopping`,
  fuelParkingTransportFrequencyErrorMessage: `Select how frequently the defendant pays for fuel, parking and transport`,
  schoolCostsFrequencyErrorMessage: `Select how frequently the defendant pays school costs`,
  clothingFrequencyErrorMessage: `Select how frequently the defendant pays for clothing`,
  otherExpensesFrequencyErrorMessage: `Select how frequently the defendant pays for other expenses`,

  invalidFormatErrorMessage: `Enter an amount in the correct format, for example 148 or 148.50`,

  // Minimum Limit Errors
  householdBillsMinErrorMessage: `The amount the defendant pays for household bills each week or month must be £0.00 or above`,
  loanPaymentsMinErrorMessage: `The amount the defendant pays for loan payments each week or month must be £0.00 or above`,
  childSpousalMaintenanceMinErrorMessage: `The amount the defendant pays for child or spousal maintenance each week or month must be £0.00 or above`,
  mobilePhoneMinErrorMessage: `The amount the defendant pays for a mobile phone each week or month must be £0.00 or above`,
  groceryShoppingMinErrorMessage: `The amount the defendant pays for grocery shopping each week or month must be £0.00 or above`,
  fuelParkingTransportMinErrorMessage: `The amount the defendant pays for fuel, parking and transport each week or month must be £0.00 or above`,
  schoolCostsMinErrorMessage: `The amount the defendant pays for school costs each week or month must be £0.00 or above`,
  clothingMinErrorMessage: `The amount the defendant pays for clothing each week or month must be £0.00 or above`,
  otherExpensesMinErrorMessage: `The amount the defendant pays for other expenses each week or month must be £0.00 or above`,

  // Maximum Limit Errors
  householdBillsMaxErrorMessage: `The amount the defendant pays for household bills each week or month must be less than £1 billion`,
  loanPaymentsMaxErrorMessage: `The amount the defendant pays for loan payments each week or month must be less than £1 billion`,
  childSpousalMaintenanceMaxErrorMessage: `The amount the defendant pays for child or spousal maintenance each week or month must be less than £1 billion`,
  mobilePhoneMaxErrorMessage: `The amount the defendant pays for a mobile phone each week or month must be less than £1 billion`,
  groceryShoppingMaxErrorMessage: `The amount the defendant pays for grocery shopping each week or month must be less than £1 billion`,
  fuelParkingTransportMaxErrorMessage: `The amount the defendant pays for fuel, parking and transport each week or month must be less than £1 billion`,
  schoolCostsMaxErrorMessage: `The amount the defendant pays for school costs each week or month must be less than £1 billion`,
  clothingMaxErrorMessage: `The amount the defendant pays for clothing each week or month must be less than £1 billion`,
  otherExpensesMaxErrorMessage: `The amount the defendant pays for other expenses each week or month must be less than £1 billion`,

  incorrectFormatTextInput: `1000`,
  negativeTextInput: `-100.00`,
  billionTextInput: `1000000001.00`,
  testInputZero: `0.00`,
  saveAndContinueButton: `Cadw a pharhau`,
  saveForLaterButton: `Cadw at hwyrach ymlaen`,
  feedbackLink: ``,
  pageSlug: `what-other-regular-expenses-do-you-have`,
};

const whatOtherRegularExpensesDoYouHaveLegacy = {
  ...whatOtherRegularExpensesDoYouHaveDefault,
  householdBillsWeekHiddenRadioOption: ``,
  householdBillsMonthHiddenRadioOption: ``,
  loanPaymentsWeekHiddenRadioOption: ``,
  loanPaymentsMonthHiddenRadioOption: ``,
  childSpousalMaintenanceWeekHiddenRadioOption: ``,
  childSpousalMaintenanceMonthHiddenRadioOption: ``,
  mobilePhoneWeekHiddenRadioOption: ``,
  mobilePhoneMonthHiddenRadioOption: ``,
  groceryShoppingWeekHiddenRadioOption: ``,
  groceryShoppingMonthHiddenRadioOption: ``,
  fuelParkingTransportWeekHiddenRadioOption: ``,
  fuelParkingTransportMonthHiddenRadioOption: ``,
  schoolCostsWeekHiddenRadioOption: ``,
  schoolCostsMonthHiddenRadioOption: ``,
  clothingWeekHiddenRadioOption: ``,
  clothingMonthHiddenRadioOption: ``,
  otherExpensesWeekHiddenRadioOption: ``,
  otherExpensesMonthHiddenRadioOption: ``,
};

export const whatOtherRegularExpensesDoYouHave = whenLdFlagPageData(RELEASE_1_4_ENABLED, {
  on: whatOtherRegularExpensesDoYouHaveDefault,
  off: whatOtherRegularExpensesDoYouHaveLegacy,
});
