export const haveYouAlreadyAppliedForHelpWithFees = {
  mainHeader: `A ydych eisoes wedi gwneud cais am help i dalu ffi eich cais?`,
  haveYouAlreadyAppliedForHelpQuestion: `A ydych eisoes wedi gwneud cais am help i dalu ffi eich cais?`,
  yesRadioOption: `Iawn`,
  hwfReferenceHiddenTextLabel: `Rhowch eich rhif cyfeirnod Help i Dalu Ffioedd`,
  hwfReferenceTextInput: 10,
  noRadioOption: `Na`,
  continueButton: `Parhau`,
  cancelLink: `Canslo`,
  thereIsAProblemErrorMessageHeader: `Mae problem`,
  errorValidationType: { one: `radioOptions`, two: `textField`, three: `checkBox` },
  errorValidationField: {
    errorRadioOption: {
      type: `none`,
      input: ``,
      errMessage: `Cadarnhewch a ydych eisoes wedi gwneud cais am help i dalu ffi eich cais`,
    },
    errorTextField: [
      { type: 'empty', input: 'EMPTY', errMessage: 'Rhaid i chi nodi rhif cyfeirnod Help i Dalu Ffioedd' },
      { type: 'moreThanMax', input: 65, errMessage: 'Rhaid iddo fod yn 60 nod neu lai' },
    ],
  },
};
