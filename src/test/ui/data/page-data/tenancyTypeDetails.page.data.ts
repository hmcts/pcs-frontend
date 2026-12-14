export const tenancyTypeDetails = {
  mainHeader: `Tenancy, occupation contract or licence agreement`,
  whenTheyMadeClaimParagraph: `When they made their claim, ${process.env.CLAIMANT_NAME} had to give details about the type of tenancy, occupation contract or licence agreement you signed to rent your property, and the date it began, if known.`,
  detailsGivenByClaimantParagraph: `Details given by ${process.env.CLAIMANT_NAME}:`,
  isTenancyTypeCorrectQuestion: `Is the tenancy, occupation contract or licence agreement type correct?`,
  giveCorrectTenancyTypeHiddenTextLabel: `Give the correct tenancy, occupation contract or licence type`,
  giveCorrectTenancyTypeTextInput: `Short term tenancy`,
  imNotSureRadioOption: `I’m not sure`,
  noRadioOption: `No`,
  orHintText: `or`,
  yesRadioOption: `Yes`,
  saveForLaterButton: `Save for later`,
  saveAndContinueButton: `Save and continue`,
  backLink: `Back`,
  thereIsAProblemErrorMessageHeader: `There is a problem`,
  emojiTextInput: `👉 😄`,
  emojiGiveTheCorrectTenancyTypeErrorMessage: `Give the correct tenancy, occupation contract or licence type must only include letters a to z, and special characters such as hyphens, spaces and apostrophes`,
  selectIfTenancyDetailsErrorMessage: `Select if these tenancy, licence or occupation contract details are correct`,
  enterCorrectTenancyDetailsErrorMessage: `Enter the correct tenancy, licence or occupation contract details`,
  characterLimitErrorMessage: `Tenancy, occupation contract or licence type must be 60 characters or less`,
  tenancyDocumentDynamicLink: `View a copy of the tenancy, occupation contract or licence agreement (opens in new tab)`,
  secureOccupationContractHiddenText: `The property is let under a secure occupation contract`,
  standardOccupationContractHiddenText: `The property is let under a standard occupation contract`,
  otherTenancyTypeWalesHiddenText: `The claimant provided the following information about your tenancy, occupation contract or licence agreement type: `,
  otherTenancyTypeHiddenText: `The claimant provided the following information about your tenancy, occupation contract or licence agreement type: `,

  tenancyTypeIdentifiers: {
    secureContract: `secure contract`,
    standardContract: `standard contract`,
    other: `other`,
  },

  tenancyAgreementTypes: [
    `assured tenancy`,
    `introductory tenancy`,
    `secure tenancy`,
    `flexible tenancy`,
    `demoted tenancy`,
  ],

  tenancyAgreementText: (tenancyType: string) => {
    const article = /^[aeiou]/i.test(tenancyType) ? `an` : `a`;

    return `The property is let under ${article} ${tenancyType} agreement`;
  },

  tenancyAgreementTextInput: `Short term tenancy`,

  tenancyAgreementTextLabel: (article: string, tenancyType: string) =>
    `The property is let under ${article} ${tenancyType} agreement`,
};
