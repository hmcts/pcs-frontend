export const tenancyDateUnknown = {
  mainHeader: 'Dyddiad dechrau tenantiaeth, contract meddiannaeth neu drwydded',
  whenDidYourTenancyQuestion: 'Beth yw dyddiad dechrau’r denantiaeth, contract meddiannaeth neu drwydded? (Dewisol)',
  getDidNotProvideParagraph: (claimantName: string): string => {
    return `Ni wnaeth ${claimantName} ddarparu dyddiad dechrau tenantiaeth, contract meddiannaeth neu drwydded.`;
  },
  dayTextLabel: 'Diwrnod',
  monthTextLabel: 'Mis',
  yearTextLabel: 'Blwyddyn',
  saveForLaterButton: 'Cadw at hwyrach ymlaen',
  saveAndContinueButton: 'Cadw a pharhau',
  thereIsAProblemErrorMessageHeader: 'There is a problem',
  dayMissingErrorMessage: 'Your tenancy start date must include a day',
  monthMissingErrorMessage: 'Your tenancy start date must include a month',
  yearMissingErrorMessage: 'Your tenancy start date must include a year',
  realDateErrorMessage: 'Tenancy start date must be a real date',
  backLink: 'Yn ôl',
  feedbackLink: ``,
  pageSlug: `tenancy-date-unknown`,
};
